// 홈 화면의 도면 목록: 폴더 칸, 도면 줄, 폴더 만들기·고치기 창
import Dialog from './Dialog'
import { useEffect, useRef, useState } from 'react'
import { useDragReorder } from '../lib/useDragReorder'
import {
  FOLDER_COLORS,
  childFolders,
  colorHex,
  deleteFolder,
  displayName,
  fileBase,
  folderPath,
  folderSubtree,
  folderTree,
  moveDoc,
  reorderSiblings,
  setAlias,
} from '../lib/library'

export function timeAgo(ts) {
  const diff = Date.now() - ts
  const min = Math.floor(diff / 60000)
  if (min < 1) return '방금 전'
  if (min < 60) return `${min}분 전`
  const hour = Math.floor(min / 60)
  if (hour < 24) return `${hour}시간 전`
  const day = Math.floor(hour / 24)
  if (day < 7) return `${day}일 전`
  return new Date(ts).toLocaleDateString('ko-KR')
}

function formatSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const DRAG_TYPE = 'application/x-pdf-measure-doc'

export function FolderIcon({ className, color, open, fill }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill={fill ?? 'none'} fillOpacity={fill ? 0.2 : undefined} stroke={color} strokeWidth="1.8" strokeLinejoin="round">
      {open ? (
        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v1H7.5a2 2 0 0 0-1.9 1.4L3.5 18M3 7v11h15.2a1 1 0 0 0 1-.7l2-6.3a1 1 0 0 0-1-1.3" />
      ) : (
        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      )}
    </svg>
  )
}

// 폴더 칸 순서를 끌어서 바꾸기. 마우스는 누른 채 조금 움직이면, 터치는 꾹 누르고 있으면 시작.
// 도면 끌어다 놓기(HTML 끌어놓기)와 섞이지 않게 포인터 이벤트로만 처리합니다.
const LONG_PRESS_MS = 350
function useFolderReorder(folders, onCommit) {
  const [drag, setDrag] = useState(null) // { id, order: [폴더 id], x, y }
  const tiles = useRef(new Map())
  const gesture = useRef(null)
  const swallowClick = useRef(false)
  const folderIds = folders.map((f) => f.id)

  useEffect(() => () => gesture.current?.stop(), [])

  const onPointerDown = (e, id) => {
    swallowClick.current = false
    if ((e.pointerType === 'mouse' && e.button !== 0) || !e.isPrimary) return
    if (e.target.closest('[data-no-reorder]')) return
    gesture.current?.stop()
    const touch = e.pointerType !== 'mouse'
    const sx = e.clientX
    const sy = e.clientY
    const st = { active: false, order: folderIds }

    const begin = (x, y) => {
      st.active = true
      swallowClick.current = true
      document.body.classList.add('folder-reordering')
      navigator.vibrate?.(10)
      setDrag({ id, order: st.order, x, y })
    }
    const timer = touch ? setTimeout(() => begin(sx, sy), LONG_PRESS_MS) : null

    const onMove = (ev) => {
      if (ev.pointerId !== e.pointerId) return
      if (!st.active) {
        const d = Math.hypot(ev.clientX - sx, ev.clientY - sy)
        if (touch) {
          if (d > 8) stop() // 꾹 누르기 전에 움직이면 화면 스크롤로 둠
          return
        }
        if (d < 5) return
        begin(ev.clientX, ev.clientY)
      }
      let over = null
      for (const [fid, el] of tiles.current) {
        const r = el.getBoundingClientRect()
        if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) over = fid
      }
      if (over && over !== id) {
        const to = st.order.indexOf(over)
        const order = st.order.filter((x) => x !== id)
        order.splice(to, 0, id)
        st.order = order
      }
      setDrag({ id, order: st.order, x: ev.clientX, y: ev.clientY })
    }
    const onUp = (ev) => {
      if (ev.pointerId !== e.pointerId) return
      const index = st.order.indexOf(id)
      const changed = st.active && index !== folderIds.indexOf(id)
      const order = st.order
      stop()
      if (changed) onCommit(order)
    }
    const onCancel = (ev) => ev.pointerId === e.pointerId && stop()
    // 끄는 동안 터치 스크롤과 길게 누르기 메뉴 막기
    const onTouchMove = (ev) => st.active && ev.cancelable && ev.preventDefault()
    const onContextMenu = (ev) => ev.preventDefault()
    const onKey = (ev) => ev.key === 'Escape' && stop()

    function stop() {
      clearTimeout(timer)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('contextmenu', onContextMenu, true)
      window.removeEventListener('keydown', onKey)
      document.body.classList.remove('folder-reordering')
      if (gesture.current?.stop === stop) gesture.current = null
      setDrag(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    if (touch) window.addEventListener('contextmenu', onContextMenu, true)
    window.addEventListener('keydown', onKey)
    gesture.current = { stop }
  }

  // 끄는 중에는 미리 바뀐 순서로 보여 줌
  const ordered = drag ? drag.order.map((fid) => folders.find((f) => f.id === fid)).filter(Boolean) : folders

  const tileProps = (id) => ({
    ref: (el) => {
      if (el) tiles.current.set(id, el)
      else tiles.current.delete(id)
    },
    onPointerDown: (e) => onPointerDown(e, id),
    // 끌기가 끝난 뒤 따라오는 누르기(폴더 열기)는 무시
    onClickCapture: (e) => {
      if (!swallowClick.current) return
      swallowClick.current = false
      e.preventDefault()
      e.stopPropagation()
    },
  })

  return { drag, ordered, tileProps }
}

// 색이 채워진 폴더 그림 (폴더 카드·왼쪽 폴더 목록). 뒤판은 살짝 어둡게, 앞판은 폴더 색 그대로
export function FolderGlyph({ className, hex }) {
  const back = 'M2.5 6.5a2 2 0 0 1 2-2h4.67a2 2 0 0 1 1.42.59L12 6.5h7.5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2z'
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d={back} fill={hex} />
      <path d={back} fill="#000" fillOpacity="0.22" />
      <path d="M2.5 10a1.5 1.5 0 0 1 1.5-1.5h16a1.5 1.5 0 0 1 1.5 1.5v7.5a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2z" fill={hex} />
      <path d="M2.5 10a1.5 1.5 0 0 1 1.5-1.5h16a1.5 1.5 0 0 1 1.5 1.5v.6h-19z" fill="#fff" fillOpacity="0.25" />
    </svg>
  )
}

// 왼쪽 폴더 목록에서 펼쳐 둔 폴더 (이 브라우저에만 기억)
const TREE_OPEN_KEY = 'pdf-measure:folder-tree-open'
function loadTreeOpen(key = TREE_OPEN_KEY) {
  try {
    const v = JSON.parse(localStorage.getItem(key))
    return new Set(Array.isArray(v) ? v : [])
  } catch {
    return new Set()
  }
}
// 도면 줄 순서 (최근 연 순 / 이름 순), 이 브라우저에만 기억
const SORT_KEY = 'pdf-measure:docs-sort'
function loadSort() {
  try {
    return localStorage.getItem(SORT_KEY) === 'name' ? 'name' : 'recent'
  } catch {
    return 'recent'
  }
}

const folderMeta = (subs, count) => [subs > 0 && `하위 폴더 ${subs}`, count > 0 && `도면 ${count}`].filter(Boolean).join(' · ') || '비어 있음'

// 폴더별로 묶은 도면 목록. 넓은 화면은 왼쪽에 폴더 나무, 오른쪽에 지금 폴더의 하위 폴더 카드와 도면 줄.
// 좁은 화면(lg 미만, 아이패드 세로 등)은 폴더 나무 없이 위 경로 줄로 오갑니다.
// side: 폴더 나무 바로 아래에 둘 것(샘플 도면 열기·휴지통). 좁은 화면에선 목록 맨 아래로
export default function Library({ list, library, openIds, cloud, onOpen, onRemove, onUpdateLibrary, onEditFolder, onNewFolder, openFolderId, setOpenFolderId, side }) {
  const [dropTarget, setDropTarget] = useState(undefined) // 폴더 id, 'none' = 폴더 밖
  const [dragging, setDragging] = useState(false)
  const [sort, setSortState] = useState(loadSort)
  const setSort = (v) => {
    setSortState(v)
    try {
      localStorage.setItem(SORT_KEY, v)
    } catch {
      // 무시
    }
  }

  const { folders, assign } = library
  const loose = list.filter((item) => !assign[item.id])
  const openFolder = folders.find((f) => f.id === openFolderId) ?? null
  const path = openFolder ? folderPath(library, openFolder.id) : []
  const level = childFolders(library, openFolder?.id ?? null) // 지금 보이는 폴더 칸
  const unsorted = openFolder ? list.filter((item) => assign[item.id] === openFolder.id) : loose
  const shown =
    sort === 'name'
      ? [...unsorted].sort((a, b) =>
          displayName(library, a.id, a.name).localeCompare(displayName(library, b.id, b.name), 'ko', { numeric: true, sensitivity: 'base' }),
        )
      : unsorted
  const move = (docId, folderId) => onUpdateLibrary((lib) => moveDoc(lib, docId, folderId))
  const reorder = useFolderReorder(level, (order) => onUpdateLibrary((lib) => reorderSiblings(lib, order)))
  const dragFolder = reorder.drag && folders.find((f) => f.id === reorder.drag.id)
  // 폴더 칸에 보일 개수: 하위 폴더까지 모두 합친 도면 수
  const countIn = (id) => {
    const ids = folderSubtree(library, id)
    return list.filter((item) => ids.has(assign[item.id])).length
  }

  const askDelete = (folder) => {
    const subs = childFolders(library, folder.id).length
    const direct = list.filter((item) => assign[item.id] === folder.id).length
    const parent = folders.find((f) => f.id === folder.parent)
    const where = parent ? `"${parent.name}" 폴더로` : '폴더 밖으로'
    const inside = [subs && `하위 폴더 ${subs}개`, direct && `도면 ${direct}개`].filter(Boolean).join('와 ')
    const ask = inside ? `"${folder.name}" 폴더를 삭제할까요? 안에 있는 ${inside}는 그대로 ${where} 나와요.` : `"${folder.name}" 폴더를 삭제할까요?`
    if (!window.confirm(ask)) return
    if (folder.id === openFolderId) setOpenFolderId(folder.parent ?? null)
    onUpdateLibrary((lib) => deleteFolder(lib, folder.id))
  }
  const menuFor = (folder) => ({
    onEdit: () => onEditFolder(folder),
    onNewSub: () => onNewFolder(folder.id),
    onDelete: () => askDelete(folder),
  })

  // 도면을 끌어다 폴더(또는 폴더 밖 목록)에 놓기
  const dropProps = (key, folderId) => ({
    onDragOver: (e) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setDropTarget(key)
    },
    onDragLeave: (e) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setDropTarget((t) => (t === key ? undefined : t))
    },
    onDrop: (e) => {
      const id = e.dataTransfer.getData(DRAG_TYPE)
      if (!id) return
      e.preventDefault()
      e.stopPropagation()
      setDropTarget(undefined)
      setDragging(false)
      move(id, folderId)
    },
  })

  const row = (item) => (
    <FileRow
      key={item.id}
      item={item}
      isOpen={openIds.includes(item.id)}
      cloud={cloud}
      library={library}
      folderId={assign[item.id] ?? null}
      alias={library.aliases?.[item.id] ?? ''}
      onOpen={onOpen}
      onRemove={onRemove}
      onSetAlias={(alias) => onUpdateLibrary((lib) => setAlias(lib, item.id, alias))}
      onMove={move}
      onDragStart={() => setDragging(true)}
      onDragEnd={() => {
        setDragging(false)
        setDropTarget(undefined)
      }}
    />
  )

  const titleHex = openFolder ? colorHex(openFolder.color) : null
  const directCount = shown.length

  return (
    <div className={folders.length ? 'flex flex-col gap-6 lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[16rem_minmax(0,1fr)]' : 'space-y-6'}>
      {folders.length > 0 && (
        // 왼쪽 칸: 폴더 나무 + 그 아래 샘플·휴지통. 도면이 많아 목록이 길어도 늘 보이게 붙여 둠
        <div className="order-last min-w-0 space-y-3 self-start max-lg:w-full lg:sticky lg:top-0 lg:order-none lg:max-h-[calc(100dvh-8rem)] lg:overflow-y-auto lg:p-0.5">
          <FolderTree
            library={library}
            total={list.length}
            countIn={countIn}
            openFolderId={openFolder?.id ?? null}
            onOpen={setOpenFolderId}
            dropProps={dropProps}
            dropTarget={dropTarget}
            onReorder={(order) => onUpdateLibrary((lib) => reorderSiblings(lib, order))}
          />
          {side}
        </div>
      )}

      <div className="min-w-0 space-y-5">
        {/* 지금 폴더: 경로 + 이름 + 동작 */}
        <div>
          {openFolder && (
            <nav aria-label="폴더 경로" className="mb-1.5 flex min-w-0 items-center gap-0.5 text-sm text-ink-500">
              <button
                onClick={() => setOpenFolderId(openFolder.parent ?? null)}
                title="상위 폴더로"
                aria-label="상위 폴더로"
                className="-ml-1.5 mr-0.5 rounded-lg p-1 text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800 pointer-coarse:p-2"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M15 18l-6-6 6-6" />
                </svg>
              </button>
              <Crumb label="전체 도면" onClick={() => setOpenFolderId(null)} drop={dropProps('crumb:', null)} over={dropTarget === 'crumb:'} />
              {path.slice(0, -1).map((f) => (
                <span key={f.id} className="flex min-w-0 items-center gap-0.5">
                  <Chevron />
                  <Crumb label={f.name} onClick={() => setOpenFolderId(f.id)} drop={dropProps(`crumb:${f.id}`, f.id)} over={dropTarget === `crumb:${f.id}`} />
                </span>
              ))}
            </nav>
          )}
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            {openFolder ? (
              <FolderGlyph className="h-8 w-8 shrink-0" hex={titleHex} />
            ) : (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ink-100 text-ink-600">
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v4H4zM14 15h6v4h-6z" />
                </svg>
              </span>
            )}
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-lg font-semibold tracking-tight text-ink-900">{openFolder ? openFolder.name : '전체 도면'}</h2>
              <p className="text-xs text-ink-500 tabular-nums">
                {openFolder ? folderMeta(level.length, countIn(openFolder.id)) : `폴더 ${folders.length} · 도면 ${list.length}`}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                onClick={() => onNewFolder(openFolder?.id ?? null)}
                title={openFolder ? `"${openFolder.name}" 안에 하위 폴더 만들기` : '새 폴더 만들기'}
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

        {level.length > 0 && (
          <section>
            <SectionLabel>{openFolder ? '하위 폴더' : '폴더'}</SectionLabel>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
              {reorder.ordered.map((folder) => {
                const count = countIn(folder.id)
                const subs = childFolders(library, folder.id).length
                const hex = colorHex(folder.color)
                const lifted = reorder.drag?.id === folder.id
                const over = dropTarget === folder.id
                return (
                  <div
                    key={folder.id}
                    {...dropProps(folder.id, folder.id)}
                    {...reorder.tileProps(folder.id)}
                    className={`group relative rounded-xl bg-surface shadow-xs transition-colors select-none [-webkit-touch-callout:none] ${
                      lifted ? 'opacity-40 ring-2 ring-brand-400' : over ? 'bg-brand-50 ring-2 ring-brand-400' : 'ring-1 ring-ink-200 hover:ring-ink-300'
                    }`}
                  >
                    <button
                      className="flex w-full min-w-0 items-center gap-3 rounded-xl p-3 pr-11 text-left pointer-coarse:py-3.5"
                      onClick={() => setOpenFolderId(folder.id)}
                      title="폴더 열기 · 끌어서 순서 바꾸기"
                    >
                      <FolderGlyph className="h-9 w-9 shrink-0" hex={hex} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-ink-800">{folder.name}</span>
                        <span className={`block truncate text-xs tabular-nums ${count || subs ? 'text-ink-500' : 'text-ink-400'}`}>{folderMeta(subs, count)}</span>
                      </span>
                    </button>
                    <div data-no-reorder className="absolute inset-y-0 right-1.5 flex items-center">
                      <FolderMenu {...menuFor(folder)} label={folder.name} />
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )}
        {dragFolder && (
          <div
            className="pointer-events-none fixed z-50 flex max-w-56 items-center gap-2.5 rounded-xl bg-surface px-3 py-2.5 shadow-lg ring-2 ring-brand-400"
            style={{ left: reorder.drag.x + 12, top: reorder.drag.y + 12 }}
          >
            <FolderGlyph className="h-7 w-7 shrink-0" hex={colorHex(dragFolder.color)} />
            <span className="truncate text-sm font-semibold text-ink-800">{dragFolder.name}</span>
          </div>
        )}

        {openFolder || shown.length > 0 || folders.length === 0 ? (
          <section
            {...(openFolder ? {} : dropProps('none', null))}
            className={`rounded-xl ring-2 ring-offset-4 ring-offset-transparent transition-colors ${!openFolder && dropTarget === 'none' ? 'ring-brand-400' : 'ring-transparent'}`}
          >
            <div className="mb-2 flex items-center gap-2">
              <SectionLabel inline>
                {openFolder ? '이 폴더의 도면' : folders.length ? '폴더에 넣지 않은 도면' : '도면'}
                {directCount > 0 && <span className="ml-1.5 font-normal text-ink-400 tabular-nums">{directCount}</span>}
              </SectionLabel>
              {shown.length > 1 && (
                <div role="group" aria-label="도면 순서" className="ml-auto flex rounded-xl bg-ink-100 p-0.5 text-xs">
                  {[
                    ['recent', '최근 연 순'],
                    ['name', '이름 순'],
                  ].map(([id, label]) => (
                    <button
                      key={id}
                      onClick={() => setSort(id)}
                      aria-pressed={sort === id}
                      className={`rounded-[10px] px-2.5 py-1 font-medium transition-colors pointer-coarse:py-2 ${
                        sort === id ? 'bg-raised text-ink-900 shadow-xs' : 'text-ink-500 hover:bg-raised/60'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {shown.length ? (
              <ul className="divide-y divide-ink-100 rounded-xl bg-surface shadow-xs ring-1 ring-ink-200">{shown.map(row)}</ul>
            ) : (
              <div className="rounded-xl border border-dashed border-ink-300 px-4 py-8 text-center text-sm text-pretty text-ink-500">
                {level.length ? '이 폴더에 바로 들어 있는 도면은 없어요.' : '아직 비어 있어요.'}
                <br />
                지금 PDF 를 열면 이 폴더에 들어가요. 다른 도면은 폴더에 끌어다 놓거나 도면 줄의 폴더 단추로 옮겨요.
              </div>
            )}
          </section>
        ) : null}
        {folders.length > 0 && dragging && !openFolder && loose.length === 0 && (
          <div
            {...dropProps('none', null)}
            className={`rounded-xl border-2 border-dashed px-4 py-3 text-center text-sm ${
              dropTarget === 'none' ? 'border-brand-400 text-brand-600' : 'border-ink-300 text-ink-400'
            }`}
          >
            여기에 놓으면 폴더에서 빼요
          </div>
        )}
      </div>
      {folders.length === 0 && side}
    </div>
  )
}

export function SectionLabel({ children, inline }) {
  return <h3 className={`${inline ? '' : 'mb-2'} px-0.5 text-xs font-semibold tracking-wide text-ink-500`}>{children}</h3>
}

export function Chevron() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 text-ink-300" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  )
}

// 왼쪽 폴더 나무 (넓은 화면만). 누르면 그 폴더로, 도면을 끌어다 놓으면 그 폴더로 옮김
// 사진첩도 같은 나무를 씀: allLabel(맨 위 줄 이름), openKey(펼친 폴더 기억 칸)
export function FolderTree({ library, total, countIn, openFolderId, onOpen, dropProps, dropTarget, onReorder, allLabel = '전체 도면', openKey = TREE_OPEN_KEY }) {
  const [expanded, setExpanded] = useState(() => loadTreeOpen(openKey))
  const save = (next) => {
    try {
      localStorage.setItem(openKey, JSON.stringify([...next]))
    } catch {
      // 무시
    }
    return next
  }
  // 폴더를 열면 그 폴더와 상위 폴더를 펼쳐 둠 (그 뒤에 접는 건 마음대로)
  useEffect(() => {
    if (!openFolderId) return
    const ids = folderPath(library, openFolderId).map((f) => f.id)
    setExpanded((s) => (ids.every((id) => s.has(id)) ? s : save(new Set([...s, ...ids]))))
  }, [openFolderId, library])
  const isOpen = (id) => expanded.has(id)
  const toggle = (id) =>
    setExpanded((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return save(next)
    })

  // 끌어서 순서 바꾸기: 같은 상위 폴더 안에서만 (마우스는 조금 끌면, 터치는 꾹 누르면)
  const visible = []
  const walk = (parent) => {
    for (const f of childFolders(library, parent)) {
      visible.push(f.id)
      if (isOpen(f.id)) walk(f.id)
    }
  }
  walk(null)
  const parentOfId = (id) => library.folders.find((f) => f.id === id)?.parent ?? null
  const sameParent = (a, b) => parentOfId(a) === parentOfId(b)
  const reorder = useDragReorder(
    visible,
    (next) => {
      const last = lastDrag.current
      if (!last || last.over == null || !sameParent(last.key, last.over)) return // 다른 폴더 줄 위에서 놓으면 그대로
      // 같은 상위 폴더끼리 순서가 바뀐 묶음만 저장 (다른 폴더 줄 위에 놓으면 그대로)
      for (const p of new Set(next.map(parentOfId))) {
        const order = next.filter((id) => parentOfId(id) === p)
        const cur = visible.filter((id) => parentOfId(id) === p)
        if (order.some((id, i) => id !== cur[i])) return onReorder(order)
      }
    },
    { axis: 'y' },
  )
  const lastDrag = useRef(null)
  if (reorder.drag) lastDrag.current = reorder.drag
  const markOf = (id) => (reorder.drag && reorder.drag.key !== id && sameParent(reorder.drag.key, id) ? reorder.markOf(id) : null)

  const rowClass = (active, over) =>
    `flex items-center rounded-lg text-sm transition-colors ${
      over ? 'bg-brand-50 ring-2 ring-brand-400' : active ? 'bg-brand-50 font-semibold text-brand-700' : 'text-ink-700 hover:bg-ink-100'
    }`

  const node = (folder, depth) => {
    const kids = childFolders(library, folder.id)
    const open = isOpen(folder.id)
    const active = folder.id === openFolderId
    const key = `tree:${folder.id}`
    const count = countIn(folder.id)
    return (
      <li key={folder.id}>
        <div
          {...dropProps(key, folder.id)}
          {...reorder.itemProps(folder.id)}
          className={`relative select-none [-webkit-touch-callout:none] ${rowClass(active, dropTarget === key)} ${reorder.drag?.key === folder.id ? 'opacity-40' : ''}`}
          style={{ paddingLeft: depth * 14 }}
          title="눌러서 열기 · 끌어서 순서 바꾸기"
        >
          {markOf(folder.id) && (
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute right-1 h-0.5 rounded-full bg-brand-500 ${markOf(folder.id) === 'before' ? '-top-px' : '-bottom-px'}`}
              style={{ left: depth * 14 + 6 }}
            />
          )}
          {kids.length ? (
            <button
              onClick={() => toggle(folder.id)}
              aria-label={open ? `${folder.name} 접기` : `${folder.name} 펼치기`}
              aria-expanded={open}
              className="flex h-7 w-6 shrink-0 items-center justify-center rounded-md text-ink-400 hover:text-ink-700 pointer-coarse:h-10 pointer-coarse:w-8"
            >
              <svg viewBox="0 0 24 24" className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
          ) : (
            <span className="w-6 shrink-0 pointer-coarse:w-8" />
          )}
          <button
            onClick={() => onOpen(folder.id)}
            aria-current={active ? 'true' : undefined}
            className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-2 text-left pointer-coarse:py-2.5"
          >
            <FolderGlyph className="h-4 w-4 shrink-0" hex={colorHex(folder.color)} />
            <span className="min-w-0 flex-1 truncate">{folder.name}</span>
            {count > 0 && <span className={`shrink-0 text-xs font-normal tabular-nums ${active ? 'text-brand-600' : 'text-ink-400'}`}>{count}</span>}
          </button>
        </div>
        {open && kids.length > 0 && <ul>{kids.map((k) => node(k, depth + 1))}</ul>}
      </li>
    )
  }

  return (
    <nav aria-label="폴더" className="hidden lg:block">
      <div className="rounded-xl bg-surface p-1.5 shadow-xs ring-1 ring-ink-200">
        <div {...dropProps('tree:', null)} className={rowClass(!openFolderId, dropTarget === 'tree:')}>
          <button
            onClick={() => onOpen(null)}
            aria-current={!openFolderId ? 'true' : undefined}
            className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-2 pl-1.5 text-left pointer-coarse:py-2.5"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v4H4zM14 15h6v4h-6z" />
            </svg>
            <span className="min-w-0 flex-1 truncate">{allLabel}</span>
            <span className={`shrink-0 text-xs font-normal tabular-nums ${!openFolderId ? 'text-brand-600' : 'text-ink-400'}`}>{total}</span>
          </button>
        </div>
        <div className="mx-2 my-1 h-px bg-ink-100" />
        <ul>{childFolders(library, null).map((f) => node(f, 0))}</ul>
      </div>
    </nav>
  )
}

// 폴더 ⋯ 메뉴: 이름·색상 바꾸기, 하위 폴더 만들기, 삭제. 터치에서도 늘 보이게 (마우스 올리기에 기대지 않음)
export function FolderMenu({ label, onEdit, onNewSub, onDelete, bordered }) {
  const [open, setOpen] = useState(false)
  const pick = (fn) => () => {
    setOpen(false)
    fn()
  }
  return (
    <div className="relative">
      <button
        onClick={(e) => {
          e.stopPropagation()
          setOpen((v) => !v)
        }}
        aria-label={`${label} 폴더 메뉴`}
        aria-haspopup="menu"
        aria-expanded={open}
        title="폴더 메뉴"
        className={`flex items-center justify-center rounded-lg text-ink-400 transition-colors hover:bg-ink-100 hover:text-ink-700 ${
          bordered ? 'h-[34px] w-[34px] border border-ink-200 bg-surface shadow-xs pointer-coarse:h-11 pointer-coarse:w-11' : 'h-8 w-8 pointer-coarse:h-10 pointer-coarse:w-10'
        } ${open ? 'bg-ink-100 text-ink-700' : ''}`}
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div role="menu" className="absolute top-full right-0 z-40 mt-1 w-48 rounded-xl bg-surface p-1 text-sm shadow-lg ring-1 ring-ink-200">
            <MenuItem onClick={pick(onEdit)} icon={<PencilIcon />}>
              이름·색상 바꾸기
            </MenuItem>
            <MenuItem
              onClick={pick(onNewSub)}
              icon={
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                  <path d="M12 10.5v5M9.5 13h5" />
                </svg>
              }
            >
              하위 폴더 만들기
            </MenuItem>
            <div className="mx-2 my-1 h-px bg-ink-100" />
            <MenuItem onClick={pick(onDelete)} icon={<TrashIcon />} danger>
              폴더 삭제
            </MenuItem>
          </div>
        </>
      )}
    </div>
  )
}

function MenuItem({ onClick, icon, danger, children }) {
  return (
    <button
      role="menuitem"
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors pointer-coarse:py-3 ${
        danger ? 'text-danger-600 hover:bg-danger-50' : 'text-ink-700 hover:bg-ink-100'
      }`}
    >
      <span className={danger ? '' : 'text-ink-400'}>{icon}</span>
      {children}
    </button>
  )
}

// 경로 한 칸: 누르면 그 폴더로, 도면을 끌어다 놓으면 그 폴더로 옮김
export function Crumb({ label, onClick, drop, over }) {
  return (
    <button
      onClick={onClick}
      {...drop}
      className={`max-w-48 truncate rounded-md px-1.5 py-0.5 transition-colors hover:bg-ink-100 hover:text-ink-800 pointer-coarse:py-1.5 ${over ? 'bg-brand-100 text-brand-700 ring-2 ring-brand-400' : ''}`}
    >
      {label}
    </button>
  )
}


function PencilIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 20h4L19 9l-4-4L4 16z" />
      <path d="m13.5 6.5 4 4" />
    </svg>
  )
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
    </svg>
  )
}

function FileRow({ item, isOpen, cloud, library, folderId, alias, onOpen, onRemove, onSetAlias, onMove, onDragStart, onDragEnd }) {
  const [editing, setEditing] = useState(false)
  const [menu, setMenu] = useState(false)
  const base = fileBase(item.name)
  const shown = alias || base

  // 별명 정하기. 비우거나 파일 이름과 같게 쓰면 별명을 지움 (파일 이름이 다시 보임)
  const finishAlias = (value) => {
    setEditing(false)
    const next = value.trim()
    const wanted = next === base ? '' : next
    if (wanted !== alias) onSetAlias(wanted)
  }

  return (
    <li
      className="group relative flex items-center gap-3 px-3 py-2.5 transition-colors first:rounded-t-xl last:rounded-b-xl hover:bg-ink-50 sm:px-4 pointer-coarse:py-3"
      draggable={!editing}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, item.id)
        e.dataTransfer.effectAllowed = 'move'
        onDragStart()
      }}
      onDragEnd={onDragEnd}
    >
      <div
        role="button"
        tabIndex={0}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
        onClick={() => !editing && onOpen(item)}
        onKeyDown={(e) => !editing && e.key === 'Enter' && onOpen(item)}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-danger-50 text-danger-600 ring-1 ring-danger-100" aria-hidden="true">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
            <path d="M7 3h7l4 4v14H7z" />
            <path d="M14 3v4h4" />
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {editing ? (
              <input
                autoFocus
                defaultValue={alias}
                placeholder={base}
                aria-label="도면 별명"
                title="비워 두면 원래 파일 이름이 보여요"
                onFocus={(e) => e.target.select()}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') finishAlias(e.currentTarget.value)
                  if (e.key === 'Escape') setEditing(false)
                }}
                onBlur={(e) => finishAlias(e.currentTarget.value)}
                className="w-full min-w-0 rounded-md border border-brand-400 px-1.5 py-0.5 font-medium text-ink-800 outline-none ring-2 ring-brand-100"
              />
            ) : (
              <span className="truncate font-medium text-ink-800" title={item.name}>
                {shown}
              </span>
            )}
            {item.summary?.rev && !editing && (
              <span className="shrink-0 rounded-md bg-ink-100 px-1.5 py-0.5 text-xs font-medium text-ink-600" title="지금 판 (도면 안 '개정' 에서 바꾸기)">
                {item.summary.rev}
              </span>
            )}
            {isOpen && !editing && (
              <span className="shrink-0 rounded-md bg-brand-100 px-1.5 py-0.5 text-xs text-brand-700">열려 있음</span>
            )}
          </div>
          {alias && !editing && (
            <div className="truncate text-xs text-ink-400" title={item.name}>
              {item.name}
            </div>
          )}
          <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-ink-500">
            <span>{timeAgo(item.lastOpened)}</span>
            <span>· {formatSize(item.size)}</span>
            {cloud && item.hasFile === false && <span className="text-warn-600">· PDF 파일 없음</span>}
          </div>
        </div>
      </div>
      <div className={`flex shrink-0 items-center ${menu ? '' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100'}`}>
        <button
          onClick={() => setEditing(true)}
          title="별명 붙이기 (짧게 보일 이름)"
          className="rounded-md p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700 pointer-coarse:p-2.5"
        >
          <PencilIcon />
        </button>
        {library.folders.length > 0 && (
          <button
            onClick={() => setMenu((m) => !m)}
            title="폴더로 옮기기"
            className="rounded-md p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700 pointer-coarse:p-2.5"
          >
            <FolderIcon className="h-4 w-4" color="currentColor" />
          </button>
        )}
        <button
          onClick={() => {
            const ask = `휴지통으로 옮길까요?\n${shown}\n\n${isOpen ? '열려 있는 탭은 닫혀요. ' : ''}홈 아래 휴지통에서 7일 안에 되살릴 수 있고, 7일이 지나면 PDF와 측정값이 ${cloud ? '서버에서 ' : ''}완전히 지워져요.`
            if (window.confirm(ask)) onRemove(item)
          }}
          title="휴지통으로 옮기기"
          className="rounded-md p-1.5 text-ink-400 hover:bg-danger-50 hover:text-danger-500 disabled:hidden pointer-coarse:p-2.5"
        >
          <TrashIcon />
        </button>
      </div>
      {menu && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
          <div className="absolute top-full right-4 z-20 -mt-2 max-h-80 w-60 overflow-y-auto rounded-xl bg-surface p-1 text-sm shadow-lg ring-1 ring-ink-200">
            <div className="px-3 py-1.5 text-xs font-medium text-ink-400">폴더로 옮기기</div>
            {folderTree(library).map(({ folder: f, depth }) => (
              <button
                key={f.id}
                onClick={() => {
                  onMove(item.id, f.id)
                  setMenu(false)
                }}
                className="flex w-full items-center gap-2 rounded-lg py-1.5 pr-3 text-left hover:bg-ink-100 pointer-coarse:py-2.5"
                style={{ paddingLeft: 10 + depth * 16 }}
              >
                <FolderGlyph className="h-4 w-4 shrink-0" hex={colorHex(f.color)} />
                <span className="flex-1 truncate">{f.name}</span>
                {folderId === f.id && <span className="text-brand-600">✓</span>}
              </button>
            ))}
            {folderId && (
              <button
                onClick={() => {
                  onMove(item.id, null)
                  setMenu(false)
                }}
                className="mt-1 w-full rounded-lg border-t border-ink-100 px-2.5 py-1.5 text-left text-ink-600 hover:bg-ink-100 pointer-coarse:py-2.5"
              >
                폴더에서 빼기
              </button>
            )}
          </div>
        </>
      )}
    </li>
  )
}

// folder: 고칠 폴더, 또는 새 폴더면 { parent } (만들 자리). library 가 있으면 넣을 곳(상위 폴더)을 고를 수 있음
export function FolderDialog({ folder, library, onClose, onSave, placeholder = '예: P&ID, Unit 100' }) {
  const [name, setName] = useState(folder.name ?? '')
  const [color, setColor] = useState(folder.color ?? FOLDER_COLORS[0].id)
  const [parent, setParent] = useState(folder.parent ?? '')
  const editing = !!folder.id
  // 자기 자신과 자기 하위 폴더 안으로는 옮길 수 없음
  const blocked = editing && library ? folderSubtree(library, folder.id) : new Set()
  const places = library ? folderTree(library).filter(({ folder: f }) => !blocked.has(f.id)) : []
  const submit = (e) => {
    e.preventDefault()
    if (name.trim()) onSave(name.trim(), color, parent || null)
  }
  return (
    <Dialog as="form" onClose={onClose} label={editing ? '폴더 고치기' : '새 폴더'} panelProps={{ onSubmit: submit }} className="w-full max-w-sm rounded-2xl bg-surface p-5 shadow-xl">
        <h3 className="text-lg font-semibold">{editing ? '폴더 고치기' : parent ? '새 하위 폴더' : '새 폴더'}</h3>
        <label className="mt-4 block text-sm font-medium text-ink-600">
          폴더 이름
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={placeholder}
            maxLength={40}
            className="mt-1 w-full rounded-lg border border-ink-300 px-3 py-2 text-ink-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
          />
        </label>
        {library && (places.length > 0 || parent) && (
          <label className="mt-4 block text-sm font-medium text-ink-600">
            넣을 곳
            <FolderSelect library={library} value={parent} onChange={setParent} exclude={blocked} />
          </label>
        )}
        <div className="mt-4 text-sm font-medium text-ink-600">색상</div>
        <div className="mt-2 flex flex-wrap gap-2">
          {FOLDER_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              title={c.label}
              aria-label={c.label}
              aria-pressed={color === c.id}
              onClick={() => setColor(c.id)}
              className={`h-8 w-8 rounded-full ring-offset-2 ring-offset-surface transition-transform pointer-coarse:h-10 pointer-coarse:w-10 ${color === c.id ? 'ring-2 ring-ink-700' : 'hover:scale-110'}`}
              style={{ backgroundColor: c.hex }}
            />
          ))}
        </div>
        <div className="mt-4 flex items-center gap-2 rounded-lg bg-ink-50 px-3 py-2">
          <FolderGlyph className="h-7 w-7 shrink-0" hex={colorHex(color)} />
          <span className="truncate font-semibold text-ink-700">{name.trim() || '폴더 이름'}</span>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-ink-600 hover:bg-ink-100">
            취소
          </button>
          <button
            type="submit"
            disabled={!name.trim()}
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-press disabled:opacity-50"
          >
            {editing ? '저장' : '만들기'}
          </button>
        </div>
    </Dialog>
  )
}

// 폴더 고르기 (나무 모양 들여쓰기). value '' = 맨 위(폴더 밖)
export function FolderSelect({ library, value, onChange, exclude, className = '' }) {
  return (
    <select
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      className={`mt-1 w-full rounded-lg border border-ink-300 bg-surface px-3 py-2 text-sm text-ink-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 ${className}`}
    >
      <option value="">맨 위 (폴더 밖)</option>
      {folderTree(library)
        .filter(({ folder: f }) => !exclude?.has(f.id))
        .map(({ folder: f, depth }) => (
          <option key={f.id} value={f.id}>
            {'\u00a0\u00a0\u00a0'.repeat(depth) + (depth ? '└ ' : '') + f.name}
          </option>
        ))}
    </select>
  )
}
