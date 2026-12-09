// 계기 카드: 메모 범위 하나를 계기(태그) 하나로 씁니다.
// 메모 항목에 inst: { tag, kind, status, done } 를 더하면 계기 카드가 됨 (없으면 예전 메모 그대로)
// kind 는 계기 종류 약어(FT, PT …). 목록은 KIND_PRESETS + 사용자가 더한 것(폴더 정보 library.kinds, 모든 도면 공통)
// (PR #44 판에 있던 service·loop 는 화면에서 뺐고, 이미 적힌 값은 검색에만 남음)
// 관련 문서(Hook-up, 데이터시트 …)는 links: [{ id, name, page, role }] 로 여러 개.
// 예전 메모의 link(도면 하나)도 그대로 읽고, 고칠 때 links 로 옮기면서 link 에는 첫 번째 도면을 남겨 둠.
// 사진도 연결할 수 있음: { photo: 사진 id, name, role, w, h } (id 없음, 사진은 이 도면 사진 저장소에 있음)
// 상태 색은 분류처럼 항목 color 에 함께 넣어 두어 그리기 코드가 상태 목록을 몰라도 되게 함.
import { isMarkup, rectOf } from './markup'
import { isDefaultName } from './categories'
import { lookupTag } from './instList'
import { issueSummary } from './issues'

// shape: 색을 구분하기 어려워도 알아보게 상태마다 모양이 다름 (components/StatusMark.jsx). 어디서나 이 색·모양만 씀
export const INST_STATUSES = [
  { id: 'pre', label: 'Not Installed', color: '#64748b', shape: 'ring' },
  { id: 'hookup', label: 'Hook-up', color: '#7c3aed', shape: 'triangle' },
  // id 는 PR #44 판 그대로 (설치·결선·루프 체크 완료 → 이름만 현장 용어로)
  { id: 'installed', label: 'Cable Pulling', color: '#2563eb', shape: 'square' },
  { id: 'wired', label: 'Termination', color: '#d97706', shape: 'diamond' },
  { id: 'checked', label: 'Loop Check', color: '#16a34a', shape: 'check' },
]
export const DEFAULT_STATUS = 'pre'
export const statusOf = (id) => INST_STATUSES.find((s) => s.id === id) ?? INST_STATUSES[0]

// ---------- 작업(상태) 여러 개 + 완료 날짜 ----------
// inst.done = { hookup: '2026-11-01', installed: '' … } : 고른 작업과 완료 날짜(YYYY-MM-DD, 비우면 날짜 없음)
// inst.status 는 고른 작업 중 가장 뒤 단계 (없으면 'pre'). 목록·색·필터·예전 판은 이 값을 씀.
// 예전 데이터(done 없음)는 status 하나만 고른 것으로 읽음.
const STEP_IDS = INST_STATUSES.filter((s) => s.id !== DEFAULT_STATUS).map((s) => s.id)
export function instDone(inst) {
  if (inst?.done && typeof inst.done === 'object') {
    const out = {}
    for (const id of STEP_IDS) if (id in inst.done) out[id] = typeof inst.done[id] === 'string' ? inst.done[id] : ''
    return out
  }
  const st = inst?.status
  return st && st !== DEFAULT_STATUS && STEP_IDS.includes(st) ? { [st]: '' } : {}
}
export const statusFromDone = (done) => [...STEP_IDS].reverse().find((id) => id in done) ?? DEFAULT_STATUS
// inst 에 합칠 값과 색 (항목 patch)
export function donePatch(inst, done) {
  const status = statusFromDone(done)
  return { inst: { ...inst, done, status }, color: statusOf(status).color }
}
// 목록의 상태 고르기(하나만 고르는 칸): 그 단계까지 고른 작업·날짜는 두고, 뒤 단계는 뺌
export function doneUpTo(inst, status) {
  const cur = instDone(inst)
  if (status === DEFAULT_STATUS) return {}
  const upto = STEP_IDS.indexOf(status)
  const out = {}
  for (const id of STEP_IDS.slice(0, upto + 1)) if (id in cur) out[id] = cur[id]
  if (!(status in out)) out[status] = ''
  return out
}
// 날짜 표시: 2026-11-02 → 2026.11.02
export const fmtDay = (d) => (d ? d.replaceAll('-', '.') : '')
// 날짜가 있는 작업 [{ id, label, color, date }] (단계 순서)
export const doneDates = (done) => STEP_IDS.filter((id) => done?.[id]).map((id) => ({ ...statusOf(id), date: done[id] }))

// 관련 문서 종류 기본 목록. 사용자가 고치면 library.docRoles 에 목록 전체를 저장(모든 도면 공통)
// 목록에서 빼거나 이름을 바꿔도 이미 연결한 문서의 role 글은 그대로 남아 보임
export const DOC_ROLES = ['Hook-up', '데이터시트', 'P&ID', 'Location', '결선도', '기타']
export const docRoleList = (custom) => (Array.isArray(custom) ? custom : DOC_ROLES)

// Equipment 카드가 놓인 도면의 구분 (P&ID, Location, 데이터시트 …). 같은 카드(카드 가져오기로 맞춘 카드)끼리
// 관련 도면 목록에 이 구분으로 서로 보임. 카드 자체 값(m.docRole, 맞추지 않음 — 도면마다 다름)이 먼저,
// 없으면 그 도면 기본값(library.docTypes[도면 id]). '' 는 "구분 없음"으로 정한 것 (기본값도 안 따름)
export const cardRole = (role, docId, library) => role ?? library?.docTypes?.[docId] ?? ''

export const KIND_PRESETS = ['FE', 'FT', 'LI', 'LS', 'LT', 'PDI', 'PDT', 'PI', 'PT', 'TI', 'TT', 'TW']

// 기본 목록 + 사용자가 더한 종류 (겹치지 않게)
export const kindList = (custom) => [...new Set([...KIND_PRESETS, ...(custom ?? [])])]

// 도면 위 박스 이름표: inst.label 'desc'(기본, Description 없으면 Tag. No) | 'tag' | 'off'
export const INST_LABELS = [
  { id: 'desc', label: 'Description' },
  { id: 'tag', label: 'Tag. No' },
  { id: 'off', label: '숨김' },
]
const LABEL_MAX = 32
export function instLabelText(inst) {
  if (!inst || inst.label === 'off') return ''
  const tag = String(inst.tag ?? '').trim()
  const desc = String(inst.desc ?? '').trim()
  const t = inst.label === 'tag' ? tag || desc : desc || tag
  return t.length > LABEL_MAX ? `${t.slice(0, LABEL_MAX - 1)}…` : t
}

export const isInst = (m) => m?.type === 'memo' && !!m.inst

// 오른쪽 목록의 묶음: 'measure' 측정 | 'markup' 마크업 | 'inst' 계기 카드 (마크업 전체 삭제에 휩쓸리지 않게 따로)
export const itemGroup = (m) => (isInst(m) ? 'inst' : isMarkup(m.type) ? 'markup' : 'measure')
// 오른쪽 목록 칸: 메모·링크 박스(box)는 마크업과 따로 Equipment 탭에 보임
export const listGroup = (m) => (isInst(m) ? 'inst' : m.type === 'memo' ? 'box' : isMarkup(m.type) ? 'markup' : 'measure')

// 메모의 관련 문서 목록 (예전 link 하나짜리 포함)
export const memoLinks = (m) => (Array.isArray(m?.links) ? m.links : m?.link ? [m.link] : [])
// 관련 문서를 바꿀 때 항목에 넣을 값 (예전 판도 첫 번째 도면은 열 수 있게 link 도 둠)
export const linksPatch = (links) => ({ links, link: links.find((l) => !l.photo) ?? null })
// 사진 연결인지, 메모에 연결된 사진 id 들 (정리·복사 때 씀)
export const isPhotoLink = (l) => !!l?.photo
// 박스 연결: 도면 연결에 그 도면의 항목 하나를 더 가리킴 { id, name, page, item: 항목 id, itemName, rect }
// 누르면 그 도면을 열고 그 박스로 확대해 깜빡임. page·rect 는 고를 때 자리 (박스가 옮겨졌으면 열 때 지금 자리로 감)
export const isBoxLink = (l) => !!l?.item && !l.photo
export function unboxLink(l) {
  const out = { ...l }
  delete out.item
  delete out.itemName
  delete out.rect
  return out
}
export const memoLinkPhotoIds = (m) => memoLinks(m).filter(isPhotoLink).map((l) => l.photo)

// 태그 모양 맞추기: 대문자, 띄어쓰기 → '-' ("ft 1001" → "FT-1001")
export function normTag(s) {
  return String(s ?? '')
    .toUpperCase()
    .trim()
    .replace(/\s*[-_ ]\s*/g, '-')
}
// Tag. No 를 바꿀 때 메모 항목에 합칠 값.
// 종류를 비워 뒀거나 태그로 짐작한 값 그대로면 새 태그로 다시 짐작 (FT-1001 → FT),
// 메모 이름이 기본 이름이거나 예전 태그와 같으면 이름도 태그로
// Tag. No 바꾸기. Inst list(lib/instList.js)에 있는 태그면 Description 과 Type 도 목록 값으로 채움.
// 목록에 없는 태그로 바뀌면 목록에서 채웠던 Description 은 비우고 Type 은 태그 글자로 짐작.
// 손으로 적은 Description(목록 값과 다른 것)은 목록에 없는 태그일 때 그대로 둠.
// canon: 박스 읽기·태그 찾기처럼 기계가 읽은 태그면 목록의 정식 Tag. No 로 바꿔 넣음 (번호만 읽힌 경우 등)
export function tagPatch(memo, raw, kinds, { canon = false } = {}) {
  const inst = memo.inst
  let tag = String(raw ?? '').toUpperCase()
  const prev = lookupTag(inst.tag)
  const hit = lookupTag(tag)
  if (hit && canon) tag = hit.tag
  const next = { ...inst, tag }
  const autoKind = !inst.kind?.trim() || inst.kind === guessKind(inst.tag, kinds) || (prev?.type && inst.kind === prev.type)
  if (hit?.type) next.kind = hit.type
  else if (autoKind) next.kind = guessKind(tag, kinds)
  if (hit?.desc) next.desc = hit.desc
  else if (prev?.desc && inst.desc === prev.desc) next.desc = ''
  const patch = { inst: next }
  if (isDefaultName(memo.name) || !memo.name?.trim() || memo.name === inst.tag) patch.name = tag || memo.name
  return patch
}

// 새 Equipment 의 inst (태그 찾기 등): 목록에 있으면 Description·Type 도
export function instForTag(tag, kinds, status) {
  return tagPatch({ inst: { tag: '', kind: '', status } }, tag, kinds, { canon: true }).inst
}

// 목록 값과 다른 칸 (Equipment 칸에 '목록 값으로' 단추를 보일지): 목록에 없으면 null
export function listDiff(inst) {
  const hit = lookupTag(inst?.tag)
  if (!hit) return null
  const diff = (hit.tag !== String(inst.tag ?? '').toUpperCase()) || (hit.desc && hit.desc !== inst.desc) || (hit.type && hit.type !== inst.kind)
  return { hit, diff: !!diff }
}

// 비교용: 기호 모두 뺌 ("FT-1001" = "FT1001")
export const tagKey = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')

// ---------- 태그 글자로 계기 종류 짐작 (ISA 5.1) ----------
const VARIABLE = {
  A: '분석',
  B: '연소',
  C: '전도도',
  D: '밀도',
  E: '전압',
  F: '유량',
  H: '수동',
  I: '전류',
  J: '전력',
  K: '시간',
  L: '레벨',
  M: '수분',
  P: '압력',
  Q: '수량',
  R: '방사선',
  S: '속도',
  T: '온도',
  V: '진동',
  W: '중량',
  X: '',
  Y: '이벤트',
  Z: '위치',
}
// 뒤 글자(기능). 긴 것부터 맞춤
const FUNCTION = [
  ['ICV', '지시 조절 밸브'],
  ['SHH', '스위치 (고고)'],
  ['SLL', '스위치 (저저)'],
  ['SH', '스위치 (고)'],
  ['SL', '스위치 (저)'],
  ['AH', '경보 (고)'],
  ['AL', '경보 (저)'],
  ['IC', '지시 조절기'],
  ['RC', '기록 조절기'],
  ['CV', '조절 밸브'],
  ['SV', '안전 밸브'],
  ['IT', '지시 전송기'],
  ['QI', '적산 지시계'],
  ['T', '전송기'],
  ['I', '지시계'],
  ['E', '소자'],
  ['G', '게이지'],
  ['S', '스위치'],
  ['V', '밸브'],
  ['C', '조절기'],
  ['R', '기록계'],
  ['Y', '변환기'],
  ['A', '경보'],
  ['Q', '적산계'],
  ['O', '오리피스'],
  ['W', '써모웰'],
]
const SPECIAL = { PSV: '안전 밸브', PRV: '감압 밸브', XV: '차단 밸브', HV: '수동 밸브', ZS: '리밋 스위치', ZSO: '리밋 스위치 (열림)', ZSC: '리밋 스위치 (닫힘)', PG: '압력계', TG: '온도계', LG: '레벨 게이지', FO: '오리피스', TW: '써모웰' }

// 태그 앞 글자가 계기 종류 목록에 있으면 그 약어 ("FT-1001" → "FT"), 없으면 ''
export function guessKind(tag, kinds = KIND_PRESETS) {
  const letters = String(tag ?? '').toUpperCase().match(/^[A-Z]+/)?.[0]
  return letters && kinds.includes(letters) ? letters : ''
}

// 태그 글자로 계기 이름 풀이 (ISA 5.1, 도움말용: "FT" → "유량 전송기")
export function kindDesc(tag) {
  const letters = String(tag ?? '').toUpperCase().match(/^[A-Z]+/)?.[0]
  if (!letters || letters.length < 2) return ''
  if (SPECIAL[letters]) return SPECIAL[letters]
  let v = VARIABLE[letters[0]]
  let rest = letters.slice(1)
  if (v === undefined) return ''
  // 두 번째 글자가 변수 수식어인 경우 (PD: 차압, TD: 온도차, FQ: 적산 유량)
  if (rest[0] === 'D' && rest.length > 1) {
    v = v === '압력' ? '차압' : `${v}차`
    rest = rest.slice(1)
  }
  const f = FUNCTION.find(([k]) => rest === k)?.[1] ?? FUNCTION.find(([k]) => rest.startsWith(k))?.[1]
  if (!f) return ''
  return v ? `${v} ${f}` : f
}

// ---------- 도면 글자에서 태그 찾기 ----------
// 태그로 보기 어려운 흔한 글자 (배관 호칭, 도면 번호, 단위 등)
const STOP = new Set('DN PN SCH EL NO NOS DWG REV REF KV KW KVA HP MM CM DIA NPS ANSI ASME API ISO KS JIS ID OD TOS BOP COP FL SH'.split(' '))
// 글자 2~4개 + (하이픈·띄어쓰기) + 숫자 2~5개 + (끝 글자 하나, 또는 -A / -01 같은 꼬리)
const TAG_RE = /(?<![A-Z0-9])([A-Z]{2,4})[ -]?(\d{2,5}[A-Z]?)(?:-([A-Z]|\d{1,2}))?(?![A-Z0-9])/g
const LETTERS_ONLY = /^[A-Z]{2,4}$/
const NUMBER_ONLY = /^\d{2,5}[A-Z]?$/

const okLetters = (l) => !STOP.has(l) && VARIABLE[l[0]] !== undefined

// index: textIndex.js 색인 → [{ tag, page, rect, text }]  (같은 쪽의 같은 태그는 하나만)
export function findTags(index) {
  if (!index?.pages) return []
  const out = []
  index.pages.forEach((p, pi) => {
    const page = pi + 1
    const seen = new Set()
    const add = (tag, rect, text) => {
      const k = tagKey(tag)
      if (seen.has(k)) return
      seen.add(k)
      out.push({ tag, page, rect, text })
    }
    const items = p.items
    for (const [s, x, y, w, h] of items) {
      const up = s.toUpperCase()
      for (const m of up.matchAll(TAG_RE)) {
        if (!okLetters(m[1])) continue
        const tag = `${m[1]}-${m[2]}${m[3] ? `-${m[3]}` : ''}`
        // 가로쓰기 글자 덩어리에서는 태그 부분만 비율로 잘라 냄
        const rect =
          w >= h && up.length > 1
            ? { x: x + (w * m.index) / up.length, y, w: (w * m[0].length) / up.length, h }
            : { x, y, w, h }
        add(tag, rect, s)
      }
    }
    // 계기 동그라미(풍선)처럼 글자(위)와 번호(아래)가 두 줄로 나뉜 것
    const numbers = items.filter((i) => NUMBER_ONLY.test(i[0]))
    if (!numbers.length) return
    for (const [s, x, y, w, h] of items) {
      const l = s.toUpperCase()
      if (!LETTERS_ONLY.test(l) || !okLetters(l)) continue
      const cx = x + w / 2
      let best = null
      for (const n of numbers) {
        const [ns, nx, ny, nw, nh] = n
        const ncx = nx + nw / 2
        const gap = ny - (y + h)
        // 아래쪽 가까이 있고, 가운데가 서로 맞음
        if (gap < -h * 0.4 || gap > Math.max(h, nh) * 1.2) continue
        if (Math.abs(ncx - cx) > Math.max(w, nw) * 0.6) continue
        if (Math.abs(nh - h) > Math.max(h, nh) * 0.6) continue
        if (!best || gap < best.gap) best = { ns, gap, rect: { x: Math.min(x, nx), y, w: Math.max(x + w, nx + nw) - Math.min(x, nx), h: ny + nh - y } }
      }
      if (best) add(`${l}-${best.ns.toUpperCase()}`, best.rect, `${s} / ${best.ns}`)
    }
  })
  return out
}

// 찾은 태그 글자 둘레로 메모 범위 상자 (약간 넉넉하게)
export function cardBoxFor(rect) {
  const pad = Math.max(6, Math.min(rect.w, rect.h) * 0.6)
  return [
    { x: rect.x - pad, y: rect.y - pad },
    { x: rect.x + rect.w + pad, y: rect.y + rect.h + pad },
  ]
}

// ---------- 계기 목록 ----------
const r1 = (v) => Math.round(v * 10) / 10

// 도면 하나의 계기 카드 → 목록 줄 (홈 목록 요약에도 이 모양으로 넣어 둠: 모든 도면 목록이 측정값 전체를 받지 않게)
export function instRows(measurements) {
  const out = []
  for (const m of measurements ?? []) {
    if (!isInst(m) || !m.points?.length) continue
    const r = rectOf(m.points[0], m.points[1] ?? m.points[0])
    const i = m.inst
    out.push({
      id: m.id,
      page: m.page ?? 1,
      rect: [r1(r.x), r1(r.y), r1(r.w), r1(r.h)],
      tag: i.tag ?? '',
      desc: i.desc ?? '',
      kind: i.kind ?? '',
      status: i.status ?? DEFAULT_STATUS,
      done: instDone(i),
      docs: memoLinks(m).map((l) => (l.photo ? { photo: 1, name: l.name, page: 1, role: l.role ?? '' } : { id: l.id, name: l.name, page: l.page ?? 1, role: l.role ?? '' })),
      hidden: m.hidden ? 1 : 0,
      ...(m.sync ? { sync: m.sync } : {}), // 같은 카드 묶음 (lib/cardSync.js)
      ...(typeof m.docRole === 'string' ? { role: m.docRole } : {}), // 이 카드의 도면 구분 (cardRole)
    })
    // 이슈 체크가 켜진 카드만: 열린 이슈 글 (홈 'Issue' 칸)
    const iss = issueSummary(i)
    if (iss) Object.assign(out[out.length - 1], { issue: 1, iss })
  }
  return out
}

// 태그를 사람 순서로 (FT-2 < FT-10)
const collator = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' })
export const compareTags = (a, b) => collator.compare(a.tag || '￿', b.tag || '￿') || a.page - b.page

// 색을 흰색 쪽으로 옅게 (엑셀 칸 바탕)
export function tint(hex, k = 0.82) {
  const n = parseInt(String(hex).replace('#', ''), 16)
  const mix = (c) => Math.round(c + (255 - c) * k)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(mix)
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`
}

// 엑셀 내보내기: 지금 거른 줄 그대로. 작업 칸마다 완료 날짜(날짜 없이 고른 것은 ✓)
// filters: [['상태', 'Loop Check'], ...] 두 번째 시트 '조건'에 적음
export async function downloadInstXlsx(rows, fileBase, filters = []) {
  const { downloadXlsx, today } = await import('./xlsxWrite')
  const steps = INST_STATUSES.filter((s) => s.id !== DEFAULT_STATUS)
  const head = ['Tag. No', 'Description', 'Type', '상태', ...steps.map((s) => s.label), 'Issue', '도면', '쪽', '관련 문서']
  const body = rows.map((r) => {
    const done = r.done ?? instDone(r)
    const st = statusOf(r.status)
    return [
      r.tag,
      r.desc ?? '',
      r.kind ?? '',
      { v: st.label, fill: tint(st.color) },
      ...steps.map((s) => (s.id in done ? (done[s.id] ? { date: done[s.id] } : '✓') : '')),
      r.issue ? (r.iss ?? []).map((x) => x.t).filter(Boolean).join('; ') || 'Issue' : '',
      r.docName ?? '',
      r.page ?? 1,
      (r.docs ?? []).map((d) => `${d.role ? `${d.role}: ` : ''}${d.name}${d.photo ? ' (사진)' : d.page > 1 ? ` (${d.page}쪽)` : ''}`).join('; '),
    ]
  })
  const info = [['내보낸 날', today()], ['줄 수', rows.length], ...filters.filter(([, v]) => v)]
  downloadXlsx(
    [
      { name: 'Equipment', head, rows: body, widths: [20, 36, 8, 15, 12, 13, 12, 12, 30, 30, 6, 40] },
      { name: '조건', head: ['항목', '값'], rows: info, widths: [14, 40] },
    ],
    `${fileBase || 'Equipment'}_Equipment_List_${today()}.xlsx`,
  )
}

