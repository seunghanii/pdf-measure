import { useEffect, useRef, useState } from 'react'
import { INST_LABELS, INST_STATUSES, DEFAULT_STATUS, doneDates, donePatch, fmtDay, instDone, listDiff, memoLinks, linksPatch, normTag, tagPatch, cardRole, docRoleList } from '../lib/instrument'
import { useInstList } from '../lib/instList'
import { useWin } from '../lib/win'
import { convertTyped, hasHangul } from '../lib/hangulKeys'
import { useImageUrl } from '../lib/images'
import { useDragReorder } from '../lib/useDragReorder'
import BoxIcon from './BoxIcon'
import CopyButton from './CopyButton'
import { addIssue, clearIssue, clearedIssues, editIssue, fmtIssueDay, hasIssue, openIssues, setIssueFlag } from '../lib/issues'

// 메모장 안의 계기 카드 칸: Tag. No, Description, 종류, 상태
// onChange(patch): 메모 항목에 합칠 값. kinds: 계기 종류 목록, onAddKind(약어): 목록에 더하기 (모든 도면 공통)
// Tag. No 칸: 기본은 영어 입력. 한글 자판 상태로 쳐도 영문 자판 글자로 바꿔 넣음 (ㄹㅅ → FT).
// 오른쪽 A/한 버튼으로 한글 그대로 쓰기. 웹페이지는 입력기(한/영)를 직접 바꿀 수 없어서 이렇게 함.
export function TagInput({ tag, onTag, placeholder = 'FT-1001' }) {
  const [lang, setLang] = useState(() => (hasHangul(tag) ? 'ko' : 'en'))
  const ref = useRef(null)
  const composing = useRef(false)
  const base = useRef(null) // 조합(한글 입력) 시작 전 값
  const latest = useRef({ tag, onTag, lang })
  useEffect(() => {
    latest.current = { tag, onTag, lang }
  })

  const putCaret = (el, at) =>
    requestAnimationFrame(() => {
      if (el.ownerDocument.activeElement === el) el.setSelectionRange(at, at)
    })

  // 조합이 끝난 뒤 새로 친 한글만 영문으로
  const convertNow = () => {
    const el = ref.current
    const { tag: cur, onTag: set, lang: l } = latest.current
    if (composing.current) return
    if (!el || l !== 'en') {
      base.current = null
      return
    }
    const before = base.current ?? cur
    base.current = null
    const { value, caret } = convertTyped(before, el.value)
    if (value !== el.value || value !== cur) set(value)
    if (value !== el.value) putCaret(el, caret)
  }

  const onChange = (e) => {
    const v = e.target.value
    if (composing.current || e.nativeEvent.isComposing) return onTag(v)
    if (lang !== 'en') {
      base.current = null
      onTag(v)
      return
    }
    const { value, caret } = convertTyped(base.current ?? tag, v)
    base.current = null
    onTag(value)
    if (value !== v) putCaret(e.target, caret)
  }

  const toggle = () => {
    base.current = null
    setLang((l) => (l === 'en' ? 'ko' : 'en'))
    ref.current?.focus()
  }

  const en = lang === 'en'
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <input
        ref={ref}
        value={tag}
        lang={en ? 'en' : 'ko'}
        autoCapitalize="characters"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        onChange={onChange}
        onCompositionStart={() => {
          composing.current = true
          if (base.current == null) base.current = latest.current.tag
        }}
        onCompositionEnd={() => {
          composing.current = false
          // 다음 글자 조합이 바로 이어지면 그때 함께 바꿈 (조합 중 값을 바꾸면 입력기가 꼬임)
          setTimeout(convertNow, 0)
        }}
        onBlur={(e) => {
          let v = e.target.value
          if (en) v = convertTyped(base.current ?? latest.current.tag, v).value
          base.current = null
          if (v) onTag(normTag(v))
        }}
        placeholder={placeholder}
        className="min-w-0 flex-1 rounded-md border border-ink-200 px-2 py-1 text-sm font-semibold tabular-nums outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
        autoFocus={!tag}
      />
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={toggle}
        aria-pressed={!en}
        aria-label={en ? 'Tag. No 영어 입력 중, 누르면 한글 입력' : 'Tag. No 한글 입력 중, 누르면 영어 입력'}
        title={en ? '영어 입력 (한글 자판으로 쳐도 영문으로 바뀜). 누르면 한글 그대로 쓰기' : '한글 입력. 누르면 영어 입력'}
        className={`w-7 shrink-0 rounded-md py-1 text-xs font-semibold ${en ? 'text-ink-600 ring-1 ring-ink-200 hover:bg-ink-50' : 'bg-ink-800 text-surface'}`}
      >
        {en ? 'A' : '한'}
      </button>
    </div>
  )
}

// reading: 박스 안 글자를 읽는 중, onReadTag(): 박스 안 글자로 Tag. No 다시 채우기
// compact: 메모장을 아래에 길게 놓았을 때. 넓은 대신 낮으니 Tag. No·Description·이름표를 한 줄, Type·상태를 한 줄로 붙임
export function InstFields({ memo, onChange, kinds, onAddKind, reading, onReadTag, compact = false }) {
  const inst = memo.inst
  const [adding, setAdding] = useState(false)
  const [newKind, setNewKind] = useState('')

  const setTag = (raw) => onChange(tagPatch(memo, raw, kinds))
  const setDesc = (desc) => onChange({ inst: { ...inst, desc } })
  const setKind = (kind) => onChange({ inst: { ...inst, kind } })
  const setDone = (done) => onChange(donePatch(inst, done))
  const setLabel = (label) => onChange({ inst: { ...inst, label } })
  const labelMode = inst.label ?? 'desc'
  const instList = useInstList() // 목록이 바뀌면 아래 '목록' 줄도 다시 그림
  const listed = instList.rows.length && inst.tag?.trim() ? listDiff(inst) : null

  const addKind = () => {
    const k = newKind.trim().toUpperCase()
    if (k) {
      onAddKind?.(k)
      setKind(k)
    }
    setNewKind('')
    setAdding(false)
  }

  const label = 'text-[11px] font-semibold tracking-wide text-ink-500'
  const done = instDone(inst)
  const dated = doneDates(done)
  // 예전에 적은 종류(목록에 없는 글)도 고른 상태로 보이게
  const options = inst.kind && !kinds.includes(inst.kind) ? [...kinds, inst.kind] : kinds

  const lw = compact ? '' : 'w-20' // 라벨 너비 (한 줄 배치에선 글 길이만큼)
  const readBtn = onReadTag && (
    <button
      type="button"
      onClick={onReadTag}
      disabled={reading}
      aria-busy={reading}
      title="박스 안 글자를 읽어 Tag. No 채우기 (PDF 글자가 없으면 그 부분만 OCR)"
      className="shrink-0 rounded-md px-1.5 py-1 text-xs font-semibold text-brand-700 ring-1 ring-ink-200 hover:bg-brand-50 disabled:cursor-wait disabled:opacity-60"
    >
      {reading ? '읽는 중' : '박스 읽기'}
    </button>
  )
  const fillBtn = listed?.diff && (
    <button
      type="button"
      onClick={() => onChange(tagPatch(memo, listed.hit.tag, kinds, { canon: true }))}
      title={`Inst list 값: ${listed.hit.tag} · ${listed.hit.desc || '(Description 없음)'} · ${listed.hit.type || '(Type 없음)'}`}
      className="shrink-0 rounded-md px-1.5 py-0.5 font-semibold whitespace-nowrap text-brand-700 ring-1 ring-ink-200 hover:bg-brand-50"
    >
      목록 값으로 채우기
    </button>
  )
  const showList = instList.rows.length > 0 && inst.tag?.trim()
  // 한 줄 배치에선 Inst list 결과를 Tag. No 옆 작은 표시로
  const listMark = showList && (
    <span className="flex shrink-0 items-center gap-1 text-[11px]" aria-live="polite">
      {listed ? (
        <>
          <span className="font-medium whitespace-nowrap text-ok-700" title="Inst list 에 있는 Tag. No">
            ✓ 목록
          </span>
          {fillBtn}
        </>
      ) : (
        <span className="whitespace-nowrap text-ink-400" title="Inst list 에 없는 Tag. No">
          목록 없음
        </span>
      )}
    </span>
  )
  const tagField = (
    <label className={`flex min-w-0 items-center gap-2 ${compact ? 'flex-[1_1_18rem]' : ''}`}>
      <span className={`${label} ${lw} shrink-0`}>Tag. No</span>
      <TagInput tag={inst.tag ?? ''} onTag={setTag} placeholder={reading ? '박스 글자 읽는 중…' : 'FT-1001'} />
      <CopyButton text={inst.tag} label="Tag. No 복사" />
      {readBtn}
      {compact && listMark}
    </label>
  )
  const descField = (
    <label className={`flex min-w-0 items-center gap-2 ${compact ? 'flex-[1_1_14rem]' : ''}`}>
      <span className={`${label} ${lw} shrink-0`}>Description</span>
      <input
        value={inst.desc ?? ''}
        onChange={(e) => setDesc(e.target.value)}
        onBlur={(e) => e.target.value !== e.target.value.trim() && setDesc(e.target.value.trim())}
        placeholder="예: Fuel Gas Flow"
        className="min-w-0 flex-1 rounded-md border border-ink-200 px-2 py-1 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
      />
    </label>
  )
  const typeField = (
    <div className={`flex min-w-0 items-start gap-2 ${compact ? 'flex-[1_1_auto]' : ''}`}>
      <span className={`${label} ${lw} shrink-0 pt-1`}>Type</span>
      <div className="flex min-w-0 flex-1 flex-wrap gap-1" role="group" aria-label="Type">
        {options.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={inst.kind === k}
            onClick={() => setKind(inst.kind === k ? '' : k)}
            className={`rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums ${inst.kind === k ? 'bg-ink-800 text-surface' : 'text-ink-600 ring-1 ring-ink-200 hover:bg-ink-50'}`}
          >
            {k}
          </button>
        ))}
        {adding ? (
          <input
            autoFocus
            value={newKind}
            onChange={(e) => setNewKind(e.target.value.toUpperCase())}
            onBlur={addKind}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                addKind()
              }
              if (e.key === 'Escape') {
                e.stopPropagation()
                setNewKind('')
                setAdding(false)
              }
            }}
            placeholder="예: FIC"
            className="w-16 rounded-md border border-brand-400 px-1.5 py-0.5 text-xs font-semibold outline-none"
            aria-label="새 Type"
          />
        ) : (
          <button type="button" onClick={() => setAdding(true)} className="rounded-md px-1.5 py-0.5 text-xs text-brand-700 hover:bg-brand-50" title="Type 더하기 (모든 도면에 적용)">
            + 추가
          </button>
        )}
      </div>
    </div>
  )
  const labelField = (
    <div className="flex shrink-0 items-center gap-2">
      <span className={`${label} ${lw} shrink-0`} title="도면 위 박스 테두리에 보이는 글">
        이름표
      </span>
      <div className="flex rounded-md ring-1 ring-ink-200" role="group" aria-label="도면 위 이름표">
        {INST_LABELS.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={labelMode === o.id}
            onClick={() => setLabel(o.id)}
            title={o.id === 'off' ? '이 Equipment 의 이름표를 도면에서 숨기기' : o.id === 'desc' ? 'Description 보이기 (비어 있으면 Tag. No)' : 'Tag. No 보이기'}
            className={`px-2 py-0.5 text-xs font-medium first:rounded-l last:rounded-r ${labelMode === o.id ? 'bg-ink-800 text-surface' : 'text-ink-600 hover:bg-ink-50'}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
  // 완료 날짜가 있는 작업만 작게
  const dates = dated.length > 0 && (
    <div className={`flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-ink-500 ${compact ? '' : 'pl-[5.5rem]'}`} aria-label="완료 날짜">
      {dated.map((d) => (
        <span key={d.id} className="flex items-center gap-1 whitespace-nowrap">
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: d.color }} />
          {d.label} <span className="tabular-nums text-ink-600">{fmtDay(d.date)}</span>
        </span>
      ))}
    </div>
  )
  const statusField = (
    <div className={`flex min-w-0 items-start gap-2 ${compact ? 'flex-[1_1_auto]' : ''}`}>
      <span className={`${label} ${lw} shrink-0 pt-1`}>상태</span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <StatusPicker done={done} onChange={setDone} />
        {compact && dates}
      </div>
    </div>
  )

  if (compact)
    return (
      <div className="flex flex-col gap-1.5 border-b border-ink-100 px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          {tagField}
          {descField}
          {labelField}
        </div>
        <div className="flex flex-wrap items-start gap-x-4 gap-y-1.5">
          {typeField}
          {statusField}
        </div>
      </div>
    )

  return (
    <div className="flex flex-col gap-2 border-b border-ink-100 px-3 py-2">
      {tagField}
      {showList && (
        <div className="-mt-1 flex items-center gap-2 pl-[5.5rem] text-[11px]" aria-live="polite">
          {listed ? (
            <>
              <span className="font-medium text-ok-700">✓ Inst list 에 있음</span>
              {fillBtn}
            </>
          ) : (
            <span className="text-ink-400">Inst list 에 없는 Tag. No</span>
          )}
        </div>
      )}
      {descField}
      {typeField}
      {labelField}
      {statusField}
      {dates}
    </div>
  )
}

// 상태(작업) 고르기: Hook-up · Cable Pulling · Termination · Loop Check 를 여러 개 고름.
// 고를 때(또는 고른 것을 다시 누를 때) 아래에 완료 날짜 칸이 열림. Not Installed 는 고른 것을 모두 지움.
// done: { 작업 id: 'YYYY-MM-DD' | '' }, onChange(done)
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function StatusPicker({ done, onChange, className = '' }) {
  const [editing, setEditing] = useState(null) // 날짜 칸을 연 작업 id
  const none = Object.keys(done).length === 0
  const open = editing && editing in done ? INST_STATUSES.find((s) => s.id === editing) : null

  const press = (id) => {
    if (id === DEFAULT_STATUS) {
      setEditing(null)
      if (!none) onChange({})
      return
    }
    if (!(id in done)) {
      onChange({ ...done, [id]: '' })
      setEditing(id)
    } else setEditing((cur) => (cur === id ? null : id))
  }
  const setDate = (id, date) => onChange({ ...done, [id]: date })
  const unpick = (id) => {
    const next = { ...done }
    delete next[id]
    onChange(next)
    setEditing(null)
  }

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <div className="flex flex-wrap gap-1" role="group" aria-label="상태 (여러 개 고르기)">
        {INST_STATUSES.map((s) => {
          const on = s.id === DEFAULT_STATUS ? none : s.id in done
          const date = done[s.id]
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={on}
              aria-expanded={s.id === DEFAULT_STATUS ? undefined : open?.id === s.id}
              onClick={() => press(s.id)}
              title={s.id === DEFAULT_STATUS ? '고른 작업 모두 지우기' : on ? `${s.label} 완료 날짜 바꾸기·선택 해제` : `${s.label} 완료로 표시하고 날짜 고르기`}
              className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${on ? 'text-white' : 'text-ink-600 ring-1 ring-ink-200 hover:bg-ink-50'} ${
                open?.id === s.id ? 'ring-2 ring-offset-1 ring-offset-surface' : ''
              }`}
              style={on ? { background: s.color, '--tw-ring-color': s.color } : undefined}
            >
              {!on && <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />}
              {on && s.id !== DEFAULT_STATUS && (
                <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12l5 5 9-10" />
                </svg>
              )}
              {s.label}
              {date && <span className="sr-only"> {fmtDay(date)}</span>}
            </button>
          )
        })}
      </div>
      {open && (
        <div
          className="flex flex-wrap items-center gap-1.5 rounded-md bg-ink-50 px-2 py-1.5 text-xs"
          onKeyDown={(e) => {
            if (e.key === 'Escape' || e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              setEditing(null)
            }
          }}
        >
          <span className="flex items-center gap-1 font-semibold text-ink-700">
            <span className="h-2 w-2 rounded-full" style={{ background: open.color }} />
            {open.label} 완료일
          </span>
          <input
            type="date"
            autoFocus
            value={done[open.id] ?? ''}
            onChange={(e) => setDate(open.id, e.target.value)}
            className="rounded-md border border-ink-200 bg-surface px-1.5 py-0.5 text-xs tabular-nums text-ink-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
            aria-label={`${open.label} 완료 날짜`}
          />
          <button type="button" onClick={() => setDate(open.id, today())} className="rounded-md px-1.5 py-0.5 text-brand-700 hover:bg-brand-50">
            오늘
          </button>
          <span className="flex-1" />
          <button type="button" onClick={() => unpick(open.id)} className="rounded-md px-1.5 py-0.5 text-ink-500 hover:bg-ink-100 hover:text-ink-700" title="이 작업을 고른 것에서 빼기">
            선택 해제
          </button>
          <button type="button" onClick={() => setEditing(null)} className="rounded-md bg-ink-800 px-2 py-0.5 font-medium text-surface hover:bg-ink-700">
            확인
          </button>
        </div>
      )}
    </div>
  )
}

// 관련 문서 (Hook-up, 데이터시트 …) 여러 개. 누르면 그 페이지 미리보기가 뜨고, 거기서 파일 열기
// onPick(index): 고르기 창 열기 (index 없으면 새로 추가)
// compact: 메모장을 아래에 길게 놓았을 때, 연결을 가로로 이어 붙여 줄 수를 줄임
// 2개 이상이면 끌어서 순서 바꾸기 (왼쪽 ⋮⋮ 손잡이: 터치도 바로, 마우스는 줄 어디든 끌기)
// mates: 같은 카드(카드 가져오기로 맞춘 카드) 목록 (lib/cardSync.js groupMates). 손으로 연결하지 않아도 그 도면이 구분과 함께 맨 위에 보임.
//   손으로 해 둔 연결이 같은 카드(또는 그 도면, 이 카드 자신)를 가리키면 겹치므로 화면에서만 숨김 (데이터는 그대로, 연결 끊으면 다시 보임)
// docId·onSetDocType·onSetDocRoles: Equipment 카드의 '이 도면' 구분 고르기 (DocRolePicker)
export function RelatedDocs({ memo, library, docId, mates, onSetDocType, onSetDocRoles, onChange, onOpen, onPick, compact = false }) {
  const links = memoLinks(memo)
  const mateItems = new Set((mates ?? []).map((x) => x.id))
  const mateDocs = new Set((mates ?? []).map((x) => x.docId))
  // 같은 카드와 겹치는 손 연결: 그 구분(role)은 같은 카드 줄에 대신 보여 줌
  const dupRole = new Map()
  const shown = []
  links.forEach((l, i) => {
    const dup = mates && !l.photo && (l.item ? mateItems.has(l.item) || l.item === memo.id : mateDocs.has(l.id) || l.id === docId)
    if (!dup) return shown.push(i)
    const key = l.item ?? l.id
    if (l.role && !dupRole.has(key)) dupRole.set(key, l.role)
  })
  const remove = (i) => onChange(linksPatch(links.filter((_, k) => k !== i)))
  const keys = shown.map(String)
  const reorder = useDragReorder(
    keys,
    // 숨긴 연결은 순서 바꾸기에서 빠지므로 뒤에 그대로 붙임
    (order) => onChange(linksPatch([...order.map((k) => links[Number(k)]), ...links.filter((_, i) => !shown.includes(i))])),
    { axis: compact ? 'x' : 'y' },
  )
  const canMove = shown.length > 1
  const mateRows = (mates ?? []).map((x) => ({ ...x, role: cardRole(x.role, x.docId, library) || dupRole.get(x.id) || dupRole.get(x.docId) || '' }))
  const any = shown.length > 0 || mateRows.length > 0
  return (
    <div className={`border-b border-ink-100 px-3 py-1.5 text-xs ${compact ? 'flex flex-wrap items-center gap-x-3 gap-y-1' : ''}`}>
      {memo.inst && <DocRolePicker memo={memo} docId={docId} library={library} onChange={onChange} onSetDocType={onSetDocType} onSetDocRoles={onSetDocRoles} compact={compact} />}
      {any && (
        <ul className={compact ? 'contents' : 'mb-1 flex flex-col gap-1'}>
          {mateRows.map((x) => (
            <li key={`mate-${x.docId}-${x.id}`} className={`flex items-center gap-1.5 ${compact ? 'max-w-full min-w-0 sm:max-w-[28rem]' : ''}`}>
              <button
                onClick={() => onOpen({ id: x.docId, name: x.docName, page: x.page, item: x.id, itemName: x.tag, role: x.role, rect: x.rect })}
                className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md bg-brand-50 px-2 py-1 text-left text-brand-700 hover:bg-brand-100"
                title="같은 카드가 있는 도면 미리보기 (카드 가져오기로 맞춘 카드라 따로 연결하지 않아도 보여요)"
              >
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 text-brand-600" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-label="같은 카드">
                  <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" />
                </svg>
                {x.role ? (
                  <span className="shrink-0 rounded-md bg-surface px-1.5 py-px text-[11px] font-semibold text-brand-800 ring-1 ring-brand-200">{x.role}</span>
                ) : (
                  <span className="shrink-0 rounded-md px-1.5 py-px text-[11px] text-ink-400 ring-1 ring-ink-200" title="그 카드에서 '이 도면' 구분을 고르면 여기 보여요">
                    구분 없음
                  </span>
                )}
                {x.here ? (
                  <span className="truncate font-medium">이 도면</span>
                ) : library?.aliases?.[x.docId] ? (
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{library.aliases[x.docId]}</span>
                    <span className="block truncate text-[11px] text-ink-400" title={x.docName}>
                      {x.docName}
                    </span>
                  </span>
                ) : (
                  <span className="truncate font-medium">{x.docName}</span>
                )}
                {x.page > 1 && <span className="shrink-0 text-brand-500">{x.page}쪽</span>}
                <svg viewBox="0 0 24 24" className="ml-auto h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </button>
            </li>
          ))}
          {shown.map((i) => {
            const l = links[i]
            const mark = reorder.markOf(String(i))
            return (
            <li
              key={`${l.photo ?? l.id}-${i}`}
              {...(canMove ? reorder.itemProps(String(i)) : {})}
              className={`group relative flex items-center gap-1.5 ${compact ? 'max-w-full min-w-0 sm:max-w-[28rem]' : ''} ${reorder.drag?.key === String(i) ? 'opacity-50' : ''}`}
            >
              {mark && (
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute z-10 rounded-full bg-brand-600 ${
                    compact
                      ? `inset-y-0 w-[3px] ${mark === 'before' ? '-left-[7px]' : '-right-[7px]'}`
                      : `inset-x-0 h-[3px] ${mark === 'before' ? '-top-[3px]' : '-bottom-[3px]'}`
                  }`}
                />
              )}
              {canMove && (
                <span
                  {...reorder.handleProps(String(i))}
                  className="flex h-6 w-3.5 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-ink-300 hover:bg-ink-100 hover:text-ink-600 pointer-coarse:w-5"
                  title="끌어서 순서 바꾸기"
                  aria-hidden="true"
                >
                  <svg viewBox="0 0 8 14" className="h-3.5 w-2" fill="currentColor">
                    <circle cx="2" cy="2" r="1.2" />
                    <circle cx="6" cy="2" r="1.2" />
                    <circle cx="2" cy="7" r="1.2" />
                    <circle cx="6" cy="7" r="1.2" />
                    <circle cx="2" cy="12" r="1.2" />
                    <circle cx="6" cy="12" r="1.2" />
                  </svg>
                </span>
              )}
              {l.photo ? (
                <button
                  onClick={() => onOpen(l)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md bg-brand-50 px-2 py-1 text-left text-brand-700 hover:bg-brand-100"
                  title="이 사진 크게 보기"
                >
                  {l.role && <span className="shrink-0 rounded-md bg-surface px-1.5 py-px text-[11px] font-semibold text-brand-800 ring-1 ring-brand-200">{l.role}</span>}
                  <LinkThumb id={l.photo} />
                  <span className="truncate font-medium">{l.name || '사진'}</span>
                </button>
              ) : (
              <button
                onClick={() => onOpen(l)}
                className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md bg-brand-50 px-2 py-1 text-left text-brand-700 hover:bg-brand-100"
                title={l.item ? '이 도면 미리보기 (파일 열기 버튼으로 탭을 열고 그 박스로 가요)' : '이 도면 미리보기 (파일 열기 버튼으로 탭 열기)'}
              >
                {l.role && <span className="shrink-0 rounded-md bg-surface px-1.5 py-px text-[11px] font-semibold text-brand-800 ring-1 ring-brand-200">{l.role}</span>}
                {library?.aliases?.[l.id] ? (
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{library.aliases[l.id]}</span>
                    <span className="block truncate text-[11px] text-ink-400" title={l.name}>
                      {l.name}
                    </span>
                  </span>
                ) : (
                  <span className="truncate font-medium">{l.name}</span>
                )}
                {l.page > 1 && <span className="shrink-0 text-brand-500">{l.page}쪽</span>}
                {l.item && (
                  <span className="flex min-w-0 shrink items-center gap-1 rounded-md bg-surface px-1.5 py-px text-[11px] text-brand-700 ring-1 ring-brand-200" title={`이 도면의 "${l.itemName}" 박스로 가요`}>
                    <BoxIcon className="h-3 w-3 shrink-0" />
                    <span className="truncate">{l.itemName || '박스'}</span>
                  </span>
                )}
                <svg viewBox="0 0 24 24" className="ml-auto h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </button>
              )}
              <button onClick={() => onPick(i)} className="shrink-0 rounded-md px-1 py-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700" title="바꾸기" aria-label="바꾸기">
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" />
                </svg>
              </button>
              <button onClick={() => remove(i)} className="shrink-0 rounded-md px-1 py-1 text-ink-400 hover:bg-danger-50 hover:text-danger-600" title="연결 해제" aria-label="연결 해제">
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </li>
            )
          })}
        </ul>
      )}
      <button onClick={() => onPick()} className="flex items-center gap-1 py-0.5 text-ink-500 hover:text-ink-800" title="Hook-up, 데이터시트 같은 관련 도면이나 사진 연결">
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" />
        </svg>
        {any ? '관련 도면 더 연결' : '관련 도면 연결'}
      </button>
    </div>
  )
}

// Equipment 카드가 놓인 이 도면의 구분 (P&ID, Location …). 같은 카드의 관련 도면 목록에 이 이름으로 보임.
// 처음 고르면 이 도면 기본값(library.docTypes)이 되어 이 도면의 다른 카드도 따름. 기본값과 다르게 고르면 이 카드만.
// 고른 것을 다시 누르면 이 카드는 '구분 없음'
function DocRolePicker({ memo, docId, library, onChange, onSetDocType, onSetDocRoles, compact }) {
  const roles = docRoleList(library?.docRoles)
  const base = library?.docTypes?.[docId] ?? ''
  const mine = cardRole(memo.docRole, docId, library)
  const [adding, setAdding] = useState(false)
  const options = mine && !roles.includes(mine) ? [...roles, mine] : roles
  const pick = (r) => {
    if (r === mine) return onChange({ docRole: '' })
    if (!base && onSetDocType) {
      onSetDocType(r)
      if (memo.docRole !== undefined) onChange({ docRole: undefined })
    } else if (r === base) onChange({ docRole: undefined })
    else onChange({ docRole: r })
  }
  const add = (value) => {
    setAdding(false)
    const name = value.trim().slice(0, 30)
    if (!name) return
    if (!roles.includes(name)) onSetDocRoles?.([...roles, name])
    if (name !== mine) pick(name)
  }
  return (
    <div className={`flex flex-wrap items-center gap-1 ${compact ? '' : 'mb-1.5'}`} role="group" aria-label="이 도면 구분">
      <span
        className="mr-0.5 text-[11px] font-semibold text-ink-500"
        title="이 카드가 있는 도면이 무엇인지 (같은 카드를 가져온 다른 도면의 관련 도면 목록에 이 이름으로 보여요)"
      >
        이 도면
      </span>
      {options.map((r) => {
        const on = r === mine
        return (
          <button
            key={r}
            type="button"
            aria-pressed={on}
            onClick={() => pick(r)}
            title={on ? '다시 누르면 이 카드는 구분 없음' : base ? (r === base ? '이 도면 기본 구분으로' : '이 카드만 이 구분으로') : '이 도면 구분으로 (이 도면의 다른 카드도 따라요)'}
            className={`rounded-full px-2 py-px text-[11px] font-medium ${on ? 'bg-ink-800 text-surface' : 'text-ink-600 ring-1 ring-ink-200 hover:bg-ink-100'}`}
          >
            {r}
          </button>
        )
      })}
      {onSetDocRoles &&
        (adding ? (
          <input
            autoFocus
            maxLength={30}
            size={8}
            placeholder="새 구분"
            aria-label="새 구분 이름"
            onBlur={(e) => add(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.blur()
              } else if (e.key === 'Escape') {
                e.stopPropagation()
                setAdding(false)
              }
            }}
            className="rounded-full border border-ink-200 bg-surface px-2 py-px text-[11px] text-ink-800 outline-none focus:border-brand-500"
          />
        ) : (
          <button type="button" onClick={() => setAdding(true)} className="rounded-full px-1.5 py-px text-[11px] text-ink-400 hover:bg-ink-100 hover:text-ink-700" title="구분 더하기 (모든 도면 공통)">
            +
          </button>
        ))}
    </div>
  )
}

// 사진 연결의 작은 그림
function LinkThumb({ id }) {
  const url = useImageUrl(id)
  return (
    <span className="grid h-6 w-8 shrink-0 place-items-center overflow-hidden rounded-md bg-surface ring-1 ring-brand-200">
      {url ? (
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : (
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-brand-400" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="M3 16l5-5 4 4 3-3 6 6" />
        </svg>
      )}
    </span>
  )
}

// ---------- 이슈 ----------
// Issue 체크 + 이슈 글 목록. 이슈마다 Clear 체크, 모두 clear 되면 Issue 체크도 꺼짐.
// 글은 지우지 않고 '이슈 기록'으로 남김 (적은 날·clear 한 날)
export function IssueFields({ memo, onChange, compact = false }) {
  const win = useWin() // 새 창으로 띄운 카드 안이면 그 창에 묻기
  const inst = memo.inst
  const on = hasIssue(inst)
  const open = openIssues(inst)
  const past = clearedIssues(inst)
  const [draft, setDraft] = useState('')
  const [showPast, setShowPast] = useState(false)
  const [editing, setEditing] = useState(null) // 고치는 이슈 id
  const set = (next) => onChange({ inst: next })

  const add = () => {
    if (!draft.trim()) return
    set(addIssue(inst, draft))
    setDraft('')
  }
  const toggleFlag = () => {
    if (on && open.length && !win.confirm(`열린 이슈 ${open.length}개를 모두 Clear 로 표시할까요?\n이슈 글은 기록으로 남아요.`)) return
    set(setIssueFlag(inst, !on))
  }

  const label = 'text-[11px] font-semibold tracking-wide text-ink-500'
  return (
    <div className={`flex flex-col gap-1.5 border-b border-ink-100 px-3 ${compact ? 'py-1.5' : 'py-2'} ${on ? 'bg-danger-50/40' : ''}`}>
      <div className="flex items-center gap-2">
        <label className="flex cursor-pointer items-center gap-2">
          <span className={`${label} ${compact ? '' : 'w-20'} shrink-0`}>Issue</span>
          <input type="checkbox" checked={on} onChange={toggleFlag} className="h-4 w-4 accent-danger-600" aria-label="Issue 체크" />
          {on && (
            <span className="rounded-full bg-danger-600 px-2 py-px text-[11px] font-semibold text-white tabular-nums">
              {open.length ? `열림 ${open.length}` : '적을 이슈 없음'}
            </span>
          )}
        </label>
        {past.length > 0 && (
          <button
            type="button"
            onClick={() => setShowPast((v) => !v)}
            aria-expanded={showPast}
            className="ml-auto rounded-md px-1.5 py-0.5 text-[11px] text-ink-500 hover:bg-ink-100 hover:text-ink-800"
            title="Clear 한 이슈 기록 보기"
          >
            이슈 기록 {past.length} {showPast ? '▴' : '▾'}
          </button>
        )}
      </div>
      {on && (
        <>
          {open.length > 0 && (
            <ul className={`flex max-h-48 flex-col gap-1 overflow-y-auto ${compact ? '' : 'pl-[5.5rem]'}`} aria-label="열린 이슈">
              {open.map((x) => (
                <li key={x.id} className="flex items-start gap-2 rounded-md bg-surface px-2 py-1 ring-1 ring-danger-200">
                  <input
                    type="checkbox"
                    checked={false}
                    onChange={() => set(clearIssue(inst, x.id, true))}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-ok-600"
                    aria-label={`Clear: ${x.text}`}
                    title="Clear 로 표시"
                  />
                  {editing === x.id ? (
                    <textarea
                      autoFocus
                      defaultValue={x.text}
                      rows={2}
                      onBlur={(e) => {
                        const t = e.target.value.trim()
                        if (t && t !== x.text) set(editIssue(inst, x.id, t))
                        setEditing(null)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault()
                          e.currentTarget.blur()
                        }
                        if (e.key === 'Escape') {
                          e.stopPropagation()
                          setEditing(null)
                        }
                      }}
                      className="min-w-0 flex-1 resize-none rounded-md border border-ink-200 px-1.5 py-0.5 text-xs outline-none focus:border-brand-500"
                      aria-label="이슈 고치기"
                    />
                  ) : (
                    <button type="button" onClick={() => setEditing(x.id)} className="min-w-0 flex-1 text-left text-xs whitespace-pre-wrap text-ink-800" title="눌러서 고치기">
                      {x.text}
                    </button>
                  )}
                  <span className="shrink-0 pt-px text-[10px] text-ink-400 tabular-nums">{fmtIssueDay(x.at)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className={`flex items-center gap-1.5 ${compact ? '' : 'pl-[5.5rem]'}`}>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  add()
                }
              }}
              placeholder="이슈 적고 Enter (예: 케이블 길이 부족)"
              autoFocus={on && !open.length}
              className="min-w-0 flex-1 rounded-md border border-ink-200 px-2 py-1 text-xs outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
              aria-label="새 이슈"
            />
            <button type="button" onClick={add} disabled={!draft.trim()} className="shrink-0 rounded-md bg-ink-800 px-2 py-1 text-xs font-medium text-surface hover:bg-ink-700 disabled:opacity-40">
              추가
            </button>
          </div>
        </>
      )}
      {showPast && past.length > 0 && (
        <ul className={`flex max-h-40 flex-col gap-1 overflow-y-auto ${compact ? '' : 'pl-[5.5rem]'}`} aria-label="이슈 기록">
          {[...past].sort((a, b) => b.clear - a.clear).map((x) => (
            <li key={x.id} className="flex items-start gap-2 rounded-md bg-ink-50 px-2 py-1">
              <input
                type="checkbox"
                checked
                onChange={() => set(clearIssue(inst, x.id, false))}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-ok-600"
                aria-label={`다시 열기: ${x.text}`}
                title="체크를 풀면 다시 열린 이슈가 돼요"
              />
              <span className="min-w-0 flex-1 text-xs whitespace-pre-wrap text-ink-500 line-through decoration-ink-300">{x.text}</span>
              <span className="shrink-0 pt-px text-[10px] text-ink-400 tabular-nums" title="적은 날 → Clear 한 날">
                {fmtIssueDay(x.at)} → {fmtIssueDay(x.clear)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
