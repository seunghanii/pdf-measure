// 사진첩 해시태그: 태그 고치기 창, 태그 칩 줄(누르면 그 태그로 거르기)
import { useState } from 'react'
import Dialog from './Dialog'
import { parseTags } from '../lib/album'

// 검색 글에 "#태그" 가 들어 있는지 / 넣고 빼기
const tokens = (q) => q.split(/\s+/).filter(Boolean)
export const hasTagQuery = (q, tag) => tokens(q).some((t) => t.toLowerCase() === `#${tag}`.toLowerCase())
export const toggleTagQuery = (q, tag) =>
  hasTagQuery(q, tag)
    ? tokens(q)
        .filter((t) => t.toLowerCase() !== `#${tag}`.toLowerCase())
        .join(' ')
    : [...tokens(q), `#${tag}`].join(' ')

// 자주 쓴 태그 줄. 누르면 검색에 넣고 빼기
export function TagBar({ tags, query, onQuery, max = 24, className = '' }) {
  const [all, setAll] = useState(false)
  if (!tags.length) return null
  const shown = all ? tags : tags.slice(0, max)
  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {shown.map(({ tag, n }) => {
        const on = hasTagQuery(query, tag)
        return (
          <button
            key={tag}
            type="button"
            onClick={() => onQuery(toggleTagQuery(query, tag))}
            aria-pressed={on}
            className={`rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors pointer-coarse:py-1.5 ${on ? 'bg-brand-600 text-white' : 'bg-ink-100 text-ink-600 hover:bg-ink-200'}`}
          >
            #{tag}
            <span className={`ml-1 tabular-nums ${on ? 'text-white/70' : 'text-ink-400'}`}>{n}</span>
          </button>
        )
      })}
      {tags.length > max && (
        <button type="button" onClick={() => setAll((v) => !v)} className="rounded-full px-2 py-0.5 text-xs text-brand-700 hover:bg-brand-50">
          {all ? '접기' : `+${tags.length - max}`}
        </button>
      )}
    </div>
  )
}

// 태그 고치기. photos 가 한 장이면 그 사진 태그를 바로 고치고, 여러 장이면 더할 태그와 모두에서 뺄 태그를 고름
// onSave({ add, remove }) (한 장이면 tags 도)
export function TagDialog({ photos, known, onClose, onSave }) {
  const single = photos.length === 1
  const [tags, setTags] = useState(single ? (photos[0].tags ?? []) : [])
  const [remove, setRemove] = useState([])
  const [draft, setDraft] = useState('')
  const present = single ? [] : [...new Set(photos.flatMap((p) => p.tags ?? []))]
  const add = (text) => {
    const next = parseTags(text)
    if (!next.length) return
    setTags((t) => {
      const have = new Set(t.map((x) => x.toLowerCase()))
      return [...t, ...next.filter((x) => !have.has(x.toLowerCase()))]
    })
    setRemove((r) => r.filter((x) => !next.some((n) => n.toLowerCase() === x.toLowerCase())))
  }
  const commitDraft = () => {
    add(draft)
    setDraft('')
  }
  const finalTags = () => [...tags, ...parseTags(draft)]
  const suggestions = known
    .filter(({ tag }) => !tags.some((t) => t.toLowerCase() === tag.toLowerCase()) && (!draft.trim() || tag.toLowerCase().includes(draft.replace(/^#/, '').trim().toLowerCase())))
    .slice(0, 16)

  return (
    <Dialog
      as="form"
      onClose={onClose}
      label="사진 태그"
      panelProps={{
        onSubmit: (e) => {
          e.preventDefault()
          const all = finalTags()
          onSave(single ? { tags: all } : { add: all, remove })
        },
      }}
      className="w-full max-w-md rounded-2xl bg-surface p-5 shadow-xl"
    >
      <h3 className="text-lg font-semibold">{single ? '태그' : `사진 ${photos.length}장에 태그`}</h3>
      <p className="mt-1 text-sm text-ink-500">Tag. No·시스템·종류처럼 찾을 때 쓸 말을 붙여 두세요. 띄어쓰기·쉼표·Enter 로 나눠요.</p>
      <div className="mt-3 flex min-h-11 flex-wrap items-center gap-1.5 rounded-lg border border-ink-300 bg-surface px-2 py-1.5 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-100">
        {tags.map((t) => (
          <span key={t} className="flex items-center gap-1 rounded-full bg-brand-50 py-0.5 pr-1 pl-2.5 text-xs font-medium text-brand-700 ring-1 ring-brand-200">
            #{t}
            <button
              type="button"
              onClick={() => setTags((x) => x.filter((y) => y !== t))}
              aria-label={`${t} 빼기`}
              className="rounded-full px-1 text-brand-500 hover:bg-brand-100 hover:text-brand-800"
            >
              ✕
            </button>
          </span>
        ))}
        <input
          autoFocus
          value={draft}
          onChange={(e) => {
            const v = e.target.value
            // 띄어쓰기·쉼표를 치면 그 앞까지 태그로
            if (/[\s,]$/.test(v)) {
              add(v)
              setDraft('')
            } else setDraft(v)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && draft.trim()) {
              e.preventDefault()
              commitDraft()
            } else if (e.key === 'Backspace' && !draft && tags.length) setTags((t) => t.slice(0, -1))
          }}
          placeholder={tags.length ? '' : '#FT-1001 #명판'}
          className="min-w-24 flex-1 bg-transparent py-1 text-sm text-ink-800 outline-none"
        />
      </div>
      {suggestions.length > 0 && (
        <div className="mt-3">
          <div className="text-xs font-medium text-ink-500">쓰던 태그</div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {suggestions.map(({ tag }) => (
              <button
                key={tag}
                type="button"
                onClick={() => {
                  add(tag)
                  setDraft('')
                }}
                className="rounded-full bg-ink-100 px-2.5 py-0.5 text-xs text-ink-600 hover:bg-ink-200 pointer-coarse:py-1.5"
              >
                + #{tag}
              </button>
            ))}
          </div>
        </div>
      )}
      {present.length > 0 && (
        <div className="mt-3">
          <div className="text-xs font-medium text-ink-500">고른 사진에 있는 태그 (누르면 모두에서 빼요)</div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {present.map((t) => {
              const off = remove.includes(t)
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setRemove((r) => (off ? r.filter((x) => x !== t) : [...r, t]))}
                  aria-pressed={off}
                  className={`rounded-full px-2.5 py-0.5 text-xs pointer-coarse:py-1.5 ${off ? 'bg-danger-50 text-danger-600 line-through ring-1 ring-danger-200' : 'bg-ink-100 text-ink-600 hover:bg-ink-200'}`}
                >
                  #{t}
                </button>
              )
            })}
          </div>
        </div>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-ink-600 hover:bg-ink-100">
          취소
        </button>
        <button type="submit" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-press">
          저장
        </button>
      </div>
    </Dialog>
  )
}
