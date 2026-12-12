// 인터넷 없이도 쓰기 (로그인했을 때).
// cloudStore.js 와 같은 모양의 저장소를 감싸서:
// - 서버에서 받은 것(도면 목록·폴더 정보·도면 측정값·사진)은 이 컴퓨터(IndexedDB)에도 사본을 둠. PDF 는 원래도 'cache' 에 둠.
// - 서버에 닿지 못하면 사본으로 열고, 고친 것(측정값·이름·폴더·사진·검색 색인·홈 메모장 등)은 "보낼 변경"으로 쌓아 둠.
// - 다시 연결되면 쌓인 변경을 차례로 보냄. 그사이 다른 기기가 같은 도면을 고쳤으면 항목별로 합침 (lib/stateMerge.js).
// - 인터넷이 될 때는 열어 본 적 없는 도면도 뒤에서 미리 받아 둠 (prefetchAll, 끌 수 있음).
// 사본·보낼 변경은 storage.js 의 offGet/offPut ('cache' 칸 "@off|사용자|...").
// 끊긴 동안 안 되는 일: 도면 완전 삭제, 개정판 바꾸기·페이지 편집(PDF 를 서버에 올려야 함), 받아 둔 적 없는 도면 열기.
import { cacheGet, cachePut, offAll, offDelete, offGet, offKeys, offPut, summarize, textCacheAll, textCacheGet, textCachePut } from './storage'
import { normalizeLibrary } from './library'
import { loadLocalNote } from './homeNote'
import { loadLocalCal } from './calEvents'
import { loadLocalInstList } from './instList'
import { loadLocalCables } from './cableSchedule'
import { browserOffline, isNetError, netActions, offlineError, setNet } from './netState'

const PREFETCH_KEY = 'pdf-measure:offline-prefetch'
const LAST_KEY = 'pdf-measure:offline-last:'
export const prefetchEnabled = () => {
  try {
    return localStorage.getItem(PREFETCH_KEY) !== 'off'
  } catch {
    return true
  }
}
export function setPrefetchEnabled(on) {
  try {
    localStorage.setItem(PREFETCH_KEY, on ? 'on' : 'off')
  } catch {
    // 무시
  }
}

// 보낼 변경 종류. 이 순서로 보냄 (새 도면 → 측정값 → 이름 → 사진 → 사진 정리 → 검색 색인 → 폴더 정보 → 홈 메모장 등)
const KINDS = ['new', 'state', 'rename', 'img', 'imgop', 'text', 'lib', 'special']
const SPECIAL_GET = { note: 'getHomeNote', cal: 'getCalendar', inst: 'getInstList', cable: 'getCableSchedules' }
const SPECIAL_LOCAL = { note: loadLocalNote, cal: loadLocalCal, inst: loadLocalInstList, cable: loadLocalCables }
const PROBE_MS = 15_000

// 다시 연결돼 보낸 뒤 열린 탭·홈이 서버 것을 다시 받게 알림 (lib/autosave.js, App.jsx)
export const SYNCED_EVENT = 'jcp-synced'

export function withOffline(inner, uid) {
  const P = `${uid}|`
  const K = {
    recent: P + 'recent',
    lib: P + 'lib',
    meta: (id) => `${P}meta|${id}`, // 도면 줄 (측정값 뺀 것) { id, name, size, path, hasFile, lastOpened, updatedAt }
    st: (id) => `${P}st|${id}`, // 그 도면의 서버 측정값 (마지막으로 서버와 맞춘 것)
    img: (id) => `${P}img|${id}`, // 사진·첨부 파일 Blob
    newPdf: (id) => `${P}newpdf|${id}`, // 끊긴 동안 처음 연 PDF
    q: (kind, id) => `${P}q|${kind}|${id}`,
  }
  const Q = P + 'q|'
  const lastPrefetchAt = () => {
    try {
      return Number(localStorage.getItem(LAST_KEY + uid)) || 0
    } catch {
      return 0
    }
  }
  const qParts = (key) => {
    const rest = key.slice(Q.length)
    const i = rest.indexOf('|')
    return [rest.slice(0, i), rest.slice(i + 1)]
  }

  // ---------- 보낼 변경 ----------
  let qset = new Set()
  const ready = offKeys(Q)
    .then(async (keys) => {
      qset = new Set(keys)
      setNet({ pending: qset.size, saved: (await offKeys(P + 'st|')).length, lastPrefetch: lastPrefetchAt() })
    })
    .catch(() => {})
  const has = (kind, id) => qset.has(K.q(kind, id))
  async function qPut(kind, id, v) {
    await ready
    const key = K.q(kind, id)
    await offPut(key, v)
    qset.add(key)
    setNet({ pending: qset.size })
    if (!offline) kick()
  }
  async function qDel(key) {
    await offDelete(key)
    qset.delete(key)
    setNet({ pending: qset.size })
  }

  // ---------- 사본 ----------
  // 같은 도면 사본 쓰기는 차례로 (늦게 끝난 옛 쓰기가 새 것을 덮지 않게)
  const chains = new Map()
  const serial = (key, fn) => {
    const p = (chains.get(key) ?? Promise.resolve()).then(fn, fn)
    const tail = p.catch((e) => console.warn('사본 저장 실패', e))
    chains.set(key, tail)
    tail.then(() => chains.get(key) === tail && chains.delete(key))
    return p
  }
  const metaOf = (rec) => {
    if (!rec) return null
    const m = { ...rec }
    delete m.state
    delete m.upload
    delete m.summary
    delete m.json
    return m
  }
  // rec: 서버 줄(toRecord 모양). state 가 들어 있으면(undefined 가 아니면) 그것도 사본으로
  const keepDoc = (rec) =>
    rec &&
    serial(rec.id, async () => {
      const old = await offGet(K.meta(rec.id))
      await offPut(K.meta(rec.id), { ...old, ...metaOf(rec) })
      if (rec.json != null) await offPut(K.st(rec.id), { json: rec.json })
      else if (rec.state !== undefined) await offPut(K.st(rec.id), rec.state)
    })
  // 측정값 사본: 자동 저장이 이미 글로 바꿔 둔 것이 있으면 글 그대로 둠 (큰 도면도 저장할 때 화면이 멈추지 않게)
  const readSt = async (id) => {
    const v = await offGet(K.st(id))
    return v && typeof v.json === 'string' && Object.keys(v).length === 1 ? JSON.parse(v.json) : v
  }
  // 이 컴퓨터 사본이 서버 저장 시각 at 과 같은 판이면 그 측정값, 아니면 undefined.
  // 도면을 열 때 큰 측정값(최대 1MB 가까이)을 서버에서 다시 받지 않으려고 씀. keepDoc 과 같은 줄에 세워 meta·측정값이 어긋난 순간을 읽지 않음
  const sameCopy = (id, at) =>
    serial(id, async () => {
      if (at == null) return undefined
      const m = await offGet(K.meta(id))
      if (!m?.updatedAt || Date.parse(m.updatedAt) !== Date.parse(at)) return undefined
      return readSt(id)
    }).catch(() => undefined)
  // 측정값 없이 받은 서버 줄(rec.state 가 undefined)에 측정값을 채움: 같은 판 사본이 있으면 사본, 없으면 서버에서
  const fillState = async (rec) => {
    if (!rec || rec.state !== undefined) {
      keepDoc(rec)
      return rec
    }
    const local = await sameCopy(rec.id, rec.updatedAt)
    if (local !== undefined) {
      keepDoc(rec) // 줄 정보(열어 본 시각 등)만 고침, 측정값 사본은 그대로
      return { ...rec, state: local }
    }
    const row = await inner.getState(rec.id)
    const full = row ? { ...rec, state: row.state, updatedAt: row.updatedAt, size: row.size } : { ...rec, state: null }
    keepDoc(full)
    return full
  }
  const patchRecentCopy = (fn) =>
    serial('recent', async () => {
      const list = await offGet(K.recent)
      if (list) await offPut(K.recent, fn(list))
    })

  // ---------- 연결 상태 ----------
  let offline = browserOffline()
  setNet({ online: !offline })
  let probeTimer = null
  function goOffline() {
    if (!offline) console.info('서버에 연결되지 않아 이 컴퓨터에 저장해 둡니다')
    offline = true
    setNet({ online: false })
    if (!probeTimer) probeTimer = setInterval(probe, PROBE_MS)
  }
  function goOnline() {
    if (probeTimer) clearInterval(probeTimer)
    probeTimer = null
    if (!offline) return
    offline = false
    setNet({ online: true })
    kick()
    startPrefetch()
  }
  async function probe() {
    if (browserOffline()) return
    try {
      await inner.peekState('__probe__')
      goOnline()
    } catch {
      // 아직 끊김
    }
  }
  const onOnline = () => probe()
  const onOffline = () => goOffline()
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  document.addEventListener('visibilitychange', () => offline && document.visibilityState === 'visible' && probe())
  if (offline) goOffline()

  // 서버에 먼저 물어보고, 닿지 못하면 사본으로. 서버가 거절한 오류는 그대로 던짐
  async function attempt(fn, fallback) {
    if (!offline) {
      try {
        return await fn()
      } catch (e) {
        if (!isNetError(e)) throw e
        goOffline()
      }
    }
    return fallback()
  }
  // 끊겼을 때 할 수 없는 일
  const needOnline = (what) => (fn) => attempt(fn, () => Promise.reject(offlineError(`인터넷이 끊겨 있어 ${what} 수 없어요. 연결되면 다시 해 주세요.`)))

  // ---------- 쌓인 변경 보내기 ----------
  let flushing = null
  let again = false
  let retryTimer = null
  function kick() {
    if (offline || !qset.size) return
    if (flushing) {
      again = true
      return
    }
    flushing = (async () => {
      await ready
      setNet({ syncing: true })
      const synced = new Set()
      try {
        do {
          again = false
          await flushOnce(synced)
        } while (again && !offline)
        setNet({ failed: false })
      } catch (e) {
        if (isNetError(e)) goOffline()
        else {
          console.warn('쌓아 둔 변경 보내기 실패, 잠시 뒤 다시', e)
          setNet({ failed: true })
          clearTimeout(retryTimer)
          retryTimer = setTimeout(kick, 30_000)
        }
      } finally {
        flushing = null
        setNet({ syncing: false })
        if (synced.size) window.dispatchEvent(new CustomEvent(SYNCED_EVENT, { detail: { ids: [...synced] } }))
      }
    })()
  }

  let libFns = [] // 이 창에서 끊긴 동안 한 폴더 정보 변경 (서버의 지금 폴더 정보에 다시 적용하려고)

  async function flushOnce(synced) {
    const keys = [...qset].sort((a, b) => KINDS.indexOf(qParts(a)[0]) - KINDS.indexOf(qParts(b)[0]))
    for (const key of keys) {
      if (offline) return
      const [kind, id] = qParts(key)
      const v = await offGet(key)
      if (v === undefined) {
        qset.delete(key)
        continue
      }
      if (kind === 'new') {
        const blob = await offGet(K.newPdf(id))
        if (blob) {
          const rec = await inner.rememberFile(id, new File([blob], v.name, { type: 'application/pdf' }))
          if (rec.upload) await rec.upload
          await keepDoc({ ...rec, hasFile: true })
          // 처음 저장은 방금 만든 줄의 저장 시각 기준으로
          const sk = K.q('state', id)
          const sv = await offGet(sk)
          if (sv && sv.expect == null) await offPut(sk, { ...sv, expect: rec.updatedAt, base: rec.state ?? null })
          await offDelete(K.newPdf(id))
        }
        await qDel(key)
        synced.add(id)
      } else if (kind === 'state') {
        let st = v.state
        let expect = v.expect
        let at
        for (let n = 0; ; n++) {
          try {
            at = await inner.saveState(id, st, expect === undefined ? {} : { expect })
            break
          } catch (e) {
            if (e?.code !== 'conflict' || n >= 3) throw e
            // 끊긴 사이 다른 기기가 저장함: 서버 것과 합쳐서 다시
            const server = await inner.getState(id)
            if (!server) break // 서버에서 지워진 도면
            const { mergeState } = await import('./stateMerge') // 홈 첫 화면 JS 를 늘리지 않게 필요할 때만
            st = { ...mergeState(v.base, st, server.state), pageNum: st.pageNum }
            expect = server.updatedAt
          }
        }
        await keepDoc({ id, state: st, ...(at && { updatedAt: at }) })
        // 보내는 사이 이 도면을 또 고쳤으면 남겨 두고 방금 보낸 것을 기준으로
        const now = await offGet(key)
        if (now && now.seq !== v.seq) await offPut(key, { ...now, expect: at ?? now.expect, base: st })
        else await qDel(key)
        synced.add(id)
      } else if (kind === 'rename') {
        await inner.renameFile(id, v.name)
        await qDel(key)
      } else if (kind === 'img') {
        const blob = await offGet(K.img(id))
        if (blob) await inner.saveImage(v.docId, id, blob)
        await qDel(key)
      } else if (kind === 'imgop') {
        if (v.op === 'remove') await inner.removeImages(v.docId, v.ids)
        else await inner.adoptImages(v.docId, v.ids)
        await qDel(key)
      } else if (kind === 'text') {
        const kept = await textCacheGet(uid, id).catch(() => null)
        if (kept) await inner.saveTextIndex(id, kept.index)
        await qDel(key)
      } else if (kind === 'lib') {
        const fns = libFns
        libFns = []
        const lib = await inner.updateLibrary((server) => (fns.length ? fns.reduce((l, f) => f(l), server) : normalizeLibrary(v.lib)))
        await offPut(K.lib, lib)
        if (!libFns.length) await qDel(key)
        synced.add('@lib')
      } else if (kind === 'special') {
        // 이 컴퓨터 사본이 더 새로우면 cloudStore 가 서버에 다시 올림
        await inner[SPECIAL_GET[id]]()
        await qDel(key)
      } else await qDel(key)
    }
  }

  // ---------- 미리 받아 두기 ----------
  let prefetching = null
  function startPrefetch(force = false) {
    if (offline || prefetching || !(force || prefetchEnabled())) return prefetching
    prefetching = prefetchAll()
      .catch((e) => {
        if (isNetError(e)) goOffline()
        else console.warn('도면 미리 받기 실패', e)
      })
      .finally(() => {
        prefetching = null
        setNet({ prefetch: null })
      })
    return prefetching
  }

  async function prefetchAll() {
    const heads = await inner.listHeads()
    const metas = new Map((await offAll(P + 'meta|')).map((r) => [r.v?.id, r.v]))
    // 측정값: 사본이 없거나 서버가 더 새로우면
    const stale = heads.filter((h) => {
      const m = metas.get(h.id)
      return !m || !m.updatedAt || Date.parse(m.updatedAt) !== Date.parse(h.updatedAt)
    })
    const files = heads.filter((h) => h.hasFile)
    const total = stale.length + files.length
    let done = 0
    const step = () => setNet({ prefetch: { done: ++done, total } })
    setNet({ prefetch: { done, total } })
    for (let i = 0; i < stale.length; i += 10) {
      const rows = await inner.getRows(stale.slice(i, i + 10).map((h) => h.id))
      for (const r of rows) {
        // 그사이 이 창에서 고쳐 보낸 것이 있으면 그 사본이 더 새로움
        const m = await offGet(K.meta(r.id))
        if (!m?.updatedAt || !r.updatedAt || Date.parse(r.updatedAt) >= Date.parse(m.updatedAt)) await keepDoc(r)
      }
      for (let j = 0; j < Math.min(10, stale.length - i); j++) step()
    }
    let saved = 0
    for (const h of files) {
      if (offline) return
      const kept = await cacheGet(h.path).catch(() => null)
      if (!kept || (h.size && kept.size !== h.size)) await inner.getFile(h.id)
      saved++
      step()
    }
    setNet({ saved })
    // 마지막으로 모두 받은 때
    try {
      localStorage.setItem(LAST_KEY + uid, String(Date.now()))
    } catch {
      // 무시
    }
    setNet({ lastPrefetch: Date.now() })
    // 사진·첨부 파일 (한 번 올리면 바뀌지 않음)
    const imgs = await inner.listAllImages()
    const have = new Set((await offKeys(P + 'img|')).map((k) => k.slice((P + 'img|').length)))
    for (const im of imgs) {
      if (offline) return
      if (have.has(im.id)) continue
      const blob = await inner.getImage(im.docId, im.id).catch((e) => {
        if (isNetError(e)) throw e
        return null
      })
      if (blob) await offPut(K.img(im.id), blob)
    }
    // 검색 색인 (없거나 바뀐 것만 받아서 이 컴퓨터에 둠)
    await inner.syncTextIndexes()
  }

  // 측정값 사본 (+ 아직 못 보낸 것)
  async function localDoc(id) {
    const meta = await offGet(K.meta(id))
    if (!meta) return null
    const q = has('state', id) ? await offGet(K.q('state', id)) : null
    const state = q ? q.state : ((await readSt(id)) ?? null)
    return { ...meta, state, updatedAt: q ? q.expect : meta.updatedAt }
  }

  const missing = () => offlineError('인터넷이 끊겨 있고, 이 도면은 아직 이 컴퓨터에 받아 두지 않았어요. 연결되면 열 수 있어요.')

  const store = {
    ...inner,
    offline: true, // 이 저장소는 끊겨도 동작함

    async rememberFile(id, file) {
      await ready
      // 끊긴 동안 처음 연 도면이 아직 서버에 안 올라갔으면 보내는 쪽(flush)에 맡김
      const go = has('new', id) ? (fn, fallback) => fallback() : attempt
      return go(
        async () => {
          const rec = await inner.rememberFile(id, file, { withState: false })
          return fillState(rec)
        },
        async () => {
          const doc = await localDoc(id)
          const now = Date.now()
          if (doc) {
            offPut(K.meta(id), { ...(await offGet(K.meta(id))), lastOpened: now })
            if (doc.path && !(await cacheGet(doc.path).catch(() => null))) cachePut(doc.path, file).catch(() => {})
            return { ...doc, lastOpened: now, upload: null }
          }
          // 처음 보는 PDF: 이 컴퓨터에 두고 연결되면 서버에 올림
          const rec = { id, name: file.name, size: file.size, path: '', hasFile: false, lastOpened: now, updatedAt: null }
          await offPut(K.newPdf(id), file)
          await offPut(K.meta(id), rec)
          await offPut(K.st(id), null)
          await patchRecentCopy((list) => [{ ...rec, summary: summarize(null) }, ...list.filter((r) => r.id !== id)])
          await qPut('new', id, { name: file.name, size: file.size })
          return { ...rec, state: null, upload: null }
        },
      )
    },

    async touchFile(id) {
      await ready
      if (has('new', id) || has('state', id)) {
        // 못 보낸 것이 있으면 사본이 더 새로움 (서버 시각만 고쳐 둠)
        if (!offline) inner.touchFile(id).catch(() => {})
        const doc = await localDoc(id)
        if (doc) return { ...doc, lastOpened: Date.now() }
      }
      return attempt(
        async () => fillState(await inner.touchFile(id, { withState: false })),
        async () => {
          const doc = await localDoc(id)
          if (!doc) throw missing()
          const now = Date.now()
          offPut(K.meta(id), { ...(await offGet(K.meta(id))), lastOpened: now })
          patchRecentCopy((list) => {
            const me = list.find((r) => r.id === id)
            return me ? [{ ...me, lastOpened: now }, ...list.filter((r) => r.id !== id)] : list
          })
          return { ...doc, lastOpened: now }
        },
      )
    },

    async getFile(id) {
      await ready
      if (has('new', id)) return offGet(K.newPdf(id))
      return attempt(
        () => inner.getFile(id),
        async () => {
          const meta = await offGet(K.meta(id))
          // 측정값 사본이 없는 도면은 열지 않음 (빈 상태로 열어 고치면 서버 것을 덮어쓸 수 있어서)
          if (!meta || !(await offGet(K.st(id)).then((s) => s !== undefined))) throw missing()
          const blob = meta.path ? await cacheGet(meta.path).catch(() => null) : null
          if (!blob) throw missing()
          return blob
        },
      )
    },

    async getState(id) {
      await ready
      if (has('state', id) || has('new', id)) {
        const doc = await localDoc(id)
        if (doc) return { state: doc.state, updatedAt: doc.updatedAt, size: doc.size }
      }
      return attempt(
        async () => {
          // 저장 시각만 먼저 보고, 이 컴퓨터 사본이 같은 판이면 측정값은 받지 않음
          const head = await inner.peekState(id)
          if (!head) return null
          const local = await sameCopy(id, head.updatedAt)
          if (local !== undefined) return { state: local, updatedAt: head.updatedAt, size: head.size }
          const row = await inner.getState(id)
          if (row) keepDoc({ id, state: row.state, updatedAt: row.updatedAt })
          return row
        },
        async () => {
          const doc = await localDoc(id)
          if (!doc) throw missing()
          return { state: doc.state, updatedAt: doc.updatedAt, size: doc.size }
        },
      )
    },

    async peekState(id) {
      await ready
      // 못 보낸 것이 있으면 "그대로"라고 답함 (보낸 뒤 SYNCED_EVENT 로 다시 확인)
      if (has('state', id) || has('new', id)) {
        const doc = await localDoc(id)
        return doc && { updatedAt: doc.updatedAt, size: doc.size }
      }
      return attempt(
        () => inner.peekState(id),
        async () => {
          const m = await offGet(K.meta(id))
          return m && { updatedAt: m.updatedAt, size: m.size }
        },
      )
    },

    async saveState(id, state, opts = {}) {
      await ready
      const queue = async () => {
        const key = K.q('state', id)
        const prev = await offGet(key)
        const base = prev ? prev.base : ((await readSt(id)) ?? null)
        const expect = prev ? prev.expect : opts.expect
        await qPut('state', id, { state, expect, base, seq: (prev?.seq ?? 0) + 1 })
        const summary = summarize(state)
        patchRecentCopy((list) => list.map((r) => (r.id === id ? { ...r, summary } : r)))
        return expect // 서버 저장 시각은 그대로 (보낼 때 이 시각 기준으로 합침)
      }
      // 앞서 쌓인 것이 있으면 뒤에 이어 쌓음 (순서가 뒤바뀌지 않게)
      if (offline || has('state', id) || has('new', id)) return queue()
      try {
        const at = await inner.saveState(id, state, opts)
        keepDoc({ id, state, json: opts.json, updatedAt: at })
        return at
      } catch (e) {
        if (!isNetError(e)) throw e
        goOffline()
        return queue()
      }
    },

    async listRecent() {
      await ready
      return attempt(
        async () => {
          const list = await inner.listRecent()
          // 아직 서버에 없는(끊긴 동안 연) 도면도 목록에
          const extra = []
          for (const key of qset) {
            const [kind, id] = qParts(key)
            if (kind === 'new' && !list.some((r) => r.id === id)) {
              const m = await offGet(K.meta(id))
              if (m) extra.push({ ...m, summary: summarize(await readSt(id)) })
            }
          }
          const all = [...extra, ...list]
          serial('recent', () => offPut(K.recent, all))
          return all
        },
        async () => {
          // 받아 둔 목록 + 그 목록에 없는, 사본이 있는 도면 (목록을 받기 전에 끊긴 경우 등)
          const list = [...((await offGet(K.recent)) ?? [])]
          const known = new Set(list.map((r) => r.id))
          for (const { v: m } of await offAll(P + 'meta|')) {
            if (!m?.id || known.has(m.id)) continue
            const st = await readSt(m.id)
            if (st === undefined) continue
            list.push({ ...m, summary: summarize(st) })
          }
          return list.sort((a, b) => (b.lastOpened || 0) - (a.lastOpened || 0))
        },
      )
    },

    async renameFile(id, name) {
      if (offline || has('new', id)) {
        patchRecentCopy((list) => list.map((r) => (r.id === id ? { ...r, name } : r)))
        offGet(K.meta(id)).then((m) => m && offPut(K.meta(id), { ...m, name }))
        return qPut('rename', id, { name })
      }
      try {
        await inner.renameFile(id, name)
        patchRecentCopy((list) => list.map((r) => (r.id === id ? { ...r, name } : r)))
      } catch (e) {
        if (!isNetError(e)) throw e
        goOffline()
        return store.renameFile(id, name)
      }
    },

    async getLibrary() {
      await ready
      // 못 보낸 폴더 변경이 있으면 사본이 더 새로움
      if (has('lib', 'x')) return normalizeLibrary(await offGet(K.lib))
      return attempt(
        async () => {
          const lib = await inner.getLibrary()
          offPut(K.lib, lib)
          return lib
        },
        async () => normalizeLibrary(await offGet(K.lib)),
      )
    },

    saveLibrary(lib) {
      return store.updateLibrary(() => lib)
    },

    async updateLibrary(change) {
      await ready
      const queue = async () => {
        const lib = change(normalizeLibrary(await offGet(K.lib)))
        await offPut(K.lib, lib)
        libFns.push(change)
        await qPut('lib', 'x', { lib })
        return lib
      }
      if (offline || has('lib', 'x')) return queue()
      try {
        const lib = await inner.updateLibrary(change)
        offPut(K.lib, lib)
        return lib
      } catch (e) {
        if (!isNetError(e)) throw e
        goOffline()
        return queue()
      }
    },

    async getTextIndex(id) {
      await ready
      if (has('text', id)) return (await textCacheGet(uid, id).catch(() => null))?.index ?? null
      return attempt(
        () => inner.getTextIndex(id),
        async () => (await textCacheGet(uid, id).catch(() => null))?.index ?? null,
      )
    },

    async saveTextIndex(id, index) {
      if (!offline) {
        try {
          return await inner.saveTextIndex(id, index)
        } catch (e) {
          if (!isNetError(e)) throw e
          goOffline()
        }
      }
      if (!index) return
      await textCachePut(uid, id, index, null)
      await qPut('text', id, 1)
    },

    async listTextIndexes(skip = new Set()) {
      return attempt(
        () => inner.listTextIndexes(skip),
        async () => (await textCacheAll(uid)).map((r) => ({ id: r.id, index: skip.has(r.id) ? undefined : r.index })),
      )
    },

    // 사진·첨부 파일은 id 마다 내용이 바뀌지 않으므로 이 컴퓨터 사본부터
    async saveImage(docId, imageId, blob) {
      await offPut(K.img(imageId), blob)
      if (!offline) {
        try {
          return await inner.saveImage(docId, imageId, blob)
        } catch (e) {
          if (!isNetError(e)) throw e
          goOffline()
        }
      }
      await qPut('img', imageId, { docId })
    },

    async getImage(docId, imageId) {
      const kept = await offGet(K.img(imageId)).catch(() => null)
      if (kept) return kept
      return attempt(
        async () => {
          const blob = await inner.getImage(docId, imageId)
          if (blob) offPut(K.img(imageId), blob).catch(() => {})
          return blob
        },
        () => Promise.reject(offlineError('인터넷이 끊겨 있어 이 사진은 볼 수 없어요. 연결되면 보여요.')),
      )
    },

    listImageIds: (docId) => needOnline('사진 목록을 볼')(() => inner.listImageIds(docId)),

    async removeImages(docId, ids) {
      if (!ids.length) return
      ids.forEach((id) => offDelete(K.img(id)).catch(() => {}))
      if (!offline) {
        try {
          return await inner.removeImages(docId, ids)
        } catch (e) {
          if (!isNetError(e)) throw e
          goOffline()
        }
      }
      await qPut('imgop', `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, { op: 'remove', docId, ids })
    },

    async adoptImages(owner, ids) {
      if (!ids.length) return
      if (!offline) {
        try {
          return await inner.adoptImages(owner, ids)
        } catch (e) {
          if (!isNetError(e)) throw e
          goOffline()
        }
      }
      await qPut('imgop', `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, { op: 'adopt', docId: owner, ids })
    },

    // 홈 메모장·달력·Inst list·Cable schedule: cloudStore 가 이 브라우저 사본을 먼저 저장하므로, 못 보냈으면 표시만 해 두고
    // 연결되면 get* 이 사본이 더 새로운 것을 보고 다시 올림
    ...Object.fromEntries(
      Object.entries(SPECIAL_GET).flatMap(([name, getter]) => {
        const setter = getter.replace(/^get/, 'save')
        return [
          [
            getter,
            async () => {
              await ready
              return attempt(
                async () => {
                  const v = await inner[getter]()
                  if (has('special', name)) qDel(K.q('special', name))
                  return v
                },
                async () => SPECIAL_LOCAL[name](uid),
              )
            },
          ],
          [
            setter,
            async (value) => {
              if (!offline) {
                try {
                  return await inner[setter](value)
                } catch (e) {
                  if (!isNetError(e)) throw e
                  goOffline()
                }
              } else inner[setter](value).catch(() => {}) // 이 브라우저 사본은 바로 저장됨
              await qPut('special', name, 1)
            },
          ],
        ]
      }),
    ),

    removeFile: (id) => needOnline('도면을 완전히 지울')(() => inner.removeFile(id)),
    replaceFile: (id, file, o) => needOnline('PDF 를 바꿀')(() => inner.replaceFile(id, file, o)),
    removeRevisionFile: (id, key) => needOnline('예전 판을 지울')(() => inner.removeRevisionFile(id, key)),
    getRevisionFile: (id, key) => needOnline('예전 판을 받을')(() => inner.getRevisionFile(id, key)),
    importLocal: (...a) => needOnline('서버로 옮길')(() => inner.importLocal(...a)),

    async whenIdle() {
      await inner.whenIdle()
      if (flushing) await flushing
    },

    // 화면에서 부르는 것
    syncNow: () => (offline ? probe() : kick()),
    prefetchNow: () => startPrefetch(true),
    isOffline: () => offline,
  }
  netActions.syncNow = store.syncNow
  netActions.prefetchNow = store.prefetchNow
  // 앱을 켜고 조금 뒤 못 보낸 것부터 보내고 미리 받기
  ready.then(() => {
    if (!offline) kick()
    setTimeout(() => startPrefetch(), 4000)
  })
  return store
}
