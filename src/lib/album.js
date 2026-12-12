// 홈 '사진' 칸의 사진첩. 시스템별로 나눌 폴더와 사진 목록.
// 폴더 정보(library)의 album 칸에 둠 → 여러 기기에서 고쳐도 폴더 정보처럼 합쳐지고, 인터넷이 끊겨도 나중에 보냄.
// { folders: [{ id, name, color, parent? }], photos: [{ id, name, folder?, w, h, at, size, tags? }] }
// tags: 해시태그 ['FT-1001', '명판'] (# 없이, 겹치지 않게)
// 사진 파일은 도면 사진과 같은 저장소(서버는 pdfs 보관함 "uid/img/사진 id")에 주인 ALBUM_DOC 로 둠
// (도면 지우기·안 쓰는 사진 정리에 안 걸림). 목록에 보일 작은 그림은 따로 thumbId(사진 id) 로 저장.
import { addFolder, deleteFolder, editFolder, folderSubtree, normalizeLibrary, reorderSiblings } from './library'
import { newImageId, prepareImage } from './images'

export const ALBUM_DOC = '__album__'
export const EMPTY_ALBUM = { folders: [], photos: [] }
export const THUMB_SIDE = 360
export const thumbId = (id) => `${id}_t`

export function normalizeAlbum(a) {
  const folders = normalizeLibrary({ folders: a?.folders }).folders
  const ids = new Set(folders.map((f) => f.id))
  const photos = Array.isArray(a?.photos)
    ? a.photos
        .filter((p) => p && typeof p.id === 'string')
        .map((p) => {
          const out = {
            id: p.id,
            name: typeof p.name === 'string' ? p.name : '사진',
            w: Number(p.w) || 0,
            h: Number(p.h) || 0,
            at: Number(p.at) || 0,
          }
          if (p.size) out.size = Number(p.size) || 0
          if (p.folder && ids.has(p.folder)) out.folder = p.folder
          const tags = cleanTags(p.tags)
          if (tags.length) out.tags = tags
          return out
        })
    : []
  return { folders, photos }
}

export const albumOf = (lib) => lib?.album ?? EMPTY_ALBUM

// 사진첩만 바꾸기: fn(album) → 새 album
export const withAlbum = (fn) => (lib) => ({ ...lib, album: fn(albumOf(lib)) })

// 폴더 다루기는 도면 폴더 함수를 그대로 씀 (folders 만 보므로). 폴더를 지우면 안의 사진은 한 단계 위로
export const addAlbumFolder = (name, color, parent) =>
  withAlbum((a) => ({
    ...a,
    folders: addFolder({ folders: a.folders }, name, color, parent).folders,
  }))
export const editAlbumFolder = (id, changes) =>
  withAlbum((a) => ({
    ...a,
    folders: editFolder({ folders: a.folders }, id, changes).folders,
  }))
export const reorderAlbumFolders = (order) =>
  withAlbum((a) => ({
    ...a,
    folders: reorderSiblings({ folders: a.folders }, order).folders,
  }))
export const deleteAlbumFolder = (id) =>
  withAlbum((a) => {
    const up = a.folders.find((f) => f.id === id)?.parent ?? null
    const folders = deleteFolder({ folders: a.folders, assign: {} }, id).folders
    const photos = a.photos.map((p) => (p.folder !== id ? p : up ? { ...p, folder: up } : stripFolder(p)))
    return { folders, photos }
  })

function stripFolder(p) {
  const { folder: _f, ...rest } = p
  return rest
}

// 새 사진은 맨 앞에 (최근 것부터)
export const addPhotos = (list) =>
  withAlbum((a) => ({
    ...a,
    photos: [...list, ...a.photos.filter((p) => !list.some((n) => n.id === p.id))],
  }))
export const movePhotos = (ids, folder) =>
  withAlbum((a) => {
    const set = new Set(ids)
    const ok = folder && a.folders.some((f) => f.id === folder)
    return {
      ...a,
      photos: a.photos.map((p) => (!set.has(p.id) ? p : ok ? { ...p, folder } : stripFolder(p))),
    }
  })
export const renamePhoto = (id, name) =>
  withAlbum((a) => ({
    ...a,
    photos: a.photos.map((p) => (p.id === id ? { ...p, name: name.trim() || p.name } : p)),
  }))
export const removePhotos = (ids) =>
  withAlbum((a) => ({
    ...a,
    photos: a.photos.filter((p) => !ids.includes(p.id)),
  }))

// ---------- 해시태그 ----------
// 글자 하나를 태그로: 앞의 # 와 앞뒤 공백·쉼표를 빼고 30자까지
export const cleanTag = (t) =>
  String(t ?? '')
    .replace(/^[#\s,]+|[\s,]+$/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 30)
export function cleanTags(list) {
  if (!Array.isArray(list)) return []
  const out = []
  const seen = new Set()
  for (const t of list) {
    const c = cleanTag(t)
    if (c && !seen.has(c.toLowerCase())) {
      seen.add(c.toLowerCase())
      out.push(c)
    }
  }
  return out
}
// "#FT-1001 #명판, 펌프" → ['FT-1001', '명판', '펌프']
export const parseTags = (text) => cleanTags(String(text ?? '').split(/[\s,#]+/))

// 고른 사진에 태그 더하기·빼기
export const tagPhotos = (ids, { add = [], remove = [] }) =>
  withAlbum((a) => {
    const set = new Set(ids)
    const drop = new Set(remove.map((t) => t.toLowerCase()))
    return {
      ...a,
      photos: a.photos.map((p) => {
        if (!set.has(p.id)) return p
        const tags = cleanTags([...(p.tags ?? []).filter((t) => !drop.has(t.toLowerCase())), ...add])
        const { tags: _t, ...rest } = p
        return tags.length ? { ...rest, tags } : rest
      }),
    }
  })
export const setPhotoTags = (id, tags) =>
  withAlbum((a) => ({
    ...a,
    photos: a.photos.map((p) => {
      if (p.id !== id) return p
      const { tags: _t, ...rest } = p
      const clean = cleanTags(tags)
      return clean.length ? { ...rest, tags: clean } : rest
    }),
  }))

// 쓰인 태그 [{ tag, n }] 많이 쓴 순
export function allTags(album) {
  const by = new Map()
  for (const p of album.photos)
    for (const t of p.tags ?? []) {
      const k = t.toLowerCase()
      const cur = by.get(k)
      if (cur) cur.n += 1
      else by.set(k, { tag: t, n: 1 })
    }
  return [...by.values()].sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag, 'ko', { numeric: true }))
}

// 찾기: 띄어쓰기로 나눈 조각이 모두 맞아야 함. "#태그" 조각은 태그 첫머리와, 나머지는 이름·태그·폴더 이름 어디든
export function photoMatches(photo, query, folderName = '') {
  const parts = String(query ?? '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  if (!parts.length) return true
  const tags = (photo.tags ?? []).map((t) => t.toLowerCase())
  const hay = `${photo.name} ${tags.join(' ')} ${folderName}`.toLowerCase()
  return parts.every((q) => {
    if (q.startsWith('#')) {
      const t = cleanTag(q).toLowerCase()
      return !t || tags.some((x) => x.startsWith(t))
    }
    return hay.includes(q)
  })
}

// 폴더(하위 폴더 포함) 안 사진 수
export function countPhotosIn(album, folderId) {
  const ids = folderSubtree({ folders: album.folders }, folderId)
  return album.photos.filter((p) => ids.has(p.folder)).length
}

const pad = (n) => String(n).padStart(2, '0')
export function pastedName(d = new Date()) {
  return `붙여넣은 사진 ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// 파일 이름에서 확장자 빼기 (붙여넣은 사진은 브라우저가 image.png 로 줌)
export function photoName(file, i = 0) {
  const raw = file?.name ?? ''
  if (!raw || /^image\.(png|jpe?g|gif|webp)$/i.test(raw)) return pastedName() + (i ? ` (${i + 1})` : '')
  return raw.replace(/\.[a-z0-9]{2,5}$/i, '')
}

// 사진 하나 올리기: 긴 변 1800px 로 줄인 사진 + 작은 그림. → 사진첩 목록에 넣을 { id, name, folder?, w, h, at, size }
export async function uploadPhoto(store, file, { folder = null, index = 0, onReady } = {}) {
  const full = await prepareImage(file)
  const thumb = await prepareImage(full.blob, { maxSide: THUMB_SIDE })
  const id = newImageId()
  onReady?.(id, full.blob, thumb.blob) // 저장 전에 화면에 먼저 보이게
  await store.saveImage(ALBUM_DOC, thumbId(id), thumb.blob)
  await store.saveImage(ALBUM_DOC, id, full.blob)
  const photo = {
    id,
    name: photoName(file, index),
    w: full.width,
    h: full.height,
    at: Date.now(),
    size: full.blob.size,
  }
  if (folder) photo.folder = folder
  return photo
}

export function deletePhotoFiles(store, ids) {
  return store.removeImages(
    ALBUM_DOC,
    ids.flatMap((id) => [id, thumbId(id)]),
  )
}
