// 사진첩에서 사진 하나 고르기 (Equipment 카드 관련 도면 연결 창에서). 폴더를 오가며 고르거나 이름·#태그로 찾음.
import { useMemo, useState } from 'react'
import Dialog from './Dialog'
import { FolderGlyph } from './Library'
import { childFolders, colorHex, folderLabel, folderPath } from '../lib/library'
import { ImageSource, useImageUrl } from '../lib/images'
import { ALBUM_DOC, albumOf, allTags, countPhotosIn, photoMatches, thumbId } from '../lib/album'
import { TagBar, toggleTagQuery } from './PhotoTags'

export default function AlbumPicker({ library, store, onClose, onPick }) {
  const album = albumOf(library)
  const tree = useMemo(() => ({ folders: album.folders }), [album.folders])
  const source = useMemo(() => ({ store, docId: ALBUM_DOC }), [store])
  const [folderId, setFolderId] = useState(null)
  const [query, setQuery] = useState('')
  const q = query.trim()
  const tags = useMemo(() => allTags(album), [album])
  const folders = q ? [] : childFolders(tree, folderId)
  const photos = q ? album.photos.filter((p) => photoMatches(p, q, p.folder ? folderLabel(tree, p.folder) : '')) : album.photos.filter((p) => (p.folder ?? null) === folderId)
  const path = folderId ? folderPath(tree, folderId) : []

  return (
    <ImageSource.Provider value={source}>
      <Dialog onClose={onClose} label="사진첩에서 가져오기" className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl bg-surface p-5 shadow-xl">
        <div className="flex items-center gap-2">
          <h2 className="min-w-0 flex-1 text-lg font-bold">사진첩에서 가져오기</h2>
          <button type="button" onClick={onClose} aria-label="닫기" className="rounded-md px-2 py-1 text-ink-500 hover:bg-ink-100">
            ✕
          </button>
        </div>
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="사진 이름·#태그·폴더 검색"
          className="mt-3 rounded-md border border-ink-300 bg-surface px-3 py-1.5 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
        />
        <TagBar tags={tags} query={query} onQuery={setQuery} max={14} className="mt-2" />
        {!q && (
          <nav aria-label="폴더 경로" className="mt-2 flex min-w-0 flex-wrap items-center gap-0.5 text-sm text-ink-500">
            <button type="button" onClick={() => setFolderId(null)} className={`rounded-md px-1.5 py-0.5 hover:bg-ink-100 pointer-coarse:py-1.5 ${!folderId ? 'font-semibold text-ink-800' : ''}`}>
              전체 사진
            </button>
            {path.map((f) => (
              <span key={f.id} className="flex items-center gap-0.5">
                <span className="text-ink-300">›</span>
                <button
                  type="button"
                  onClick={() => setFolderId(f.id)}
                  className={`max-w-40 truncate rounded-md px-1.5 py-0.5 hover:bg-ink-100 pointer-coarse:py-1.5 ${f.id === folderId ? 'font-semibold text-ink-800' : ''}`}
                >
                  {f.name}
                </button>
              </span>
            ))}
          </nav>
        )}
        <div className="mt-2 min-h-40 flex-1 overflow-y-auto">
          {folders.length > 0 && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {folders.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFolderId(f.id)}
                  className="flex min-w-0 items-center gap-2 rounded-lg p-2 text-left ring-1 ring-ink-200 hover:bg-ink-50 pointer-coarse:py-3"
                >
                  <FolderGlyph className="h-6 w-6 shrink-0" hex={colorHex(f.color)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink-800">{f.name}</span>
                    <span className="block text-xs text-ink-400 tabular-nums">사진 {countPhotosIn(album, f.id)}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
          {photos.length > 0 ? (
            <ul className={`grid grid-cols-3 gap-2 sm:grid-cols-4 ${folders.length ? 'mt-3' : ''}`}>
              {photos.map((p) => (
                <li key={p.id}>
                  <Pick photo={p} where={q && p.folder ? folderLabel(tree, p.folder) : ''} onPick={() => onPick(p)} onTag={(t) => setQuery((cur) => toggleTagQuery(cur, t))} />
                </li>
              ))}
            </ul>
          ) : (
            !folders.length && (
              <p className="py-10 text-center text-sm text-pretty text-ink-500">
                {q ? '찾는 사진이 없어요.' : album.photos.length ? '이 폴더에는 사진이 없어요.' : '사진첩이 비어 있어요. 홈의 사진 칸에서 사진을 올려 두면 여기서 골라 연결할 수 있어요.'}
              </p>
            )
          )}
        </div>
      </Dialog>
    </ImageSource.Provider>
  )
}

function Pick({ photo, where, onPick, onTag }) {
  const url = useImageUrl(thumbId(photo.id))
  return (
    <div>
      <button type="button" onClick={onPick} title={`${photo.name} 연결하기`} className="block w-full overflow-hidden rounded-lg text-left ring-1 ring-ink-200 hover:ring-2 hover:ring-brand-400">
        <div className="theme-light relative aspect-[4/3] bg-ink-100">
          {url ? (
            <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />
          ) : (
            <span className="absolute inset-0 m-auto h-4 w-4 animate-spin rounded-full border-2 border-ink-200 border-t-ink-500" />
          )}
        </div>
        <div className="truncate px-1.5 py-1 text-xs font-medium text-ink-700">{photo.name}</div>
        {where && <div className="-mt-1 truncate px-1.5 pb-1 text-[11px] text-ink-400">{where}</div>}
      </button>
      {photo.tags?.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {photo.tags.slice(0, 3).map((t) => (
            <button key={t} type="button" onClick={() => onTag(t)} className="max-w-full truncate rounded-full bg-ink-100 px-1.5 py-px text-[10px] text-ink-600 hover:bg-brand-50 hover:text-brand-700">
              #{t}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
