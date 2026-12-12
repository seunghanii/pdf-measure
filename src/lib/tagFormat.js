// 현장 태그 형식 맞추기 (박스 태그 읽기 lib/tagRead.js 와 저장된 OCR 색인 고치기 lib/ocrTags.js 가 같이 씀).
// tagRead.js 는 무거워서(pdf 그리기·OCR) 홈 첫 화면에 실리지 않게 따로 둠
import { lookupTag } from './instList'

// ---------- 현장 태그 형식: 00AAA00AA000 (KKS, 예 02GCX30CP001), 끝 영문 한 글자는 있어도 됨 (02GBK02CL001A) ----------
// 자리마다 숫자(D)인지 영문(A)인지 정해져 있어서, OCR 이 헷갈린 글자(G↔6, O↔0, S↔5, B↔8 …)를 자리에 맞게 바꿈
export const TAG_FORMAT = 'DDAAADDAADDD'
const TO_DIGIT = { O: '0', Q: '0', D: '0', U: '0', C: '0', I: '1', L: '1', J: '1', Z: '2', E: '3', A: '4', H: '4', S: '5', G: '6', B: '8', T: '7', Y: '7', P: '9', R: '8' }
export const TO_LETTER = { 0: 'D', 1: 'I', 2: 'Z', 3: 'B', 4: 'A', 5: 'S', 6: 'G', 7: 'T', 8: 'B', 9: 'P' }
export const isDigit = (ch) => ch >= '0' && ch <= '9'

// 형식에 맞추기 → { code, fixes(바꾼 글자 수) } | null. 같은 길이만 (못 바꾸는 글자가 있으면 null)
function fitExact(s) {
  if (s.length !== TAG_FORMAT.length) return null
  let code = ''
  let fixes = 0
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (TAG_FORMAT[i] === 'D') {
      if (isDigit(ch)) code += ch
      else if (TO_DIGIT[ch]) {
        code += TO_DIGIT[ch]
        fixes++
      } else return null
    } else if (!isDigit(ch)) code += ch
    else if (TO_LETTER[ch]) {
      code += TO_LETTER[ch]
      fixes++
    } else return null
  }
  return { code, fixes, suffix: false }
}
// 끝에 영문 한 글자가 더 붙은 태그(02GBK02CL001A, 02GBK02CL002B)
// 끝 글자 자리: OCR 이 8↔B, 4↔A 로 헷갈림. I·O(KKS 가 안 씀)·J·L 은 계기 동그라미 테두리를 읽은 것일 때가 많아 끝 글자로 안 봄
const SUFFIX_DIGIT = { 8: 'B', 4: 'A' }
const NOT_SUFFIX = new Set(['I', 'O', 'J', 'L'])
function fitSuffixed(s) {
  const last = s[s.length - 1]
  const f = fitExact(s.slice(0, -1))
  if (!f) return null
  if (isDigit(last)) return SUFFIX_DIGIT[last] ? { code: f.code + SUFFIX_DIGIT[last], fixes: f.fixes + 1, suffix: true } : null
  return NOT_SUFFIX.has(last) ? null : { code: f.code + last, fixes: f.fixes, suffix: true }
}
// 12글자(기본) / 13글자(끝 글자 붙음, 또는 한 글자를 두 번 읽음) / 14글자(끝 글자 + 두 번 읽음)
// 후보 중 Inst list 에 있는 것 > 덜 고친 것(한 글자 빼기도 고침 하나) > (같으면) 끝 글자 붙은 것.
// 예: "02GBK02CL001A" → 끝 A 붙은 태그, "02GBK02CL0028" → 02GBK02CL002B (8 을 B 로),
//     "02GBK02CL0011" → 02GBK02CL011 (1 을 두 번 읽음). Inst list 에 있으면 그쪽.
export function fitTagFormat(raw) {
  const s = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const n = TAG_FORMAT.length
  if (s.length < n || s.length > n + 2) return null
  const drops = (t) => [...t].map((_, i) => t.slice(0, i) + t.slice(i + 1))
  const cands = []
  const add = (f, dropped = 0) => {
    if (!f) return
    const fixes = f.fixes + dropped
    if (fixes <= 8) cands.push({ ...f, fixes }) // 너무 많이 바꿔야 하면 이 형식이 아님
  }
  if (s.length === n) add(fitExact(s))
  if (s.length === n + 1) {
    add(fitSuffixed(s))
    for (const t of drops(s)) add(fitExact(t), 1)
  }
  if (s.length === n + 2) for (const t of drops(s)) add(fitSuffixed(t), 1)
  if (!cands.length) return null
  const listed = (f) => (lookupTag(f.code) ? 1 : 0)
  cands.sort((a, b) => listed(b) - listed(a) || a.fixes - b.fixes || b.suffix - a.suffix)
  const { code, fixes } = cands[0]
  return { code, fixes }
}
