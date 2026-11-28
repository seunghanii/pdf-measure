// 엑셀(또는 CSV)로 Equipment 상태·완료 날짜 한 번에 바꾸기.
// 파일 모양 두 가지 (섞어도 됨). 제목 줄은 어느 줄·열에 있어도 찾음, 보이는 시트를 모두 읽음:
//  1) Tag. No + 상태(Status) [+ 날짜(Date)] : 상태는 Not Installed / Hook-up / Cable Pulling / Termination / Loop Check
//     → 그 단계까지 고른 작업은 두고 뒤 단계는 뺌 (Equipment 목록의 상태 고르기와 같음). 날짜가 있으면 그 단계 완료일로.
//  2) Tag. No + 작업 칸(Hook-up, Cable Pulling, Termination, Loop Check) : 칸에 날짜 → 그 작업 완료 + 날짜,
//     O·✓·Y·Done → 완료(날짜 그대로), X·N·미완료 → 그 작업 빼기, 빈 칸·'-' → 그대로.
// 같은 Tag. No 카드가 여러 도면에 있으면 모두 바꿈. 바꾸기 전에 바뀔 내용을 보여 주고, 바꾼 뒤 되돌리기 가능.
import { DEFAULT_STATUS, INST_STATUSES, donePatch, doneUpTo, instDone, isInst, statusFromDone, tagKey } from './instrument'
import { headKind, splitTag } from './instList'
import { normalizeActivity, trackActivity } from './activity'
import { serialToDate } from './numfmt'

const STEP_IDS = INST_STATUSES.filter((s) => s.id !== DEFAULT_STATUS).map((s) => s.id)
const low = (v) => String(v ?? '').toLowerCase().replace(/[^a-z가-힣]/g, '')

// 상태 글 → id
const STATUS_WORDS = [
  ['pre', /^(notinstalled|notinstall|none|pre|preinstall|notstarted|미설치|설치전|미착수|없음)$/],
  ['hookup', /^(hookup|hookupdone|hookupcompleted|훅업)$/],
  ['installed', /^(cablepulling|cablepulled|pulling|pulled|cablepull|installed|포설|케이블포설|포설완료)$/],
  ['wired', /^(termination|terminated|terminate|wired|결선|결선완료|단말)$/],
  ['checked', /^(loopcheck|loopchecked|loopcheckdone|loop|checked|completed|complete|done|루프체크|루프체크완료|완료)$/],
]
export function statusWord(v) {
  const c = low(v)
  if (!c) return null
  return STATUS_WORDS.find(([, re]) => re.test(c))?.[0] ?? null
}

// 제목 칸 → 작업 id
const STEP_HEADS = [
  ['hookup', /^(hookup|훅업)/],
  ['installed', /^(cablepulling|cablepull|pulling|cable포설|케이블포설|포설)/],
  ['wired', /^(termination|terminate|결선|단말)/],
  ['checked', /^(loopcheck|looptest|루프체크|루프)/],
]
const stepHead = (cell) => {
  const c = low(cell)
  if (!c || c.length > 30) return null
  return STEP_HEADS.find(([, re]) => re.test(c))?.[0] ?? null
}
const isStatusHead = (cell) => /^(status|상태|진행상태|현재상태|progress|currentstatus|stage|진척|단계)$/.test(low(cell))
const isDateHead = (cell) => /^(date|날짜|완료일|완료날짜|완료일자|일자|completiondate|completeddate|donedate|finishdate|statusdate)$/.test(low(cell))

// ---------- 날짜 읽기 → 'YYYY-MM-DD' | null ----------
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const p2 = (n) => String(n).padStart(2, '0')
function ymd(y, m, d) {
  if (y < 100) y += 2000
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCMonth() !== m - 1) return null
  return `${y}-${p2(m)}-${p2(d)}`
}
export function parseDay(raw) {
  const s = String(raw ?? '').trim()
  if (!s) return null
  let m = /^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})/.exec(s)
  if (m) return ymd(+m[1], +m[2], +m[3])
  m = /^(\d{1,2})[-./](\d{1,2})[-./](\d{2,4})\b/.exec(s)
  if (m) {
    const a = +m[1], b = +m[2]
    // 앞이 12 보다 크면 일/월/년, 아니면 엑셀 영어 기본(월/일/년)
    return a > 12 ? ymd(+m[3], b, a) : ymd(+m[3], a, b)
  }
  m = /^(\d{1,2})[-\s]([A-Za-z]{3,})\.?[-\s,]*(\d{2,4})\b/.exec(s)
  if (m && MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) >= 0) return ymd(+m[3], MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, +m[1])
  m = /^([A-Za-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{4})\b/.exec(s)
  if (m && MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) >= 0) return ymd(+m[3], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2])
  // 엑셀 날짜 번호 그대로 (날짜 꾸밈이 없는 칸)
  if (/^\d{5}(\.\d+)?$/.test(s) && +s > 32000 && +s < 75000) {
    const dt = serialToDate(+s)
    return ymd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
  }
  return null
}

// 작업 칸 값 → { day } 완료+날짜 | { on } 완료 | { off } 빼기 | null 그대로 | { bad } 못 읽음
const ON = /^(o|ㅇ|v|y|yes|ok|done|완료|true|✓|✔|☑|●|◯|○|complete|completed)$/i
const OFF = /^(x|n|no|false|미완료|미완|not|notdone|☐|✗|✘)$/i
function stepValue(raw) {
  const s = String(raw ?? '').trim()
  if (!s || /^[-–—/]$/.test(s) || /^n\/?a$/i.test(s)) return null
  const day = parseDay(s)
  if (day) return { day }
  if (ON.test(s)) return { on: true }
  if (OFF.test(s)) return { off: true }
  return { bad: s }
}

// 제목 줄 찾기 (위에서 50줄 안): Tag 칸 + (상태 칸 또는 작업 칸)
function findHeader(table) {
  let best = null
  for (let r = 0; r < Math.min(table.length, 50); r++) {
    const cells = table[r] ?? []
    const col = { row: r, tag: -1, status: -1, date: -1, steps: {} }
    cells.forEach((c, i) => {
      if (col.tag < 0 && headKind(c) === 'tag') col.tag = i
      else if (col.status < 0 && isStatusHead(c)) col.status = i
      else if (col.date < 0 && isDateHead(c)) col.date = i
      else {
        const st = stepHead(c)
        if (st && !(st in col.steps)) col.steps[st] = i
      }
    })
    const n = Object.keys(col.steps).length + (col.status >= 0 ? 1 : 0)
    if (col.tag < 0 || !n) continue
    const score = n * 2 + (col.date >= 0 ? 1 : 0)
    if (!best || score > best.score) best = { ...col, score }
  }
  return best
}

// 시트들 → { entries: Map(tagKey → { tag, status?, day?, steps: { id: {day|on|off} } }), sheets: [{ name, count }], bad: [{ tag, value }], dup }
export function readStatusSheets(sheets) {
  const shown = sheets.filter((s) => !s.hidden)
  const list = shown.length ? shown : sheets
  const entries = new Map()
  const bad = []
  let dup = 0
  const info = list.map((s) => {
    const table = s.data ?? []
    const col = findHeader(table)
    if (!col) return { name: s.sheet ?? '', count: -1 }
    let count = 0
    for (let i = col.row + 1; i < table.length; i++) {
      const r = table[i] ?? []
      const tags = splitTag(String(r[col.tag] ?? '').trim()).filter((t) => tagKey(t))
      if (!tags.length) continue
      const e = { steps: {} }
      if (col.status >= 0) {
        const raw = String(r[col.status] ?? '').trim()
        if (raw) {
          const st = statusWord(raw)
          if (st) e.status = st
          else bad.push({ tag: tags[0], value: raw })
        }
        if (col.date >= 0 && e.status) e.day = parseDay(r[col.date]) ?? undefined
      }
      for (const [id, c] of Object.entries(col.steps)) {
        const v = stepValue(r[c])
        if (!v) continue
        if (v.bad) bad.push({ tag: tags[0], value: v.bad })
        else e.steps[id] = v
      }
      if (!e.status && !Object.keys(e.steps).length) continue
      for (const tag of tags) {
        const k = tagKey(tag)
        if (entries.has(k)) dup++
        entries.set(k, { ...e, tag })
        count++
      }
    }
    return { name: s.sheet ?? '', count }
  })
  return { entries, sheets: info, bad, dup }
}

// 지금 작업 → 파일대로 바꾼 작업
export function nextDone(cur, e) {
  let d = { ...cur }
  if (e.status) {
    d = e.status === DEFAULT_STATUS ? {} : doneUpTo({ done: d }, e.status)
    if (e.day && e.status !== DEFAULT_STATUS) d[e.status] = e.day
  }
  for (const [id, v] of Object.entries(e.steps)) {
    if (v.off) delete d[id]
    else if (v.day) d[id] = v.day
    else if (!(id in d)) d[id] = ''
  }
  const out = {}
  for (const id of STEP_IDS) if (id in d) out[id] = d[id]
  return out
}
export const sameDone = (a, b) => STEP_IDS.every((id) => (id in a) === (id in b) && (a[id] ?? '') === (b[id] ?? ''))

// 카드 줄(도면 요약 summary.inst + docId·docName)과 파일 → 바뀔 것 [{ row, from, to }], 파일에만 있는 태그
export function planChanges(cardRows, entries) {
  const changes = []
  const used = new Set()
  for (const r of cardRows) {
    const k = tagKey(r.tag)
    const e = k && entries.get(k)
    if (!e) continue
    used.add(k)
    const from = r.done ?? instDone(r)
    const to = nextDone(from, e)
    if (!sameDone(from, to)) changes.push({ row: r, from, to, fromStatus: statusFromDone(from), toStatus: statusFromDone(to) })
  }
  const unknown = [...entries].filter(([k]) => !used.has(k)).map(([, e]) => e.tag)
  return { changes, unknown, same: used.size }
}

// 도면마다 서버의 지금 상태를 받아 바꾸고 저장. target: 도면 id → Map(항목 id → (지금 작업) => 새 작업)
// 다른 곳에서 그사이 저장했으면(conflict) 다시 받아 세 번까지. 열린 탭은 탭으로 돌아갈 때 서버 것과 합쳐 보임 (lib/autosave.js).
// 돌려주는 값: { done: 바꾼 카드 수, failed: [도면 id], before: 도면 id → Map(항목 id → 바꾸기 전 작업) }
export async function applyDone(store, target, onProgress) {
  const cloud = store.kind === 'cloud'
  const before = new Map()
  const failed = []
  let done = 0
  let i = 0
  for (const [docId, fns] of target) {
    onProgress?.(++i, target.size)
    let ok = false
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      try {
        const row = await store.getState(docId)
        const state = row?.state
        if (!state?.measurements) break
        const prev = new Map()
        let n = 0
        const measurements = state.measurements.map((m) => {
          const fn = isInst(m) && fns.get(m.id)
          if (!fn) return m
          const cur = instDone(m.inst)
          const to = fn(cur)
          if (!to || sameDone(cur, to)) return m
          prev.set(m.id, cur)
          n++
          return { ...m, ...donePatch(m.inst, to) }
        })
        if (n) {
          const activity = trackActivity(state.measurements, measurements, normalizeActivity(state.activity))
          await store.saveState(docId, { ...state, measurements, activity }, cloud ? { expect: row.updatedAt ?? null } : undefined)
        }
        before.set(docId, prev)
        done += n
        ok = true
      } catch (e) {
        if (e?.code !== 'conflict') {
          console.warn('상태 일괄 변경 저장 실패', docId, e)
          break
        }
      }
    }
    if (!ok) failed.push(docId)
  }
  return { done, failed, before }
}
