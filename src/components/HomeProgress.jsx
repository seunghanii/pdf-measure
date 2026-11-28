// 홈 Equipment '진척 현황': 상태별 계기 수·비율을 전체, 시스템(KKS 앞 5글자)별, 도면별로.
// 시스템·전체는 계기 기준(같은 Tag. No 는 하나, 가장 앞선 상태), 도면별은 그 도면의 카드 기준. 규칙은 lib/progress.js
import { useMemo, useState } from 'react'
import { INST_STATUSES, tint } from '../lib/instrument'
import { compareKeys, groupCounts, missingTags, systemOf, totals, uniqueEquip } from '../lib/progress'

const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0)
const DONE = 'checked'

function Bar({ counts, total, className = 'h-2.5' }) {
  return (
    <div className={`flex overflow-hidden rounded-full bg-ink-100 ${className}`} role="img" aria-label={INST_STATUSES.map((s) => `${s.label} ${counts.get(s.id) ?? 0}`).join(', ')}>
      {INST_STATUSES.map((s) => {
        const n = counts.get(s.id) ?? 0
        return n ? <span key={s.id} style={{ width: `${(n / total) * 100}%`, background: s.color }} title={`${s.label} ${n}`} /> : null
      })}
    </div>
  )
}

const SORTS = [
  { id: 'name', label: '이름순' },
  { id: 'low', label: '진척 낮은 순' },
  { id: 'high', label: '진척 높은 순' },
  { id: 'many', label: '많은 순' },
]

export default function HomeProgress({ all, listRows, onPickGroup, onShowMissing }) {
  const [by, setBy] = useState('sys') // 'sys' | 'doc'
  const [sort, setSort] = useState('name')
  const [query, setQuery] = useState('')

  const equip = useMemo(() => uniqueEquip(all), [all])
  const total = useMemo(() => totals(equip), [equip])
  const missing = useMemo(() => missingTags(listRows, all), [listRows, all])

  const sysRows = useMemo(() => {
    const groups = new Map(groupCounts(equip, (u) => systemOf(u.tag)).map((g) => [g.key, { ...g, label: g.key, list: 0, missing: 0 }]))
    const blank = (k) => ({ key: k, label: k, total: 0, counts: new Map(), issues: 0, list: 0, missing: 0 })
    for (const r of listRows) {
      const k = systemOf(r.tag)
      if (!groups.has(k)) groups.set(k, blank(k))
      groups.get(k).list++
    }
    for (const r of missing) groups.get(systemOf(r.tag)).missing++
    return [...groups.values()]
  }, [equip, listRows, missing])

  const docRows = useMemo(() => {
    const names = new Map(all.map((r) => [r.docId, r.docName]))
    return groupCounts(all, (r) => r.docId).map((g) => ({ ...g, label: names.get(g.key) ?? '' }))
  }, [all])

  const rows = useMemo(() => {
    const q = query.trim().toUpperCase()
    const src = (by === 'sys' ? sysRows : docRows).filter((g) => !q || g.label.toUpperCase().includes(q))
    const share = (g) => (g.total ? (g.counts.get(DONE) ?? 0) / g.total : -1)
    const byName = (a, b) => compareKeys(a.label, b.label)
    const cmp = { name: byName, low: (a, b) => share(a) - share(b) || byName(a, b), high: (a, b) => share(b) - share(a) || byName(a, b), many: (a, b) => b.total - a.total || byName(a, b) }[sort]
    return [...src].sort(cmp)
  }, [by, sysRows, docRows, sort, query])

  const exportXlsx = async () => {
    const { downloadXlsx, today } = await import('../lib/xlsxWrite')
    const head = (first, extra = []) => [first, '계기 수', ...INST_STATUSES.map((s) => s.label), 'Loop Check %', 'Issue', ...extra]
    const line = (g) => [g.label, g.total, ...INST_STATUSES.map((s) => g.counts.get(s.id) ?? 0), { pct: g.total ? (g.counts.get(DONE) ?? 0) / g.total : 0 }, g.issues]
    const sorted = (list) => [...list].sort((a, b) => compareKeys(a.label, b.label))
    downloadXlsx(
      [
        {
          name: '전체',
          head: ['상태', '계기 수', '비율'],
          rows: [
            ...INST_STATUSES.map((s) => [{ v: s.label, fill: tint(s.color) }, total.counts.get(s.id) ?? 0, { pct: total.total ? (total.counts.get(s.id) ?? 0) / total.total : 0 }]),
            [{ v: '합계', bold: true }, { v: total.total, bold: true }, ''],
            ['Inst list', listRows.length, ''],
            ['카드 없는 Tag', missing.length, ''],
          ],
          widths: [18, 10, 10],
        },
        { name: '시스템별', head: head('시스템', ['Inst list', '카드 없음']), rows: sorted(sysRows).map((g) => [...line(g), g.list, g.missing]), widths: [12, 9, 13, 10, 13, 12, 11, 13, 7, 9, 10] },
        { name: '도면별', head: head('도면'), rows: sorted(docRows).map(line), widths: [40, 9, 13, 10, 13, 12, 11, 13, 7] },
      ],
      `Equipment_진척_${today()}.xlsx`,
    )
  }

  const seg = (on) => `rounded-[10px] px-3 py-1 text-sm font-medium transition-colors pointer-coarse:py-2 ${on ? 'bg-surface text-ink-900 shadow-xs' : 'text-ink-500 hover:text-ink-800'}`

  if (!all.length)
    return (
      <div className="rounded-xl bg-surface px-4 py-12 text-center text-sm text-ink-500 shadow-xs ring-1 ring-ink-200">
        아직 Equipment 가 없어요. 도면에 Equipment 박스를 만들면 진척이 여기에 보여요.
      </div>
    )

  const doneN = total.counts.get(DONE) ?? 0
  return (
    <div className="flex min-h-0 flex-col gap-4">
      {/* 전체 */}
      <section className="rounded-xl bg-surface p-4 shadow-xs ring-1 ring-ink-200">
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
          <div>
            <span className="text-2xl font-semibold text-ink-900 tabular-nums">{total.total.toLocaleString()}</span>
            <span className="ml-1 text-sm text-ink-500">계기</span>
          </div>
          <div className="text-sm text-ink-500">
            Loop Check 완료 <b className="font-semibold text-ok-700 tabular-nums">{pct(doneN, total.total)}%</b>
            <span className="ml-1 tabular-nums">({doneN.toLocaleString()})</span>
          </div>
          {listRows.length > 0 && (
            <div className="text-sm text-ink-500">
              Inst list <b className="font-semibold text-ink-800 tabular-nums">{listRows.length.toLocaleString()}</b>
              {missing.length > 0 && (
                <button onClick={() => onShowMissing(null)} className="ml-2 rounded-md px-1.5 py-0.5 font-medium text-warn-700 ring-1 ring-warn-200 hover:bg-warn-50">
                  카드 없는 Tag <span className="tabular-nums">{missing.length.toLocaleString()}</span> →
                </button>
              )}
            </div>
          )}
          <button onClick={exportXlsx} className="ml-auto flex items-center gap-1.5 rounded-lg border border-ink-200 bg-surface px-3 py-1.5 text-sm font-medium text-ink-700 shadow-xs hover:bg-ink-50 pointer-coarse:py-2.5">
            진척 엑셀로 받기
          </button>
        </div>
        <Bar counts={total.counts} total={total.total} className="mt-3 h-3.5" />
        <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-3 lg:grid-cols-6">
          {INST_STATUSES.map((s) => (
            <li key={s.id} className="flex min-w-0 items-center gap-1.5">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-ink-600">{s.label}</span>
              <span className="font-medium text-ink-900 tabular-nums">{(total.counts.get(s.id) ?? 0).toLocaleString()}</span>
              <span className="w-9 text-right text-xs text-ink-400 tabular-nums">{pct(total.counts.get(s.id) ?? 0, total.total)}%</span>
            </li>
          ))}
          {total.issues > 0 && (
            <li className="flex min-w-0 items-center gap-1.5">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-danger-600" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-danger-700">Issue</span>
              <span className="font-medium text-danger-700 tabular-nums">{total.issues}</span>
              <span className="w-9" />
            </li>
          )}
        </ul>
      </section>

      {/* 시스템별 / 도면별 */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl bg-ink-100 p-0.5" role="tablist" aria-label="묶는 기준">
          <button role="tab" aria-selected={by === 'sys'} onClick={() => setBy('sys')} className={seg(by === 'sys')}>
            시스템별 <span className="text-xs text-ink-400 tabular-nums">{sysRows.length}</span>
          </button>
          <button role="tab" aria-selected={by === 'doc'} onClick={() => setBy('doc')} className={seg(by === 'doc')}>
            도면별 <span className="text-xs text-ink-400 tabular-nums">{docRows.length}</span>
          </button>
        </div>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={by === 'sys' ? '시스템 찾기 (예: 02LAC)' : '도면 찾기'}
          aria-label={by === 'sys' ? '시스템 찾기' : '도면 찾기'}
          className="w-full min-w-0 rounded-lg border border-ink-300 bg-surface px-3 py-1.5 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200 sm:w-56"
        />
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="정렬" className="rounded-full border border-ink-200 bg-surface px-3 py-1 text-sm text-ink-700">
          {SORTS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      <div className="min-h-0 overflow-auto rounded-xl bg-surface shadow-xs ring-1 ring-ink-200">
        <table className="w-full min-w-[52rem] border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-ink-50 text-left text-xs text-ink-500">
            <tr>
              <th className="px-4 py-2 font-semibold">{by === 'sys' ? '시스템' : '도면'}</th>
              <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">{by === 'sys' ? '계기' : '카드'}</th>
              <th className="w-[22%] min-w-36 px-3 py-2 font-semibold">진척</th>
              {INST_STATUSES.map((s) => (
                <th key={s.id} className="px-2 py-2 text-right font-semibold whitespace-nowrap" title={s.label}>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full" style={{ background: s.color }} aria-hidden="true" />
                    {s.label}
                  </span>
                </th>
              ))}
              <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">Loop Check</th>
              {by === 'sys' && listRows.length > 0 && <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">Inst list</th>}
              {by === 'sys' && listRows.length > 0 && <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">카드 없음</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((g) => (
              <tr
                key={g.key}
                onClick={() => g.total && onPickGroup({ type: by, key: g.key, label: g.label })}
                className={`border-t border-ink-100 ${g.total ? 'cursor-pointer hover:bg-brand-50/50' : ''}`}
                title={g.total ? '누르면 이 Equipment 목록 보기' : undefined}
              >
                <td className={`max-w-[18rem] truncate px-4 py-2 ${by === 'sys' ? 'font-mono text-[13px]' : ''} text-ink-900`}>{g.label}</td>
                <td className="px-3 py-2 text-right font-medium text-ink-900 tabular-nums">{g.total.toLocaleString()}</td>
                <td className="min-w-36 px-3 py-2">{g.total ? <Bar counts={g.counts} total={g.total} /> : <span className="text-xs text-ink-400">카드 없음</span>}</td>
                {INST_STATUSES.map((s) => {
                  const n = g.counts.get(s.id) ?? 0
                  return (
                    <td key={s.id} className={`px-2 py-2 text-right tabular-nums ${n ? 'text-ink-700' : 'text-ink-300'}`}>
                      {n || '·'}
                    </td>
                  )
                })}
                <td className="px-3 py-2 text-right font-semibold text-ok-700 tabular-nums">{g.total ? `${pct(g.counts.get(DONE) ?? 0, g.total)}%` : ''}</td>
                {by === 'sys' && listRows.length > 0 && <td className="px-3 py-2 text-right text-ink-600 tabular-nums">{g.list || ''}</td>}
                {by === 'sys' && listRows.length > 0 && (
                  <td className="px-3 py-2 text-right">
                    {g.missing > 0 && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          onShowMissing(g.key)
                        }}
                        className="rounded-md px-1.5 py-0.5 font-medium text-warn-700 tabular-nums hover:bg-warn-50"
                        title="카드 없는 Tag 보기"
                      >
                        {g.missing} →
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-1 text-xs text-pretty text-ink-400">
        시스템은 Tag. No 앞 다섯 글자(호기 + KKS 시스템, 예: 02LAC)예요. 전체·시스템별은 같은 Tag. No 를 하나로 세고 가장 앞선 상태를 써요. 도면별은 그 도면의 카드 수예요. 줄을 누르면 그 Equipment 목록으로 가요.
      </p>
    </div>
  )
}
