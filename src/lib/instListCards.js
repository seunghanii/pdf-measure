// Inst list 를 앱 안에서 고칠 때 같은 Tag. No 의 Equipment 카드도 함께 바꾸기 (모든 도면).
// 바꿀 것 하나 = { from: 고치기 전 Tag, old: { desc, type } 고치기 전 목록 값, row: { tag, desc, type } 새 목록 값 }
// - Tag 를 바꿨으면 카드 Tag 도 (카드 이름이 예전 Tag·기본 이름이면 이름도)
// - Description·Type 이 바뀌었으면 카드 값도 새 목록 값으로. 목록 값을 비웠으면 카드 값이 예전 목록 값과 같을 때만 비움
// 도면마다 서버의 지금 상태를 받아 바꾸고 저장 (그사이 다른 곳에서 저장했으면 다시 받아 세 번까지, lib/bulkStatus.js applyDone 과 같은 방식).
import { isInst } from './instrument'
import { listKey } from './instList'
import { isDefaultName } from './categories'
import { normalizeActivity, trackActivity } from './activity'

// 카드 inst + 바꿀 것 → 새 { inst, name? } (바뀔 게 없으면 null)
export function cardPatch(m, ch) {
  const inst = m.inst ?? {}
  const next = { ...inst }
  if (ch.row.tag !== ch.from) next.tag = ch.row.tag
  const field = (key, listField) => {
    const was = ch.old?.[listField] ?? ''
    const now = ch.row[listField] ?? ''
    if (now === was) return
    if (now) next[key] = now
    else if ((inst[key] ?? '') === was) next[key] = ''
  }
  field('desc', 'desc')
  field('kind', 'type')
  if (next.tag === inst.tag && (next.desc ?? '') === (inst.desc ?? '') && (next.kind ?? '') === (inst.kind ?? '')) return null
  const patch = { inst: next }
  if (next.tag !== inst.tag && (isDefaultName(m.name) || !m.name?.trim() || m.name === inst.tag)) patch.name = next.tag
  return patch
}

// 카드 줄(홈 요약 summary.inst + docId) 중 바꿀 것에 걸리는 도면 id
export function docsFor(cards, changes) {
  // 바꾼 뒤 홈 요약을 아직 다시 받지 않았을 수 있어 새 Tag 로도 찾음 (되돌리기)
  const keys = new Set(changes.flatMap((c) => [listKey(c.from), listKey(c.row.tag)]))
  return [...new Set(cards.filter((r) => keys.has(listKey(r.tag))).map((r) => r.docId))]
}

// 돌려주는 값: { done: 바꾼 카드 수, failed: [도면 id], skipped: [도면 id] }
export async function applyToCards(store, docIds, changes, { skip = [] } = {}) {
  const byKey = new Map(changes.map((c) => [listKey(c.from), c]))
  const cloud = store.kind === 'cloud'
  const failed = []
  const skipped = []
  let done = 0
  for (const docId of docIds) {
    if (skip.includes(docId)) {
      skipped.push(docId)
      continue
    }
    let ok = false
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      try {
        const res = await store.getState(docId)
        const state = res?.state
        if (!state?.measurements) break
        let n = 0
        const measurements = state.measurements.map((m) => {
          const ch = isInst(m) && byKey.get(listKey(m.inst?.tag))
          const patch = ch && cardPatch(m, ch)
          if (!patch) return m
          n++
          return { ...m, ...patch }
        })
        if (n) {
          const activity = trackActivity(state.measurements, measurements, normalizeActivity(state.activity))
          await store.saveState(docId, { ...state, measurements, activity }, cloud ? { expect: res.updatedAt ?? null } : undefined)
        }
        done += n
        ok = true
      } catch (e) {
        if (e?.code !== 'conflict') {
          console.warn('Inst list → 카드 저장 실패', docId, e)
          break
        }
      }
    }
    if (!ok) failed.push(docId)
  }
  return { done, failed, skipped }
}
