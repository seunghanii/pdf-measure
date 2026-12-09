// 홈 'Equipment' 화면: 모든 도면의 Equipment 를 한 표로. 상태·Issue·Type 으로 거르고, 줄을 누르면 그 도면 그 자리로.
// Tag. No·Description·Type 칸을 누르면 그 자리로 가면서 Equipment 카드도 바로 엶.
// 도면 목록 요약(summary.inst)만 읽음 (상태 바꾸기는 도면 안 카드에서). Inst list·Cable schedule 설정도 여기서.
import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { compareTags, doneDates, downloadInstXlsx, fmtDay, instDone, statusOf } from '../lib/instrument'
import { displayName } from '../lib/library'
import { equipSearchKey, useEquipFilter } from '../lib/equipFilter'
import EquipStatusChips from './EquipStatusChips'
import { useInstList } from '../lib/instList'
import { useCables } from '../lib/cableSchedule'
import { mergeByTag, systemOf } from '../lib/progress'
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
  const [kind, setKind] = useState(prev?.kind ?? '')
  const [shown, setShown] = useState(prev?.shown ?? PAGE)
  const scrollRef = useRef(null)
  const scrollTop = useRef(prev?.scrollTop ?? 0)
  const restoring = useRef(!!prev?.scrollTop) // 되살릴 스크롤이 남았는지
  const [instListOpen, setInstListOpen] = useState(false)
  const [cableOpen, setCableOpen] = useState(false)
  const listRows = useInstList().rows
  const instCount = listRows.length
  const cableCount = useCables().items.length

  const all = useMemo(() => {
    const rows = []
    for (const d of list ?? []) {
      const docName = displayName(library, d.id, d.name)
      for (const r of d.summary?.inst ?? []) {
        rows.push({ ...r, doc: d, docId: d.id, docName })
      }
    }
    return rows.sort(compareTags)
  }, [list, library])
  // 목록은 계기 하나에 한 줄: 같은 Tag. No 카드가 여러 도면에 있어도 한 번만 보이고 한 번만 셈 (도면 칸에 'N곳')
  const equip = useMemo(
    () =>
      mergeByTag(all).map((r) => {
        r._q = equipSearchKey(r, ...r.cards.slice(1).map((c) => c.docName))
        return r
      }),
    [all],
  )
  const kinds = useMemo(() => [...new Set(equip.map((r) => r.kind).filter(Boolean))].sort(), [equip])

  const base = useMemo(() => {
    const inGroup = (r) => !group || (group.type === 'sys' ? systemOf(r.tag) === group.key : r.cards.some((c) => c.docId === group.key))
    return group || kind ? equip.filter((r) => inGroup(r) && (!kind || r.kind === kind)) : equip
  }, [equip, kind, group])
  const filter = useEquipFilter(base, {
    query: prev?.query,
    status: prev ? prev.status : initialFilter && initialFilter !== 'issue' && initialFilter !== 'progress' ? initialFilter : null,
    issueOnly: prev ? prev.issueOnly : initialFilter === 'issue',
  })
  const { query, setQuery, status, setStatus, issueOnly, setIssueOnly, matched, rows, done } = filter
  useEffect(() => {
    kept = { filter: initialFilter ?? null, tab, group, query, status, issueOnly, kind, shown, scrollTop: scrollTop.current }
  }, [initialFilter, tab, group, query, status, issueOnly, kind, shown])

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

  const [choice, setChoice] = useState(null) // 연결된 카드 갈 곳 고르기 { rows, card, x, y }

  // 같은 Tag 카드가 여러 곳에 있으면 갈 곳을 고르게, 아니면 바로
  const go = (r, card, e) => {
    if (r.cards.length < 2) return onOpenRow(r.doc, r, card)
    setChoice({ rows: r.cards, synced: r.synced, card, x: e.clientX, y: e.clientY })
  }
  // Tag. No·Description·Type 칸: 줄 전체 동작(그 자리로) 대신 카드까지 엶
  const openCard = (r) => (e) => {
    e.stopPropagation()
    go(r, true, e)
  }

  const exportList = () =>
    downloadInstXlsx(
      rows.map((r) => (r.cards.length > 1 ? { ...r, docName: r.cards.map((c) => c.docName).join('; '), page: r.cards.map((c) => c.page ?? 1).join('; ') } : r)),
      group ? group.label.replace(/\.pdf$/i, '') : '전체', [
      [group?.type === 'doc' ? '도면' : '시스템', group?.label ?? ''],
      ...filter.conditions,
      ['Type', kind],
    ])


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
              className={`rounded-[10px] px-3 py-1 text-sm font-medium whitespace-nowrap transition-colors pointer-coarse:py-2 ${tab === t.id ? 'bg-raised text-ink-900 shadow-xs' : 'text-ink-500 hover:text-ink-800'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tab === 'list' && (
          <span className="text-sm text-ink-500 tabular-nums">
            {equip.length.toLocaleString()}개 · Loop Check {matched.length ? Math.round((done / matched.length) * 100) : 0}%
          </span>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button onClick={() => setInstListOpen(true)} className={toolBtn} title="CSV 계기 목록을 올려 Equipment Tag. No 로 Description·Type 자동 채우기">
            Inst list setting
            {instCount > 0 && <span className="rounded-md bg-brand-50 px-1.5 text-xs text-brand-700 tabular-nums">{instCount.toLocaleString()}</span>}
          </button>
          <button onClick={() => setCableOpen(true)} className={toolBtn} title="Cable schedule 엑셀을 여러 개 올려 두고 Equipment 카드에서 골라 보기">
            Cable schedule setting
            {cableCount > 0 && <span className="rounded-md bg-brand-50 px-1.5 text-xs text-brand-700 tabular-nums">{cableCount}</span>}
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
        <EquipStatusChips filter={filter} size="md">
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
        </EquipStatusChips>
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
                  <tr key={`${r.docId}-${r.id}`} onClick={(e) => go(r, false, e)} className="group/row cursor-pointer border-t border-ink-100 hover:bg-brand-50/50" title="그 도면을 열고 이 Equipment 로 가기">
                    <td className="px-4 py-2 font-mono text-[13px] whitespace-nowrap text-ink-900" onClick={openCard(r)} title={cardTip}>
                      <button type="button" className="rounded-md text-left group-hover/row:text-brand-700 group-hover/row:underline focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:outline-none" aria-label={`${r.tag || 'Tag 없음'} 카드 열기`}>
                        {r.tag || <span className="text-ink-400">(Tag 없음)</span>}
                      </button>
                      {r.cards.length > 1 && r.synced && (
                        <span className="ml-1.5 inline-flex translate-y-0.5 text-brand-600" title={`연결된 카드 ${r.cards.length}개 (어느 쪽에서 고쳐도 같아요). 누르면 갈 곳을 골라요`}>
                          <LinkIcon />
                        </span>
                      )}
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
                        {r.cards.length > 1 ? (
                          <span
                            className="shrink-0 rounded-md bg-brand-50 px-1.5 text-xs font-medium text-brand-700 tabular-nums"
                            title={`이 Tag 카드가 도면 ${r.cards.length}곳에 있어요 (계기는 하나로 셈)\n${r.cards.map((c) => `${c.docName} · ${c.page}쪽`).join('\n')}`}
                          >
                            {r.cards.length}곳 ›
                          </span>
                        ) : (
                          <span className="shrink-0 text-xs text-ink-400 tabular-nums">{r.page}쪽 ›</span>
                        )}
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

      {choice && (
        <GoChoice
          choice={choice}
          onPick={(r) => {
            setChoice(null)
            onOpenRow(r.doc, r, choice.card)
          }}
          onClose={() => setChoice(null)}
        />
      )}
      {instListOpen && (
        <Suspense fallback={null}>
          <InstListDialog store={store} cards={all} openIds={openIds} onCardsChanged={onRefresh} onClose={() => setInstListOpen(false)} />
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

const LinkIcon = () => (
  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" />
  </svg>
)

// 연결된 카드: 누른 자리 옆에 갈 곳 목록 (도면 · 쪽). 바깥 누르기·Esc 로 닫힘, ↑↓ Enter
function GoChoice({ choice, onPick, onClose }) {
  const ref = useRef(null)
  const [pos, setPos] = useState({ left: choice.x, top: choice.y + 8 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const left = Math.max(8, Math.min(choice.x - 16, window.innerWidth - r.width - 8))
    const top = choice.y + 8 + r.height > window.innerHeight - 8 ? Math.max(8, choice.y - r.height - 8) : choice.y + 8
    setPos({ left, top })
    el.querySelector('button')?.focus({ preventScroll: true })
  }, [choice])
  useEffect(() => {
    const down = (e) => !ref.current?.contains(e.target) && onClose()
    const key = (e) => e.key === 'Escape' && onClose()
    const t = setTimeout(() => window.addEventListener('pointerdown', down), 0)
    window.addEventListener('keydown', key)
    window.addEventListener('scroll', onClose, true)
    return () => {
      clearTimeout(t)
      window.removeEventListener('pointerdown', down)
      window.removeEventListener('keydown', key)
      window.removeEventListener('scroll', onClose, true)
    }
  }, [onClose])
  const move = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const btns = [...ref.current.querySelectorAll('button')]
    const i = btns.indexOf(document.activeElement)
    btns[(i + (e.key === 'ArrowDown' ? 1 : btns.length - 1)) % btns.length]?.focus()
  }
  return (
    <div ref={ref} role="menu" onKeyDown={move} style={pos} className="fixed z-50 w-72 max-w-[calc(100vw-1rem)] rounded-xl bg-surface p-1.5 shadow-xl ring-1 ring-ink-200">
      <div className="flex items-center gap-1.5 px-2 pt-1 pb-1.5 text-xs text-ink-500">
        <span className="text-brand-600">
          <LinkIcon />
        </span>
        {choice.card ? '어느 도면의 카드를 열까요?' : '어느 도면으로 갈까요?'}
        {!choice.synced && <span className="ml-auto text-[11px] text-ink-400">연결 안 된 카드</span>}
      </div>
      {choice.rows.map((r) => (
        <button
          key={`${r.docId}-${r.id}`}
          role="menuitem"
          onClick={() => onPick(r)}
          className="flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-ink-800 hover:bg-brand-50 focus-visible:bg-brand-50 focus-visible:outline-none"
        >
          <span className="min-w-0 flex-1 truncate">{r.docName}</span>
          <span className="shrink-0 text-xs text-ink-400 tabular-nums">{r.page}쪽</span>
        </button>
      ))}
    </div>
  )
}
