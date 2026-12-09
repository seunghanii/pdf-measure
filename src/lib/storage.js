// 로그인하지 않았을 때 쓰는 브라우저 저장소 (서버로 전송되지 않음).
// - IndexedDB: PDF 파일 자체(용량이 커서 localStorage 에는 못 넣음)와 도면별 측정값
// - localStorage: 마지막으로 열려 있던 탭 목록 (로그인 여부와 상관없이 기기마다 따로)
// 로그인하면 cloudStore.js 가 같은 모양의 함수로 서버(Supabase)에 저장하고,
// 여기의 'cache' 저장소는 서버에서 받은 PDF 를 다시 받지 않도록 임시 보관하는 데만 씁니다.

import { EMPTY_LIBRARY, normalizeLibrary } from './library'
import { loadLocalNote, saveLocalNote } from './homeNote'
import { loadLocalCal, saveLocalCal } from './calEvents'
import { loadLocalInstList, saveLocalInstList } from './instList'
import { loadLocalCables, saveLocalCables } from './cableSchedule'
import { noteItems } from './notes'
import { instRows } from './instrument'
import { SUMMARY_ACTIVITY, normalizeActivity } from './activity'
import { boxLinkRows, boxNames, boxPages } from './backlinks'

const DB_NAME = 'pdf-measure'
const DB_VERSION = 4
const MAX_RECENT = 20
const SESSION_KEY = 'pdf-measure:session'
const LIBRARY_KEY = 'pdf-measure:library'

let dbPromise = null

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('cache')) db.createObjectStore('cache', { keyPath: 'key' })
        if (!db.objectStoreNames.contains('text')) db.createObjectStore('text', { keyPath: 'id' }) // 검색용 글자 색인
        // 도면에 넣은 사진 { id, docId, blob }
        if (!db.objectStoreNames.contains('images')) db.createObjectStore('images', { keyPath: 'id' }).createIndex('docId', 'docId')
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    dbPromise.catch(() => {
      dbPromise = null
    })
  }
  return dbPromise
}

function run(storeNames, mode, fn) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeNames, mode)
        const stores = [].concat(storeNames).map((n) => tx.objectStore(n))
        let result
        Promise.resolve(fn(...stores))
          .then((r) => (result = r))
          .catch((e) => {
            tx.abort()
            reject(e)
          })
        tx.oncomplete = () => resolve(result)
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      }),
  )
}

const req2promise = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

// 같은 이름·크기의 파일은 같은 도면으로 봅니다.
export function fileIdOf(file) {
  return `${file.name}|${file.size}`
}

// 파일을 저장하고 "최근 연 시각"을 갱신. 기존에 저장된 측정값이 있으면 돌려줍니다.
export async function rememberFile(id, file) {
  const now = Date.now()
  const doc = await run(['files', 'docs'], 'readwrite', async (files, docs) => {
    const existing = await req2promise(docs.get(id))
    files.put({ id, blob: file })
    const next = { id, name: file.name, size: file.size, state: null, ...existing, lastOpened: now }
    docs.put(next)
    return next
  })
  await pruneRecent()
  return doc
}

export async function touchFile(id) {
  return run('docs', 'readwrite', async (docs) => {
    const existing = await req2promise(docs.get(id))
    if (!existing) return null
    const next = { ...existing, lastOpened: Date.now() }
    docs.put(next)
    return next
  })
}

export function getFile(id) {
  return run('files', 'readonly', (files) => req2promise(files.get(id))).then((r) => r?.blob ?? null)
}

export function saveState(id, state) {
  return run('docs', 'readwrite', async (docs) => {
    const existing = await req2promise(docs.get(id))
    if (existing) docs.put({ ...existing, state })
  })
}

export async function listRecent() {
  const all = await run('docs', 'readonly', (docs) => req2promise(docs.getAll()))
  return all.map((d) => ({ ...d, summary: summarize(d.state) })).sort((a, b) => b.lastOpened - a.lastOpened)
}

// 홈 목록에 보여 줄 요약: 측정·마크업 개수와 축척, 홈 검색용 직접 넣은 글(notes)
// v: 요약 모양 판. 검색에 넣는 글이 바뀌면 올려서 예전 요약을 한 번 다시 쓰게 함 (2: 메모 제목 추가, 3: 숨긴 항목도 넣고 항목 id·숨김 표시,
// 4: 계기 카드 속성을 검색에 넣고 계기 목록(inst) 추가, 5: 계기 카드 Description, 6: 계기 카드 작업 완료 날짜 done, 7: 최근 수정 기록 activity,
// 8: 박스 이름 names — 이미 이름을 바꾼 박스도 연결 쪽에 바로 보이게 예전 요약을 다시 씀, 9: Equipment 이슈 issue·iss)
export const SUMMARY_VERSION = 9
export function summarize(state) {
  return {
    v: SUMMARY_VERSION,
    count: state?.measurements?.length ?? 0,
    calibration: state?.calibration ?? null,
    notes: noteItems(state?.measurements, state?.categories),
    inst: instRows(state?.measurements), // 모든 도면 계기 목록용
    activity: normalizeActivity(state?.activity).slice(0, SUMMARY_ACTIVITY), // 홈 '최근 수정' (lib/activity.js)
    rev: state?.rev?.label ?? null, // 개정판으로 바꾼 도면의 지금 판 이름 (lib/revision.js)
    // 다른 도면 박스로 가는 박스 연결 (반대쪽 도면에 "여기로 연결한 박스"로 보임, lib/backlinks.js).
    // 이 기능 전에는 박스 연결이 없었으니 판(v)은 올리지 않음: 예전 요약에 없으면 연결도 없는 것
    boxLinks: boxLinkRows(state?.measurements),
    names: boxNames(state?.measurements), // 박스 이름 (다른 도면의 연결이 지금 이름을 보여 주게)
    pages: boxPages(state?.measurements), // 박스 쪽 번호 (같은 이유, 박스를 옮기거나 페이지를 편집해도)
    pl: state?.pageLog ?? null, // 페이지 편집 기록 (다른 도면의 쪽 연결을 새 쪽으로, lib/pageLinks.js)
  }
}

// 화면에 보이는 이름만 바꿈 (id 는 그대로라 측정값이 이어짐)
export function renameFile(id, name) {
  return run('docs', 'readwrite', async (docs) => {
    const existing = await req2promise(docs.get(id))
    if (existing) docs.put({ ...existing, name })
  })
}

// 예전 판 PDF 는 files 에 "도면 id#rev#판 key" 로 보관 (lib/revision.js)
const revFileId = (id, key) => `${id}#rev#${key}`
const revRange = (id) => IDBKeyRange.bound(`${id}#rev#`, `${id}#rev#\uffff`)

// 개정판으로 바꾸기: 도면 id 는 그대로 두고 PDF 만 새 파일로. keepKey 가 있으면 지금 PDF 를 그 이름으로 보관
export function replaceFile(id, file, { keepKey } = {}) {
  return run(['files', 'docs'], 'readwrite', async (files, docs) => {
    const existing = await req2promise(docs.get(id))
    if (!existing) throw new Error('missing doc')
    let kept = false
    if (keepKey) {
      const old = await req2promise(files.get(id))
      if (old?.blob) {
        files.put({ id: revFileId(id, keepKey), blob: old.blob })
        kept = true
      }
    }
    files.put({ id, blob: file })
    docs.put({ ...existing, name: file.name, size: file.size })
    return { kept }
  })
}

export function getRevisionFile(id, key) {
  return run('files', 'readonly', (files) => req2promise(files.get(revFileId(id, key)))).then((r) => r?.blob ?? null)
}

export function removeRevisionFile(id, key) {
  return run('files', 'readwrite', (files) => {
    files.delete(revFileId(id, key))
  })
}

export function removeFile(id) {
  return run(['files', 'docs', 'text', 'images'], 'readwrite', async (files, docs, text, images) => {
    files.delete(id)
    files.delete(revRange(id))
    docs.delete(id)
    text.delete(id)
    const keys = await req2promise(images.index('docId').getAllKeys(id))
    keys.forEach((k) => images.delete(k))
  })
}

// 도면에 넣은 사진 (images.js)
export function saveImage(docId, imageId, blob) {
  return run('images', 'readwrite', (images) => {
    images.put({ id: imageId, docId, blob })
  })
}

export function getImage(docId, imageId) {
  return run('images', 'readonly', (images) => req2promise(images.get(imageId))).then((r) => r?.blob ?? null)
}

export function listImageIds(docId) {
  return run('images', 'readonly', (images) => req2promise(images.index('docId').getAllKeys(docId)))
}

// 사진·첨부 파일의 주인 도면 바꾸기 (lib/cardSync.js)
export function adoptImages(owner, ids) {
  return run('images', 'readwrite', (images) =>
    Promise.all(
      ids.map((id) =>
        req2promise(images.get(id)).then((r) => {
          if (r && r.docId !== owner) images.put({ ...r, docId: owner })
        }),
      ),
    ),
  )
}

export function removeImages(docId, ids) {
  return run('images', 'readwrite', (images) => ids.forEach((k) => images.delete(k)))
}

// 서버로 옮길 때 쓰는 도면의 사진 전부 [{ id, blob }]
export function listImages(docId) {
  return run('images', 'readonly', (images) => req2promise(images.index('docId').getAll(docId))).then((rows) =>
    rows.map((r) => ({ id: r.id, blob: r.blob })),
  )
}

// 검색용 글자 색인 (textIndex.js)
export function getTextIndex(id) {
  return run('text', 'readonly', (t) => req2promise(t.get(id))).then((r) => r?.index ?? null)
}

export function saveTextIndex(id, index) {
  return run('text', 'readwrite', (t) => {
    t.put({ id, index })
  })
}

export async function listTextIndexes() {
  const all = await run('text', 'readonly', (t) => req2promise(t.getAll()))
  return all.map((r) => ({ id: r.id, index: r.index }))
}

// 오래된 도면은 목록에서 정리하되, 폴더에 넣어 둔 도면은 남김
async function pruneRecent() {
  const { assign } = getLibrary()
  const loose = (await listRecent()).filter((d) => !assign[d.id])
  for (const d of loose.slice(MAX_RECENT)) await removeFile(d.id)
}

export function getLibrary() {
  try {
    return normalizeLibrary(JSON.parse(localStorage.getItem(LIBRARY_KEY)))
  } catch {
    return EMPTY_LIBRARY
  }
}

export function saveLibrary(lib) {
  try {
    localStorage.setItem(LIBRARY_KEY, JSON.stringify(lib))
  } catch {
    // 무시
  }
}

// 서버에서 받은 PDF 임시 보관 (key: 저장 경로)
export function cacheGet(key) {
  return run('cache', 'readonly', (c) => req2promise(c.get(key))).then((r) => r?.blob ?? null)
}

export function cachePut(key, blob) {
  return run('cache', 'readwrite', (c) => {
    c.put({ key, blob, at: Date.now() })
  })
}

export function cacheDelete(key) {
  return run('cache', 'readwrite', (c) => {
    c.delete(key)
  })
}

// 서버에서 받은 검색 색인 사본 (로그인했을 때). 서버 줄의 고친 시각(stamp)이 같으면 다시 받지 않음.
// 같은 'cache' 칸에 "@textidx|사용자|도면 id" 로 둠: { key, index, stamp }
const TEXT_CACHE = '@textidx|'
const textCacheKey = (uid, id) => `${TEXT_CACHE}${uid}|${id}`

export function textCacheGet(uid, id) {
  return run('cache', 'readonly', (c) => req2promise(c.get(textCacheKey(uid, id)))).then((r) => (r?.index ? { index: r.index, stamp: r.stamp } : null))
}

export function textCachePut(uid, id, index, stamp) {
  return run('cache', 'readwrite', (c) => {
    c.put({ key: textCacheKey(uid, id), index, stamp, at: Date.now() })
  })
}

export function textCacheDelete(uid, id) {
  return cacheDelete(textCacheKey(uid, id))
}

// 서버에 더는 없는 도면의 색인 사본 지우기 (keepIds: 서버에 색인이 있는 도면 id)
export async function textCachePrune(uid, keepIds) {
  const prefix = `${TEXT_CACHE}${uid}|`
  const keys = await run('cache', 'readonly', (c) => req2promise(c.getAllKeys()))
  const drop = keys.filter((k) => typeof k === 'string' && k.startsWith(prefix) && !keepIds.has(k.slice(prefix.length)))
  if (drop.length) await run('cache', 'readwrite', (c) => drop.forEach((k) => c.delete(k)))
}

// 이 사용자의 검색 색인 사본 전부 [{ id, index }] (인터넷이 끊겼을 때 모든 도면 검색)
export async function textCacheAll(uid) {
  const prefix = `${TEXT_CACHE}${uid}|`
  const rows = await run('cache', 'readonly', (c) => req2promise(c.getAll(IDBKeyRange.bound(prefix, prefix + '\uffff'))))
  return rows.filter((r) => r.index).map((r) => ({ id: r.key.slice(prefix.length), index: r.index }))
}

// ---------- 인터넷 없이 쓰기 (lib/offlineStore.js) ----------
// 로그인했을 때 서버 것을 받아 둔 사본과 아직 못 보낸 변경. 같은 'cache' 칸에 "@off|..." 로 둠: { key, v }
const OFF = '@off|'
export function offGet(key) {
  return run('cache', 'readonly', (c) => req2promise(c.get(OFF + key))).then((r) => r?.v)
}
export function offPut(key, v) {
  return run('cache', 'readwrite', (c) => {
    c.put({ key: OFF + key, v })
  })
}
export function offDelete(key) {
  return run('cache', 'readwrite', (c) => {
    c.delete(OFF + key)
  })
}
// prefix 로 시작하는 것 전부 [{ key(앞의 @off| 뺀 것), v }]
export async function offAll(prefix) {
  const rows = await run('cache', 'readonly', (c) => req2promise(c.getAll(IDBKeyRange.bound(OFF + prefix, OFF + prefix + '\uffff'))))
  return rows.map((r) => ({ key: r.key.slice(OFF.length), v: r.v }))
}
export async function offKeys(prefix) {
  const keys = await run('cache', 'readonly', (c) => req2promise(c.getAllKeys(IDBKeyRange.bound(OFF + prefix, OFF + prefix + '\uffff'))))
  return keys.map((k) => k.slice(OFF.length))
}

// 홈 '이어서 보기' 첫 쪽 그림 (lib/thumbs.js). "@thumb|도면 id": { key, d: data URL, t: 저장 시각 }
const THUMB_CACHE = '@thumb|'

export async function thumbCacheAll() {
  const rows = await run('cache', 'readonly', (c) => req2promise(c.getAll(IDBKeyRange.bound(THUMB_CACHE, THUMB_CACHE + '\uffff'))))
  return rows.map((r) => ({ id: r.key.slice(THUMB_CACHE.length), d: r.d, t: r.t }))
}

// put: [{ id, d, t }], drop: [id]
export function thumbCacheWrite(put, drop = []) {
  return run('cache', 'readwrite', (c) => {
    for (const { id, d, t } of put) c.put({ key: THUMB_CACHE + id, d, t })
    for (const id of drop) c.delete(THUMB_CACHE + id)
  })
}

// keep 에 없는 임시 보관 PDF 지우기 (검색 색인 사본·첫 쪽 그림·오프라인 사본처럼 @ 로 시작하는 것은 따로 정리)
export async function cachePrune(keep) {
  const keys = await run('cache', 'readonly', (c) => req2promise(c.getAllKeys()))
  const drop = keys.filter((k) => !keep.has(k) && !String(k).startsWith('@'))
  if (drop.length) await run('cache', 'readwrite', (c) => drop.forEach((k) => c.delete(k)))
}

// 로그인하지 않았을 때 쓰는 저장소. cloudStore.js 의 createCloudStore 와 같은 모양.
export const localStore = {
  kind: 'local',
  saveDelay: 200,
  rememberFile,
  touchFile,
  getFile,
  saveState,
  // 저장된 도면 상태 (홈에서 여러 도면의 Equipment 상태를 한 번에 바꿀 때)
  getState: (id) => run('docs', 'readonly', (docs) => req2promise(docs.get(id))).then((d) => d && { state: d.state ?? null, updatedAt: null }),
  listRecent: () => listRecent(),
  removeFile,
  renameFile,
  replaceFile,
  getRevisionFile,
  removeRevisionFile,
  getTextIndex,
  saveTextIndex,
  listTextIndexes,
  saveImage,
  getImage,
  listImageIds,
  removeImages,
  adoptImages,
  listImages,
  getLibrary: async () => getLibrary(),
  saveLibrary: async (lib) => saveLibrary(lib),
  // 이 브라우저 안에서는 저장된 것에 바로 적용 (다른 탭에서 바꾼 것도 덮어쓰지 않게)
  updateLibrary: async (change) => {
    const lib = change(getLibrary())
    saveLibrary(lib)
    return lib
  },
  getHomeNote: async () => loadLocalNote(),
  saveHomeNote: async (note) => saveLocalNote(note),
  getCalendar: async () => loadLocalCal(),
  saveCalendar: async (cal) => saveLocalCal(cal),
  getInstList: async () => loadLocalInstList(),
  saveInstList: async (list) => saveLocalInstList(list),
  getCableSchedules: async () => loadLocalCables(),
  saveCableSchedules: async (c) => saveLocalCables(c),
}

// scope: 로그인한 사용자 id (없으면 이 브라우저 전용)
const sessionKey = (scope) => (scope ? `${SESSION_KEY}:${scope}` : SESSION_KEY)

export function loadSession(scope) {
  try {
    const s = JSON.parse(localStorage.getItem(sessionKey(scope)))
    if (s && Array.isArray(s.open)) return s
  } catch {
    // 저장소를 못 쓰는 환경(시크릿 모드 등)
  }
  return { open: [], active: null }
}

export function saveSession(scope, session) {
  try {
    localStorage.setItem(sessionKey(scope), JSON.stringify(session))
  } catch {
    // 무시
  }
}
