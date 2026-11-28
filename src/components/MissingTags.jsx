// 홈 Equipment '카드 없는 Tag': Inst list 에는 있는데 어느 도면에도 Equipment 카드가 없는 Tag. No 목록.
// 시스템·Type·찾기로 거르고 엑셀로 받기. 카드 태그는 Inst list 찾기 규칙(lookupTag)으로 맞춤 (lib/progress.js)
import { useMemo, useState } from 'react'
import { compareKeys, missingTags, systemOf } from '../lib/progress'
import { keyMatcher, searchKey } from '../lib/textIndex'
import CopyButton from './CopyButton'

const PAGE = 300
const byTag = new Intl.Collator('ko', { numeric: true })
const sortByTag = (rows) => [...rows].sort((a, b) => byTag.compare(a.tag, b.tag))

export default function MissingTags({ all, listRows, initialSys = null, onOpenInstList }) {
  const [sys, setSys] = useState(initialSys ?? '')
  const [kind, setKind] = useState('')
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE)

  const missing = useMemo(() => sortByTag(missingTags(listRows, all)).map((r) => ({ ...r, sys: systemOf(r.tag), _q: searchKey(`${r.tag} ${r.desc} ${r.type}`) })), [listRows, all])
  const systems = useMemo(() => [...new Set(missing.map((r) => r.sys))].sort(compareKeys), [missing])
  const kinds = useMemo(() => [...new Set(missing.map((r) => r.type).filter(Boolean))].sort(), [missing])
  const rows = useMemo(() => {
    const hit = keyMatcher(query)
    return missing.filter((r) => (!sys || r.sys === sys) && (!kind || r.type === kind) && (!hit || hit(r._q)))
  }, [missing, sys, kind, query])

  const exportXlsx = async () => {
    const { downloadXlsx, today } = await import('../lib/xlsxWrite')
    downloadXlsx(
      [
        { name: '카드 없는 Tag', head: ['Tag. No', 'Description', 'Type', '시스템'], rows: rows.map((r) => [r.tag, r.desc, r.type, r.sys]), widths: [20, 40, 8, 10] },
        {
          name: '조건',
          head: ['항목', '값'],
          rows: [['내보낸 날', today()], ['줄 수', rows.length], ['Inst list', listRows.length], ...[['시스템', sys], ['Type', kind], ['찾기', query.trim()]].filter(([, v]) => v)],
          widths: [14, 30],
        },
      ],
      `카드_없는_Tag_${today()}.xlsx`,
    )
  }

  if (!listRows.length)
    return (
      <div className="rounded-xl bg-surface px-4 py-12 text-center text-sm text-ink-500 shadow-xs ring-1 ring-ink-200">
        Inst list 를 올리면 목록에는 있는데 도면에 카드가 없는 Tag. No 를 찾아 드려요.
        <div className="mt-3">
          <button onClick={onOpenInstList} className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-press">
            Inst list setting
          </button>
        </div>
      </div>
    )

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-ink-600">
          Inst list <b className="text-ink-900 tabular-nums">{listRows.length.toLocaleString()}</b>개 중 카드 없음{' '}
          <b className="text-warn-700 tabular-nums">{missing.length.toLocaleString()}</b>개
          {(sys || kind || query.trim()) && <span className="text-ink-400 tabular-nums"> · 보이는 것 {rows.length.toLocaleString()}</span>}
        </span>
        <button onClick={exportXlsx} disabled={!rows.length} className="ml-auto flex items-center gap-1.5 rounded-lg border border-ink-200 bg-surface px-3 py-1.5 text-sm font-medium text-ink-700 shadow-xs hover:bg-ink-50 disabled:opacity-40 pointer-coarse:py-2.5">
          엑셀로 내보내기
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setShown(PAGE)
          }}
          placeholder="Tag. No, Description"
          aria-label="카드 없는 Tag 찾기"
          className="w-full min-w-0 rounded-lg border border-ink-300 bg-surface px-3 py-1.5 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200 sm:w-72"
        />
        <select value={sys} onChange={(e) => setSys(e.target.value)} aria-label="시스템" className="rounded-full border border-ink-200 bg-surface px-3 py-1 text-sm text-ink-700">
          <option value="">시스템 전체</option>
          {systems.map((s) => (
            <option key={s} value={s}>
              {s} ({missing.filter((r) => r.sys === s).length})
            </option>
          ))}
        </select>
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
      <div className="min-h-0 overflow-auto rounded-xl bg-surface shadow-xs ring-1 ring-ink-200">
        {missing.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-ok-700">Inst list 의 모든 Tag. No 에 카드가 있어요.</p>
        ) : rows.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-ink-500">조건에 맞는 Tag 가 없어요.</p>
        ) : (
          <table className="w-full min-w-[36rem] border-collapse text-sm">
            <thead className="sticky top-0 z-10 bg-ink-50 text-left text-xs text-ink-500">
              <tr>
                <th className="px-4 py-2 font-semibold">Tag. No</th>
                <th className="px-3 py-2 font-semibold">Description</th>
                <th className="px-3 py-2 font-semibold">Type</th>
                <th className="px-3 py-2 font-semibold">시스템</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, shown).map((r) => (
                <tr key={r.tag} className="border-t border-ink-100">
                  <td className="px-4 py-1.5">
                    <span className="flex items-center gap-1.5">
                      <span className="font-mono text-[13px] whitespace-nowrap text-ink-900">{r.tag}</span>
                      <CopyButton text={r.tag} label="Tag. No 복사" />
                    </span>
                  </td>
                  <td className="max-w-[24rem] truncate px-3 py-1.5 text-ink-700" title={r.desc}>
                    {r.desc}
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap text-ink-700">{r.type}</td>
                  <td className="px-3 py-1.5 font-mono text-[13px] whitespace-nowrap text-ink-500">{r.sys}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {rows.length > shown && (
          <button onClick={() => setShown((n) => n + PAGE)} className="w-full border-t border-ink-100 py-2.5 text-sm font-medium text-brand-700 hover:bg-brand-50">
            {(rows.length - shown).toLocaleString()}개 더 보기
          </button>
        )}
      </div>
      <p className="px-1 text-xs text-pretty text-ink-400">도면에서 Equipment 박스를 만들고 이 Tag. No 를 넣으면 이 목록에서 빠져요. 복사 단추로 Tag. No 를 바로 붙여 넣을 수 있어요.</p>
    </div>
  )
}
