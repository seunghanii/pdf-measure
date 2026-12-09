// Equipment 상태별 개수 칩 (누르면 그 상태만) + Issue 칩. lib/equipFilter.js useEquipFilter 값을 그대로 받음
// size 'md': 홈 Equipment 화면, 'sm': 도면 안 Equipment 목록. children: 뒤에 붙일 칩 (Type 없음, Type 고르기 등)
import { INST_STATUSES } from '../lib/instrument'
import StatusMark from './StatusMark'

const STYLES = {
  md: {
    base: 'flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium whitespace-nowrap transition-colors pointer-coarse:py-2',
    off: 'bg-surface text-ink-600 ring-1 ring-ink-200 hover:bg-ink-50',
    all: 'bg-ink-800 text-surface',
    issueOff: 'text-danger-700 ring-1 ring-danger-200 hover:bg-danger-50',
  },
  sm: {
    base: 'flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
    off: 'text-ink-600 ring-1 ring-ink-200 hover:bg-ink-50',
    all: 'bg-ink-800 text-surface',
    issueOff: 'text-danger-700 ring-1 ring-danger-200 hover:bg-danger-50',
  },
}

export default function EquipStatusChips({ filter, size = 'md', children }) {
  const { matched, counts, status, setStatus, issueCount, issueOnly, setIssueOnly } = filter
  const s = STYLES[size]
  return (
    <>
      <button onClick={() => setStatus(null)} aria-pressed={status === null} className={`${s.base} ${status === null ? s.all : s.off}`}>
        전체 <span className="tabular-nums">{matched.length}</span>
      </button>
      {INST_STATUSES.map((st) => {
        const on = status === st.id
        return (
          <button
            key={st.id}
            onClick={() => setStatus((c) => (c === st.id ? null : st.id))}
            aria-pressed={on}
            className={`${s.base} ${on ? 'text-white' : s.off}`}
            style={on ? { background: st.color } : undefined}
          >
            <StatusMark status={st.id} onColor={on} className="h-2.5 w-2.5" />
            {st.label} <span className="tabular-nums">{counts.get(st.id) ?? 0}</span>
          </button>
        )
      })}
      {(issueCount > 0 || issueOnly) && (
        <button
          onClick={() => setIssueOnly((v) => !v)}
          aria-pressed={issueOnly}
          title="이슈 체크가 켜진 Equipment 만"
          className={`${s.base} ${issueOnly ? 'bg-danger-600 text-white' : s.issueOff}`}
        >
          Issue <span className="tabular-nums">{issueCount}</span>
        </button>
      )}
      {children}
    </>
  )
}
