import Dialog from './Dialog'
import { useEffect, useMemo, useRef, useState } from 'react'
import { applyToCards, docsFor } from '../lib/instListCards'
import { addInstRow, downloadCsv, editInstRow, getInstList, instListCsv, listKey, readInstFile, removeInstRows, replaceInstList, setInstRows, useInstList } from '../lib/instList'

// 홈 "Inst list setting": CSV/엑셀(제목 칸 Tag. No · Description · Type 을 찾아 그 아래, 엑셀은 모든 시트 합침)을 올려 계기 목록 전체를 바꿈.
// 지금 목록 표에서 바로 고치기도 됨: 칸을 눌러 고치고 Enter(또는 다른 곳 누르기)로 저장, 줄 더하기·지우기, 되돌리기.
// 이 목록은 Equipment 박스에 Tag. No 가 들어갈 때 Description·Type 을 채우는 데 씀 (lib/instList.js)
const SHOW = 200 // 표에 한 번에 보이는 줄

const fmtTime = (ms) => {
  const d = new Date(ms)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

// 지금 목록과 새 목록 비교: 더해짐·빠짐·바뀜 개수
function compare(oldRows, newRows) {
  const old = new Map(oldRows.map((r) => [listKey(r.tag), r]))
  let added = 0
  let changed = 0
  for (const r of newRows) {
    const o = old.get(listKey(r.tag))
    if (!o) added++
    else if (o.desc !== r.desc || o.type !== r.type) changed++
    old.delete(listKey(r.tag))
  }
  return { added, changed, removed: old.size }
}

function Table({ rows, empty }) {
  return (
    <div className="mt-2 max-h-72 overflow-auto rounded-lg ring-1 ring-ink-200">
      <table className="w-full text-left text-xs">
        <thead className="sticky top-0 bg-ink-50 text-ink-500">
          <tr>
            <th className="px-2 py-1.5 font-semibold">Tag. No</th>
            <th className="px-2 py-1.5 font-semibold">Description</th>
            <th className="px-2 py-1.5 font-semibold">Type</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={3} className="px-2 py-6 text-center text-ink-400">
                {empty}
              </td>
            </tr>
          ) : (
            rows.slice(0, SHOW).map((r) => (
              <tr key={r.tag}>
                <td className="px-2 py-1 font-semibold whitespace-nowrap tabular-nums text-ink-800">{r.tag}</td>
                <td className="px-2 py-1 text-ink-700">{r.desc}</td>
                <td className="px-2 py-1 font-semibold whitespace-nowrap text-ink-600">{r.type}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}

const ERR = {
  dup: (t) => `${t} 는 이미 목록에 있어요.`,
  empty: () => 'Tag. No 는 비워 둘 수 없어요. 줄을 없애려면 오른쪽 × 를 눌러 주세요.',
}

// 고칠 수 있는 칸: 평소엔 글처럼 보이고, 누르면 입력. Enter·다른 곳 누르기 = 저장, Esc = 취소
// onCommit 이 false 를 돌려주면 원래 값으로
function Cell({ value, onCommit, label, className = '', list }) {
  const reset = (el) => {
    el.value = value
  }
  return (
    <input
      key={value}
      defaultValue={value}
      aria-label={label}
      list={list}
      spellCheck={false}
      autoComplete="off"
      onBlur={(e) => {
        const v = e.target.value.trim()
        if (v === value) return
        if (onCommit(v) === false) reset(e.target)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          e.currentTarget.blur()
        } else if (e.key === 'Escape') {
          e.stopPropagation()
          reset(e.currentTarget)
          e.currentTarget.blur()
        }
      }}
      className={`w-full min-w-0 rounded-md bg-transparent px-1.5 py-0.5 outline-none hover:bg-ink-50 focus:bg-surface focus:ring-2 focus:ring-brand-300 ${className}`}
    />
  )
}

const cellBase = {
  tag: 'font-semibold tabular-nums text-ink-800 uppercase',
  desc: 'text-ink-700',
  type: 'font-semibold text-ink-600 uppercase',
}

// 지금 목록 표 (고치기)
function EditTable({ rows, empty, onEdit, onRemove, adding, onAdd, onCancelAdd, types }) {
  const addRef = useRef(null)
  useEffect(() => {
    if (adding) addRef.current?.querySelector('input')?.focus()
  }, [adding])
  const submitAdd = () => {
    const box = addRef.current
    if (!box) return
    const [tag, desc, type] = [...box.querySelectorAll('input')]
    if (onAdd({ tag: tag.value, desc: desc.value, type: type.value }) !== false) {
      tag.value = ''
      desc.value = ''
      type.value = ''
      tag.focus()
    }
  }
  const addKey = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      submitAdd()
    } else if (e.key === 'Escape') {
      e.stopPropagation()
      onCancelAdd()
    }
  }
  const addInput = 'w-full min-w-0 rounded-md border border-ink-200 bg-surface px-1.5 py-0.5 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100'
  return (
    <div className="mt-2 max-h-[50vh] overflow-auto rounded-lg ring-1 ring-ink-200">
      <datalist id="inst-list-types">
        {types.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      <table className="w-full table-fixed text-left text-xs">
        <colgroup>
          <col className="w-[34%]" />
          <col />
          <col className="w-20" />
          <col className="w-8" />
        </colgroup>
        <thead className="sticky top-0 z-10 bg-ink-50 text-ink-500">
          <tr>
            <th className="px-3 py-1.5 font-semibold">Tag. No</th>
            <th className="px-3 py-1.5 font-semibold">Description</th>
            <th className="px-3 py-1.5 font-semibold">Type</th>
            <th />
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {adding && (
            <tr ref={addRef} className="bg-brand-50" onKeyDown={addKey}>
              <td className="px-1.5 py-1">
                <input placeholder="Tag. No" aria-label="새 Tag. No" spellCheck={false} autoComplete="off" className={`${addInput} ${cellBase.tag}`} />
              </td>
              <td className="px-1.5 py-1">
                <input placeholder="Description" aria-label="새 Description" spellCheck={false} autoComplete="off" className={`${addInput} ${cellBase.desc}`} />
              </td>
              <td className="px-1.5 py-1">
                <input placeholder="Type" aria-label="새 Type" list="inst-list-types" spellCheck={false} autoComplete="off" className={`${addInput} ${cellBase.type}`} />
              </td>
              <td className="px-1 py-1">
                <button onClick={submitAdd} title="더하기 (Enter)" aria-label="이 줄 더하기" className="rounded-md p-1 text-brand-700 hover:bg-brand-100">
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                    <path d="M5 12l5 5 9-10" />
                  </svg>
                </button>
              </td>
            </tr>
          )}
          {rows.length === 0 && !adding ? (
            <tr>
              <td colSpan={4} className="px-2 py-6 text-center text-ink-400">
                {empty}
              </td>
            </tr>
          ) : (
            rows.slice(0, SHOW).map((r, i) => (
              <tr key={i} className="group">
                <td className="px-1.5 py-0.5">
                  <Cell value={r.tag} label={`${r.tag} Tag. No`} className={cellBase.tag} onCommit={(v) => onEdit(r.tag, { tag: v })} />
                </td>
                <td className="px-1.5 py-0.5">
                  <Cell value={r.desc} label={`${r.tag} Description`} className={cellBase.desc} onCommit={(v) => onEdit(r.tag, { desc: v })} />
                </td>
                <td className="px-1.5 py-0.5">
                  <Cell value={r.type} label={`${r.tag} Type`} list="inst-list-types" className={cellBase.type} onCommit={(v) => onEdit(r.tag, { type: v })} />
                </td>
                <td className="px-1 py-0.5 text-center">
                  <button
                    onClick={() => onRemove(r.tag)}
                    title="이 줄 지우기"
                    aria-label={`${r.tag} 줄 지우기`}
                    className="rounded-md p-1 text-ink-300 opacity-100 hover:bg-warn-50 hover:text-warn-700 focus-visible:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
                  >
                    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </button>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}

const UNDO_MAX = 30

// 카드에 옮긴 것을 되돌릴 때: 새 값 → 예전 값
const inverse = (ch) => ch && { from: ch.row.tag, old: { desc: ch.row.desc, type: ch.row.type }, row: { tag: ch.from, desc: ch.old.desc, type: ch.old.type } }

export default function InstListDialog({ store, cards = [], openIds = [], onCardsChanged, onClose }) {
  const list = useInstList()
  const inputRef = useRef(null)
  const [query, setQuery] = useState('')
  const [pending, setPending] = useState(null) // 읽은 새 파일 { name, rows, skipped, dup, diff }
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [done, setDone] = useState('')
  const [adding, setAdding] = useState(false)
  const [undo, setUndo] = useState([]) // 고치기 전 줄 목록들 (마지막이 가장 최근)
  const [saveState, setSaveState] = useState('') // '' | 'saving' | 'saved' | 'failed'
  const [cardMsg, setCardMsg] = useState(null) // { busy, done, failed, skipped }
  const cardQueue = useRef(Promise.resolve())
  const cardsRef = useRef(cards)
  useEffect(() => {
    cardsRef.current = cards
  })

  // 같은 Tag 카드도 바꾸기 (모든 도면). 차례대로 하나씩
  // 이 브라우저 저장(로그인 안 함)에서는 열린 탭이 나중에 덮어쓸 수 있어 그 도면은 건너뜀 (상태 일괄 변경과 같음)
  const toCards = (change) => {
    if (!change) return
    const docs = docsFor(cardsRef.current, [change])
    if (!docs.length) return
    const skip = store.kind !== 'cloud' ? openIds : []
    setCardMsg((m) => ({ ...(m ?? { done: 0, failed: 0, skipped: 0 }), busy: true }))
    cardQueue.current = cardQueue.current.then(async () => {
      try {
        const res = await applyToCards(store, docs, [change], { skip })
        setCardMsg((m) => ({ busy: false, done: (m?.done ?? 0) + res.done, failed: (m?.failed ?? 0) + res.failed.length, skipped: (m?.skipped ?? 0) + res.skipped.length }))
        if (res.done) onCardsChanged?.()
      } catch (e) {
        console.warn('카드 바꾸기 실패', e)
        setCardMsg((m) => ({ ...(m ?? { done: 0, skipped: 0 }), busy: false, failed: (m?.failed ?? 0) + docs.length }))
      }
    })
  }

  const types = useMemo(() => [...new Set(list.rows.map((r) => r.type).filter(Boolean))].sort(), [list.rows])

  // 고치기 공통: 고치기 전 목록을 되돌리기에 넣고, 저장 상태 표시
  const track = (res, before) => {
    if (res.error) {
      return res
    }
    setUndo((u) => [...u.slice(-(UNDO_MAX - 1)), { rows: before, change: inverse(res.change) }])
    toCards(res.change)
    setError('')
    setDone('')
    setSaveState('saving')
    res.saved.then(
      () => setSaveState((s) => (s === 'saving' ? 'saved' : s)),
      () => setSaveState('failed'),
    )
    return res
  }
  const edit = (tag, patch) => {
    const before = getInstList().rows
    const res = track(editInstRow(store, tag, patch), before)
    if (res.error) {
      setError(ERR[res.error]?.(patch.tag ?? tag) ?? '고치지 못했어요.')
      return false
    }
  }
  const add = (row) => {
    const before = getInstList().rows
    const res = track(addInstRow(store, row), before)
    if (res.error) {
      setError(ERR[res.error]?.(String(row.tag).toUpperCase().trim()) ?? '더하지 못했어요.')
      return false
    }
  }
  const remove = (tag) => {
    const before = getInstList().rows
    track(removeInstRows(store, [tag]), before)
  }
  const undoLast = () => {
    const prev = undo[undo.length - 1]
    if (!prev) return
    setUndo((u) => u.slice(0, -1))
    setError('')
    setSaveState('saving')
    toCards(prev.change)
    setInstRows(store, prev.rows).then(
      () => setSaveState('saved'),
      () => setSaveState('failed'),
    )
  }

  const shown = useMemo(() => {
    const words = query.toUpperCase().split(/\s+/).filter(Boolean)
    if (!words.length) return list.rows
    return list.rows.filter((r) => {
      const hay = `${r.tag} ${listKey(r.tag)} ${r.desc} ${r.type}`.toUpperCase()
      return words.every((w) => hay.includes(w))
    })
  }, [list.rows, query])

  const pick = async (file) => {
    if (!file) return
    setError('')
    setDone('')
    setBusy(true)
    try {
      const res = await readInstFile(file)
      if (!res.rows.length) setError('파일에서 Tag. No 를 하나도 찾지 못했어요. 제목 칸에 “Tag. No” 가 적혀 있는지 봐 주세요.')
      else setPending({ name: file.name, ...res, diff: compare(list.rows, res.rows) })
    } catch (e) {
      console.warn('Inst list 읽기 실패', e)
      // 엑셀 읽기가 알려 준 이유(민감도 레이블로 잠김, 예전 .xls 등)는 그대로 보여 줌
      setError(/[가-힣]/.test(e?.message ?? '') && e.message.length < 160 ? e.message : '파일을 읽지 못했어요. CSV(쉼표로 구분)나 엑셀(.xlsx) 파일인지 봐 주세요.')
    } finally {
      setBusy(false)
    }
  }

  const apply = async () => {
    if (!pending) return
    setBusy(true)
    setError('')
    try {
      await replaceInstList(store, { rows: pending.rows, name: pending.name })
      setDone(`${pending.rows.length.toLocaleString()}개로 바꿨어요.`)
      setUndo([])
      setSaveState('')
      setPending(null)
      setQuery('')
    } catch (e) {
      console.warn('Inst list 저장 실패', e)
      setError('서버에 저장하지 못했어요. 이 브라우저에는 저장됐으니 인터넷 연결을 확인하고 다시 올려 주세요.')
    } finally {
      setBusy(false)
    }
  }

  // 앱 전체의 "PDF 끌어다 놓기"와 겹치지 않게 이 창에서 받고 멈춤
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

  const btn = 'rounded-lg px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-50'
  return (
    <Dialog
      onClose={onClose}
      onEscape={() => (pending ? setPending(null) : onClose())}
      labelledBy="inst-list-title"
      overlayProps={dragProps}
      className={`flex max-h-full w-full max-w-3xl flex-col rounded-2xl bg-surface p-5 shadow-xl ${dragOver ? 'ring-4 ring-brand-300' : ''}`}
    >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="inst-list-title" className="text-lg font-semibold text-ink-900">
              Inst list setting
            </h3>
            <p className="mt-1 text-sm text-pretty text-ink-500">
              Equipment 박스에 Tag. No 를 넣거나 박스 읽기로 읽으면 이 목록에서 찾아 Description 과 Type 을 자동으로 채워요.
            </p>
          </div>
          <button onClick={onClose} aria-label="닫기" className="-mt-1 -mr-1 rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="mt-4 rounded-xl bg-ink-50 px-4 py-3 text-sm text-ink-600 ring-1 ring-ink-200" hidden={!pending && list.rows.length > 0}>
          <div className="font-semibold text-ink-800">파일 양식</div>
          <div className="mt-1">
            제목 칸 <b>Tag. No</b> · <b>Description</b> · <b>Type</b> 을 찾아 그 아래 줄을 모두 읽어요. 제목은 어느 줄·열에 있어도 돼요 (못 찾으면 1행 제목, A·B·C 열). 엑셀(.xlsx·.xlsm)은 보이는 시트를 모두 합쳐요.
          </div>
          <div className="mt-1 text-ink-500">올릴 때마다 지금 목록 전체를 새 파일 내용으로 바꿔요. 몇 줄만 고칠 때는 아래 표에서 바로 고치면 돼요.</div>
        </div>

        {pending ? (
          <div className="mt-4 min-h-0">
            <div className="text-sm text-ink-700">
              <b className="text-ink-900">{pending.name}</b> 에서 <b className="tabular-nums">{pending.rows.length.toLocaleString()}</b>개를 읽었어요.
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-ink-500 tabular-nums">
              <span>새로 추가 {pending.diff.added.toLocaleString()}</span>
              <span>바뀜 {pending.diff.changed.toLocaleString()}</span>
              <span>빠짐 {pending.diff.removed.toLocaleString()}</span>
              {pending.dup > 0 && <span className="text-warn-700">같은 Tag. No {pending.dup}줄 (아래 줄로 씀)</span>}
              {pending.skipped > 0 && <span className="text-warn-700">Tag. No 없는 줄 {pending.skipped}개 건너뜀</span>}
            </div>
            {pending.sheets?.length > 1 && (
              <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-ink-500 tabular-nums">
                {pending.sheets.map((sh, i) => (
                  <span key={i} className={sh.count < 0 ? 'text-warn-700' : ''}>
                    {sh.name}: {sh.count < 0 ? '제목 칸 없음, 건너뜀' : `${sh.count.toLocaleString()}줄`}
                  </span>
                ))}
              </div>
            )}
            <Table rows={pending.rows} />
            {pending.rows.length > SHOW && <div className="mt-1 text-xs text-ink-400">처음 {SHOW}줄만 보여요.</div>}
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setPending(null)} disabled={busy} className={`${btn} text-ink-600 hover:bg-ink-100`}>
                취소
              </button>
              <button onClick={apply} disabled={busy} className={`${btn} bg-brand-600 text-white hover:bg-brand-press`}>
                {busy ? '저장 중…' : '이 목록으로 바꾸기'}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button onClick={() => inputRef.current?.click()} disabled={busy} className={`${btn} bg-brand-600 text-white hover:bg-brand-press`}>
                {busy ? '읽는 중…' : list.rows.length ? 'CSV 올려서 목록 바꾸기' : 'CSV 올리기'}
              </button>
              <button
                onClick={() => downloadCsv(instListCsv(list.rows), list.rows.length ? 'Inst_list.csv' : 'Inst_list_양식.csv')}
                className={`${btn} text-brand-700 ring-1 ring-ink-200 hover:bg-brand-50`}
                title={list.rows.length ? '지금 목록을 CSV 로 받아 고친 뒤 다시 올릴 수 있어요' : '제목 줄만 있는 빈 양식'}
              >
                {list.rows.length ? '지금 목록 받기' : '빈 양식 받기'}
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
            {done && <div className="mt-3 rounded-lg bg-ok-50 px-3 py-2 text-sm text-ok-800">{done}</div>}

            <div className="mt-4 flex min-h-0 flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm text-ink-700">
                  지금 목록 <b className="tabular-nums">{list.rows.length.toLocaleString()}</b>개
                  {list.at > 0 && (
                    <span className="ml-2 text-xs text-ink-400">
                      {list.name}
                      {list.name && ' · '}
                      {list.edited ? `앱에서 고침 ${fmtTime(list.edited)}` : fmtTime(list.at)}
                    </span>
                  )}
                </div>
                {list.rows.length > 0 && (
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="목록에서 찾기"
                    aria-label="Inst list 에서 찾기"
                    className="w-44 rounded-lg border border-ink-200 px-2 py-1 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
                  />
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  onClick={() => {
                    setAdding(true)
                    setQuery('')
                  }}
                  disabled={adding}
                  className={`${btn} !px-2.5 !py-1 text-xs text-brand-700 ring-1 ring-ink-200 hover:bg-brand-50`}
                >
                  + 줄 더하기
                </button>
                {adding && (
                  <button onClick={() => setAdding(false)} className={`${btn} !px-2.5 !py-1 text-xs text-ink-600 hover:bg-ink-100`}>
                    더하기 닫기
                  </button>
                )}
                <button
                  onClick={undoLast}
                  disabled={!undo.length}
                  className={`${btn} !px-2.5 !py-1 text-xs text-ink-600 ring-1 ring-ink-200 hover:bg-ink-100`}
                  title="방금 고친 것 되돌리기 (이 창을 연 동안)"
                >
                  되돌리기{undo.length ? ` ${undo.length}` : ''}
                </button>
                <span className="text-xs text-ink-400">칸을 눌러 고치고 Enter 로 저장해요. 같은 Tag 카드도 함께 바뀌어요.</span>
                <span className={`ml-auto text-xs ${saveState === 'failed' ? 'text-warn-700' : 'text-ink-400'}`} aria-live="polite">
                  {saveState === 'saving' ? '저장 중…' : saveState === 'saved' ? '저장됨' : saveState === 'failed' ? '서버 저장 실패 (이 브라우저엔 저장됨)' : ''}
                  {cardMsg && (
                    <span className={cardMsg.failed ? 'text-warn-700' : ''}>
                      {saveState ? ' · ' : ''}
                      {cardMsg.busy ? '카드 바꾸는 중…' : `카드 ${cardMsg.done.toLocaleString()}개 바꿈`}
                      {cardMsg.failed > 0 && ` · 도면 ${cardMsg.failed}개 저장 실패`}
                      {cardMsg.skipped > 0 && ` · 열린 도면 ${cardMsg.skipped}개 건너뜀`}
                    </span>
                  )}
                </span>
              </div>
              <EditTable
                rows={shown}
                empty={list.rows.length ? '찾는 Tag. No 가 없어요.' : '아직 목록이 없어요. 파일을 올리거나 “+ 줄 더하기”로 하나씩 넣어 보세요.'}
                onEdit={edit}
                onRemove={remove}
                adding={adding}
                onAdd={add}
                onCancelAdd={() => setAdding(false)}
                types={types}
              />
              {shown.length > SHOW && (
                <div className="mt-1 text-xs text-ink-400">
                  {shown.length.toLocaleString()}개 중 처음 {SHOW}줄만 보여요. 찾기로 좁혀 보세요.
                </div>
              )}
              {list.rows.length > 0 && (
                <p className="mt-3 text-xs text-pretty text-ink-500">
                  표에서 고치면 같은 Tag. No 의 Equipment 카드(모든 도면)도 함께 바뀌어요. 파일을 올려 통째로 바꿀 때는 카드는 그대로라, 박스를 열고 “목록 값으로 채우기”로 맞춰 주세요.
                </p>
              )}
            </div>
          </>
        )}
    </Dialog>
  )
}
