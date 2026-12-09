// 엑셀 필터 목록 (값 찾기, (모두 선택), 값마다 체크, 확인·취소). 첨부 엑셀 표와 Equipment 목록이 같이 씀.
// values: [[값, 개수]] (보일 순서 그대로). picked: 고른 값 Set | null(전부). onApply(Set | null: 전부 고름 = 필터 없음)
// sort: { dir: 1 | -1 | 0, onSort(dir) } 를 주면 위에 '오름차순·내림차순' 단추 (Equipment 목록)
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useWin } from '../lib/win'

const NONE = []
const MAX_SHOWN = 500 // 값이 아주 많으면 (Tag 수천 개) 앞쪽만 그리고 찾기로 좁히게

export default function ValueFilterMenu({ title, values: vals, picked, pos, blank = '(빈 칸)', sort, className = '', onApply, onClose }) {
  const values = vals ?? NONE // null: 정렬만 (값 목록 없음)
  const win = useWin()
  const ref = useRef(null)
  const [q, setQ] = useState('')
  const [checked, setChecked] = useState(() => new Set(picked ? values.map(([v]) => v).filter((v) => picked.has(v)) : values.map(([v]) => v)))
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return t ? values.filter(([v]) => (v || blank).toLowerCase().includes(t)) : values
  }, [values, q, blank])
  const allOn = shown.length > 0 && shown.every(([v]) => checked.has(v))

  useEffect(() => {
    const down = (e) => {
      if (!ref.current?.contains(e.target)) onClose()
    }
    const key = (e) => e.key === 'Escape' && onClose()
    win.addEventListener('pointerdown', down, true)
    win.addEventListener('keydown', key)
    return () => {
      win.removeEventListener('pointerdown', down, true)
      win.removeEventListener('keydown', key)
    }
  }, [win, onClose])

  const toggle = (v) =>
    setChecked((s) => {
      const n = new Set(s)
      if (n.has(v)) n.delete(v)
      else n.add(v)
      return n
    })
  const toggleAll = () =>
    setChecked((s) => {
      const n = new Set(s)
      for (const [v] of shown) {
        if (allOn) n.delete(v)
        else n.add(v)
      }
      return n
    })
  const apply = () => {
    // 찾기 중이면 엑셀처럼 찾은 값 안에서 고른 것만
    const keep = q.trim() ? shown.map(([v]) => v).filter((v) => checked.has(v)) : [...checked]
    onApply(keep.length === values.length ? null : new Set(keep))
  }

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={title}
      className={`fixed z-[60] flex max-h-[80vh] w-58 flex-col rounded-lg bg-surface p-2 text-xs text-ink-700 shadow-lg ring-1 ring-ink-200 ${className}`}
      style={{ left: pos.x, ...(pos.y != null ? { top: pos.y } : { bottom: pos.bottom }) }}
    >
      {sort && (
        <div className="mb-1.5 flex flex-col border-b border-ink-100 pb-1.5">
          {[
            [1, '오름차순 정렬', 'A→Z, 1→9'],
            [-1, '내림차순 정렬', 'Z→A, 9→1'],
          ].map(([d, label, hint]) => (
            <button
              key={d}
              onClick={() => sort.onSort(sort.dir === d ? 0 : d)}
              aria-pressed={sort.dir === d}
              className={`flex items-center gap-1.5 rounded-md px-1 py-1 text-left hover:bg-ink-50 ${sort.dir === d ? 'font-semibold text-brand-700' : ''}`}
              title={sort.dir === d ? '한 번 더 누르면 정렬 풀기' : undefined}
            >
              <SortGlyph dir={d} />
              {label}
              <span className="ml-auto text-[10px] font-normal text-ink-400">{sort.dir === d ? '풀기' : hint}</span>
            </button>
          ))}
        </div>
      )}
      {vals && (
        <>
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && apply()}
            placeholder="값 찾기"
            className="mb-1.5 rounded-md bg-surface px-2 py-1 ring-1 ring-ink-200 outline-none focus:ring-brand-400"
          />
          <label className="flex cursor-pointer items-center gap-1.5 rounded-md px-1 py-0.5 hover:bg-ink-50">
            <input type="checkbox" checked={allOn} onChange={toggleAll} />
            <span className="font-medium">{q.trim() ? '(찾은 값 모두 선택)' : '(모두 선택)'}</span>
          </label>
          <div className="max-h-56 overflow-auto border-t border-ink-100 pt-0.5">
            {shown.slice(0, MAX_SHOWN).map(([v, n]) => (
              <label key={v} className="flex cursor-pointer items-center gap-1.5 rounded-md px-1 py-0.5 hover:bg-ink-50">
                <input type="checkbox" checked={checked.has(v)} onChange={() => toggle(v)} />
                <span className={`min-w-0 flex-1 truncate ${v ? '' : 'text-ink-400'}`} title={v || undefined}>
                  {v || blank}
                </span>
                <span className="text-[10px] text-ink-400 tabular-nums">{n}</span>
              </label>
            ))}
            {shown.length > MAX_SHOWN && <div className="px-1 py-1.5 text-ink-400">값이 {shown.length.toLocaleString()}개라 앞 {MAX_SHOWN}개만 보여요. 위 칸에서 찾아 좁혀요.</div>}
            {!shown.length && <div className="px-1 py-2 text-ink-400">찾는 값이 없어요</div>}
          </div>
          <div className="mt-1.5 flex items-center gap-1 border-t border-ink-100 pt-1.5">
            {picked && (
              <button onClick={() => onApply(null)} className="rounded-md px-2 py-0.5 text-ink-500 hover:bg-ink-100" title="이 칸의 필터 풀기">
                필터 풀기
              </button>
            )}
            <span className="flex-1" />
            <button onClick={onClose} className="rounded-md px-2 py-0.5 text-ink-600 hover:bg-ink-100">
              취소
            </button>
            <button onClick={apply} disabled={!checked.size} className="rounded-md bg-brand-600 px-2.5 py-0.5 font-medium text-white hover:bg-brand-press disabled:opacity-40">
              확인
            </button>
          </div>
        </>
      )}
    </div>,
    win.document.body,
  )
}

export const FunnelIcon = ({ size = 9 }) => (
  <svg viewBox="0 0 10 10" width={size} height={size} aria-hidden="true">
    <path d="M1 1.5h8L6 5.2V8.6L4 7.6V5.2z" fill="currentColor" />
  </svg>
)

// 정렬 방향 표시 (1 오름 ↑, -1 내림 ↓, 0 둘 다 옅게)
export const SortGlyph = ({ dir }) => (
  <svg viewBox="0 0 10 12" width="8" height="10" aria-hidden="true" className="shrink-0">
    <path d="M5 1L8.5 5h-7z" fill="currentColor" opacity={dir === 1 ? 1 : dir === -1 ? 0.2 : 0.35} />
    <path d="M5 11L1.5 7h7z" fill="currentColor" opacity={dir === -1 ? 1 : dir === 1 ? 0.2 : 0.35} />
  </svg>
)
