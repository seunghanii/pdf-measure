import { withoutTrashed } from '../lib/trash'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { INST_STATUSES, compareTags, doneDates, fmtDay, instDone, downloadInstXlsx, findTags, guessKind, instRows, kindDesc, statusOf, tagKey } from '../lib/instrument'
import { keyMatcher, searchKey, textHas } from '../lib/textIndex'
import { useIndexerStatus } from '../lib/indexer'

// 계기 목록 창 (도면 왼쪽에 떠 있음, 열어 둔 채로 도면을 볼 수 있게. 좁은 화면은 화면 가득)
// - 목록: 계기 카드를 표로. 태그·상태로 걸러 보고, 누르면 도면의 그 자리로. CSV(엑셀) 내보내기
// - 태그 찾기: 도면 글자(PDF 글자 + OCR)에서 FT-1001 같은 태그를 찾아 카드를 한꺼번에 만듦
export default function InstrumentPanel({
  tab,
  onTab,
  onClose,
  measurements,
  store,
  docId,
  docName,
  textIndex,
  onGoHere, // (row) 이 도면 카드로 이동
  onGoOther, // (row) 다른 도면 카드로 이동
  onSetStatus, // (id, status)
  onSetKind, // (id, kind) Type 바로 고르기
  onAddKind, // (약어) Type 목록에 더하기 (모든 도면 공통)
  onPreview, // (hit) 찾은 태그 자리 보기
  onCreateCards, // (hits)
  kinds, // 계기 종류 목록
}) {
  return (
    <div
      className="fixed inset-x-2 top-16 bottom-2 z-40 flex flex-col md:absolute md:inset-x-auto md:top-14 md:bottom-3 md:left-3 md:z-20 md:w-[560px] md:max-w-[calc(100%-1.5rem)] overflow-hidden rounded-xl border border-ink-200 bg-surface shadow-2xl"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
      }}
    >
      <div className="flex items-center gap-1 border-b border-ink-100 px-2 py-1.5">
        {[
          ['list', 'Equipment 목록'],
          ['find', 'Tag 찾기'],
        ].map(([id, label]) => (
          <button
            key={id}
            onClick={() => onTab(id)}
            aria-pressed={tab === id}
            className={`rounded-md px-3 py-1 text-sm font-semibold ${tab === id ? 'bg-ink-800 text-surface' : 'text-ink-600 hover:bg-ink-100'}`}
          >
            {label}
          </button>
        ))}
        <button onClick={onClose} className="ml-auto rounded p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700" title="닫기 (Esc)" aria-label="닫기">
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      {tab === 'list' ? (
        <InstList measurements={measurements} store={store} docId={docId} docName={docName} onGoHere={onGoHere} onGoOther={onGoOther} onSetStatus={onSetStatus} onSetKind={onSetKind} onAddKind={onAddKind} kinds={kinds} onFind={() => onTab('find')} />
      ) : (
        <TagFinder docId={docId} kinds={kinds} measurements={measurements} textIndex={textIndex} onPreview={onPreview} onCreate={onCreateCards} onDone={() => onTab('list')} />
      )}
    </div>
  )
}

// 상태 아래 작은 줄: 날짜를 넣은 작업 (예: Hook-up 2026.11.01)
function DoneDates({ row }) {
  const dated = doneDates(row.done ?? instDone(row))
  if (!dated.length) return null
  return (
    <div className="mt-0.5 flex flex-col text-[10px] leading-tight text-ink-400" title={dated.map((d) => `${d.label} ${fmtDay(d.date)}`).join('\n')}>
      {dated.map((d) => (
        <span key={d.id} className="whitespace-nowrap">
          {d.label} <span className="tabular-nums">{fmtDay(d.date)}</span>
        </span>
      ))}
    </div>
  )
}

// 목록 줄의 Type 고르기: 목록의 약어 + '직접 입력…' (새 약어는 모든 도면 Type 목록에 더함)
const NEW_KIND = '\u0000new'
function KindSelect({ value, kinds, onChange, onAddKind }) {
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const options = value && !kinds.includes(value) ? [...kinds, value] : kinds
  if (adding) {
    const finish = (ok) => {
      const k = text.trim().toUpperCase()
      if (ok && k) {
        if (!kinds.includes(k)) onAddKind?.(k)
        onChange(k)
      }
      setText('')
      setAdding(false)
    }
    return (
      <input
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value.toUpperCase())}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            finish(true)
          } else if (e.key === 'Escape') {
            e.stopPropagation()
            finish(false)
          }
        }}
        placeholder="예: FIC"
        className="w-20 rounded border border-brand-400 px-1.5 py-0.5 text-xs font-semibold outline-none"
        aria-label="새 Type"
      />
    )
  }
  return (
    <ClickSelect
      value={value || ''}
      label={value || '— 고르기'}
      onChange={(v) => (v === NEW_KIND ? setAdding(true) : onChange(v))}
      className={`max-w-full rounded py-0.5 pr-6 pl-1.5 text-xs font-semibold ${value ? 'bg-transparent text-ink-700 ring-1 ring-ink-200 hover:bg-ink-50' : 'bg-warn-50 text-warn-700 ring-1 ring-warn-200'}`}
      aria-label="Type 바꾸기"
      title="Type 고르기"
    >
      <option value="" className="bg-surface text-ink-500">
        {value ? '— (비우기)' : '— 고르기'}
      </option>
      {options.map((k) => (
        <option key={k} value={k} className="bg-surface text-ink-800">
          {k}
        </option>
      ))}
      <option value={NEW_KIND} className="bg-surface text-brand-700">
        + 직접 입력…
      </option>
    </ClickSelect>
  )
}

// 줄 상태 고르기 (상태 색 바탕)
function StatusSelect({ value, onChange }) {
  const st = statusOf(value)
  return (
    <ClickSelect
      value={value}
      label={st.label}
      onChange={onChange}
      className="rounded border-0 py-0.5 pr-6 pl-1.5 text-xs font-semibold text-white"
      style={{ background: st.color }}
      aria-label="상태 바꾸기"
    >
      {INST_STATUSES.map((s) => (
        <option key={s.id} value={s.id} className="bg-surface text-ink-800">
          {s.label}
        </option>
      ))}
    </ClickSelect>
  )
}

// 평소에는 드롭다운처럼 보이는 단추만 그리고, 누를 때만 진짜 <select> 를 만들어 바로 펼침.
// 줄마다 <select> 를 두면 줄이 수백 개일 때 목록을 열고 거를 때 느려서 (574줄: 0.64초 → 0.1초, CPU 4배 느리게)
function ClickSelect({ value, label, onChange, className, style, children, ...rest }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!open || !el) return
    el.focus()
    try {
      el.showPicker?.() // 크롬·엣지·사파리: 바로 펼침 (안 되면 한 번 더 누르면 펼쳐짐)
    } catch {
      /* 펼치기를 막는 브라우저는 포커스만 */
    }
  }, [open])
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={`relative text-left ${className}`} style={style} {...rest}>
        {label}
        <svg viewBox="0 0 12 12" className="pointer-events-none absolute top-1/2 right-1.5 h-2.5 w-2.5 -translate-y-1/2 opacity-70" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M3 4.5l3 3 3-3" />
        </svg>
      </button>
    )
  return (
    <select
      ref={ref}
      value={value}
      onChange={(e) => {
        setOpen(false)
        onChange(e.target.value)
      }}
      onBlur={() => setOpen(false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          setOpen(false)
        }
      }}
      className={className}
      style={style}
      {...rest}
    >
      {children}
    </select>
  )
}

const PAGE = 200 // 한 번에 그리는 줄 수

// ---------- 계기 목록 ----------
function InstList({ measurements, store, docId, docName, onGoHere, onGoOther, onSetStatus, onSetKind, onAddKind, kinds = [], onFind }) {
  const [scope, setScope] = useState('doc') // 'doc' 이 도면 | 'all' 모든 도면
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState(null) // null: 전체
  const [issueOnly, setIssueOnly] = useState(false) // 이슈 체크가 켜진 것만
  const [noType, setNoType] = useState(false) // Type 이 빈 것만
  const [others, setOthers] = useState(null) // 다른 도면들의 계기 줄 (모든 도면을 처음 고를 때 받음)

  useEffect(() => {
    if (scope !== 'all' || others) return
    let alive = true
    store
      .listRecent()
      .then((list) => {
        if (!alive) return
        const rows = []
        for (const d of withoutTrashed(list)) {
          if (d.id === docId) continue
          for (const r of d.summary?.inst ?? []) rows.push({ ...r, docId: d.id, docName: d.name })
        }
        setOthers(rows)
      })
      .catch(() => alive && setOthers([]))
    return () => {
      alive = false
    }
  }, [scope, others, store, docId])

  const here = useMemo(() => instRows(measurements).map((r) => ({ ...r, docId, docName })), [measurements, docId, docName])
  const all = useMemo(() => (scope === 'all' ? [...here, ...(others ?? [])] : here).sort(compareTags), [scope, here, others])
  // 찾기용 글은 줄마다 한 번만 다듬어 둠 (글자 칠 때마다 다시 하지 않게)
  const keys = useMemo(() => {
    const m = new Map()
    for (const r of all) m.set(r, searchKey([r.tag, r.desc, r.kind, kindDesc(r.tag), r.docName, ...r.docs.map((d) => `${d.role} ${d.name}`)].join(' ')))
    return m
  }, [all])

  const matched = useMemo(() => {
    const hit = keyMatcher(query)
    return hit ? all.filter((r) => hit(keys.get(r))) : all
  }, [all, keys, query])
  const counts = useMemo(() => {
    const c = new Map()
    for (const r of matched) c.set(r.status, (c.get(r.status) ?? 0) + 1)
    return c
  }, [matched])
  const issueCount = matched.filter((r) => r.issue).length
  const noTypeCount = matched.filter((r) => !r.kind).length
  // 'Type 없음' 으로 거른 채 Type 을 고르면 그 줄이 바로 사라지지 않게: 거르기를 켠 때 빈 줄을 기억
  const [noTypeIds, setNoTypeIds] = useState(null)
  const toggleNoType = () => {
    setNoTypeIds(noType ? null : new Set(matched.filter((r) => !r.kind).map((r) => `${r.docId}-${r.id}`)))
    setNoType(!noType)
  }
  const rows = matched.filter(
    (r) => (!status || r.status === status) && (!issueOnly || r.issue) && (!noType || !r.kind || noTypeIds?.has(`${r.docId}-${r.id}`)),
  )
  const done = counts.get('checked') ?? 0
  // 줄이 많으면 PAGE 줄씩 그림 (거르기를 바꾸면 처음부터)
  const sig = [scope, query, status, issueOnly, noType].join('|')
  const [page, setPage] = useState({ sig, n: PAGE })
  const shown = page.sig === sig ? page.n : PAGE

  // 같은 태그가 여러 번 (도면을 옮겨 그렸거나 잘못 적은 것) → 표시
  const dup = useMemo(() => {
    const n = new Map()
    for (const r of all) if (r.tag) n.set(tagKey(r.tag), (n.get(tagKey(r.tag)) ?? 0) + 1)
    return n
  }, [all])

  return (
    <>
      <div className="flex flex-col gap-2 border-b border-ink-100 px-3 py-2">
        <div className="flex items-center gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tag. No·Type 검색 (예: FT, 1001)"
            className="min-w-0 flex-1 rounded-md border border-ink-300 px-2.5 py-1 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
            autoFocus
          />
          <div className="flex shrink-0 rounded ring-1 ring-ink-300" role="group" aria-label="범위">
            {[
              ['doc', '이 도면'],
              ['all', '모든 도면'],
            ].map(([v, l]) => (
              <button
                key={v}
                aria-pressed={scope === v}
                onClick={() => setScope(v)}
                className={`px-2 py-1 text-xs font-medium first:rounded-l last:rounded-r ${scope === v ? 'bg-ink-800 text-surface' : 'text-ink-700 hover:bg-ink-100'}`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        {/* 상태별 개수 (누르면 그 상태만) + 진행률 */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            onClick={() => setStatus(null)}
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${status === null ? 'bg-ink-800 text-surface' : 'text-ink-600 ring-1 ring-ink-200 hover:bg-ink-50'}`}
          >
            전체 {matched.length}
          </button>
          {INST_STATUSES.map((s) => (
            <button
              key={s.id}
              onClick={() => setStatus((cur) => (cur === s.id ? null : s.id))}
              aria-pressed={status === s.id}
              className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${status === s.id ? 'text-white' : 'text-ink-600 ring-1 ring-ink-200 hover:bg-ink-50'}`}
              style={status === s.id ? { background: s.color } : undefined}
            >
              {status !== s.id && <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />}
              {s.label} <span className="tabular-nums">{counts.get(s.id) ?? 0}</span>
            </button>
          ))}
          {(issueCount > 0 || issueOnly) && (
            <button
              onClick={() => setIssueOnly((v) => !v)}
              aria-pressed={issueOnly}
              title="이슈 체크가 켜진 Equipment 만"
              className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${issueOnly ? 'bg-danger-600 text-white' : 'text-danger-700 ring-1 ring-danger-200 hover:bg-danger-50'}`}
            >
              Issue <span className="tabular-nums">{issueCount}</span>
            </button>
          )}
          {(noTypeCount > 0 || noType) && (
            <button
              onClick={toggleNoType}
              aria-pressed={noType}
              title="Type 이 비어 있는 Equipment 만 (고른 줄은 거르기를 끌 때까지 남아 있어요)"
              className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${noType ? 'bg-ink-800 text-surface' : 'text-ink-600 ring-1 ring-ink-300 hover:bg-ink-50'}`}
            >
              Type 없음 <span className="tabular-nums">{noTypeCount}</span>
            </button>
          )}
        </div>
        {matched.length > 0 && (
          <div className="flex items-center gap-2 text-xs text-ink-500">
            <div className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-ink-100">
              {INST_STATUSES.map((s) => (
                <div key={s.id} style={{ width: `${((counts.get(s.id) ?? 0) / matched.length) * 100}%`, background: s.color }} />
              ))}
            </div>
            <span className="shrink-0 tabular-nums">
              Loop Check {done}/{matched.length} ({Math.round((done / matched.length) * 100)}%)
            </span>
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {scope === 'all' && others === null && <p className="px-3 py-6 text-center text-sm text-ink-400">다른 도면의 Equipment 불러오는 중…</p>}
        {rows.length === 0 && (scope === 'doc' || others !== null) && (
          <div className="px-4 py-8 text-center text-sm text-ink-500">
            {all.length === 0 ? (
              <>
                아직 Equipment가 없어요.
                <br />
                툴바의 <b>Equipment</b>(E)로 도면에 박스를 그리거나,
                <button onClick={onFind} className="mx-1 font-semibold text-brand-700 hover:underline">
                  Tag 찾기
                </button>
                로 도면 글자에서 한꺼번에 만들 수 있어요.
              </>
            ) : (
              '조건에 맞는 Equipment가 없어요'
            )}
          </div>
        )}
        {rows.length > 0 && (
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="sticky top-0 bg-ink-50 text-xs text-ink-500">
              <tr>
                <th className="px-3 py-1.5 font-semibold">Tag. No</th>
                <th className="px-2 py-1.5 font-semibold">Type</th>
                <th className="px-2 py-1.5 font-semibold">상태</th>
                <th className="px-2 py-1.5 font-semibold">{scope === 'all' ? '도면 · 쪽' : '쪽'}</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, shown).map((r) => {
                const here = r.docId === docId
                const go = () => (here ? onGoHere(r, false) : onGoOther(r))
                return (
                  <tr
                    key={`${r.docId}-${r.id}`}
                    onClick={go}
                    onDoubleClick={() => here && onGoHere(r, true)}
                    title={here ? '누르면 그 자리로, 두 번 누르면 메모장 열기' : '그 도면을 열고 그 자리로'}
                    className="cursor-pointer border-t border-ink-100 hover:bg-brand-50/60">
                    <td className="px-3 py-1.5 align-top">
                      <span className="font-semibold text-ink-800 tabular-nums">{r.tag || <span className="font-normal text-ink-400">(Tag. No 없음)</span>}</span>
                      {r.tag && dup.get(tagKey(r.tag)) > 1 && (
                        <span className="ml-1 rounded bg-warn-50 px-1 text-[10px] font-semibold text-warn-700" title="같은 Tag. No 의 Equipment 가 여러 개 있어요">
                          중복
                        </span>
                      )}
                      {r.issue ? (
                        <span className="ml-1 rounded bg-danger-600 px-1 text-[10px] font-semibold text-white" title={(r.iss ?? []).map((x) => `· ${x.t}`).join('\n') || '이슈 체크'}>
                          Issue {r.iss?.length || ''}
                        </span>
                      ) : null}
                      {r.hidden ? <span className="ml-1 text-[11px] text-ink-400">· 숨김</span> : null}
                      {r.desc && (
                        <div className="mt-0.5 max-w-48 truncate text-[11px] text-ink-500" title={r.desc}>
                          {r.desc}
                        </div>
                      )}
                      {r.docs.length > 0 && (
                        <div className="mt-0.5 truncate text-[11px] text-ink-400" title={r.docs.map((d) => `${d.role ? `${d.role}: ` : ''}${d.name}`).join('\n')}>
                          {r.docs.map((d) => d.role || (d.photo ? '사진' : '도면')).join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="max-w-44 px-2 py-1.5 align-top" onClick={(e) => here && onSetKind && e.stopPropagation()}>
                      {here && onSetKind ? (
                        <KindSelect value={r.kind} kinds={kinds} onChange={(k) => onSetKind(r.id, k)} onAddKind={onAddKind} />
                      ) : (
                        <div className="truncate font-semibold text-ink-700">{r.kind || '—'}</div>
                      )}
                    </td>
                    <td className="px-2 py-1.5 align-top" onClick={(e) => here && e.stopPropagation()}>
                      {here ? (
                        <StatusSelect value={r.status} onChange={(v) => onSetStatus(r.id, v)} />
                      ) : (
                        <span className="rounded px-1.5 py-0.5 text-xs font-semibold text-white" style={{ background: statusOf(r.status).color }}>
                          {statusOf(r.status).label}
                        </span>
                      )}
                      <DoneDates row={r} />
                    </td>
                    <td className="max-w-36 px-2 py-1.5 align-top text-xs text-ink-500">
                      {scope === 'all' && <div className="truncate" title={r.docName}>{r.docName}</div>}
                      <span className="tabular-nums">{r.page}쪽</span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
        {rows.length > shown && (
          <button onClick={() => setPage({ sig, n: shown + PAGE })} className="w-full border-t border-ink-100 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50">
            {(rows.length - shown).toLocaleString()}개 더 보기
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 border-t border-ink-100 px-3 py-1.5">
        <span className="text-xs text-ink-400">{scope === 'all' ? '모든 도면' : '이 도면'} · 누르면 그 자리로, 두 번 누르면 메모장 열기</span>
        <button
          disabled={!rows.length}
          onClick={() =>
            downloadInstXlsx(rows, scope === 'all' ? '전체' : docName.replace(/\.pdf$/i, ''), [
              ['범위', scope === 'all' ? '모든 도면' : docName],
              ['찾기', query.trim()],
              ['상태', status ? statusOf(status).label : ''],
              ['Issue', issueOnly ? 'Issue 만' : ''],
              ['Type', noType ? 'Type 없음' : ''],
            ])
          }
          className="ml-auto flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-ink-600 ring-1 ring-ink-300 hover:bg-ink-100 disabled:opacity-40"
          title="보이는 줄을 엑셀(.xlsx) 파일로 저장"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
          </svg>
          엑셀로 내보내기
        </button>
      </div>
    </>
  )
}

// ---------- 태그 찾기 ----------
function TagFinder({ docId, kinds, measurements, textIndex, onPreview, onCreate, onDone }) {
  const indexing = useIndexerStatus().running
  const found = useMemo(() => findTags(textIndex), [textIndex])
  // 이미 카드가 있는 태그 (어느 쪽이든)
  const existing = useMemo(() => {
    const s = new Set()
    for (const m of measurements) if (m.type === 'memo' && m.inst?.tag) s.add(tagKey(m.inst.tag))
    return s
  }, [measurements])
  const [query, setQuery] = useState('')
  const [showExisting, setShowExisting] = useState(false)
  const [picked, setPicked] = useState(() => new Set())
  const keyOf = (h) => `${h.page}|${tagKey(h.tag)}`

  const fresh = useMemo(() => found.filter((h) => !existing.has(tagKey(h.tag))), [found, existing])
  const list = useMemo(() => {
    const base = showExisting ? found : fresh
    const q = query.trim()
    return q ? base.filter((h) => textHas(`${h.tag} ${kindDesc(h.tag)}`, q)) : base
  }, [found, fresh, showExisting, query])
  const selectable = list.filter((h) => !existing.has(tagKey(h.tag)))
  const pickedHits = fresh.filter((h) => picked.has(keyOf(h)))
  const allPicked = selectable.length > 0 && selectable.every((h) => picked.has(keyOf(h)))

  const toggle = (h) =>
    setPicked((s) => {
      const n = new Set(s)
      const k = keyOf(h)
      if (n.has(k)) n.delete(k)
      else n.add(k)
      return n
    })
  const toggleAll = () =>
    setPicked((s) => {
      const n = new Set(s)
      for (const h of selectable) {
        if (allPicked) n.delete(keyOf(h))
        else n.add(keyOf(h))
      }
      return n
    })

  if (!textIndex)
    return (
      <p className="px-4 py-8 text-center text-sm text-ink-500">
        도면 글자를 읽는 중이에요 (스캔 도면은 OCR 이라 조금 걸려요).
        {indexing?.id === docId && indexing.progress && (
          <span className="tabular-nums">
            {' '}
            {indexing.progress.page}/{indexing.progress.pages}쪽{indexing.progress.ocr ? ` · OCR ${Math.round((indexing.progress.done ?? 0) * 100)}%` : ''}
          </span>
        )}
        <br />다 읽으면 여기에 Tag 가 보여요.
      </p>
    )

  return (
    <>
      <div className="flex flex-col gap-1.5 border-b border-ink-100 px-3 py-2">
        <p className="text-xs text-ink-500">
          도면 글자에서 <b>FT-1001</b>, <b>PT 101</b>, 동그라미 안 두 줄(<b>TT</b>/<b>2001</b>) 같은 Tag 를 찾았어요. 고른 Tag 자리에 Equipment 박스가 생겨요.
        </p>
        <div className="flex items-center gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="찾은 Tag 거르기 (예: FT, 유량)"
            className="min-w-0 flex-1 rounded-md border border-ink-300 px-2.5 py-1 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
          />
          <label className="flex shrink-0 items-center gap-1 text-xs text-ink-500">
            <input type="checkbox" checked={showExisting} onChange={(e) => setShowExisting(e.target.checked)} />
            이미 있는 것도 보기
          </label>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {list.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-ink-500">
            {found.length === 0 ? '이 도면 글자에서 Tag 모양을 찾지 못했어요.' : fresh.length === 0 ? '찾은 Tag 는 모두 Equipment 가 있어요.' : '조건에 맞는 Tag 가 없어요.'}
          </p>
        ) : (
          <ul>
            <li className="sticky top-0 flex items-center gap-2 bg-ink-50 px-3 py-1 text-xs text-ink-500">
              <input type="checkbox" checked={allPicked} onChange={toggleAll} disabled={!selectable.length} aria-label="모두 고르기" />
              <span>모두 고르기 ({selectable.length})</span>
            </li>
            {list.map((h) => {
              const has = existing.has(tagKey(h.tag))
              const k = keyOf(h)
              return (
                <li key={k} className="flex items-center gap-2 border-t border-ink-100 px-3 py-1.5 text-sm hover:bg-ink-50">
                  <input type="checkbox" checked={!has && picked.has(k)} disabled={has} onChange={() => toggle(h)} aria-label={`${h.tag} 고르기`} />
                  <button onClick={() => onPreview(h)} className="flex min-w-0 flex-1 items-baseline gap-2 text-left" title="도면에서 이 자리 보기">
                    <span className="font-semibold text-ink-800 tabular-nums">{h.tag}</span>
                    <span className="shrink-0 text-xs font-semibold text-ink-600">{guessKind(h.tag, kinds)}</span>
                    <span className="truncate text-xs text-ink-400">{kindDesc(h.tag)}</span>
                    {has && <span className="shrink-0 text-[11px] text-ok-700">이미 있음</span>}
                    <span className="ml-auto shrink-0 text-xs text-ink-400 tabular-nums">{h.page}쪽</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      <div className="flex items-center gap-2 border-t border-ink-100 px-3 py-1.5">
        <span className="text-xs text-ink-400">찾은 Tag {found.length}개 · 줄을 누르면 그 자리로 가요</span>
        <button
          disabled={!pickedHits.length}
          onClick={() => {
            onCreate(pickedHits)
            setPicked(new Set())
            onDone()
          }}
          className="ml-auto rounded-md bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-press disabled:opacity-40"
        >
          고른 {pickedHits.length}개 Equipment 만들기
        </button>
      </div>
    </>
  )
}
