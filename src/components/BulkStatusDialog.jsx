// 홈 Equipment '상태 일괄 변경': 엑셀/CSV(Tag. No + 상태 또는 작업별 완료 날짜)를 올려 여러 도면의 카드 상태를 한 번에.
// 바꾸기 전에 바뀔 내용을 표로 보여 주고, 바꾼 뒤에는 되돌리기 단추. 규칙은 lib/bulkStatus.js
import { useEffect, useMemo, useRef, useState } from 'react'
import { INST_STATUSES, DEFAULT_STATUS, doneDates, fmtDay, statusOf, tagKey } from '../lib/instrument'
import { applyDone, nextDone, planChanges, readStatusSheets } from '../lib/bulkStatus'
import { readTables } from '../lib/instList'
import { uniqueEquip } from '../lib/progress'

const SHOW = 300
const STEPS = INST_STATUSES.filter((s) => s.id !== DEFAULT_STATUS)

function StatusCell({ done, status }) {
  const st = statusOf(status)
  const dated = doneDates(done)
  return (
    <div className="min-w-0">
      <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap" style={{ background: `${st.color}1f`, color: st.color }}>
        <span className="h-1.5 w-1.5 rounded-full" style={{ background: st.color }} aria-hidden="true" />
        {st.label}
      </span>
      <div className="mt-0.5 text-[11px] text-ink-400 tabular-nums">
        {STEPS.filter((s) => s.id in done)
          .map((s) => `${s.label}${done[s.id] ? ` ${fmtDay(done[s.id])}` : ''}`)
          .join(' · ') || (dated.length ? '' : '작업 없음')}
      </div>
    </div>
  )
}

export default function BulkStatusDialog({ store, cards, openIds = [], onClose, onDone }) {
  const inputRef = useRef(null)
  const [plan, setPlan] = useState(null) // { name, changes, unknown, same, bad, dup, sheets, blocked }
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [result, setResult] = useState(null) // { done, failed, before, undone }
  const [dragOver, setDragOver] = useState(false)
  const [showUnknown, setShowUnknown] = useState(false)
  const local = store.kind !== 'cloud'

  // Esc: 미리보기면 미리보기만 닫고, 아니면 창 닫기 (일하는 중에는 막음)
  const escRef = useRef(null)
  escRef.current = () => {
    if (busy) return
    if (plan) setPlan(null)
    else onClose()
  }
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && escRef.current?.()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const pick = async (file) => {
    if (!file) return
    setError('')
    setResult(null)
    setBusy('읽는 중…')
    try {
      const read = readStatusSheets(await readTables(file))
      if (!read.entries.size) {
        setError('파일에서 Tag. No 와 상태(또는 Hook-up · Cable Pulling · Termination · Loop Check 칸)를 찾지 못했어요. 제목 줄을 확인해 주세요.')
        return
      }
      const p = planChanges(cards, read.entries)
      // 이 브라우저 저장(로그인 안 함)에서는 열린 탭이 나중에 덮어쓸 수 있어 뺌
      const blocked = local ? p.changes.filter((c) => openIds.includes(c.row.docId)) : []
      setPlan({ name: file.name, ...p, changes: p.changes.filter((c) => !blocked.includes(c)), blocked, bad: read.bad, dup: read.dup, sheets: read.sheets, read: read.entries.size, entries: read.entries })
    } catch (e) {
      console.warn('상태 파일 읽기 실패', e)
      setError(/[가-힣]/.test(e?.message ?? '') && e.message.length < 160 ? e.message : '파일을 읽지 못했어요. 엑셀(.xlsx)이나 CSV 파일인지 봐 주세요.')
    } finally {
      setBusy('')
    }
  }

  const docCount = useMemo(() => new Set(plan?.changes.map((c) => c.row.docId)).size, [plan])

  const run = async (target, undo = false) => {
    setBusy(undo ? '되돌리는 중…' : '바꾸는 중…')
    setError('')
    try {
      const res = await applyDone(store, target, (i, n) => setBusy(`${undo ? '되돌리는 중' : '바꾸는 중'} ${i}/${n} 도면`))
      onDone?.()
      return res
    } finally {
      setBusy('')
    }
  }

  const apply = async () => {
    if (!plan?.changes.length) return
    const target = new Map()
    for (const c of plan.changes) {
      if (!target.has(c.row.docId)) target.set(c.row.docId, new Map())
      // 서버의 지금 값에 다시 적용 (그사이 바뀌었어도 파일 규칙대로)
      const e = plan.entries.get(tagKey(c.row.tag))
      target.get(c.row.docId).set(c.row.id, (cur) => nextDone(cur, e))
    }
    const res = await run(target)
    setResult({ ...res, undone: false })
    setPlan(null)
  }

  const undo = async () => {
    if (!result) return
    const target = new Map()
    for (const [docId, prev] of result.before) {
      if (!prev.size) continue
      const m = new Map()
      for (const [id, done] of prev) m.set(id, () => done)
      target.set(docId, m)
    }
    const res = await run(target, true)
    setResult({ ...res, before: new Map(), undone: true })
  }

  // 지금 상태를 양식으로 받기: 작업 칸에 날짜(날짜 없이 고른 것은 ✓). 고쳐서 다시 올리면 됨
  const template = async () => {
    const { downloadXlsx, today } = await import('../lib/xlsxWrite')
    const items = uniqueEquip(cards).filter((u) => u.tag)
    const rows = items.map((u) => {
      // 같은 태그 카드가 여럿이면 가장 앞선 카드 것
      const r = u.rows.find((x) => x.status === u.status) ?? u.rows[0]
      const done = r.done ?? {}
      return [u.tag, u.desc ?? '', statusOf(u.status).label, ...STEPS.map((s) => (s.id in done ? (done[s.id] ? { date: done[s.id] } : '✓') : ''))]
    })
    downloadXlsx([{ name: 'Status', head: ['Tag. No', 'Description', '지금 상태 (참고)', ...STEPS.map((s) => s.label)], rows, widths: [20, 36, 16, 13, 14, 13, 13] }], `Equipment_상태_양식_${today()}.xlsx`)
  }

  const dragProps = {
    onDragEnter: (e) => {
      e.preventDefault()
      e.stopPropagation()
      setDragOver(true)
    },
    onDragOver: (e) => {
      e.preventDefault()
      e.stopPropagation()
    },
    onDragLeave: (e) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false)
    },
    onDrop: (e) => {
      e.preventDefault()
      e.stopPropagation()
      setDragOver(false)
      pick(e.dataTransfer.files?.[0])
    },
  }

  const btn = 'rounded-lg px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-50 pointer-coarse:py-2.5'
  const closeOk = !busy
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={() => closeOk && onClose()}
      {...dragProps}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bulk-status-title"
        onMouseDown={(e) => e.stopPropagation()}
        className={`flex max-h-full w-full max-w-3xl flex-col rounded-2xl bg-surface p-5 shadow-xl ${dragOver ? 'ring-4 ring-brand-300' : ''}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="bulk-status-title" className="text-lg font-semibold text-ink-900">
              상태 일괄 변경
            </h3>
            <p className="mt-1 text-sm text-pretty text-ink-500">엑셀에 적힌 Tag. No 의 상태와 완료 날짜를 모든 도면의 Equipment 카드에 한 번에 넣어요. 바꾸기 전에 바뀔 내용을 먼저 보여 드려요.</p>
          </div>
          <button onClick={onClose} disabled={!closeOk} aria-label="닫기" className="-mt-1 -mr-1 rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700 disabled:opacity-40">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        {!plan && (
          <div className="mt-4 rounded-xl bg-ink-50 px-4 py-3 text-sm text-ink-600 ring-1 ring-ink-200">
            <div className="font-semibold text-ink-800">파일 양식 (둘 중 하나, 섞어도 돼요)</div>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-pretty">
              <li>
                <b>작업 칸</b>: <b>Tag. No</b> · <b>Hook-up</b> · <b>Cable Pulling</b> · <b>Termination</b> · <b>Loop Check</b>. 칸에 날짜를 적으면 그 작업 완료 + 날짜, O·✓ 는 완료(날짜 없음), X 는 그 작업 빼기, 빈 칸은 그대로예요.
              </li>
              <li>
                <b>상태 칸</b>: <b>Tag. No</b> · <b>Status</b>(Not Installed, Hook-up, Cable Pulling, Termination, Loop Check) · <b>Date</b>(있으면). 그 단계까지 둔 작업은 그대로, 뒤 단계는 빠져요.
              </li>
            </ul>
            <div className="mt-1.5 text-ink-500">제목 줄은 어디에 있어도 찾고, 엑셀은 보이는 시트를 모두 읽어요. 같은 Tag. No 카드가 여러 도면에 있으면 모두 바뀌어요.</div>
          </div>
        )}

        {plan ? (
          <div className="mt-4 flex min-h-0 flex-col">
            <div className="text-sm text-ink-700">
              <b className="text-ink-900">{plan.name}</b> 에서 Tag <b className="tabular-nums">{plan.read.toLocaleString()}</b>개를 읽었어요.
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-500 tabular-nums">
              <span className="font-semibold text-brand-700">
                바뀔 카드 {plan.changes.length.toLocaleString()}개 (도면 {docCount}개)
              </span>
              <span>이미 같음 {(plan.same - new Set(plan.changes.map((c) => c.row.tag)).size).toLocaleString()}</span>
              {plan.unknown.length > 0 && (
                <button onClick={() => setShowUnknown((v) => !v)} className="text-warn-700 underline decoration-dotted underline-offset-2">
                  카드가 없는 Tag {plan.unknown.length.toLocaleString()}개 {showUnknown ? '접기' : '보기'}
                </button>
              )}
              {plan.bad.length > 0 && (
                <span className="text-warn-700" title={plan.bad.slice(0, 20).map((b) => `${b.tag}: ${b.value}`).join('\n')}>
                  못 읽은 칸 {plan.bad.length}개 (건너뜀)
                </span>
              )}
              {plan.dup > 0 && <span className="text-warn-700">같은 Tag 여러 줄 {plan.dup} (아래 줄로)</span>}
              {plan.sheets.length > 1 && plan.sheets.map((s, i) => <span key={i}>{s.name}: {s.count < 0 ? '제목 없음' : `${s.count}줄`}</span>)}
            </div>
            {showUnknown && <div className="mt-2 max-h-24 overflow-auto rounded-lg bg-warn-50 px-3 py-2 font-mono text-xs break-words text-warn-800">{plan.unknown.join(', ')}</div>}
            {plan.blocked.length > 0 && (
              <div className="mt-2 rounded-lg bg-warn-50 px-3 py-2 text-sm text-warn-800">열려 있는 탭의 카드 {plan.blocked.length}개는 빼 두었어요. 그 탭을 닫고 다시 올리면 바뀌어요.</div>
            )}

            <div className="mt-3 min-h-0 overflow-auto rounded-lg ring-1 ring-ink-200">
              {plan.changes.length === 0 ? (
                <p className="px-3 py-8 text-center text-sm text-ink-500">바뀔 카드가 없어요. 파일의 상태가 지금과 같거나 맞는 Tag. No 카드가 없어요.</p>
              ) : (
                <table className="w-full min-w-[40rem] text-left text-sm">
                  <thead className="sticky top-0 bg-ink-50 text-xs text-ink-500">
                    <tr>
                      <th className="px-3 py-1.5 font-semibold">Tag. No</th>
                      <th className="px-3 py-1.5 font-semibold">도면</th>
                      <th className="px-3 py-1.5 font-semibold">지금</th>
                      <th className="px-1 py-1.5" aria-hidden="true" />
                      <th className="px-3 py-1.5 font-semibold">바뀐 뒤</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-100">
                    {plan.changes.slice(0, SHOW).map((c) => (
                      <tr key={`${c.row.docId}-${c.row.id}`} className="align-top">
                        <td className="px-3 py-1.5">
                          <div className="font-mono text-[13px] whitespace-nowrap text-ink-900">{c.row.tag}</div>
                          {c.row.desc && <div className="max-w-[14rem] truncate text-xs text-ink-500">{c.row.desc}</div>}
                        </td>
                        <td className="max-w-[12rem] truncate px-3 py-1.5 text-xs text-ink-600">
                          {c.row.docName} <span className="text-ink-400">{c.row.page}쪽</span>
                        </td>
                        <td className="px-3 py-1.5">
                          <StatusCell done={c.from} status={c.fromStatus} />
                        </td>
                        <td className="px-1 py-1.5 text-ink-400" aria-hidden="true">
                          →
                        </td>
                        <td className="px-3 py-1.5">
                          <StatusCell done={c.to} status={c.toStatus} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            {plan.changes.length > SHOW && <div className="mt-1 text-xs text-ink-400">처음 {SHOW}줄만 보여요. 바꾸기는 {plan.changes.length.toLocaleString()}개 모두 해요.</div>}
            {error && <div className="mt-3 rounded-lg bg-warn-50 px-3 py-2 text-sm text-warn-800">{error}</div>}
            <div className="mt-4 flex items-center justify-end gap-2">
              {busy && <span className="mr-auto text-sm text-ink-500 tabular-nums">{busy}</span>}
              <button onClick={() => setPlan(null)} disabled={!!busy} className={`${btn} text-ink-600 hover:bg-ink-100`}>
                취소
              </button>
              <button onClick={apply} disabled={!!busy || !plan.changes.length} className={`${btn} bg-brand-600 text-white hover:bg-brand-press`}>
                {plan.changes.length.toLocaleString()}개 바꾸기
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button onClick={() => inputRef.current?.click()} disabled={!!busy} className={`${btn} bg-brand-600 text-white hover:bg-brand-press`}>
                {busy || '엑셀 올리기'}
              </button>
              <button onClick={template} disabled={!cards.length || !!busy} className={`${btn} text-brand-700 ring-1 ring-ink-200 hover:bg-brand-50`} title="지금 Equipment 상태를 작업 칸 양식으로 받아, 고친 뒤 다시 올려요">
                지금 상태를 양식으로 받기
              </button>
              <span className="text-xs text-ink-400">파일을 이 창에 끌어다 놓아도 돼요.</span>
              <input
                ref={inputRef}
                type="file"
                accept=".csv,text/csv,.txt,.xlsx,.xlsm"
                className="hidden"
                onChange={(e) => {
                  pick(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </div>
            {error && <div className="mt-3 rounded-lg bg-warn-50 px-3 py-2 text-sm text-warn-800">{error}</div>}
            {result && (
              <div className={`mt-3 flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm ${result.failed.length ? 'bg-warn-50 text-warn-800' : 'bg-ok-50 text-ok-800'}`}>
                <span>
                  {result.undone ? `되돌렸어요 (카드 ${result.done.toLocaleString()}개).` : `카드 ${result.done.toLocaleString()}개를 바꿨어요.`}
                  {result.failed.length > 0 && ` 도면 ${result.failed.length}개는 저장하지 못했어요. 인터넷 연결을 확인하고 다시 올려 주세요.`}
                </span>
                {!result.undone && result.done > 0 && (
                  <button onClick={undo} disabled={!!busy} className="ml-auto rounded-md px-2 py-1 text-sm font-semibold text-brand-700 ring-1 ring-ink-200 hover:bg-brand-50 disabled:opacity-50">
                    {busy || '되돌리기'}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
