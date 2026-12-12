// 홈 '사진' 칸: 사진첩. 시스템별 폴더(도면 폴더와 같은 모양)에 현장 사진·명판 사진 등을 모아 둠.
// 올리기: 눌러서 고르기, 화면에 끌어다 놓기, Ctrl/⌘+V 붙여넣기. 긴 변 1800px 로 줄여 저장하고 작은 그림도 따로 둠.
// 폴더·사진 목록은 폴더 정보(library.album)에, 사진 파일은 도면 사진과 같은 저장소(주인 ALBUM_DOC)에 (lib/album.js)
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Dialog from './Dialog'
import PhotoViewer from './PhotoViewer'
import { Chevron, Crumb, FolderDialog, FolderGlyph, FolderMenu, FolderSelect, FolderTree, SectionLabel } from './Library'
import { childFolders, colorHex, folderLabel, folderPath } from '../lib/library'
import { TagBar, TagDialog, toggleTagQuery } from './PhotoTags'
import { ImageSource, cachedImageUrl, getImageBlob, isImageFile, rememberImage, useImageUrl } from '../lib/images'
import { isTypingTarget } from '../lib/dom'
import {
  ALBUM_DOC,
  addAlbumFolder,
  addPhotos,
  albumOf,
  allTags,
  photoMatches,
  setPhotoTags,
  tagPhotos,
  countPhotosIn,
  deleteAlbumFolder,
  deletePhotoFiles,
  editAlbumFolder,
  movePhotos,
  removePhotos,
  renamePhoto,
  reorderAlbumFolders,
  thumbId,
  uploadPhoto,
} from '../lib/album'

const DRAG_TYPE = 'application/x-jcp-photo'
const OPEN_KEY = 'pdf-measure:album-folder'
const TREE_KEY = 'pdf-measure:album-tree-open'

function loadOpen() {
  try {
    return localStorage.getItem(OPEN_KEY) || null
  } catch {
    return null
  }
}

const folderMeta = (subs, count) => [subs > 0 && `하위 폴더 ${subs}`, count > 0 && `사진 ${count}`].filter(Boolean).join(' · ') || '비어 있음'
const dateLabel = (at) =>
  at
    ? new Date(at).toLocaleDateString('ko-KR', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : ''

// 클립보드·끌어놓기에서 사진 파일만
const imageFiles = (dt) => {
  const files = [...(dt?.files ?? [])].filter(isImageFile)
  if (files.length) return files
  return [...(dt?.items ?? [])]
    .filter((it) => it.kind === 'file' && /^image\//.test(it.type))
    .map((it) => it.getAsFile())
    .filter(Boolean)
}

export default function HomeAlbum({ library, onUpdateLibrary, store }) {
  const album = albumOf(library)
  const tree = useMemo(() => ({ folders: album.folders }), [album.folders])
  const source = useMemo(() => ({ store, docId: ALBUM_DOC }), [store])
  const [openId, setOpenIdState] = useState(loadOpen)
  const openFolder = album.folders.find((f) => f.id === openId) ?? null
  const setOpenId = useCallback((id) => {
    setOpenIdState(id)
    try {
      if (id) localStorage.setItem(OPEN_KEY, id)
      else localStorage.removeItem(OPEN_KEY)
    } catch {
      // 무시
    }
  }, [])
  const [folderDialog, setFolderDialog] = useState(null) // {} 새 폴더, 폴더 = 고치기
  const [uploads, setUploads] = useState(null) // { done, total }
  const [error, setError] = useState('')
  const [dropping, setDropping] = useState(false)
  const [dropTarget, setDropTarget] = useState(undefined)
  const [selected, setSelected] = useState(null) // 고르는 중이면 Set
  const [viewing, setViewing] = useState(null) // 크게 보는 사진 순번
  const [renaming, setRenaming] = useState(null) // 사진
  const [moving, setMoving] = useState(null) // 옮길 사진 id 목록
  const [tagging, setTagging] = useState(null) // 태그 고칠 사진 id 목록
  const [query, setQuery] = useState('') // 이름·#태그·폴더 찾기 (모든 폴더에서)
  const fileRef = useRef(null)
  const busyRef = useRef(false)
  const queueRef = useRef([])

  const level = childFolders(tree, openFolder?.id ?? null)
  const searching = query.trim().length > 0
  const tags = useMemo(() => allTags(album), [album])
  const whereOf = (p) => (p.folder ? folderLabel(tree, p.folder) : '')
  const shown = searching ? album.photos.filter((p) => photoMatches(p, query, whereOf(p))) : album.photos.filter((p) => (p.folder ?? null) === (openFolder?.id ?? null))
  const path = openFolder ? folderPath(tree, openFolder.id) : []
  const countIn = (id) => countPhotosIn(album, id)

  // ---------- 올리기 ----------
  // 지금 연 폴더에 넣음. 여러 장이면 차례로 (하나 끝날 때마다 목록에 들어가서 중간에 꺼도 올린 것은 남음)
  const upload = useCallback(
    async (files) => {
      const list = files.filter(isImageFile)
      if (!list.length) return
      queueRef.current.push(
        ...list.map((file, i) => ({
          file,
          folder: openFolder?.id ?? null,
          i: list.length > 1 ? i : 0,
        })),
      )
      setUploads((u) => ({
        done: u?.done ?? 0,
        total: (u?.total ?? 0) + list.length,
      }))
      if (busyRef.current) return
      busyRef.current = true
      setError('')
      let failed = 0
      while (queueRef.current.length) {
        const { file, folder, i } = queueRef.current.shift()
        try {
          const photo = await uploadPhoto(store, file, {
            folder,
            index: i,
            onReady: (id, full, thumb) => {
              rememberImage(id, full)
              rememberImage(thumbId(id), thumb)
            },
          })
          onUpdateLibrary(addPhotos([photo]))
        } catch (e) {
          console.warn('사진 올리기 실패', e)
          failed += 1
        }
        setUploads((u) => (u ? { ...u, done: u.done + 1 } : u))
      }
      busyRef.current = false
      setUploads(null)
      if (failed) setError(`사진 ${failed}장을 올리지 못했어요. JPG·PNG 사진인지 확인하고 다시 해 주세요.`)
    },
    [store, onUpdateLibrary, openFolder?.id],
  )

  // Ctrl/⌘+V: 입력 칸이 아니면 사진첩에 바로 올림
  useEffect(() => {
    const onPaste = (e) => {
      if (e.defaultPrevented || isTypingTarget(document.activeElement) || isTypingTarget(e.target)) return
      const files = imageFiles(e.clipboardData)
      if (!files.length) return
      e.preventDefault()
      upload(files)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [upload])

  // 화면에 사진 끌어다 놓기 (앱 전체의 'PDF 열기' 안내로 넘어가지 않게 멈춤). PDF 는 그대로 앱이 엶
  const hideTimer = useRef(null)
  const isFileDrag = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files')
  const pageDrop = {
    onDragOver: (e) => {
      if (!isFileDrag(e)) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'copy'
      setDropping(true)
      clearTimeout(hideTimer.current)
      hideTimer.current = setTimeout(() => setDropping(false), 400)
    },
    onDrop: (e) => {
      if (!isFileDrag(e)) return
      setDropping(false)
      const files = imageFiles(e.dataTransfer)
      if (!files.length) return // PDF 등은 앱이 받음
      e.preventDefault()
      e.stopPropagation()
      upload(files)
    },
  }
  useEffect(() => () => clearTimeout(hideTimer.current), [])

  // ---------- 목록에서 빠진 사진 되찾기 ----------
  // 사진 파일은 저장됐는데 목록에 없을 때(저장 도중 끊김, 예전 판 앱이 폴더 정보를 덮어씀 등) 맨 위에 다시 넣음
  const albumRef = useRef(album)
  albumRef.current = album
  useEffect(() => {
    let cancelled = false
    const t = setTimeout(async () => {
      try {
        const ids = await store.listImageIds(ALBUM_DOC)
        if (cancelled) return
        const full = ids.filter((id) => !id.endsWith('_t'))
        const have = new Set(albumRef.current.photos.map((p) => p.id))
        const lost = full.filter((id) => !have.has(id))
        if (!lost.length) return
        const at = Date.now()
        onUpdateLibrary((lib) => {
          const a = albumOf(lib)
          const known = new Set(a.photos.map((p) => p.id))
          const back = lost
            .filter((id) => !known.has(id))
            .map((id, i) => ({
              id,
              name: `되찾은 사진 ${i + 1}`,
              w: 0,
              h: 0,
              at,
            }))
          return back.length ? addPhotos(back)(lib) : lib
        })
      } catch {
        // 끊겨 있거나 목록을 못 받으면 다음에
      }
    }, 2500)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store])

  // ---------- 폴더 ----------
  const askDeleteFolder = (folder) => {
    const subs = childFolders(tree, folder.id).length
    const direct = album.photos.filter((p) => p.folder === folder.id).length
    const parent = album.folders.find((f) => f.id === folder.parent)
    const where = parent ? `"${parent.name}" 폴더로` : '폴더 밖으로'
    const inside = [subs && `하위 폴더 ${subs}개`, direct && `사진 ${direct}장`].filter(Boolean).join('와 ')
    const ask = inside ? `"${folder.name}" 폴더를 삭제할까요? 안에 있는 ${inside}은 그대로 ${where} 나와요.` : `"${folder.name}" 폴더를 삭제할까요?`
    if (!window.confirm(ask)) return
    if (folder.id === openId) setOpenId(folder.parent ?? null)
    onUpdateLibrary(deleteAlbumFolder(folder.id))
  }
  const menuFor = (folder) => ({
    onEdit: () => setFolderDialog(folder),
    onNewSub: () => setFolderDialog({ parent: folder.id }),
    onDelete: () => askDeleteFolder(folder),
  })

  // 사진을 끌어다 폴더(나무·카드·경로)에 놓기
  const dropProps = (key, folderId) => ({
    onDragOver: (e) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'move'
      setDropTarget(key)
    },
    onDragLeave: (e) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setDropTarget((t) => (t === key ? undefined : t))
    },
    onDrop: (e) => {
      const raw = e.dataTransfer.getData(DRAG_TYPE)
      if (!raw) return
      e.preventDefault()
      e.stopPropagation()
      setDropTarget(undefined)
      onUpdateLibrary(movePhotos(raw.split(','), folderId))
      setSelected(null)
    },
  })

  // ---------- 사진 ----------
  const removeSome = async (ids) => {
    const n = ids.length
    if (!n || !window.confirm(n > 1 ? `사진 ${n}장을 삭제할까요? 되돌릴 수 없어요.` : `"${album.photos.find((p) => p.id === ids[0])?.name}" 사진을 삭제할까요? 되돌릴 수 없어요.`)) return
    try {
      await deletePhotoFiles(store, ids)
      onUpdateLibrary(removePhotos(ids))
      setSelected(null)
      setViewing(null)
    } catch (e) {
      console.warn(e)
      setError('사진을 지우지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.')
    }
  }
  const download = async (p) => {
    const blob = await getImageBlob(source, p.id)
    if (!blob) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${p.name}.${blob.type === 'image/png' ? 'png' : 'jpg'}`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  }
  const toggle = (id) =>
    setSelected((s) => {
      const next = new Set(s ?? [])
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <ImageSource.Provider value={source}>
      <div className="mx-auto w-full max-w-7xl" {...pageDrop}>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            upload([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="group flex w-full items-center gap-3 rounded-xl border border-dashed border-ink-300 bg-surface/80 px-4 py-2.5 text-left transition-colors hover:border-brand-400 hover:bg-brand-50/60 pointer-coarse:py-3.5"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 ring-1 ring-brand-100 transition-colors group-hover:bg-brand-100" aria-hidden="true">
            <CameraIcon className="h-4.5 w-4.5" />
          </span>
          <span className="min-w-0 flex-1 text-sm">
            <span className="font-semibold text-ink-800">{uploads ? `사진 올리는 중… ${uploads.done}/${uploads.total}` : '사진 끌어다 놓기 · Ctrl+V 붙여넣기 · 눌러서 고르기'}</span>
            <span className="ml-2 hidden text-ink-500 sm:inline">{openFolder ? `"${openFolder.name}" 폴더에 들어가요` : '여러 장을 한 번에 올릴 수 있어요'}</span>
          </span>
          {uploads && <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />}
        </button>
        {error && (
          <div role="alert" className="mt-2 flex items-center gap-2 rounded-lg bg-danger-50 px-3 py-2 text-sm text-danger-700 ring-1 ring-danger-200">
            <span className="min-w-0 flex-1">{error}</span>
            <button onClick={() => setError('')} className="shrink-0 rounded-md px-2 py-0.5 text-xs hover:bg-danger-100" aria-label="닫기">
              ✕
            </button>
          </div>
        )}

        <div className={`mt-6 ${album.folders.length ? 'flex flex-col gap-6 lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[16rem_minmax(0,1fr)]' : ''}`}>
          {album.folders.length > 0 && (
            <div className="min-w-0 self-start max-lg:hidden lg:sticky lg:top-0 lg:max-h-[calc(100dvh-8rem)] lg:overflow-y-auto lg:p-0.5">
              <FolderTree
                library={tree}
                total={album.photos.length}
                countIn={countIn}
                openFolderId={openFolder?.id ?? null}
                onOpen={setOpenId}
                dropProps={dropProps}
                dropTarget={dropTarget}
                onReorder={(order) => onUpdateLibrary(reorderAlbumFolders(order))}
                allLabel="전체 사진"
                openKey={TREE_KEY}
              />
            </div>
          )}

          <div className="min-w-0 space-y-5">
            {/* 지금 폴더: 경로 + 이름 + 동작 */}
            <div>
              {openFolder && (
                <nav aria-label="폴더 경로" className="mb-1.5 flex min-w-0 items-center gap-0.5 text-sm text-ink-500">
                  <button
                    onClick={() => setOpenId(openFolder.parent ?? null)}
                    title="상위 폴더로"
                    aria-label="상위 폴더로"
                    className="-ml-1.5 mr-0.5 rounded-lg p-1 text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800 pointer-coarse:p-2"
                  >
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M15 18l-6-6 6-6" />
                    </svg>
                  </button>
                  <Crumb label="전체 사진" onClick={() => setOpenId(null)} drop={dropProps('crumb:', null)} over={dropTarget === 'crumb:'} />
                  {path.slice(0, -1).map((f) => (
                    <span key={f.id} className="flex min-w-0 items-center gap-0.5">
                      <Chevron />
                      <Crumb label={f.name} onClick={() => setOpenId(f.id)} drop={dropProps(`crumb:${f.id}`, f.id)} over={dropTarget === `crumb:${f.id}`} />
                    </span>
                  ))}
                </nav>
              )}
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
                {openFolder ? (
                  <FolderGlyph className="h-8 w-8 shrink-0" hex={colorHex(openFolder.color)} />
                ) : (
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ink-100 text-ink-600">
                    <CameraIcon className="h-5 w-5" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-lg font-semibold tracking-tight text-ink-900">{openFolder ? openFolder.name : '전체 사진'}</h2>
                  <p className="text-xs text-ink-500 tabular-nums">{openFolder ? folderMeta(level.length, countIn(openFolder.id)) : `폴더 ${album.folders.length} · 사진 ${album.photos.length}`}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {shown.length > 0 && (
                    <button
                      onClick={() => setSelected((s) => (s ? null : new Set()))}
                      aria-pressed={!!selected}
                      className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium shadow-xs transition-colors pointer-coarse:py-2.5 ${
                        selected ? 'border-brand-300 bg-brand-50 text-brand-700' : 'border-ink-200 bg-surface text-ink-700 hover:bg-ink-50'
                      }`}
                    >
                      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M4 4h16v16H4zM8 12l3 3 5-6" />
                      </svg>
                      {selected ? '고르기 끝' : '고르기'}
                    </button>
                  )}
                  <button
                    onClick={() => setFolderDialog({ parent: openFolder?.id ?? null })}
                    title={openFolder ? `"${openFolder.name}" 안에 하위 폴더 만들기` : '새 폴더 만들기 (시스템별로 나누기)'}
                    className="flex items-center gap-1.5 rounded-lg border border-ink-200 bg-surface px-3 py-1.5 text-sm font-medium text-ink-700 shadow-xs transition-colors hover:bg-ink-50 pointer-coarse:py-2.5"
                  >
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                    {openFolder ? '하위 폴더' : '새 폴더'}
                  </button>
                  {openFolder && <FolderMenu {...menuFor(openFolder)} label={openFolder.name} bordered />}
                </div>
              </div>
            </div>

            {(album.photos.length > 0 || searching) && (
              <div className="space-y-2">
                <div className="relative">
                  <svg
                    viewBox="0 0 24 24"
                    className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-400"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <path d="M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4" />
                  </svg>
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && query) {
                        e.preventDefault()
                        setQuery('')
                      }
                    }}
                    placeholder="사진 찾기: 이름, #태그, 폴더 (모든 폴더에서)"
                    aria-label="사진 찾기"
                    className="w-full rounded-lg border border-ink-200 bg-surface py-2 pr-3 pl-9 text-sm text-ink-800 shadow-xs outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 pointer-coarse:py-2.5"
                  />
                </div>
                <TagBar tags={tags} query={query} onQuery={setQuery} />
              </div>
            )}

            {!searching && level.length > 0 && (
              <section>
                <SectionLabel>{openFolder ? '하위 폴더' : '폴더'}</SectionLabel>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
                  {level.map((folder) => {
                    const count = countIn(folder.id)
                    const subs = childFolders(tree, folder.id).length
                    const over = dropTarget === folder.id
                    return (
                      <div
                        key={folder.id}
                        {...dropProps(folder.id, folder.id)}
                        className={`relative rounded-xl bg-surface shadow-xs transition-colors ${over ? 'bg-brand-50 ring-2 ring-brand-400' : 'ring-1 ring-ink-200 hover:ring-ink-300'}`}
                      >
                        <button className="flex w-full min-w-0 items-center gap-3 rounded-xl p-3 pr-11 text-left pointer-coarse:py-3.5" onClick={() => setOpenId(folder.id)} title="폴더 열기">
                          <FolderGlyph className="h-9 w-9 shrink-0" hex={colorHex(folder.color)} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-ink-800">{folder.name}</span>
                            <span className={`block truncate text-xs tabular-nums ${count || subs ? 'text-ink-500' : 'text-ink-400'}`}>{folderMeta(subs, count)}</span>
                          </span>
                        </button>
                        <div className="absolute inset-y-0 right-1.5 flex items-center">
                          <FolderMenu {...menuFor(folder)} label={folder.name} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            )}

            <section
              {...(openFolder || searching ? {} : dropProps('none', null))}
              className={`rounded-xl ring-2 ring-offset-4 ring-offset-transparent transition-colors ${!openFolder && !searching && dropTarget === 'none' ? 'ring-brand-400' : 'ring-transparent'}`}
            >
              <div className="mb-2 flex items-center gap-2">
                <SectionLabel inline>
                  {searching ? '찾은 사진 (모든 폴더)' : openFolder ? '이 폴더의 사진' : album.folders.length ? '폴더에 넣지 않은 사진' : '사진'}
                  {shown.length > 0 && <span className="ml-1.5 font-normal text-ink-400 tabular-nums">{shown.length}</span>}
                </SectionLabel>
                {selected && shown.length > 0 && (
                  <button
                    onClick={() => setSelected(selected.size === shown.length ? new Set() : new Set(shown.map((p) => p.id)))}
                    className="ml-auto rounded-md px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50 pointer-coarse:py-2"
                  >
                    {selected.size === shown.length ? '모두 풀기' : '모두 고르기'}
                  </button>
                )}
              </div>
              {shown.length ? (
                <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
                  {shown.map((p, i) => (
                    <PhotoTile
                      key={p.id}
                      photo={p}
                      picked={selected?.has(p.id) ?? false}
                      selecting={!!selected}
                      onOpen={() => (selected ? toggle(p.id) : setViewing(i))}
                      onToggle={() => toggle(p.id)}
                      dragIds={() => (selected?.has(p.id) ? [...selected] : [p.id])}
                      onRename={() => setRenaming(p)}
                      onMove={() => setMoving([p.id])}
                      onTags={() => setTagging([p.id])}
                      onTagClick={(t) => setQuery((q) => toggleTagQuery(searching ? q : '', t))}
                      where={searching ? whereOf(p) : ''}
                      onDownload={() => download(p)}
                      onDelete={() => removeSome([p.id])}
                    />
                  ))}
                </ul>
              ) : searching ? (
                <div className="rounded-xl border border-dashed border-ink-300 px-4 py-10 text-center text-sm text-ink-500">찾는 사진이 없어요.</div>
              ) : (
                <div className="rounded-xl border border-dashed border-ink-300 px-4 py-10 text-center text-sm text-pretty text-ink-500">
                  <CameraIcon className="mx-auto mb-2 h-8 w-8 text-ink-300" />
                  {level.length ? '이 폴더에 바로 들어 있는 사진은 없어요.' : '아직 사진이 없어요.'}
                  <br />
                  사진을 끌어다 놓거나 복사한 뒤 Ctrl+V(⌘+V)를 누르면 {openFolder ? '이 폴더에' : '여기에'} 바로 올라가요.
                  {!album.folders.length && (
                    <>
                      <br />
                      <span className="text-ink-400">새 폴더로 시스템별(예: Feedwater, CPP)로 나눠 둘 수 있어요.</span>
                    </>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>

        {/* 고르는 중: 아래에 동작 줄 */}
        {selected && selected.size > 0 && (
          <div className="fixed bottom-5 left-1/2 z-40 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-xl bg-ink-800 py-2 pr-2 pl-4 text-sm text-surface shadow-lg">
            <span className="tabular-nums">{selected.size}장 고름</span>
            <button onClick={() => setTagging([...selected])} className="rounded-lg px-3 py-1.5 font-semibold hover:bg-white/10 pointer-coarse:py-2.5">
              태그
            </button>
            <button onClick={() => setMoving([...selected])} className="rounded-lg px-3 py-1.5 font-semibold hover:bg-white/10 pointer-coarse:py-2.5">
              폴더로 옮기기
            </button>
            <button onClick={() => removeSome([...selected])} className="rounded-lg px-3 py-1.5 font-semibold text-danger-300 hover:bg-white/10 pointer-coarse:py-2.5">
              삭제
            </button>
            <button onClick={() => setSelected(null)} className="rounded-lg px-2 py-1.5 text-surface/70 hover:bg-white/10" aria-label="고르기 끝">
              ✕
            </button>
          </div>
        )}

        {dropping && (
          <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-brand-600/10 p-6">
            <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-brand-500 bg-surface/95 px-10 py-8 text-brand-700 shadow-lg">
              <CameraIcon className="h-9 w-9" />
              <span className="text-base font-semibold">여기에 놓으면 사진첩에 올려요</span>
              <span className="text-xs text-brand-600">{openFolder ? `"${openFolder.name}" 폴더에 들어가요` : '폴더 밖(전체 사진)에 들어가요'}</span>
            </div>
          </div>
        )}
      </div>

      {viewing != null && shown[viewing] && <AlbumViewer photos={shown} index={viewing} source={source} onIndex={setViewing} onClose={() => setViewing(null)} onDownload={download} />}

      {folderDialog && (
        <FolderDialog
          folder={folderDialog}
          library={tree}
          placeholder="예: Feedwater, CPP, 명판"
          onClose={() => setFolderDialog(null)}
          onSave={(name, color, parent) => {
            onUpdateLibrary(folderDialog.id ? editAlbumFolder(folderDialog.id, { name, color, parent }) : addAlbumFolder(name, color, parent))
            setFolderDialog(null)
          }}
        />
      )}

      {renaming && (
        <RenameDialog
          photo={renaming}
          onClose={() => setRenaming(null)}
          onSave={(name) => {
            onUpdateLibrary(renamePhoto(renaming.id, name))
            setRenaming(null)
          }}
        />
      )}

      {tagging && (
        <TagDialog
          photos={album.photos.filter((p) => tagging.includes(p.id))}
          known={tags}
          onClose={() => setTagging(null)}
          onSave={({ tags: one, add, remove }) => {
            onUpdateLibrary(one ? setPhotoTags(tagging[0], one) : tagPhotos(tagging, { add, remove }))
            setTagging(null)
          }}
        />
      )}

      {moving && (
        <MoveDialog
          tree={tree}
          count={moving.length}
          initial={album.photos.find((p) => p.id === moving[0])?.folder ?? ''}
          onClose={() => setMoving(null)}
          onSave={(folder) => {
            onUpdateLibrary(movePhotos(moving, folder || null))
            setMoving(null)
            setSelected(null)
          }}
        />
      )}
    </ImageSource.Provider>
  )
}

function PhotoTile({ photo, picked, selecting, onOpen, onToggle, dragIds, onRename, onMove, onTags, onTagClick, where, onDownload, onDelete }) {
  const url = useImageUrl(thumbId(photo.id))
  const [menu, setMenu] = useState(false)
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, dragIds().join(','))
        e.dataTransfer.effectAllowed = 'move'
      }}
      className={`group relative overflow-hidden rounded-xl bg-surface shadow-xs transition-shadow ${picked ? 'ring-2 ring-brand-500' : 'ring-1 ring-ink-200 hover:ring-ink-300'}`}
    >
      <button onClick={onOpen} className="block w-full text-left" title={selecting ? '고르기' : `${photo.name} 크게 보기`}>
        <div className="theme-light relative aspect-[4/3] w-full bg-ink-100">
          {url ? (
            <img src={url} alt={photo.name} draggable={false} className="h-full w-full object-cover" loading="lazy" />
          ) : (
            <span className="absolute inset-0 grid place-items-center">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-ink-200 border-t-ink-500" />
            </span>
          )}
        </div>
        <div className="px-2.5 py-2">
          <div className="truncate text-sm font-medium text-ink-800">{photo.name}</div>
          <div className="truncate text-xs text-ink-400 tabular-nums">
            {where ? `${where} · ` : ''}
            {dateLabel(photo.at)}
          </div>
        </div>
      </button>
      {photo.tags?.length > 0 && (
        <div className="-mt-1 flex flex-wrap gap-1 px-2.5 pb-2">
          {photo.tags.slice(0, 4).map((t) => (
            <button
              key={t}
              onClick={() => onTagClick(t)}
              title={`#${t} 사진만 보기`}
              className="max-w-full truncate rounded-full bg-ink-100 px-2 py-px text-[11px] text-ink-600 hover:bg-brand-50 hover:text-brand-700 pointer-coarse:py-1"
            >
              #{t}
            </button>
          ))}
          {photo.tags.length > 4 && <span className="px-1 text-[11px] text-ink-400">+{photo.tags.length - 4}</span>}
        </div>
      )}
      {(selecting || picked) && (
        <button
          onClick={onToggle}
          aria-label={picked ? '고르기 풀기' : '고르기'}
          aria-pressed={picked}
          className={`absolute top-2 left-2 grid h-6 w-6 place-items-center rounded-full ring-2 ring-white pointer-coarse:h-8 pointer-coarse:w-8 ${picked ? 'bg-brand-600 text-white' : 'bg-black/30 text-transparent'}`}
        >
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12l5 5 9-10" />
          </svg>
        </button>
      )}
      {!selecting && (
        <div className="absolute top-1.5 right-1.5">
          <button
            onClick={() => setMenu((v) => !v)}
            aria-label={`${photo.name} 메뉴`}
            aria-haspopup="menu"
            aria-expanded={menu}
            className={`grid h-8 w-8 place-items-center rounded-lg bg-black/45 text-white transition-opacity hover:bg-black/60 pointer-coarse:h-10 pointer-coarse:w-10 pointer-coarse:opacity-100 ${menu ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'}`}
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
              <circle cx="5" cy="12" r="1.8" />
              <circle cx="12" cy="12" r="1.8" />
              <circle cx="19" cy="12" r="1.8" />
            </svg>
          </button>
          {menu && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
              <div role="menu" className="absolute top-full right-0 z-40 mt-1 w-44 rounded-xl bg-surface p-1 text-sm shadow-lg ring-1 ring-ink-200">
                {[
                  ['태그', onTags],
                  ['이름 바꾸기', onRename],
                  ['폴더로 옮기기', onMove],
                  ['내려받기', onDownload],
                ].map(([label, fn]) => (
                  <button
                    key={label}
                    role="menuitem"
                    onClick={() => {
                      setMenu(false)
                      fn()
                    }}
                    className="flex w-full rounded-lg px-2.5 py-2 text-left text-ink-700 hover:bg-ink-100 pointer-coarse:py-3"
                  >
                    {label}
                  </button>
                ))}
                <div className="mx-2 my-1 h-px bg-ink-100" />
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenu(false)
                    onDelete()
                  }}
                  className="flex w-full rounded-lg px-2.5 py-2 text-left text-danger-600 hover:bg-danger-50 pointer-coarse:py-3"
                >
                  사진 삭제
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </li>
  )
}

// 크게 보기: 지금 사진과 옆 사진만 원래 크기로 불러옴
function AlbumViewer({ photos, index, source, onIndex, onClose, onDownload }) {
  const [, bump] = useState(0)
  useEffect(() => {
    let alive = true
    for (const i of [index, index + 1, index - 1]) {
      const p = photos[i]
      if (p && !cachedImageUrl(p.id)) getImageBlob(source, p.id).then(() => alive && bump((n) => n + 1))
    }
    return () => {
      alive = false
    }
  }, [photos, index, source])
  const p = photos[index]
  return (
    <PhotoViewer
      urls={photos.map((x) => cachedImageUrl(x.id))}
      index={index}
      onIndex={onIndex}
      onClose={onClose}
      title={
        <span>
          {p.name}
          {p.tags?.map((t) => (
            <span key={t} className="ml-1.5 text-white/60">
              #{t}
            </span>
          ))}
        </span>
      }
      actions={
        <button onClick={() => onDownload(p)} title="내려받기" className="flex h-9 items-center gap-1.5 rounded-full bg-white/10 px-3.5 text-sm font-medium text-white hover:bg-white/20">
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
          </svg>
          내려받기
        </button>
      }
    />
  )
}

function RenameDialog({ photo, onClose, onSave }) {
  const [name, setName] = useState(photo.name)
  return (
    <Dialog
      as="form"
      onClose={onClose}
      label="사진 이름 바꾸기"
      panelProps={{
        onSubmit: (e) => {
          e.preventDefault()
          if (name.trim()) onSave(name.trim())
        },
      }}
      className="w-full max-w-sm rounded-2xl bg-surface p-5 shadow-xl"
    >
      <h3 className="text-lg font-semibold">사진 이름 바꾸기</h3>
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onFocus={(e) => e.target.select()}
        maxLength={80}
        className="mt-4 w-full rounded-lg border border-ink-300 bg-surface px-3 py-2 text-ink-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
      />
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-ink-600 hover:bg-ink-100">
          취소
        </button>
        <button type="submit" disabled={!name.trim()} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-press disabled:opacity-50">
          저장
        </button>
      </div>
    </Dialog>
  )
}

function MoveDialog({ tree, count, initial, onClose, onSave }) {
  const [folder, setFolder] = useState(initial)
  return (
    <Dialog
      as="form"
      onClose={onClose}
      label="사진 폴더로 옮기기"
      panelProps={{
        onSubmit: (e) => {
          e.preventDefault()
          onSave(folder)
        },
      }}
      className="w-full max-w-sm rounded-2xl bg-surface p-5 shadow-xl"
    >
      <h3 className="text-lg font-semibold">{count > 1 ? `사진 ${count}장 옮기기` : '사진 옮기기'}</h3>
      <label className="mt-4 block text-sm font-medium text-ink-600">
        넣을 폴더
        <FolderSelect library={tree} value={folder} onChange={setFolder} />
      </label>
      <p className="mt-2 text-xs text-ink-400">사진을 왼쪽 폴더나 폴더 칸에 끌어다 놓아도 옮겨져요.</p>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-ink-600 hover:bg-ink-100">
          취소
        </button>
        <button type="submit" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-press">
          옮기기
        </button>
      </div>
    </Dialog>
  )
}

export function CameraIcon({ className }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 8h3l2-3h6l2 3h3a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  )
}
