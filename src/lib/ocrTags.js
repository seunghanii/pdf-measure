// OCR 로 읽은 도면 글자 속 계기 태그 고치기 (검색·글자 복사용).
// OCR 이 KKS 태그(00AAA00AA000)의 0 을 O 로, 1 을 I 로, 8 을 B 로 … 읽어서 "02GCC03CP080" 을 "02GCCO3CPOBO" 로 저장하는 일이 잦음.
// 그러면 태그로 검색해도 안 나와서, 자리마다 숫자/영문이 정해진 형식에 맞춰 고침 (tagRead.js fitTagFormat 과 같은 규칙).
// 앞 두 자리(호기 번호 02)가 빠진 "GCF20CP501" 은, 그 도면의 다른 태그들이 대부분 같은 호기 번호로 시작하면 붙여 줌.
// 이미 저장된 색인도 읽을 때 고치므로 OCR 을 다시 돌릴 필요 없음. 여러 번 고쳐도 결과가 같음.
import { fitTagFormat } from './tagFormat'

const FULL = /^\d{2}[A-Z]{3}\d{2}[A-Z]{2}\d{3}[A-Z]?$/
const PART_FORMAT = 'AAADDAADDD' // 호기 번호 없는 태그
const TO_DIGIT = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', J: '1', Z: '2', S: '5', G: '6', B: '8', T: '7' }
const TO_LETTER = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 6: 'G', 8: 'B' }
const MAX_FULL_FIXES = 4
const MAX_PART_FIXES = 2
const MIN_DIGITS = 3 // 숫자가 너무 적으면 태그가 아니라 낱말일 가능성이 큼

const digits = (s) => (s.match(/\d/g) ?? []).length
const isDigit = (ch) => ch >= '0' && ch <= '9'

// 호기 번호 없는 태그 (끝 영문 한 글자는 있어도 됨) → 고친 글 | null
function fitPart(s) {
  const n = PART_FORMAT.length
  if (s.length !== n && s.length !== n + 1) return null
  if (s.length === n + 1 && isDigit(s[n])) return null
  let out = ''
  let fixes = 0
  for (let i = 0; i < n; i++) {
    const ch = s[i]
    const want = PART_FORMAT[i]
    if ((want === 'D') === isDigit(ch)) out += ch
    else {
      const to = want === 'D' ? TO_DIGIT[ch] : TO_LETTER[ch]
      if (!to) return null
      out += to
      fixes++
    }
  }
  if (fixes > MAX_PART_FIXES) return null
  return out + s.slice(n)
}

// 낱말 하나 → { s, unit?, part? }. s: 고친 낱말, unit: 맞는 태그의 호기 번호, part: 호기 번호 없는 태그
function fixWord(word) {
  // 앞뒤 기호(‘ ' ( ) 등)는 떼고 봄. "PT-O2GC..." 처럼 종류가 붙어 있으면 '-' 뒤만
  const m = word.match(/^([^A-Za-z0-9]*)(.*?)([^A-Za-z0-9]*)$/)
  if (!m || !m[2]) return { s: word }
  const [, lead, body, tail] = m
  const dash = body.lastIndexOf('-')
  const kind = dash > 0 ? body.slice(0, dash + 1) : ''
  const raw = dash > 0 ? body.slice(dash + 1) : body
  const t = raw.toUpperCase()
  if (!/^[A-Z0-9]+$/.test(t) || digits(t) < MIN_DIGITS) return { s: word }
  if (FULL.test(t)) return { s: word, unit: t.slice(0, 2) }
  if (t.length >= 12 && t.length <= 14) {
    const f = fitTagFormat(t)
    if (f && f.fixes <= MAX_FULL_FIXES && FULL.test(f.code)) return { s: lead + kind + f.code + tail, unit: f.code.slice(0, 2) }
  }
  const p = fitPart(t)
  if (p) return { s: lead + kind + p + tail, part: true, pre: lead + kind, code: p, tail }
  return { s: word }
}

// 한 도면 색인의 OCR 페이지 글자 고치기 → 새 색인 (바뀐 게 없으면 그대로)
export function fixOcrTags(index) {
  if (!index?.pages?.some((p) => p.ocr)) return index
  const units = new Map()
  const fixed = index.pages.map((p) => {
    if (!p.ocr) return null
    return p.items.map((it) => {
      const words = String(it[0]).split(' ').map(fixWord)
      for (const w of words) if (w.unit) units.set(w.unit, (units.get(w.unit) ?? 0) + 1)
      return words
    })
  })
  // 도면에서 가장 많이 쓴 호기 번호 (3번 이상, 다른 번호보다 확실히 많을 때만)
  const ranked = [...units].sort((a, b) => b[1] - a[1])
  const unit = ranked[0] && ranked[0][1] >= 3 && (!ranked[1] || ranked[0][1] >= ranked[1][1] * 3) ? ranked[0][0] : ''
  let changed = false
  const pages = index.pages.map((p, i) => {
    if (!fixed[i]) return p
    const items = p.items.map((it, j) => {
      const s = fixed[i][j].map((w) => (w.part && unit ? w.pre + unit + w.code + w.tail : w.s)).join(' ')
      if (s === it[0]) return it
      changed = true
      return [s, ...it.slice(1)]
    })
    return { ...p, items }
  })
  return changed ? { ...index, pages } : index
}
