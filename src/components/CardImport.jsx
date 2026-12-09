// 카드 가져오기: Tag 로 다른 Equipment 카드를 찾아 그 내용을 이 카드로 가져오고, 두 카드를 서로 맞춤 (lib/cardSync.js)
import { useMemo, useState } from 'react'
import Dialog from './Dialog'
import { instRows, statusOf, tagKey } from '../lib/instrument'

const MAX_ROWS = 60

export default function CardImport({ memo, docId, docName, items, otherDocs, library, onImport, onClose }) {
  const [query, setQuery] = useState(() => memo.inst?.tag ?? '')
  const [pick, setPick] = useState(null) // 고른 줄 (확인 단계)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // 모든 카드 줄: 이 도면(지금 항목) + 다른 도면(요약)
  const all = useMemo(() => {
    const rows = []
    for (const r of instRows(items)) if (r.id !== memo.id) rows.push({ ...r, docId, docName, here: true })
    for (const d of otherDocs ?? []) {
      if (d.id === docId) continue
      for (const r of d.summary?.inst ?? []) rows.push({ ...r, docId: d.id, docName: d.name })
    }
    return rows
  }, [items, otherDocs, docId, docName, memo.id])

  const shown = useMemo(() => {
    const k = tagKey(query)
    const words = query.trim().toLowerCase()
    if (!k && !words) return []
    const scored = []
    for (const r of all) {
      const tk = tagKey(r.tag)
      let score = -1
      if (k && tk === k) score = 0
      else if (k && tk.startsWith(k)) score = 1
      else if (k && tk.includes(k)) score = 2
      else if (words && String(r.desc ?? '').toLowerCase().includes(words)) score = 3
      if (score >= 0) scored.push({ r, score })
    }
    scored.sort((a, b) => a.score - b.score || String(a.r.tag).localeCompare(String(b.r.tag), 'ko', { numeric: true }))
    return scored.slice(0, MAX_ROWS).map((x) => x.r)
  }, [all, query])

  const docLabel = (r) => (r.here ? '이 도면' : (library?.aliases?.[r.docId] ?? r.docName))
  const hasContent = !!(memo.inst?.desc?.trim() || String(memo.text ?? '').trim() || memo.files?.length || memo.cables?.length || memo.links?.length || memo.link)

  const run = async () => {
    if (!pick || busy) return
    setBusy(true)
    setError('')
    try {
      await onImport({ docId: pick.docId, id: pick.id })
      onClose()
    } catch (e) {
      console.warn('카드 가져오기 실패', e)
      setError(/[가-힣]/.test(e?.message ?? '') ? e.message : '카드를 가져오지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.')
      setBusy(false)
    }
  }

  return (
    <Dialog onClose={onClose} canClose={!busy} align="top" backdrop="bg-black/30" labelledBy="card-import-title" className="flex max-h-[80vh] w-full max-w-lg flex-col rounded-xl bg-surface p-4 shadow-xl">
      <h2 id="card-import-title" className="text-base font-semibold text-ink-800">
        카드 가져오기
      </h2>
      <p className="mt-1 text-xs text-ink-500">다른 곳에 만든 같은 Equipment 카드를 Tag 로 찾아 내용을 가져와요. 가져온 뒤에는 어느 쪽에서 고쳐도 두 카드가 같아져요.</p>

      {!pick ? (
        <>
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && shown.length) {
                e.preventDefault()
                setPick(shown[0])
              }
            }}
            placeholder="Tag. No (예: 02LAC11CP001)"
            aria-label="가져올 카드 Tag. No"
            className="mt-3 w-full rounded-lg px-3 py-2 text-sm ring-1 ring-ink-300 focus:outline-none focus:ring-2 focus:ring-brand-500"
            autoCapitalize="characters"
            spellCheck={false}
          />
          <div className="mt-2 min-h-24 flex-1 overflow-y-auto">
            {!shown.length ? (
              <p className="px-1 py-6 text-center text-sm text-ink-400">{query.trim() ? '그 Tag 의 카드가 없어요.' : 'Tag 를 입력하세요.'}</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {shown.map((r) => {
                  const st = statusOf(r.status)
                  const linked = memo.sync && r.sync === memo.sync
                  return (
                    <li key={`${r.docId}-${r.id}`}>
                      <button
                        onClick={() => setPick(r)}
                        disabled={linked}
                        className="flex w-full min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left ring-1 ring-ink-200 hover:bg-brand-50 hover:ring-brand-300 disabled:opacity-60 disabled:hover:bg-transparent disabled:hover:ring-ink-200"
                      >
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: st.color }} aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="flex min-w-0 items-baseline gap-2">
                            <span className="truncate text-sm font-semibold text-ink-800 tabular-nums">{r.tag || '(Tag 없음)'}</span>
                            {r.kind && <span className="shrink-0 text-xs text-ink-500">{r.kind}</span>}
                            <span className="shrink-0 text-xs text-ink-500">{st.label}</span>
                          </span>
                          {r.desc && <span className="block truncate text-xs text-ink-500">{r.desc}</span>}
                          <span className="block truncate text-[11px] text-ink-400">
                            {docLabel(r)}
                            {r.page > 1 ? ` · ${r.page}쪽` : ''}
                          </span>
                        </span>
                        {linked && <span className="shrink-0 rounded-md bg-ok-50 px-1.5 py-0.5 text-[11px] font-medium text-ok-700">이미 연결됨</span>}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
          <div className="mt-3 flex justify-end">
            <button onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm text-ink-600 hover:bg-ink-100">
              닫기
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="mt-3 rounded-lg bg-ink-50 px-3 py-2.5 text-sm">
            <div className="font-semibold text-ink-800">{pick.tag || '(Tag 없음)'}</div>
            {pick.desc && <div className="text-xs text-ink-600">{pick.desc}</div>}
            <div className="mt-0.5 text-[11px] text-ink-400">
              {docLabel(pick)}
              {pick.page > 1 ? ` · ${pick.page}쪽` : ''}
            </div>
          </div>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-ink-600">
            <li>Tag·Description·Type·상태·완료 날짜·이슈, 글·사진, 엑셀, Cable, 관련 도면을 가져와요.</li>
            <li>박스 자리·크기·이름, 이름표, '이 도면' 구분(P&amp;ID·Location …)은 도면마다 따로예요.</li>
            <li>연결하면 두 도면이 서로의 관련 도면 목록에 구분과 함께 보여요.</li>
            {hasContent && <li className="font-medium text-warn-700">지금 이 카드에 적은 내용은 가져온 내용으로 바뀌어요. (Ctrl+Z 로 되돌릴 수 있어요)</li>}
          </ul>
          {error && <p className="mt-2 text-xs text-danger-600">{error}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <button onClick={() => setPick(null)} disabled={busy} className="rounded-lg px-3 py-1.5 text-sm text-ink-600 hover:bg-ink-100">
              다시 고르기
            </button>
            <button onClick={run} disabled={busy} className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-press disabled:opacity-60">
              {busy ? '가져오는 중…' : '가져와서 연결'}
            </button>
          </div>
        </>
      )}
    </Dialog>
  )
}
