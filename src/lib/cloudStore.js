// 로그인했을 때 쓰는 서버 저장소 (Supabase).
// - documents 표: 도면 이름·크기, 측정값(state), 마지막으로 연 시각
// - pdfs 보관함: PDF 파일. 경로는 "사용자id/파일이름의 해시.pdf" (자기 폴더만 읽고 쓸 수 있음)
// storage.js 의 localStore 와 같은 모양의 함수를 돌려줍니다.
// 폴더 정보는 documents 표의 특별한 한 줄(file_key = LIBRARY_KEY)의 state 에 보관 (표를 새로 만들지 않으려고)
// 검색용 글자 색인도 도면마다 특별한 한 줄(file_key = "@text|" + 도면 id, size 0)에 보관.
// 도면에 넣은 사진은 pdfs 보관함의 "사용자id/img/사진 id" 에 파일로 두고, 사진마다 특별한 한 줄
// (file_key = "@img|" + 사진 id, name = 도면 id, state = { type, path })로 어느 도면 사진인지 기록.
// 메모에 첨부한 엑셀도 같은 방식("사용자id/img/파일 id").
// 보관함이 아직 그 종류를 받지 않게 설정돼 있으면(설정 SQL 을 다시 실행하기 전) 예전처럼 state 에 base64 로 넣고,
// 예전에 base64 로 넣은 사진·엑셀은 열 때 보관함으로 옮겨 DB 공간을 비웁니다.
// 개정판으로 바꾼 도면의 예전 판 PDF 는 "사용자id/rev/파일이름의 해시/판 key.pdf" (lib/revision.js).
// 홈 메모장 글도 특별한 한 줄(file_key = NOTE_KEY)의 state 에 { text, at } 로 보관. 달력 일정은 CAL_KEY 줄에 { events, at }.
// 특별한 줄은 모두 size 가 0 이라 실제 도면(size > 0)과 구분됩니다.
import { diffState } from './statePatch'
import { cacheDelete, cacheGet, cachePrune, cachePut, offGet, offPut, summarize, SUMMARY_VERSION, textCacheDelete, textCacheGet, textCachePrune, textCachePut } from './storage'
import { normalizeLibrary } from './library'
import { loadLocalNote, normalizeNote, saveLocalNote } from './homeNote'
import { loadLocalCal, normalizeCal, saveLocalCal } from './calEvents'
import { loadLocalCables, normalizeCables, saveLocalCables } from './cableSchedule'
import { loadLocalInstList, normalizeInstList, saveLocalInstList } from './instList'
import { base64ToBlob, blobToBase64 } from './images'

export const BUCKET = 'pdfs'
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024 // Supabase 무료 플랜의 파일 하나 최대 크기
const MAX_RECENT = 200
const LIBRARY_KEY = '__library__'
const NOTE_KEY = '__home_note__' // 홈 메모장 (lib/homeNote.js)
const CAL_KEY = '__calendar__' // 달력 일정 (lib/calEvents.js)
const INST_LIST_KEY = '__inst_list__' // Inst list: 올린 계기 목록 (lib/instList.js)
const CABLE_KEY = '__cable_schedule__' // Cable schedule 목록 (lib/cableSchedule.js)
const TEXT_PREFIX = '@text|'
// 서버 시각 글자는 모양이 달라도(…Z / …+00:00) 같은 시각이면 같음
const sameTime = (a, b) => a != null && b != null && (a === b || Date.parse(a) === Date.parse(b))
const IMAGE_PREFIX = '@img|'
const COLS = 'file_key, name, size, storage_path, has_file, state, last_opened, updated_at'
// 측정값 없이 도면 줄만 (이 컴퓨터에 같은 판 사본이 있으면 측정값은 사본을 씀, lib/offlineStore.js)
const HEAD_COLS = 'file_key, name, size, storage_path, has_file, last_opened, updated_at'

const toRecord = (row) =>
  row && {
    id: row.file_key,
    name: row.name,
    size: row.size,
    path: row.storage_path,
    hasFile: row.has_file,
    state: row.state,
    summary: row.summary ?? (row.state !== undefined ? summarize(row.state) : undefined),
    lastOpened: Date.parse(row.last_opened),
    updatedAt: row.updated_at ?? null, // 마지막 저장 시각 (여러 기기에서 고칠 때 덮어쓰기 막기)
  }

const check = ({ data, error }) => {
  if (error) throw error
  return data
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function createCloudStore(supabase, user) {
  const uid = user.id
  const table = () => supabase.from('documents')
  const bucket = () => supabase.storage.from(BUCKET)
  // 한글 파일 이름은 보관함 경로에 못 쓰므로 해시로 바꿈
  const pathFor = async (id) => `${uid}/${(await sha256Hex(id)).slice(0, 40)}.pdf`
  const revDir = async (id) => `${uid}/rev/${(await sha256Hex(id)).slice(0, 40)}`
  const revPath = async (id, key) => `${await revDir(id)}/${key}.pdf`

  // 아직 끝나지 않은 서버 요청 (로그아웃 전에 기다림)
  const inflight = new Set()
  const track = (p) => {
    inflight.add(p)
    const done = () => inflight.delete(p)
    p.then(done, done)
    return p
  }

  async function findRow(id, cols = COLS) {
    return toRecord(check(await table().select(cols).eq('user_id', uid).eq('file_key', id).maybeSingle()))
  }

  async function upload(id, path, file) {
    if (file.size > MAX_UPLOAD_BYTES) {
      const e = new Error('file too large')
      e.code = 'too_large'
      throw e
    }
    check(await bucket().upload(path, file, { contentType: 'application/pdf', upsert: true }))
    check(await table().update({ has_file: true }).eq('user_id', uid).eq('file_key', id))
  }

  // 특별한 줄(사진·검색 색인·폴더 정보) 저장
  const upsertSpecial = (fileKey, name, state, at = new Date().toISOString()) =>
    table()
      .upsert(
        {
          user_id: uid,
          file_key: fileKey,
          name,
          size: 0,
          storage_path: '',
          state,
          last_opened: new Date(0).toISOString(),
          updated_at: at,
        },
        { onConflict: 'user_id,file_key' },
      )
      .then(check)

  // ---------- 홈 메모장·달력·Inst list·Cable schedule (특별한 줄 하나 + 이 브라우저 사본) ----------
  // 사본은 서버에 못 올린 것을 지키고, 서버 것이 바뀌지 않았으면 다시 받지 않게 함.
  // 앱을 켤 때 서버의 고친 시각(at)만 먼저 물어봄: 사본과 같으면 내려받지 않고(Inst list 는 1만 줄이면 약 1MB),
  // 사본이 더 새로우면(못 올린 것) 다시 올리고, 서버가 더 새로우면 받아서 사본도 바꿈.
  const SPECIALS = {
    note: { key: NOTE_KEY, name: '홈 메모장', load: loadLocalNote, save: saveLocalNote, normalize: normalizeNote },
    cal: { key: CAL_KEY, name: '달력 일정', load: loadLocalCal, save: saveLocalCal, normalize: normalizeCal },
    inst: { key: INST_LIST_KEY, name: 'Inst list', load: loadLocalInstList, save: saveLocalInstList, normalize: normalizeInstList },
    cable: { key: CABLE_KEY, name: 'Cable schedule', load: loadLocalCables, save: saveLocalCables, normalize: normalizeCables },
  }
  const specialRow = (key, cols) => table().select(cols).eq('user_id', uid).eq('file_key', key).maybeSingle()

  async function syncSpecial({ key, name, load, save, normalize }) {
    const local = load(uid)
    let head
    let known = true
    try {
      head = check(await specialRow(key, 'at:state->>at'))
    } catch (e) {
      console.warn(`${name} 시각 확인 실패, 통째로 받음`, e)
      known = false // 모르면 아래에서 통째로 받아 비교
    }
    const serverAt = Number(head?.at) || 0
    if (known && local.at > serverAt) {
      track(upsertSpecial(key, name, local)).catch((e) => console.warn(`${name} 다시 올리기 실패`, e))
      return local
    }
    // 서버에 줄이 없거나(사본도 비어 있음) 같은 판이면 사본 그대로
    if (known && (!head || (local.at && serverAt === local.at))) return local
    const server = normalize(check(await specialRow(key, 'state'))?.state)
    if (server.at < local.at) {
      // 사본이 더 새로움: 시각 확인이 안 됐을 때나, 받는 사이 이 창에서 고쳤을 때
      track(upsertSpecial(key, name, local)).catch((e) => console.warn(`${name} 다시 올리기 실패`, e))
      return local
    }
    if (server.at === local.at && local.at) return local
    save(server, uid)
    return server
  }

  function saveSpecial({ key, name, save }, value) {
    save(value, uid)
    return track(upsertSpecial(key, name, value))
  }

  const imagePath = (imageId) => `${uid}/img/${imageId}`

  // 사진·첨부 파일(엑셀)을 보관함에 올림. 보관함이 그 종류를 받지 않으면 false
  // (이번 창에서는 그 종류만 다시 시도하지 않음. 엑셀이 막혀도 사진은 계속 보관함에)
  const bucketTakes = { image: true, file: true }
  const kindOf = (blob) => (/^image\//.test(blob.type) ? 'image' : 'file')
  async function uploadImage(imageId, blob) {
    const kind = kindOf(blob)
    if (!bucketTakes[kind]) return false
    const { error } = await bucket().upload(imagePath(imageId), blob, {
      contentType: blob.type || 'application/octet-stream',
      upsert: true,
    })
    if (!error) return true
    bucketTakes[kind] = false
    console.warn('파일을 보관함에 올리지 못해 DB 에 저장합니다', error)
    return false
  }

  async function putImage(docId, imageId, blob) {
    const state = (await uploadImage(imageId, blob))
      ? { type: blob.type, path: imagePath(imageId) }
      : { type: blob.type, data: await blobToBase64(blob) }
    await upsertSpecial(IMAGE_PREFIX + imageId, docId, state)
  }

  // 예전에 DB 에 base64 로 넣은 사진·엑셀을 보관함으로 옮김 (실패해도 그대로 둠)
  async function moveImageToBucket(docId, imageId, blob) {
    if (!(await uploadImage(imageId, blob))) return
    await upsertSpecial(IMAGE_PREFIX + imageId, docId, { type: blob.type, path: imagePath(imageId) })
  }

  async function removeImageFiles(fileKeys) {
    const paths = fileKeys.map((k) => imagePath(k.slice(IMAGE_PREFIX.length)))
    if (paths.length) await bucket().remove(paths) // 보관함에 없는 사진(예전 방식)은 그냥 넘어감
  }

  async function insertRow(fields) {
    const res = await table().insert({ user_id: uid, ...fields }).select(COLS).single()
    if (res.error?.code === '23505') return findRow(fields.file_key) // 같은 파일을 동시에 두 번 연 경우
    return toRecord(check(res))
  }

  // 도면 목록은 잠깐 기억해 두고 홈·계기 목록(모든 도면)·관련 도면 연결 창이 같이 씀.
  // 이 창에서 저장·이름 바꾸기를 하면 기억한 목록도 바로 고치고, 파일을 열거나 지우면 다음에 새로 받음.
  // 다른 기기에서 바꾼 것은 RECENT_TTL 이 지나면 반영
  const RECENT_TTL = 60_000
  let recent = null // { at, promise }
  const forgetRecent = () => {
    recent = null
  }
  const patchRecent = (fn) => {
    if (recent) recent.promise = recent.promise.then(fn)
  }

  // 홈 목록 요약 보관: 도면 id → { at: 그 요약을 받은 때의 서버 저장 시각, s: 요약 }.
  // 요약은 도면이 많으면 합쳐서 1MB 가까이 되므로, 목록은 저장 시각까지만 받고 바뀐 도면의 요약만 받음.
  // 이 브라우저 IndexedDB 에 두어 앱을 다시 켜도 씀 (오프라인 사본과 같은 칸, 키 "uid|sums")
  const SUMS_KEY = `${uid}|sums`
  let sums = null // Map
  const loadSums = async () => {
    if (!sums) {
      const kept = await offGet(SUMS_KEY).catch(() => null)
      sums = new Map(kept && typeof kept === 'object' ? Object.entries(kept) : [])
    }
    return sums
  }
  let sumsTimer = null
  const persistSums = () => {
    clearTimeout(sumsTimer)
    sumsTimer = setTimeout(() => {
      if (sums) offPut(SUMS_KEY, Object.fromEntries(sums)).catch(() => {})
    }, 1000)
  }
  const rememberSum = (id, at, summary) => {
    if (!sums || !at || summary === undefined) return
    sums.set(id, { at, s: summary })
    persistSums()
  }

  async function fetchRecent() {
    const heads = check(
      await table()
        .select(HEAD_COLS)
        .eq('user_id', uid)
        .neq('file_key', LIBRARY_KEY)
        .gt('size', 0)
        .order('last_opened', { ascending: false })
        .limit(MAX_RECENT),
    )
    const kept = await loadSums()
    const need = heads.filter((h) => !sameTime(kept.get(h.file_key)?.at, h.updated_at)).map((h) => h.file_key)
    const got = new Map()
    for (let i = 0; i < need.length; i += 50) {
      const part = check(
        await table()
          .select('file_key, updated_at, summary:state->summary')
          .eq('user_id', uid)
          .in('file_key', need.slice(i, i + 50)),
      )
      for (const r of part) got.set(r.file_key, r)
    }
    const rows = heads.map((h) => {
      const g = got.get(h.file_key)
      // 그사이 다시 저장됐으면 새로 받은 쪽 시각을 따름
      if (g) return { ...h, updated_at: g.updated_at, summary: g.summary }
      return { ...h, summary: kept.get(h.file_key)?.s }
    })
    for (const r of rows) if (got.has(r.file_key)) rememberSum(r.file_key, r.updated_at, r.summary ?? null)
    // 목록에서 빠진 도면(지움)은 보관에서도 뺌
    const ids = new Set(heads.map((h) => h.file_key))
    let dropped = false
    for (const id of kept.keys())
      if (!ids.has(id)) {
        kept.delete(id)
        dropped = true
      }
    if (dropped) persistSums()
    // 요약이 없거나 예전 모양(검색용 글 notes 없음, 판 v 가 낮음)인 도면만 측정값 전체를 받아 요약하고,
    // 요약을 서버에 한 번 고쳐 써 둠 (다음부터는 요약만 받음). 그사이 다른 저장이 있었으면 쓰지 않음
    const isOld = (r) => !Array.isArray(r.summary?.notes) || (r.summary?.v ?? 1) < SUMMARY_VERSION
    const old = rows.filter(isOld).map((r) => r.file_key)
    if (old.length) {
      const full = check(await table().select('file_key, state, updated_at').eq('user_id', uid).in('file_key', old))
      const byKey = new Map(full.map((r) => [r.file_key, r]))
      for (const r of rows) {
        if (!isOld(r) || !byKey.has(r.file_key)) continue
        const { state, updated_at } = byKey.get(r.file_key)
        r.summary = summarize(state)
        rememberSum(r.file_key, updated_at, r.summary)
        lastSaved.delete(r.file_key) // 저장 시각은 그대로 두고 요약만 고치므로, 다음 저장은 통째로
        if (state)
          table()
            .update({ state: { ...state, summary: r.summary } })
            .eq('user_id', uid)
            .eq('file_key', r.file_key)
            .eq('updated_at', updated_at)
            .then(check)
            .catch((e) => console.warn(e))
      }
    }
    const list = rows.map(toRecord)
    cachePrune(new Set(list.map((r) => r.path))).catch(() => {})
    return list
  }

  // 바뀐 곳만 저장하기: 도면 id → { at: 그때 서버 저장 시각, tree: 그때 저장한 상태, n: 이어서 바뀐 곳만 보낸 횟수 }
  const lastSaved = new Map()
  const PATCH_RUN = 30 // 이만큼 이어서 보냈으면 한 번은 통째로 (혹시 어긋났더라도 바로잡힘)
  let patchable = true

  let libChain = Promise.resolve() // 폴더 정보 바꾸기 차례

  return {
    kind: 'cloud',
    saveDelay: 1500, // 서버 저장은 연달아 고치는 동안 모아서 한 번에 (창을 닫을 때는 바로 저장)
    user,

    // 파일을 열 때: 서버 목록에 올리고(처음이면 PDF 업로드), 저장된 측정값을 돌려줌.
    // 업로드는 기다리지 않고 upload 로 진행 상황을 넘겨줍니다.
    // withState: false 면 측정값은 받지 않음 (rec.state 가 undefined)
    async rememberFile(id, file, { withState = true } = {}) {
      forgetRecent()
      const now = new Date().toISOString()
      let rec = await findRow(id, 'file_key')
      if (rec) {
        rec = toRecord(
          check(
            await table()
              .update({ last_opened: now })
              .eq('user_id', uid)
              .eq('file_key', id)
              .select(withState ? COLS : HEAD_COLS)
              .single(),
          ),
        )
      } else {
        rec = await insertRow({ file_key: id, name: file.name, size: file.size, storage_path: await pathFor(id), last_opened: now })
      }
      forgetRecent() // 그사이 받은 목록이 있었으면 순서가 옛것이라 버림
      cachePut(rec.path, file).catch(() => {})
      return { ...rec, upload: rec.hasFile ? null : track(upload(id, rec.path, file)) }
    },

    async touchFile(id, { withState = true } = {}) {
      forgetRecent()
      const rows = check(
        await table()
          .update({ last_opened: new Date().toISOString() })
          .eq('user_id', uid)
          .eq('file_key', id)
          .select(withState ? COLS : HEAD_COLS),
      )
      forgetRecent()
      return toRecord(rows[0]) ?? null
    },

    // 이 기기에 받아 둔 사본이 있으면 그것을, 없으면 서버에서 받음
    async getFile(id) {
      const rec = await findRow(id, 'file_key, storage_path, has_file, size')
      if (!rec) return null
      const cached = await cacheGet(rec.path).catch(() => null)
      // 다른 기기에서 개정판으로 바꿨으면 받아 둔 사본은 예전 판 (크기로 알아봄)
      if (cached && (!rec.size || cached.size === rec.size)) return cached
      if (!rec.hasFile) {
        const e = new Error('pdf not uploaded')
        e.code = 'no_file'
        throw e
      }
      const blob = check(await bucket().download(rec.path))
      cachePut(rec.path, blob).catch(() => {})
      return blob
    },

    // expect: 이 창이 마지막으로 본 저장 시각 (updatedAt). 주면 서버가 그대로일 때만 저장하고,
    // 그사이 다른 기기(창)가 저장했으면 code 'conflict' 오류 → 받는 쪽이 합쳐서 다시 저장 (lib/autosave.js)
    // 돌려주는 값: 새 저장 시각
    // 이 창이 바로 전에 저장한 것이 서버에 그대로 있으면(저장 시각 expect 가 그때 받은 시각) 바뀐 곳만 보냄 (lib/statePatch.js).
    // 처음 저장, 다른 기기와 합친 뒤, 실패한 뒤, 서버에 함수가 없을 때는 예전처럼 통째로 저장.
    // json: state 를 JSON.stringify 한 글 (자동 저장이 같은 내용인지 보려고 이미 만든 것, 있으면 다시 만들지 않음)
    saveState(id, state, { expect, json } = {}) {
      const summary = summarize(state)
      const at = new Date().toISOString()
      const conflict = () => {
        const e = new Error('state changed elsewhere')
        e.code = 'conflict'
        return e
      }
      return track(
        (async () => {
          // 서버에 들어가는 모양 그대로 (undefined 등이 빠진 것)
          const summaryJson = JSON.stringify(summary)
          const stateJson = json ?? JSON.stringify(state)
          const tree = { ...JSON.parse(stateJson), summary: JSON.parse(summaryJson) }
          const treeSize = stateJson.length + summaryJson.length
          const prev = lastSaved.get(id)
          lastSaved.delete(id) // 아래에서 성공해야 다시 넣음
          let done = false
          if (patchable && prev && expect != null && sameTime(prev.at, expect) && prev.n < PATCH_RUN) {
            const ops = diffState(prev.tree, tree)
            // 거의 다 바뀌었으면 통째로 보내는 편이 나음
            if (ops && JSON.stringify(ops).length < treeSize * 0.5) {
              const { data, error } = await supabase.rpc('patch_document_state', { p_file_key: id, p_expect: expect, p_at: at, p_ops: ops })
              if (!error) {
                if (!data) throw conflict()
                lastSaved.set(id, { at, tree, n: prev.n + 1 })
                done = true
              } else if (error.code === 'PGRST202' || error.code === '42883') {
                patchable = false // 서버에 함수가 아직 없음: 이 창에서는 통째로 저장
              } else console.warn('바뀐 곳만 저장 실패, 통째로 저장', error)
            }
          }
          if (!done) {
            let q = table().update({ state: tree, updated_at: at }).eq('user_id', uid).eq('file_key', id)
            if (expect !== undefined) q = expect === null ? q.is('updated_at', null) : q.eq('updated_at', expect)
            const rows = check(await q.select('file_key'))
            if (expect !== undefined && !rows.length) throw conflict()
            if (rows.length) lastSaved.set(id, { at, tree, n: 0 })
          }
          patchRecent((list) => list.map((r) => (r.id === id ? { ...r, summary } : r)))
          if (sums) rememberSum(id, at, JSON.parse(summaryJson)) // 다음 목록 받을 때 이 도면 요약은 다시 받지 않음
          return at
        })(),
      )
    },

    // 서버에 저장된 도면 상태 { state, updatedAt, size } (다른 기기에서 고쳤는지 볼 때)
    async getState(id) {
      const row = check(await table().select('state, updated_at, size').eq('user_id', uid).eq('file_key', id).maybeSingle())
      return row && { state: row.state, updatedAt: row.updated_at ?? null, size: row.size }
    },
    async peekState(id) {
      const row = check(await table().select('updated_at, size').eq('user_id', uid).eq('file_key', id).maybeSingle())
      return row && { updatedAt: row.updated_at ?? null, size: row.size }
    },

    // 돌려주는 배열은 매번 새로 (받는 쪽이 정렬해도 기억한 목록은 그대로)
    async listRecent() {
      if (!recent || Date.now() - recent.at > RECENT_TTL) {
        const entry = { at: Date.now(), promise: fetchRecent() }
        entry.promise.catch(() => {
          if (recent === entry) recent = null
        })
        recent = entry
      }
      return [...(await recent.promise)]
    },

    renameFile(id, name) {
      patchRecent((list) => list.map((r) => (r.id === id ? { ...r, name } : r)))
      return track(table().update({ name }).eq('user_id', uid).eq('file_key', id).then(check))
    },

    // 검색 색인은 크므로(도면 하나에 수십 kB ~ 1MB) 한 번 받으면 이 브라우저에 두고,
    // 서버 줄의 고친 시각이 같으면 다시 받지 않음 (storage.js textCache*)
    async getTextIndex(id) {
      const row = (cols) => table().select(cols).eq('user_id', uid).eq('file_key', TEXT_PREFIX + id).maybeSingle()
      const kept = await textCacheGet(uid, id).catch(() => null)
      if (kept) {
        const head = check(await row('updated_at'))
        if (!head) {
          textCacheDelete(uid, id).catch(() => {})
          return null
        }
        if (sameTime(head.updated_at, kept.stamp)) return kept.index
      }
      const full = check(await row('state, updated_at'))
      if (full?.state) textCachePut(uid, id, full.state, full.updated_at).catch(() => {})
      else if (kept) textCacheDelete(uid, id).catch(() => {})
      return full?.state ?? null
    },

    saveTextIndex(id, index) {
      const at = new Date().toISOString()
      return track(
        upsertSpecial(TEXT_PREFIX + id, '검색 색인', index, at).then((r) => {
          ;(index ? textCachePut(uid, id, index, at) : textCacheDelete(uid, id)).catch(() => {})
          return r
        }),
      )
    },

    // 미리 받기(오프라인 대비): 이 브라우저에 없거나 판이 다른 색인만 받아 둠.
    // listTextIndexes 와 달리 받아 둔 색인을 읽지 않음 (모두 합치면 수 MB 라 읽기만 해도 화면이 잠깐 멈춤).
    // 받아 둔 색인의 저장 시각은 "uid|tstamps" 한 칸에 따로 적어 둠
    async syncTextIndexes() {
      const heads = check(
        await table().select('file_key, updated_at').eq('user_id', uid).eq('size', 0).like('file_key', `${TEXT_PREFIX}%`),
      )
      const ids = heads.map((h) => h.file_key.slice(TEXT_PREFIX.length))
      textCachePrune(uid, new Set(ids)).catch(() => {})
      const key = `${uid}|tstamps`
      const old = (await offGet(key).catch(() => null)) ?? {}
      const stamps = {}
      const missing = []
      for (let i = 0; i < heads.length; i++) {
        const at = heads[i].updated_at
        if (sameTime(old[ids[i]], at)) {
          stamps[ids[i]] = at
          continue
        }
        // 적어 둔 시각이 없으면(처음 한 번, 또는 열어 보며 받은 것) 그 색인 하나만 읽어 확인
        const kept = await textCacheGet(uid, ids[i]).catch(() => null)
        if (kept && sameTime(kept.stamp, at)) stamps[ids[i]] = at
        else missing.push(heads[i].file_key)
      }
      // 색인 하나가 1MB 를 넘기도 해서 조금씩
      for (let i = 0; i < missing.length; i += 10) {
        const rows = check(await table().select('file_key, state, updated_at').eq('user_id', uid).in('file_key', missing.slice(i, i + 10)))
        for (const r of rows) {
          if (!r.state) continue
          const id = r.file_key.slice(TEXT_PREFIX.length)
          await textCachePut(uid, id, r.state, r.updated_at).catch(() => {})
          stamps[id] = r.updated_at
        }
      }
      await offPut(key, stamps).catch(() => {})
      return missing.length
    },

    // skip: 이미 받아 둔 색인의 도면 id (그 색인은 다시 받지 않고 index 를 비워서 돌려줌)
    async listTextIndexes(skip = new Set()) {
      const heads = check(
        await table().select('file_key, updated_at').eq('user_id', uid).eq('size', 0).like('file_key', `${TEXT_PREFIX}%`),
      )
      const keys = heads.map((r) => r.file_key)
      const ids = keys.map((k) => k.slice(TEXT_PREFIX.length))
      textCachePrune(uid, new Set(ids)).catch(() => {})
      const fetched = new Map()
      // 이 브라우저에 둔 사본이 서버와 같은 판이면 그대로 씀
      const missing = []
      await Promise.all(
        heads.map(async (h, i) => {
          if (skip.has(ids[i])) return
          const kept = await textCacheGet(uid, ids[i]).catch(() => null)
          if (kept && sameTime(kept.stamp, h.updated_at)) fetched.set(h.file_key, kept.index)
          else missing.push(h.file_key)
        }),
      )
      for (let i = 0; i < missing.length; i += 50) {
        const rows = check(await table().select('file_key, state, updated_at').eq('user_id', uid).in('file_key', missing.slice(i, i + 50)))
        for (const r of rows) {
          fetched.set(r.file_key, r.state)
          if (r.state) textCachePut(uid, r.file_key.slice(TEXT_PREFIX.length), r.state, r.updated_at).catch(() => {})
        }
      }
      return keys.map((k, i) => ({ id: ids[i], index: skip.has(ids[i]) ? undefined : fetched.get(k) }))
    },

    saveImage(docId, imageId, blob) {
      return track(putImage(docId, imageId, blob))
    },

    async getImage(docId, imageId) {
      const row = check(
        await table().select('name, state').eq('user_id', uid).eq('file_key', IMAGE_PREFIX + imageId).maybeSingle(),
      )
      const st = row?.state
      if (st?.path) return check(await bucket().download(st.path))
      if (!st?.data) return null
      const blob = base64ToBlob(st.data, st.type || 'image/jpeg')
      track(moveImageToBucket(row.name, imageId, blob).catch((e) => console.warn('사진 옮기기 실패', e)))
      return blob
    },

    async listImageIds(docId) {
      const rows = check(
        await table().select('file_key').eq('user_id', uid).eq('size', 0).eq('name', docId).like('file_key', `${IMAGE_PREFIX}%`),
      )
      return rows.map((r) => r.file_key.slice(IMAGE_PREFIX.length))
    },

    // 사진·첨부 파일의 주인 도면 바꾸기 (같은 Equipment 카드끼리 같이 쓰는 파일, lib/cardSync.js)
    adoptImages(owner, ids) {
      if (!ids.length) return Promise.resolve()
      const keys = ids.map((id) => IMAGE_PREFIX + id)
      return track(
        (async () => {
          for (let i = 0; i < keys.length; i += 50)
            check(await table().update({ name: owner }).eq('user_id', uid).eq('size', 0).neq('name', owner).in('file_key', keys.slice(i, i + 50)).select('file_key'))
        })(),
      )
    },

    removeImages(docId, ids) {
      if (!ids.length) return Promise.resolve()
      const keys = ids.map((id) => IMAGE_PREFIX + id)
      return track(
        (async () => {
          check(await table().delete().eq('user_id', uid).in('file_key', keys))
          await removeImageFiles(keys)
        })(),
      )
    },

    async getLibrary() {
      const row = check(await table().select('state').eq('user_id', uid).eq('file_key', LIBRARY_KEY).maybeSingle())
      return normalizeLibrary(row?.state)
    },

    saveLibrary(lib) {
      return track(upsertSpecial(LIBRARY_KEY, '폴더 정보', lib))
    },

    // 폴더 정보 바꾸기: 서버의 지금 폴더 정보를 받아 change 를 적용하고, 그사이 다른 기기가 저장했으면 다시 받아 적용.
    // (오래 켜 둔 창이 다른 기기에서 바꾼 폴더·별명을 덮어쓰지 않게) 바꾼 결과를 돌려줌. 한 번에 하나씩 차례로
    updateLibrary(change) {
      const run = async () => {
        for (let i = 0; i < 4; i++) {
          const row = check(await table().select('state, updated_at').eq('user_id', uid).eq('file_key', LIBRARY_KEY).maybeSingle())
          const lib = change(normalizeLibrary(row?.state))
          if (!row) {
            await upsertSpecial(LIBRARY_KEY, '폴더 정보', lib)
            return lib
          }
          const rows = check(
            await table()
              .update({ state: lib, updated_at: new Date().toISOString() })
              .eq('user_id', uid)
              .eq('file_key', LIBRARY_KEY)
              .eq('updated_at', row.updated_at)
              .select('file_key'),
          )
          if (rows.length) return lib
        }
        throw new Error('폴더 정보가 계속 바뀌어 저장하지 못함')
      }
      const p = libChain.then(run, run)
      libChain = p.catch(() => {})
      return track(p)
    },

    // 홈 메모장·달력·Inst list·Cable schedule: 서버와 이 브라우저 사본 중 나중에 고친 것 (syncSpecial)
    getHomeNote: () => syncSpecial(SPECIALS.note),
    saveHomeNote: (note) => saveSpecial(SPECIALS.note, note),
    getCalendar: () => syncSpecial(SPECIALS.cal),
    saveCalendar: (cal) => saveSpecial(SPECIALS.cal, cal),
    getInstList: () => syncSpecial(SPECIALS.inst),
    saveInstList: (list) => saveSpecial(SPECIALS.inst, list),
    getCableSchedules: () => syncSpecial(SPECIALS.cable),
    saveCableSchedules: (c) => saveSpecial(SPECIALS.cable, c),

    // 개정판으로 바꾸기: 같은 자리(경로)에 새 PDF 를 덮어 올림. keepKey 가 있으면 지금 PDF 를 예전 판 자리에 복사해 둠.
    // 돌려주는 값 { kept }: 예전 판 PDF 를 보관했는지 (서버에 없고 이 기기에도 사본이 없으면 못 함)
    async replaceFile(id, file, { keepKey } = {}) {
      if (file.size > MAX_UPLOAD_BYTES) {
        const e = new Error('file too large')
        e.code = 'too_large'
        throw e
      }
      forgetRecent()
      const rec = await findRow(id, 'file_key, storage_path, has_file')
      if (!rec) throw new Error('missing doc')
      let kept = false
      if (keepKey) {
        const dest = await revPath(id, keepKey)
        if (rec.hasFile) {
          const { error } = await bucket().copy(rec.path, dest)
          if (error) console.warn('예전 판 복사 실패', error)
          else kept = true
        }
        if (!kept) {
          const old = await cacheGet(rec.path).catch(() => null)
          if (old) {
            const { error } = await bucket().upload(dest, old, { contentType: 'application/pdf', upsert: true })
            if (error) console.warn('예전 판 보관 실패', error)
            else kept = true
          }
        }
      }
      await track(
        (async () => {
          check(await bucket().upload(rec.path, file, { contentType: 'application/pdf', upsert: true }))
          check(await table().update({ has_file: true, name: file.name, size: file.size }).eq('user_id', uid).eq('file_key', id))
        })(),
      )
      await cachePut(rec.path, file).catch(() => {})
      forgetRecent()
      return { kept }
    },

    async getRevisionFile(id, key) {
      const path = await revPath(id, key)
      const cached = await cacheGet(path).catch(() => null)
      if (cached) return cached
      const blob = check(await bucket().download(path))
      cachePut(path, blob).catch(() => {})
      return blob
    },

    async removeRevisionFile(id, key) {
      const path = await revPath(id, key)
      await track(bucket().remove([path]).then(check))
      cacheDelete(path).catch(() => {})
    },

    async removeFile(id) {
      forgetRecent()
      const rec = await findRow(id)
      if (!rec) return
      check(await bucket().remove([rec.path]))
      // 예전 판 PDF 들
      const dir = await revDir(id)
      const revs = (await bucket().list(dir, { limit: 1000 })).data ?? []
      if (revs.length) await bucket().remove(revs.map((f) => `${dir}/${f.name}`))
      check(await table().delete().eq('user_id', uid).in('file_key', [id, TEXT_PREFIX + id]))
      const images = check(await table().delete().eq('user_id', uid).eq('size', 0).eq('name', id).like('file_key', `${IMAGE_PREFIX}%`).select('file_key'))
      await removeImageFiles(images.map((r) => r.file_key))
      cacheDelete(rec.path).catch(() => {})
    },

    // 브라우저에만 있던 도면을 서버로 옮기기. 서버에 이미 있으면 서버 쪽 측정값을 그대로 둠.
    // images: 그 도면에 넣은 사진 [{ id, blob }]
    // revs: 예전 판 PDF [{ key, blob }]
    async importLocal(doc, blob, images = [], revs = []) {
      forgetRecent()
      let rec = await findRow(doc.id)
      if (!rec) {
        rec = await insertRow({
          file_key: doc.id,
          name: doc.name,
          size: doc.size,
          storage_path: await pathFor(doc.id),
          state: doc.state ?? null,
          last_opened: new Date(doc.lastOpened || Date.now()).toISOString(),
        })
      }
      for (const img of images) await putImage(doc.id, img.id, img.blob)
      for (const r of revs)
        check(await bucket().upload(await revPath(doc.id, r.key), r.blob, { contentType: 'application/pdf', upsert: true }))
      if (!rec.hasFile && blob) await upload(doc.id, rec.path, blob)
      if (blob) cachePut(rec.path, blob).catch(() => {})
    },

    // ---------- 인터넷 없이 쓰기용 (lib/offlineStore.js) ----------
    pathOf: pathFor,
    // 모든 도면의 저장 시각·PDF 자리 (미리 받아 둘 것 고르기)
    async listHeads() {
      const rows = check(
        await table().select('file_key, name, size, storage_path, has_file, last_opened, updated_at').eq('user_id', uid).neq('file_key', LIBRARY_KEY).gt('size', 0),
      )
      return rows.map(toRecord)
    },
    // 도면 여러 개의 전체 줄 (측정값 포함)
    async getRows(ids) {
      const out = []
      for (let i = 0; i < ids.length; i += 10)
        out.push(...check(await table().select(COLS).eq('user_id', uid).in('file_key', ids.slice(i, i + 10))).map(toRecord))
      return out
    },
    // 모든 사진·첨부 파일 [{ id, docId }]
    async listAllImages() {
      const rows = check(await table().select('file_key, name').eq('user_id', uid).eq('size', 0).like('file_key', `${IMAGE_PREFIX}%`))
      return rows.map((r) => ({ id: r.file_key.slice(IMAGE_PREFIX.length), docId: r.name }))
    },

    // 보내는 중인 저장이 모두 끝날 때까지 (끝나자마자 이어 보내는 것까지)
    async whenIdle() {
      while (inflight.size) await Promise.allSettled([...inflight])
    },
  }
}
