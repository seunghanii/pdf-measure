// 홈 'Equipment' 화면: 모든 도면의 Equipment 를 한 표로. 상태·Issue·Type 으로 거르고, 줄을 누르면 그 도면 그 자리로.
// Tag. No·Description·Type 칸을 누르면 그 자리로 가면서 Equipment 카드도 바로 엶.
// 도면 목록 요약(summary.inst)만 읽음 (상태 바꾸기는 도면 안 카드에서). Inst list·Cable schedule 설정도 여기서.
import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { INST_STATUSES, compareTags, doneDates, downloadInstXlsx, fmtDay, instDone, kindDesc, statusOf } from '../lib/instrument'
import { displayName } from '../lib/library'
import { keyMatcher, searchKey } from '../lib/textIndex'
import { useInstList } from '../lib/instList'
import { useCables } from '../lib/cableSchedule'
import { systemOf } from '../lib/progress'
import HomeProgress from './HomeProgress'
import MissingTags from './MissingTags'

const InstListDialog = lazy(() => import('./InstListDialog'))
const CableScheduleDialog = lazy(() => import('./CableScheduleDialog'))
const BulkStatusDialog = lazy(() => import('./BulkStatusDialog'))

const cardTip = '누르면 Equipment 카드 열기'
const PAGE = 200 // 한 번에 그리는 줄 수 (스크롤이 무겁지 않게)

// 도면을 보고 홈으로 돌아오면 보던 그대로 (찾기·거르기·스크롤). 이 탭 동안만, 같은 거르기로 들어왔을 때만
let kept = null

const TABS = [
  { id: 'list', label: '목록' },
  { id: 'progress', label: '진척 현황' },
  { id: 'missing', label: '카드 없는 Tag' },
]

// initialFilter: 상태 id | 'issue' | 'progress'(진척 현황 탭으로)
export default function HomeEquipment({ list, library, store, initialFilter, onOpenRow, openIds, onRefresh }) {
  const [prev] = useState(() => (kept && kept.filter === (initialFilter ?? null) ? kept : null))
  const [tab, setTab] = useState(prev?.tab ?? (initialFilter === 'progress' ? 'progress' : 'list'))
  const [group, setGroup] = useState(prev?.group ?? null) // 진척 현황에서 고른 시스템·도면 { type: 'sys'|'doc', key, label }
  const [missingSys, setMissingSys] = useState(null)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [query, setQuery] = useState(prev?.query ?? '')
  const [status, setStatus] = useState(() => (prev ? prev.status : initialFilter && initialFilter !== 'issue' && initialFilter !== 'progress' ? initialFilter : null))
  const [issueOnly, setIssueOnly] = useState(prev ? prev.issueOnly : initialFilter === 'issue')
  const [kind, setKind] = useState(prev?.kind ?? '')
  const [shown, setShown] = useState(prev?.shown ?? PAGE)
  const scrollRef = useRef(null)
  const scrollTop = useRef(prev?.scrollTop ?? 0)
  const restoring = useRef(!!prev?.scrollTop) // 되살릴 스크롤이 남았는지
  useEffect(() => {
    kept = { filter: initialFilter ?? null, tab, group, query, status, issueOnly, kind, shown, scrollTop: scrollTop.current }
  }, [initialFilter, tab, group, query, status, issueOnly, kind, shown])
  const [instListOpen, setInstListOpen] = useState(false)
  const [cableOpen, setCableOpen] = useState(false)
  const listRows = useInstList().rows
  const instCount = listRows.length
  const cableCount = useCables().items.length

  const all = useMemo(() => {
    const rows = []
    for (const d of list ?? []) {
      const docName = displayName(library, d.id, d.name)
      for (const r of d.summary?.inst ?? []) rows.push({ ...r, doc: d, docId: d.id, docName, _q: searchKey([r.tag, r.desc, r.kind, kindDesc(r.tag), docName].join(' ')) })
    }
    return rows.sort(compareTags)
  }, [list, library])
  const kinds = useMemo(() => [...new Set(all.map((r) => r.kind).filter(Boolean))].sort(), [all])

  const matched = useMemo(() => {
    const hit = keyMatcher(query)
    const inGroup = (r) => !group || (group.type === 'sys' ? systemOf(r.tag) === group.key : r.docId === group.key)
    return all.filter((r) => inGroup(r) && (!kind || r.kind === kind) && (!hit || hit(r._q)))
  }, [all, query, kind, group])
  const counts = useMemo(() => {
    const c = new Map()
    for (const r of matched) c.set(r.status, (c.get(r.status) ?? 0) + 1)
    return c
  }, [matched])
  const issueCount = matched.filter((r) => r.issue).length
  const rows = matched.filter((r) => (!status || r.status === status) && (!issueOnly || r.issue))
  const done = counts.get('checked') ?? 0

  // 돌아왔을 때 스크롤 되살리기 (목록이 늦게 오면 줄이 생긴 뒤에 한 번)
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!restoring.current || !el || !rows.length || tab !== 'list') return
    el.scrollTop = scrollTop.current
    if (el.scrollHeight > el.clientHeight || el.scrollTop > 0) restoring.current = false
  }, [rows.length, tab])
  const onScroll = (e) => {
    if (restoring.current) return
    scrollTop.current = e.currentTarget.scrollTop
    if (kept) kept.scrollTop = scrollTop.current
  }

  // Tag. No·Description·Type 칸: 줄 전체 동작(그 자리로) 대신 카드까지 엶
  const openCard = (r) => (e) => {
    e.stopPropagation()
    onOpenRow(r.doc, r, true)
  }

  const exportList = () =>
    downloadInstXlsx(rows, group ? group.label.replace(/\.pdf$/i, '') : '전체', [
      [group?.type === 'doc' ? '도면' : '시스템', group?.label ?? ''],
      ['찾기', query.trim()],
      ['상태', status ? statusOf(status).label : ''],
      ['Issue', issueOnly ? 'Issue 만' : ''],
      ['Type', kind],
    ])

  const chip = (on) => `flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium whitespace-nowrap transition-colors pointer-coarse:py-2 ${on ? 'text-white' : 'bg-surface text-ink-600 ring-1 ring-ink-200 hover:bg-ink-50'}`

  return (
    <div className="mx-auto flex w-full max-w-[100rem] min-h-0 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-1 text-lg font-semibold tracking-tight text-ink-900">Equipment</h2>
        <div className="flex rounded-xl bg-ink-100 p-0.5" role="tablist" aria-label="Equipment 화면">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`rounded-[10px] px-3 py-1 text-sm font-medium whitespace-nowrap transition-colors pointer-coarse:py-2 ${tab === t.id ? 'bg-surface text-ink-900 shadow-xs' : 'text-ink-500 hover:text-ink-800'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tab === 'list' && (
          <span className="text-sm text-ink-500 tabular-nums">
            {all.length.toLocaleString()}개 · Loop Check {matched.length ? Math.round((done / matched.length) * 100) : 0}%
          </span>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button onClick={() => setInstListOpen(true)} className={toolBtn} title="CSV 계기 목록을 올려 Equipment Tag. No 로 Description·Type 자동 채우기">
            Inst list setting
            {instCount > 0 && <span className="rounded bg-brand-50 px-1.5 text-xs text-brand-700 tabular-nums">{instCount.toLocaleString()}</span>}
          </button>
          <button onClick={() => setCableOpen(true)} className={toolBtn} title="Cable schedule 엑셀을 여러 개 올려 두고 Equipment 카드에서 골라 보기">
            Cable schedule setting
            {cableCount > 0 && <span className="rounded bg-brand-50 px-1.5 text-xs text-brand-700 tabular-nums">{cableCount}</span>}
          </button>
          <button onClick={() => setBulkOpen(true)} disabled={!all.length} className={toolBtn + ' disabled:opacity-40'} title="Tag. No 와 상태·완료 날짜가 적힌 엑셀을 올려 카드 상태를 한 번에 바꾸기">
            상태 일괄 변경
          </button>
          {tab === 'list' && (
            <button onClick={exportList} disabled={!rows.length} className={toolBtn + ' disabled:opacity-40'} title="지금 거른 줄 그대로 엑셀(.xlsx)로 받기">
              엑셀로 내보내기
            </button>
          )}
        </div>
      </div>

      {tab === 'progress' && (
        <HomeProgress
          all={all}
          listRows={listRows}
          onPickGroup={(g) => {
            setGroup(g)
            setStatus(null)
            setIssueOnly(false)
            setKind('')
            setQuery('')
            setShown(PAGE)
            setTab('list')
          }}
          onShowMissing={(sys) => {
            setMissingSys(sys)
            setTab('missing')
          }}
        />
      )}
      {tab === 'missing' && <MissingTags key={missingSys ?? ''} all={all} listRows={listRows} initialSys={missingSys} onOpenInstList={() => setInstListOpen(true)} />}
      {tab === 'list' && (
        <>

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setShown(PAGE)
          }}
          placeholder="Tag. No, Description, 도면 이름"
          aria-label="Equipment 찾기"
          className="w-full min-w-0 rounded-lg border border-ink-300 bg-surface px-3 py-1.5 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200 sm:w-72"
        />
        {group && (
          <span className="flex max-w-full items-center gap-1 rounded-full bg-brand-50 py-0.5 pr-1 pl-3 text-sm font-medium text-brand-700 ring-1 ring-brand-200">
            <span className="text-xs text-brand-600">{group.type === 'sys' ? '시스템' : '도면'}</span>
            <span className={`min-w-0 truncate ${group.type === 'sys' ? 'font-mono' : ''}`}>{group.label}</span>
            <button onClick={() => setGroup(null)} aria-label="시스템·도면 거르기 풀기" className="rounded-full p-1 hover:bg-brand-100">
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </span>
        )}
        <button onClick={() => setStatus(null)} className={chip(status === null)} style={status === null ? { background: 'var(--color-ink-800)' } : undefined}>
          전체 <span className="tabular-nums">{matched.length}</span>
        </button>
        {INST_STATUSES.map((s) => (
          <button key={s.id} onClick={() => setStatus((c) => (c === s.id ? null : s.id))} aria-pressed={status === s.id} className={chip(status === s.id)} style={status === s.id ? { background: s.color } : undefined}>
            {status !== s.id && <span className="h-2 w-2 rounded-full" style={{ background: s.color }} aria-hidden="true" />}
            {s.label} <span className="tabular-nums">{counts.get(s.id) ?? 0}</span>
          </button>
        ))}
        {(issueCount > 0 || issueOnly) && (
          <button onClick={() => setIssueOnly((v) => !v)} aria-pressed={issueOnly} className={issueOnly ? chip(true) + ' bg-danger-600' : 'flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium text-danger-700 ring-1 ring-danger-200 hover:bg-danger-50 pointer-coarse:py-2'}>
            Issue <span className="tabular-nums">{issueCount}</span>
          </button>
        )}
        {kinds.length > 0 && (
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type" className="rounded-full border border-ink-200 bg-surface px-3 py-1 text-sm text-ink-700">
            <option value="">Type 전체</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        )}
      </div>

      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 overflow-auto rounded-xl bg-surface shadow-xs ring-1 ring-ink-200">
        {all.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-ink-500">
            아직 Equipment 가 없어요. 도면을 열고 위 <b>Equipment</b> 모드에서 박스를 그리거나 Tag 찾기로 만들어요.
          </p>
        ) : rows.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-ink-500">조건에 맞는 Equipment 가 없어요.</p>
        ) : (
          <table className="w-full min-w-[44rem] border-collapse text-sm">
            <thead className="sticky top-0 z-10 bg-ink-50 text-left text-xs text-ink-500">
              <tr>
                <th className="px-4 py-2 font-semibold">Tag. No</th>
                <th className="px-3 py-2 font-semibold">Description</th>
                <th className="px-3 py-2 font-semibold">Type</th>
                <th className="px-3 py-2 font-semibold">상태</th>
                <th className="px-3 py-2 font-semibold">완료</th>
                <th className="px-3 py-2 font-semibold">도면</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, shown).map((r) => {
                const st = statusOf(r.status)
                const dated = doneDates(r.done ?? instDone(r))
                const lastDone = dated[dated.length - 1]
                return (
                  <tr key={`${r.docId}-${r.id}`} onClick={() => onOpenRow(r.doc, r)} className="group/row cursor-pointer border-t border-ink-100 hover:bg-brand-50/50" title="그 도면을 열고 이 Equipment 로 가기">
                    <td className="px-4 py-2 font-mono text-[13px] whitespace-nowrap text-ink-900" onClick={openCard(r)} title={cardTip}>
                      <button type="button" className="rounded text-left group-hover/row:text-brand-700 group-hover/row:underline focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:outline-none" aria-label={`${r.tag || 'Tag 없음'} 카드 열기`}>
                        {r.tag || <span className="text-ink-400">(Tag 없음)</span>}
                      </button>
                      {r.hidden ? <span className="ml-1.5 text-xs text-ink-400">· 숨김</span> : null}
                    </td>
                    <td className="max-w-[18rem] truncate px-3 py-2 text-ink-700 group-hover/row:text-ink-900" onClick={openCard(r)} title={r.desc ? `${r.desc}\n${cardTip}` : cardTip}>
                      {r.desc}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-ink-700 group-hover/row:text-ink-900" onClick={openCard(r)} title={cardTip}>
                      {r.kind}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium" style={{ background: `${st.color}1f`, color: st.color }}>
                        <span className="h-1.5 w-1.5 rounded-full" style={{ background: st.color }} aria-hidden="true" />
                        {st.label}
                      </span>
                      {r.issue ? <span className="ml-1.5 text-xs font-medium text-danger-600">● Issue</span> : null}
                    </td>
                    <td className="px-3 py-2 text-xs whitespace-nowrap text-ink-500 tabular-nums">{lastDone?.date ? fmtDay(lastDone.date) : ''}</td>
                    <td className="max-w-[16rem] px-3 py-2 whitespace-nowrap">
                      <span className="flex min-w-0 items-center gap-1 text-brand-700">
                        <span className="min-w-0 truncate">{r.docName}</span>
                        <span className="shrink-0 text-xs text-ink-400 tabular-nums">{r.page}쪽 ›</span>
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
        {rows.length > shown && (
          <button onClick={() => setShown((n) => n + PAGE)} className="w-full border-t border-ink-100 py-2.5 text-sm font-medium text-brand-700 hover:bg-brand-50">
            {(rows.length - shown).toLocaleString()}개 더 보기
          </button>
        )}
      </div>
      <p className="px-1 text-xs text-ink-400">Tag. No·Description·Type 을 누르면 Equipment 카드가 바로 열려요. 나머지 칸은 그 자리로만 가요. 상태·Type 은 카드에서 바꾸거나 '상태 일괄 변경'으로 한 번에 바꿔요.</p>
        </>
      )}

      {instListOpen && (
        <Suspense fallback={null}>
          <InstListDialog store={store} onClose={() => setInstListOpen(false)} />
        </Suspense>
      )}
      {bulkOpen && (
        <Suspense fallback={null}>
          <BulkStatusDialog store={store} cards={all} openIds={openIds} onClose={() => setBulkOpen(false)} onDone={onRefresh} />
        </Suspense>
      )}
      {cableOpen && (
        <Suspense fallback={null}>
          <CableScheduleDialog store={store} onClose={() => setCableOpen(false)} />
        </Suspense>
      )}
    </div>
  )
}

const toolBtn =
  'flex items-center gap-1.5 rounded-lg border border-ink-200 bg-surface px-3 py-1.5 text-sm font-medium whitespace-nowrap text-ink-700 shadow-xs transition-colors hover:border-ink-300 hover:bg-ink-50 pointer-coarse:py-2.5'
