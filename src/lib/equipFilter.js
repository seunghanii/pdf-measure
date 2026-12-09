// Equipment 표 거르기·정렬 (홈 Equipment 화면과 도면 안 Equipment 목록이 같이 씀)
// 찾기 → 칸 필터(엑셀처럼 값 고르기) → 상태별 개수 → 상태·Issue 로 거른 줄 → 정렬.
// 줄에는 미리 다듬은 찾기 글 _q 가 있어야 함 (equipSearchKey)
import { useCallback, useMemo, useState } from 'react'
import { INST_STATUSES, compareTags, doneDates, fmtDay, instDone, kindDesc, statusOf } from './instrument'
import { keyMatcher, searchKey } from './textIndex'
import { statusRank } from './progress'

// 줄의 찾기 글 (Tag·Description·Type·Type 뜻·도면 이름 + 더 넣을 글)
export const equipSearchKey = (r, ...more) => searchKey([r.tag, r.desc, r.kind, kindDesc(r.tag), r.docName, ...more].join(' '))

// 가장 늦은 단계의 완료 날짜 (YYYY-MM-DD | '')
export const lastDoneDate = (r) => {
  const d = doneDates(r.done ?? instDone(r))
  return d.length ? d[d.length - 1].date : ''
}

// 칸 정의. vals: 필터에 쓰는 값들(줄 하나가 여러 값일 수 있음: 같은 Tag 가 여러 도면), key: 정렬 값
// filter:false 는 정렬만 (상태는 위 칩으로 거름)
const coll = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' })
export const EQUIP_COLUMNS = {
  tag: { label: 'Tag. No', vals: (r) => [r.tag || ''], key: (r) => r.tag || '' },
  desc: { label: 'Description', vals: (r) => [r.desc || ''], key: (r) => r.desc || '' },
  kind: { label: 'Type', vals: (r) => [r.kind || ''], key: (r) => r.kind || '' },
  status: { label: '상태', filter: false, key: (r) => statusRank(r.status), num: true },
  date: { label: '완료', vals: (r) => [fmtDay(lastDoneDate(r))], key: lastDoneDate },
  doc: {
    label: '도면',
    vals: (r) => (r.cards?.length > 1 ? [...new Set(r.cards.map((c) => c.docName || ''))] : [r.docName || '']),
    key: (r) => r.docName || '',
  },
  page: { label: '쪽', vals: (r) => [`${r.page ?? 1}쪽`], key: (r) => r.page ?? 1, num: true },
}
// 필터 값 목록 순서: 상태는 단계 순, 날짜는 최근 먼저, 나머지는 가나다·숫자 순. 빈 값은 맨 뒤
const STATUS_ORDER = new Map(INST_STATUSES.map((s, i) => [s.label, i]))
function orderValues(id, entries) {
  return entries.sort(([a], [b]) => {
    if (a === '' || b === '') return a === '' ? (b === '' ? 0 : 1) : -1
    if (id === 'status') return (STATUS_ORDER.get(a) ?? 0) - (STATUS_ORDER.get(b) ?? 0)
    if (id === 'date') return b.localeCompare(a)
    return coll.compare(a, b)
  })
}

const passCols = (r, picks, skip) => {
  for (const id in picks) {
    if (id === skip || !picks[id]) continue
    const set = picks[id]
    if (!EQUIP_COLUMNS[id].vals(r).some((v) => set.has(v))) return false
  }
  return true
}

// 정렬: 빈 값은 방향과 관계없이 맨 뒤, 같으면 Tag 순
function sortRows(rows, sort) {
  const col = sort && EQUIP_COLUMNS[sort.col]
  if (!col) return rows
  const keyed = rows.map((r) => [col.key(r), r])
  keyed.sort(([a, ra], [b, rb]) => {
    const ea = a === '' || a == null
    const eb = b === '' || b == null
    if (ea || eb) return ea === eb ? compareTags(ra, rb) : ea ? 1 : -1
    const c = col.num ? a - b : coll.compare(String(a), String(b))
    return c ? c * sort.dir : compareTags(ra, rb)
  })
  return keyed.map(([, r]) => r)
}

// base: 찾기 전 줄 (다른 거르기는 부르는 쪽에서 먼저). init: { query, status, issueOnly, picks, sort } 처음 값
export function useEquipFilter(base, init = {}) {
  const [query, setQuery] = useState(init.query ?? '')
  const [status, setStatus] = useState(init.status ?? null) // null: 전체
  const [issueOnly, setIssueOnly] = useState(init.issueOnly ?? false)
  const [picks, setPicks] = useState(init.picks ?? {}) // 칸 id → 고른 값 Set (없으면 전부)
  const [sort, setSort] = useState(init.sort ?? null) // { col, dir: 1 | -1 } | null(Tag 순)

  const found = useMemo(() => {
    const hit = keyMatcher(query)
    return hit ? base.filter((r) => hit(r._q)) : base
  }, [base, query])
  const picked = Object.keys(picks).filter((id) => picks[id])
  const matched = useMemo(() => (picked.length ? found.filter((r) => passCols(r, picks)) : found), [found, picks, picked.length])
  const { counts, issueCount } = useMemo(() => {
    const c = new Map()
    let issues = 0
    for (const r of matched) {
      c.set(r.status, (c.get(r.status) ?? 0) + 1)
      if (r.issue) issues++
    }
    return { counts: c, issueCount: issues }
  }, [matched])
  const inChips = useCallback((r) => (!status || r.status === status) && (!issueOnly || r.issue), [status, issueOnly])
  const rows = useMemo(() => sortRows(matched.filter(inChips), sort), [matched, inChips, sort])

  // 칸 필터 목록에 보일 값과 개수: 다른 거르기를 모두 지난 줄 기준 (엑셀처럼, 이 칸 필터만 빼고)
  const valuesFor = useCallback(
    (id) => {
      const col = EQUIP_COLUMNS[id]
      const count = new Map()
      for (const r of found) {
        if (!inChips(r) || !passCols(r, picks, id)) continue
        for (const v of col.vals(r)) count.set(v, (count.get(v) ?? 0) + 1)
      }
      // 고른 값이 지금 줄에 없어도 목록에 남게 (풀 수 있게)
      for (const v of picks[id] ?? []) if (!count.has(v)) count.set(v, 0)
      return orderValues(id, [...count])
    },
    [found, inChips, picks],
  )
  const setPick = useCallback((id, set) => setPicks((p) => ({ ...p, [id]: set && set.size ? set : null })), [])
  const clearPicks = useCallback(() => setPicks({}), [])

  return {
    query,
    setQuery,
    status,
    setStatus,
    issueOnly,
    setIssueOnly,
    picks,
    setPick,
    clearPicks,
    pickCount: picked.length,
    valuesFor,
    sort,
    setSort, // setSort(null | { col, dir })
    matched, // 찾기·칸 필터가 맞은 줄 (개수 칩의 '전체')
    counts, // 상태 id → 개수
    issueCount,
    rows, // 상태·Issue 까지 거르고 정렬한 줄
    done: counts.get('checked') ?? 0, // Loop Check 끝난 것
    // 엑셀 내보내기 '조건' 시트 줄
    conditions: [
      ['찾기', query.trim()],
      ['상태', status ? statusOf(status).label : ''],
      ['Issue', issueOnly ? 'Issue 만' : ''],
      ...picked.map((id) => [EQUIP_COLUMNS[id].label, [...picks[id]].map((v) => v || '(빈 칸)').join(', ')]),
      ['정렬', sort && EQUIP_COLUMNS[sort.col] ? `${EQUIP_COLUMNS[sort.col].label} ${sort.dir > 0 ? '오름차순' : '내림차순'}` : ''],
    ],
  }
}
