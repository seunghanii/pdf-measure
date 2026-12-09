// 같은 Equipment 카드 맞추기 (카드 가져오기)
// - 카드에서 '카드 가져오기' → Tag 로 다른 카드를 고르면 그 카드 내용을 가져오고, 두 카드에 같은 묶음 id(m.sync)를 붙임.
// - 그 뒤 어느 카드를 고쳐도 잠시 뒤(SYNC_DELAY) 같은 묶음의 다른 카드에도 같은 내용이 들어감.
//   열린 탭(같은 창)은 화면 상태를 바로 고치고(그 탭 자동 저장이 서버에 올림), 안 열린 도면은 서버(또는 이 브라우저) 상태를 받아 고쳐 저장.
//   다른 기기에서 같은 도면을 열어 두었으면 그쪽 자동 저장이 항목별로 합침 (lib/stateMerge.js).
// - 맞추는 것: Equipment 정보(Tag·Description·Type·상태·완료 날짜·이슈), 글·사진, 엑셀 첨부, Cable, 관련 도면, 박스 색(상태 색).
//   맞추지 않는 것: 박스 자리·크기·쪽, 박스 이름, 이름표(inst.label), 숨김, 분류, 도면 구분(docRole) — 도면마다 다른 것들.
// - 사진·엑셀 파일은 원래 도면 하나에 속해 있어 그 도면 정리 때 지워질 수 있으므로,
//   묶음 카드의 파일은 주인을 SYNC_DOC 으로 바꿔 어느 도면 정리에도 걸리지 않게 함 (같은 id 를 여러 도면이 같이 씀).
import { memoPhotoIds } from './memo'
import { memoFileIds } from './excel'
import { memoLinkPhotoIds } from './instrument'
import { itemRect, normalizeActivity, trackActivity } from './activity'
import { isDefaultName } from './categories'

export const SYNC_DOC = '__sync__'
export const SYNC_DELAY = 1200 // ms: 고친 뒤 이만큼 멈추면 다른 카드에 보냄

export const newSyncId = () => `sy${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

const FIELDS = ['text', 'images', 'files', 'cables', 'links', 'link', 'color']

// 맞출 내용만
export function syncFields(m) {
  const out = {}
  for (const k of FIELDS) out[k] = m[k] ?? null
  if (m.inst) {
    const { label: _label, ...rest } = m.inst
    out.inst = rest
  } else out.inst = null
  return out
}
export const fieldsJson = (m) => JSON.stringify(syncFields(m))

// 항목에 맞출 내용 넣기 (자리·이름·이름표는 그대로)
export function applyFields(m, f) {
  const next = { ...m }
  for (const k of FIELDS) {
    if (f[k] == null) delete next[k]
    else next[k] = structuredClone(f[k])
  }
  next.inst = f.inst ? { ...structuredClone(f.inst), ...(m.inst?.label !== undefined ? { label: m.inst.label } : {}) } : null
  // 박스 이름이 기본 이름이거나 Tag 그대로였으면 새 Tag 로 (Tag 를 고칠 때와 같은 규칙, instrument.js tagPatch)
  const tag = f.inst?.tag?.trim()
  if (tag && (isDefaultName(m.name) || !m.name?.trim() || m.name === m.inst?.tag)) next.name = tag
  return next
}

export const isSynced = (m) => m?.type === 'memo' && !!m.sync

// 맞출 내용에 든 파일 id (사진·엑셀·연결 사진)
export function fieldAssetIds(f) {
  const m = { type: 'memo', ...f }
  return [...new Set([...memoPhotoIds(m), ...memoFileIds(m), ...memoLinkPhotoIds(m)])]
}

// ---------- 이 창에 열린 도면들 ----------
// docId → { items: () => 지금 항목들, apply: (group, fields, exceptId) => 고친 수, set: (itemId, patch) => void }
const open = new Map()
export function registerDoc(docId, api) {
  open.set(docId, api)
  return () => {
    if (open.get(docId) === api) open.delete(docId)
  }
}
export const openDoc = (docId) => open.get(docId) ?? null

// 묶음마다 마지막으로 보낸(받은) 내용. 받아서 바뀐 카드가 다시 보내지 않게
const lastSent = new Map()
export const lastJson = (group) => lastSent.get(group)
export const markSent = (group, json) => lastSent.set(group, json)

// 묶음마다 이번 창에서 알게 된 도면들 (도면 요약이 아직 새로 안 됐을 때도 찾도록)
const known = new Map()
export function rememberMember(group, docId) {
  if (!known.has(group)) known.set(group, new Set())
  known.get(group).add(docId)
}

// 같은 묶음 카드들 [{ docId, docName, id, page, tag, role, rect, here }] (role: 카드 자체 도면 구분, 없으면 undefined → cardRole 로 도면 기본값) (휴지통 도면 뺀 요약 rows + 이 도면 항목)
export function groupMates(group, { docId, docName, items, rows }) {
  if (!group) return []
  const out = []
  for (const m of items ?? []) if (m.type === 'memo' && m.sync === group) out.push({ docId, docName, id: m.id, page: m.page ?? 1, tag: m.inst?.tag ?? '', role: m.docRole, rect: itemRect(m), here: true })
  // 이 창에 열린 다른 도면은 화면 상태에서 (요약은 저장해야 새로 써지므로)
  const names = new Map((rows ?? []).map((d) => [d.id, d.name]))
  for (const [id, api] of open) {
    if (id === docId || !names.has(id)) continue
    for (const m of api.items()) if (m.type === 'memo' && m.sync === group) out.push({ docId: id, docName: names.get(id), id: m.id, page: m.page ?? 1, tag: m.inst?.tag ?? '', role: m.docRole, rect: itemRect(m) })
  }
  for (const d of rows ?? []) {
    if (d.id === docId || open.has(d.id)) continue
    for (const r of d.summary?.inst ?? []) if (r.sync === group) out.push({ docId: d.id, docName: d.name, id: r.id, page: r.page ?? 1, tag: r.tag ?? '', role: r.role, rect: r.rect ? { x: r.rect[0], y: r.rect[1], w: Math.max(r.rect[2], 1), h: Math.max(r.rect[3], 1) } : null })
  }
  return out
}

// 파일 주인을 SYNC_DOC 으로 (저장소에 그 기능이 없으면 그냥 둠)
export async function adoptAssets(store, f) {
  const ids = fieldAssetIds(f)
  if (!ids.length || !store.adoptImages) return
  try {
    await store.adoptImages(SYNC_DOC, ids)
  } catch (e) {
    console.warn('카드 파일 주인 바꾸기 실패', e)
  }
}

// 안 열린 도면의 항목들 고쳐 저장. edit(measurements) → 새 measurements (안 바뀌면 같은 배열)
// 다른 곳에서 그사이 저장했으면(conflict) 다시 받아 세 번까지. 돌려주는 값: 고쳤는지
export async function editClosedDoc(store, docId, edit) {
  const cloud = store.kind === 'cloud'
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const row = await store.getState(docId)
      const state = row?.state
      if (!state?.measurements) return false
      const measurements = edit(state.measurements)
      if (measurements === state.measurements) return false
      const activity = trackActivity(state.measurements, measurements, normalizeActivity(state.activity))
      await store.saveState(docId, { ...state, measurements, activity }, cloud ? { expect: row.updatedAt ?? null } : undefined)
      return true
    } catch (e) {
      if (e?.code !== 'conflict') {
        console.warn('카드 맞추기 저장 실패', docId, e)
        return false
      }
    }
  }
  return false
}

const applyTo = (list, group, fields, json, exceptId) => {
  let n = 0
  const next = list.map((m) => {
    if (m.type !== 'memo' || m.sync !== group || m.id === exceptId || fieldsJson(m) === json) return m
    n++
    return applyFields(m, fields)
  })
  return n ? next : list
}
export { applyTo as applyGroup }

// 묶음의 다른 카드들에 보내기. from: { docId, id }, mates: groupMates 결과(다른 도면들 찾기용)
// 돌려주는 값: 고친 도면 수
export async function pushGroup(store, group, fields, from, mates) {
  const json = JSON.stringify(fields)
  markSent(group, json)
  await adoptAssets(store, fields)
  const docs = new Set([...(mates ?? []).map((x) => x.docId), ...(known.get(group) ?? [])])
  docs.add(from.docId)
  let changed = 0
  for (const docId of docs) {
    const live = open.get(docId)
    if (live) {
      if (live.apply(group, fields, docId === from.docId ? from.id : null)) changed++
      continue
    }
    // 이미 같으면 저장하지 않음 (editClosedDoc 이 그대로 둠)
    if (await editClosedDoc(store, docId, (list) => applyTo(list, group, fields, json, null)).catch(() => false)) changed++
  }
  return changed
}

// 카드 가져오기: 원래 카드(src: { docId, id }) 내용을 받아 묶음 id 와 함께 돌려줌.
// 원래 카드에 묶음 id 가 없으면 붙여 저장. 돌려주는 값 { group, fields } 또는 null (카드를 못 찾음)
export async function fetchSource(store, src) {
  const live = open.get(src.docId)
  let item = null
  if (live) item = live.items().find((m) => m.id === src.id)
  else {
    const row = await store.getState(src.docId)
    item = row?.state?.measurements?.find((m) => m.id === src.id) ?? null
  }
  if (!item || item.type !== 'memo') return null
  const group = item.sync ?? newSyncId()
  if (!item.sync) {
    if (live) live.set(src.id, { sync: group })
    else {
      const ok = await editClosedDoc(store, src.docId, (list) => list.map((m) => (m.id === src.id ? { ...m, sync: group } : m)))
      if (!ok) throw new Error('원래 카드에 연결 표시를 저장하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.')
    }
  }
  rememberMember(group, src.docId)
  const fields = syncFields(item)
  await adoptAssets(store, fields)
  return { group, fields }
}

// 연결 끊기: 이 카드만 묶음에서 빼기 (다른 카드는 그대로 서로 맞춤)
export const unlinkPatch = () => ({ sync: undefined })
