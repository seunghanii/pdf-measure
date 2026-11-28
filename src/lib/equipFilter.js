// Equipment 표 거르기 (홈 Equipment 화면과 도면 안 Equipment 목록이 같이 씀)
// 찾기 → 상태별 개수 → 상태·Issue 로 거른 줄. 줄에는 미리 다듬은 찾기 글 _q 가 있어야 함 (equipSearchKey)
import { useMemo, useState } from 'react'
import { kindDesc, statusOf } from './instrument'
import { keyMatcher, searchKey } from './textIndex'

// 줄의 찾기 글 (Tag·Description·Type·Type 뜻·도면 이름 + 더 넣을 글)
export const equipSearchKey = (r, ...more) => searchKey([r.tag, r.desc, r.kind, kindDesc(r.tag), r.docName, ...more].join(' '))

// base: 찾기 전 줄 (다른 거르기는 부르는 쪽에서 먼저). init: { query, status, issueOnly } 처음 값
export function useEquipFilter(base, init = {}) {
  const [query, setQuery] = useState(init.query ?? '')
  const [status, setStatus] = useState(init.status ?? null) // null: 전체
  const [issueOnly, setIssueOnly] = useState(init.issueOnly ?? false)

  const matched = useMemo(() => {
    const hit = keyMatcher(query)
    return hit ? base.filter((r) => hit(r._q)) : base
  }, [base, query])
  const { counts, issueCount } = useMemo(() => {
    const c = new Map()
    let issues = 0
    for (const r of matched) {
      c.set(r.status, (c.get(r.status) ?? 0) + 1)
      if (r.issue) issues++
    }
    return { counts: c, issueCount: issues }
  }, [matched])
  const rows = useMemo(() => matched.filter((r) => (!status || r.status === status) && (!issueOnly || r.issue)), [matched, status, issueOnly])

  return {
    query,
    setQuery,
    status,
    setStatus,
    issueOnly,
    setIssueOnly,
    matched, // 찾기만 맞은 줄 (개수 칩의 '전체')
    counts, // 상태 id → 개수
    issueCount,
    rows, // 상태·Issue 까지 거른 줄
    done: counts.get('checked') ?? 0, // Loop Check 끝난 것
    // 엑셀 내보내기 '조건' 시트 줄
    conditions: [
      ['찾기', query.trim()],
      ['상태', status ? statusOf(status).label : ''],
      ['Issue', issueOnly ? 'Issue 만' : ''],
    ],
  }
}
