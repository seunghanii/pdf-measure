import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { cachedImageUrl, getImageBlob, isImageFile, newImageId, prepareImage, rememberImage } from '../lib/images'
import { memoSummary, migrateMemo } from '../lib/memo'
import { useMemoDock } from '../lib/memoDock'
import { docOf } from '../lib/win'
import { htmlToMarkdown } from '../lib/memoMarkdown'
import { toPictureFile } from '../lib/clipPicture'
import MemoEditor, { MemoHelp } from './MemoEditor'
import PhotoViewer from './PhotoViewer'
import DocPreview from './DocPreview'
import { DocRolePicker, InstFields, IssueFields, RelatedDocs } from './InstCard'
import ExcelFiles from './ExcelFiles'
import CableSchedules, { CablePicker } from './CableSchedules'
import { MAX_EXCEL_BYTES, XLSM_TYPE, XLSX_TYPE, excelType, isExcelFile, isOldExcel, newFileId } from '../lib/excel'
import { DEFAULT_STATUS, statusOf, tagKey } from '../lib/instrument'
const CardImport = lazy(() => import('./CardImport'))

// 메모 사진은 자세히 볼 수 있게 도면 사진보다 크게 저장
const MEMO_PHOTO_SIDE = 2400

// 메모장 크기 (사용자가 끌어서 바꾼 크기, 이 브라우저에 기억)
const SIZE_KEY = 'pdf-measure:memo-size'
const MIN_W = 280
const MIN_H = 200
function loadSize() {
  try {
    const s = JSON.parse(localStorage.getItem(SIZE_KEY))
    return s && s.w > 0 ? s : null
  } catch {
    return null
  }
}
// 아래에 길게 놓을 때의 높이 (따로 기억)
const BOTTOM_H_KEY = 'pdf-measure:memo-bottom-h'
const MIN_BOTTOM_H = 160
function loadBottomH() {
  try {
    const h = Number(localStorage.getItem(BOTTOM_H_KEY))
    return h > 0 ? h : null
  } catch {
    return null
  }
}

// 메모장. 도면 오른쪽 위(또는 아래에 길게, memoDock 설정)에 떠 있고, 글을 바로 쓰고 사진을 글 사이에 넣습니다.
// others: 같은 자리에 겹친 메모들 (누르면 그 메모로 바뀜)
// backlinks: 다른 박스가 이 메모로 연결해 둔 것들 (양방향 연결, lib/backlinks.js)
// 카드 자리는 머리줄의 '자리' 단추 하나로 고름 (PlaceMenu): 오른쪽 · 아래 · 띄워 두기 · 새 창.
// onPlace(next, rect, parentRect) 로 Workspace 가 옮김. 오른쪽/아래는 모든 카드 공통 설정(memoDock).
// float {x, y} 가 있으면 띄워 둔 카드: 그 자리(부모 기준 px)에 떠 있고 머리줄을 끌어 옮김(onMove), 누르면 맨 앞으로(onFront)
// popout 이면 새 창 안의 카드 (창 가득)
// docked 면 홈 Equipment 목록 오른쪽 칸 안의 카드 (칸 가득, 자리 메뉴 대신 '새 창' 단추 하나)
export default function MemoPanel({ memo, others, onSwitch, onChange, onClose, onDelete, onOpenLink, onPickLink, store, library, docId, onNotice, kinds, onAddKind, backlinks, tagReading, onReadTag, onPlace, float, onMove, onFront, popout, docked, syncMates, onImportCard, onUnlinkCard, otherDocs, allItems, docName, onSetDocType, onSetDocRoles }) {
  // 예전(사진을 아래 칸에 모아 둔) 메모는 처음 열 때 사진을 글 끝으로 옮김
  const [migrated] = useState(() => migrateMemo(memo))
  const [initialText, setInitialText] = useState(() => migrated?.text ?? memo.text ?? '')
  const [editorKey, setEditorKey] = useState(0) // 다른 곳(같은 카드 맞추기 등)에서 글이 바뀌면 글 상자를 새로 그림
  const lastText = useRef(initialText) // 이 글 상자가 마지막으로 보낸(또는 받은) 글
  const [importing, setImporting] = useState(false) // 카드 가져오기 창
  const [dupHidden, setDupHidden] = useState('') // 같은 Tag 안내를 닫은 Tag (그 Tag 동안 다시 안 띄움)
  const [viewing, setViewing] = useState(null) // 크게 보는 사진 { ids, index }
  const [cablePick, setCablePick] = useState(false) // Cable schedule 가져오기 창
  const [previewing, setPreviewing] = useState(null) // 미리 보는 관련 도면 { id, name, page, role }
  const [photoLink, setPhotoLink] = useState(null) // 크게 보는 연결 사진 { photo, name, role }
  const [busy, setBusy] = useState(0) // 사진 넣는 중
  const [size, setSize] = useState(loadSize) // { w, h } px, 없으면 기본 크기
  const [bottomH, setBottomH] = useState(loadBottomH) // 아래 자리 높이 px, 없으면 기본
  const dock = useMemoDock() // 'right' | 'bottom' (모든 메모 공통)
  const bottom = dock === 'bottom' && !float && !popout && !docked
  const place = popout ? 'window' : float ? 'float' : dock // 지금 카드 자리 (PlaceMenu)
  const panelRef = useRef(null)
  const editorRef = useRef(null)
  const editorApi = useRef(null)
  const fileRef = useRef(null)
  const excelRef = useRef(null)
  const pending = useRef(false) // 아직 저장 안 된 고침이 있음
  const saveTimer = useRef(0)
  const lastEditor = useRef(null)

  // 글은 잠시 멈추면 저장 (글자마다 저장하면 도면 화면까지 매번 다시 그려짐). 닫을 때도 저장
  const onChangeRef = useRef(onChange)
  useLayoutEffect(() => {
    onChangeRef.current = onChange
  })
  const flush = () => {
    clearTimeout(saveTimer.current)
    // 닫힐 때는 editorRef 가 먼저 비워지므로 마지막으로 고친 글 상자를 기억해 둠
    const el = editorRef.current ?? lastEditor.current
    if (!pending.current || !el) return
    pending.current = false
    const text = htmlToMarkdown(el)
    lastText.current = text
    onChangeRef.current({ text })
  }
  const onEdit = () => {
    lastEditor.current = editorRef.current
    pending.current = true
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(flush, 400)
  }
  useEffect(() => {
    if (migrated) onChangeRef.current(migrated)
    return () => flush()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // 글이 이 글 상자 밖에서 바뀌었으면(같은 카드를 다른 곳에서 고침, 카드 가져오기) 새 글로 다시 그림.
  // 이 글 상자에 아직 안 보낸 고침이 있으면 그대로 둠 (곧 보내는 쪽이 이김)
  useEffect(() => {
    const t = memo.text ?? ''
    if (t === lastText.current || pending.current) return
    lastText.current = t
    setInitialText(t)
    setEditorKey((k) => k + 1)
  }, [memo.text])

  // 사진 불러오기 → 주소 (못 불러오면 null)
  const loadPhoto = async (id) => {
    try {
      if (!cachedImageUrl(id)) await getImageBlob({ store, docId }, id)
    } catch (e) {
      console.warn('메모 사진 불러오기 실패', e)
    }
    return cachedImageUrl(id) ?? null
  }

  // 사진 넣기 (도면 사진과 같은 방식으로 줄여서 따로 저장)
  // files: 사진 파일, 또는 붙여넣은 그림(엑셀 "그림으로 복사"의 PDF 그림 등, lib/clipPicture.js 가 사진으로 바꿈)
  const addImages = async (files) => {
    const list = files.filter((f) => isImageFile(f) || !f.type || f.type === 'application/pdf')
    if (!list.length) return
    setBusy((n) => n + list.length)
    const added = []
    for (const file of list) {
      try {
        const img = await prepareImage(await toPictureFile(file), { maxSide: MEMO_PHOTO_SIDE })
        const imageId = newImageId()
        rememberImage(imageId, img.blob)
        store.saveImage(docId, imageId, img.blob).catch((e) => {
          console.warn('사진 저장 실패', e)
          onNotice('메모 사진을 저장하지 못했어요. 인터넷 연결을 확인하고 다시 넣어 주세요.')
        })
        added.push(imageId)
      } catch (e) {
        console.warn('사진 읽기 실패', e)
        onNotice('이 사진 형식은 열 수 없어요. JPG나 PNG 사진을 넣어 주세요.')
      } finally {
        setBusy((n) => n - 1)
      }
    }
    // 글 사이 커서 자리에 넣음 (글과 함께 저장됨)
    if (added.length) editorApi.current?.insertPhotos(added)
  }

  // 엑셀 첨부: 파일은 사진 저장소에 그대로 두고, 메모에는 보여 줄 시트·범위만 (lib/excel.js)
  const filesRef = useRef(memo.files)
  useLayoutEffect(() => {
    filesRef.current = memo.files
  })
  const attachExcel = (list) => {
    const added = []
    for (const file of list) {
      if (isOldExcel(file)) {
        onNotice('예전 엑셀(.xls)은 읽을 수 없어요. 엑셀에서 .xlsx(또는 .xlsm)로 다시 저장해서 넣어 주세요.')
        continue
      }
      if (!isExcelFile(file)) continue
      if (file.size > MAX_EXCEL_BYTES) {
        onNotice(`10MB 가 넘는 파일은 첨부할 수 없어요: ${file.name}`)
        continue
      }
      const id = newFileId()
      const blob = new Blob([file], { type: excelType(file) })
      rememberImage(id, blob) // 이번 창에서 바로 읽고, 정리 대상에서도 빠지게
      store.saveImage(docId, id, blob).catch((e) => {
        console.warn('엑셀 저장 실패', e)
        onNotice('엑셀 파일을 저장하지 못했어요. 인터넷 연결을 확인하고 다시 넣어 주세요.')
      })
      added.push({ id, name: file.name })
    }
    if (added.length) onChange({ files: [...(filesRef.current ?? []), ...added] })
  }
  const loadBlob = useCallback((id) => getImageBlob({ store, docId }, id), [store, docId])

  // 왼쪽 변·아래 변·왼쪽 아래 모서리를 끌어 크기 조절 (메모장은 오른쪽 위에 붙어 있음)
  const startResize = (e, dir) => {
    e.preventDefault()
    const el = panelRef.current
    const parent = el?.parentElement
    if (!el || !parent) return
    const r = el.getBoundingClientRect()
    const pr = parent.getBoundingClientRect()
    const start = { x: e.clientX, y: e.clientY, w: r.width, h: r.height }
    // 띄워 둔 카드는 왼쪽 위가 기준이라 왼쪽 변을 끌면 자리도 같이 옮김 (오른쪽 변은 그대로)
    const right = float ? float.x + r.width : 0
    const maxW = float ? right - 4 : pr.width - 24
    const maxH = pr.bottom - r.top - 12
    let next = { w: r.width, h: r.height }
    const move = (ev) => {
      next = {
        w: dir.includes('w') ? Math.min(maxW, Math.max(MIN_W, start.w + (start.x - ev.clientX))) : start.w,
        h: dir.includes('s') ? Math.min(maxH, Math.max(MIN_H, start.h + (ev.clientY - start.y))) : start.h,
      }
      setSize(next)
      if (float && dir.includes('w')) onMove?.({ x: right - next.w, y: float.y })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      document.body.style.cursor = ''
      if (float) return // 띄워 둔 카드 크기는 그 카드만 (기본 메모장 크기는 그대로)
      try {
        localStorage.setItem(SIZE_KEY, JSON.stringify({ w: Math.round(next.w), h: Math.round(next.h) }))
      } catch {
        // 저장 못 해도 이번에는 그 크기로 보임
      }
    }
    document.body.style.cursor = dir === 'sw' ? 'nesw-resize' : dir === 'w' ? 'ew-resize' : 'ns-resize'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  // 아래 자리: 위 변을 끌어 높이 조절
  const startResizeBottom = (e) => {
    e.preventDefault()
    const el = panelRef.current
    const parent = el?.parentElement
    if (!el || !parent) return
    const r = el.getBoundingClientRect()
    const pr = parent.getBoundingClientRect()
    const startY = e.clientY
    const startH = r.height
    const maxH = pr.height - 24
    let next = startH
    const move = (ev) => {
      next = Math.min(maxH, Math.max(MIN_BOTTOM_H, startH + (startY - ev.clientY)))
      setBottomH(next)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      document.body.style.cursor = ''
      try {
        localStorage.setItem(BOTTOM_H_KEY, String(Math.round(next)))
      } catch {
        // 저장 못 해도 이번에는 그 높이로 보임
      }
    }
    document.body.style.cursor = 'ns-resize'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  // 띄워 둔 카드: 머리줄 빈 곳을 끌어 옮기기 (이름 칸·단추는 제외, 도면 밖으로 나가지 않게)
  const startDrag = (e) => {
    if (!float || e.button > 0 || e.target.closest('input, button, textarea, select')) return
    const el = panelRef.current
    const parent = el?.parentElement
    if (!el || !parent) return
    e.preventDefault()
    const pr = parent.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    const start = { x: e.clientX, y: e.clientY, fx: float.x, fy: float.y }
    const move = (ev) => {
      const x = Math.max(4, Math.min(pr.width - r.width - 4, start.fx + ev.clientX - start.x))
      const y = Math.max(4, Math.min(pr.height - 48, start.fy + ev.clientY - start.y))
      onMove?.({ x, y })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      document.body.style.cursor = ''
    }
    document.body.style.cursor = 'grabbing'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  // 같은 Tag 카드가 다른 곳(이 도면의 다른 박스, 다른 도면)에 이미 있는지. 이미 서로 맞춘 카드는 빼고
  const tagK = memo.inst ? tagKey(memo.inst.tag) : ''
  const dups = useMemo(() => {
    if (!tagK) return []
    const out = []
    for (const m of allItems ?? [])
      if (m.id !== memo.id && m.type === 'memo' && m.inst && tagKey(m.inst.tag) === tagK && !(memo.sync && m.sync === memo.sync)) out.push({ docId, docName: '이 도면', page: m.page ?? 1 })
    for (const d of otherDocs ?? []) {
      if (d.id === docId) continue
      for (const r of d.summary?.inst ?? [])
        if (tagKey(r.tag) === tagK && !(memo.sync && r.sync === memo.sync)) out.push({ docId: d.id, docName: library?.aliases?.[d.id] ?? d.name, page: r.page ?? 1 })
    }
    return out
  }, [tagK, allItems, otherDocs, memo.id, memo.sync, docId, library])
  // 이미 다른 카드와 연결(맞춤)했으면 안내·강조 안 함
  const dupHint = onImportCard && !memo.sync && dups.length > 0 && dupHidden !== tagK

  const color = memo.color ?? '#f59e0b'
  // 계기 카드로 만들기 / 계기 정보 빼기 (빼도 글·사진·연결은 그대로)
  // 뺄 때 태그·종류·상태는 instKept 에 넣어 두고, 다시 계기 카드로 만들면 되살림.
  // inst 가 null 이면 계기 목록·검색·CSV 에는 안 들어감 (instKept 는 아무 데서도 안 셈)
  const toggleInst = () => {
    if (memo.inst) onChange({ inst: null, instKept: memo.inst })
    else {
      const inst = memo.instKept ?? { tag: '', desc: '', kind: '', status: DEFAULT_STATUS }
      onChange({ inst, instKept: undefined, color: statusOf(inst.status ?? DEFAULT_STATUS).color })
      if (!inst.tag?.trim()) onReadTag?.(false) // 태그가 비어 있으면 박스 안 글자로 채워 봄
    }
  }
  const urls = viewing ? viewing.ids.map((id) => cachedImageUrl(id)) : []
  const [photoLinkUrl, setPhotoLinkUrl] = useState(null)
  function openPhotoLink(l) {
    setPhotoLink(l)
    setPhotoLinkUrl(cachedImageUrl(l.photo))
    if (!cachedImageUrl(l.photo))
      getImageBlob({ store, docId }, l.photo).then(() => setPhotoLinkUrl(cachedImageUrl(l.photo)))
  }

  return (
    <div
      ref={panelRef}
      style={
        popout || docked
          ? undefined
          : float
          ? { left: float.x, top: float.y, width: size?.w, height: size?.h, maxHeight: `calc(100% - ${float.y + 12}px)` }
          : bottom
            ? { height: bottomH ?? undefined }
            : size
              ? { width: size.w, height: size.h }
              : undefined
      }
      className={`flex min-w-0 flex-col overflow-hidden bg-surface ${
        popout || docked
          ? 'relative h-full w-full'
          : `absolute z-20 rounded-xl border border-ink-200 shadow-xl ${float
          ? `max-w-[calc(100%-1.5rem)] ${size ? '' : 'w-[400px]'}`
          : bottom
            ? `right-3 bottom-3 left-3 max-h-[calc(100%-1.5rem)] ${bottomH ? '' : 'h-[38%] min-h-[200px]'}`
            : `top-14 right-3 max-h-[calc(100%-4.25rem)] max-w-[calc(100%-1.5rem)] ${size ? '' : 'w-[400px]'}`}`
      }`}
      onPointerDownCapture={float ? onFront : undefined}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !popout) {
          e.stopPropagation()
          onClose()
        }
      }}
      onDragOver={(e) => {
        if ([...e.dataTransfer.items].some((it) => it.kind === 'file')) e.preventDefault()
        e.stopPropagation()
      }}
      onDrop={(e) => {
        const all = [...e.dataTransfer.files]
        const files = all.filter(isImageFile)
        const sheets = all.filter((f) => isExcelFile(f) || isOldExcel(f))
        e.stopPropagation()
        if (!files.length && !sheets.length) return
        e.preventDefault()
        if (files.length) addImages(files)
        if (sheets.length) attachExcel(sheets)
      }}
    >
      {/* 머리: 이름, 닫기 */}
      <div
        className={`flex items-center gap-2 border-b border-ink-100 px-3 py-2 ${float ? 'cursor-grab touch-none' : ''}`}
        style={{ borderTop: `3px solid ${color}` }}
        onPointerDown={float ? startDrag : undefined}
        title={float ? '머리줄을 끌어 옮기기' : undefined}
      >
        {float && (
          <span className="-ml-1 flex h-7 w-5 shrink-0 cursor-grab items-center justify-center text-ink-400 pointer-coarse:w-7" aria-hidden="true">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
              <circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" />
            </svg>
          </span>
        )}
        <input
          value={memo.name}
          onChange={(e) => onChange({ name: e.target.value })}
          className="min-w-0 flex-1 rounded-md px-1 py-0.5 text-sm font-semibold text-ink-800 hover:bg-ink-50 focus:bg-surface focus:outline focus:outline-brand-300"
          aria-label="메모 이름"
        />
        <button
          onClick={toggleInst}
          className={`flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium ${memo.inst ? 'text-ink-400 hover:bg-ink-100 hover:text-ink-700' : 'text-brand-700 hover:bg-brand-50'}`}
          title={memo.inst ? 'Equipment 정보 칸 빼기 (글·사진·연결은 남아요)' : 'Tag. No·Type·상태 칸이 있는 Equipment 박스로 바꾸기'}
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="8" />
            <path d="M4 12h16" />
          </svg>
          {memo.inst ? '' : 'Equipment'}
        </button>
        {onPlace && docked ? (
          <button
            onClick={() => {
              flush()
              onPlace('window', panelRef.current?.getBoundingClientRect())
            }}
            className="rounded-md p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
            title="새 창으로 띄우기 (다른 화면에 두기)"
            aria-label="새 창으로 띄우기"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {PLACES[3].icon}
            </svg>
          </button>
        ) : onPlace && (
          <PlaceMenu
            place={place}
            onPick={(next) => {
              if (next === place) return
              flush()
              onPlace(next, panelRef.current?.getBoundingClientRect(), panelRef.current?.parentElement?.getBoundingClientRect())
            }}
          />
        )}
        <button onClick={onClose} className="rounded-md p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700" title={popout ? '창 닫기' : '닫기 (Esc)'}>
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      {/* 같은 자리에 겹친 메모 */}
      {others.length > 1 && (
        <div className="flex flex-wrap items-center gap-1 border-b border-ink-100 bg-ink-50 px-3 py-1.5 text-xs text-ink-500">
          <span className="mr-0.5">겹친 메모</span>
          {others.map((o) => (
            <button
              key={o.id}
              onClick={() => {
                flush()
                onSwitch(o.id)
              }}
              title={memoSummary(o)}
              className={`max-w-32 truncate rounded-full px-2 py-0.5 ${o.id === memo.id ? 'bg-ink-800 text-surface' : 'bg-surface ring-1 ring-ink-200 hover:bg-ink-100'}`}
            >
              {o.name}
            </button>
          ))}
        </div>
      )}

      {/* 계기 카드 칸 (계기 카드일 때만) */}
      {memo.inst && <InstFields memo={memo} onChange={onChange} kinds={kinds} onAddKind={onAddKind} reading={tagReading} onReadTag={onReadTag && (() => onReadTag(true))} compact={bottom} />}
      {memo.inst && <IssueFields key={memo.id} memo={memo} onChange={onChange} compact={bottom} />}
      {memo.inst && <DocRolePicker memo={memo} docId={docId} library={library} onChange={onChange} onSetDocType={onSetDocType} onSetDocRoles={onSetDocRoles} compact={bottom} />}
      {memo.sync && <SyncBar count={syncMates?.length ?? 0} onUnlink={onUnlinkCard} />}

      {/* 관련 도면 (여러 개) + 같은 카드(카드 가져오기로 맞춘 카드)가 있는 도면 */}
      <RelatedDocs
        memo={memo}
        library={library}
        docId={docId}
        mates={memo.sync ? syncMates : null}
        onChange={onChange}
        onOpen={(l) => (l.photo ? openPhotoLink(l) : setPreviewing(l))}
        onPick={onPickLink}
        compact={bottom}
      />
      {backlinks?.length > 0 && <Backlinks links={backlinks} library={library} onOpen={onOpenLink} />}

      {/* 글과 사진 (같이 스크롤) */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {memo.inst && <CableSchedules store={store} memo={memo} onChange={onChange} />}
        <ExcelFiles files={memo.files} onChangeFiles={(files) => onChange({ files })} loadBlob={loadBlob} />
        <div onBlur={flush}>
          <MemoEditor
            key={editorKey}
            initial={initialText}
            editorRef={editorRef}
            apiRef={editorApi}
            onEdit={onEdit}
            onPasteFiles={addImages}
            onPasteFail={(types) => {
              console.warn('붙여넣기: 읽을 수 있는 글·그림 없음', types)
              onNotice(
                `붙여넣은 그림 형식을 브라우저가 읽지 못했어요${types.length ? ` (${types.join(', ')})` : ''}. 엑셀 "그림으로 복사"에서 형식을 '비트맵'으로 골라 다시 복사해 주세요.`,
              )
            }}
            loadPhoto={loadPhoto}
            onOpenPhoto={(ids, index) => setViewing({ ids, index })}
            autoFocus={!initialText}
          />
        </div>
        {busy > 0 && <div className="px-4 pb-3 text-xs text-ink-400">사진 넣는 중…</div>}
      </div>

      {/* 같은 Tag 카드가 이미 있으면 살짝 안내 (카드 가져오기로 연결) */}
      {dupHint && (
        <div role="status" className="flex items-center gap-2 border-t border-brand-100 bg-brand-50 px-3 py-1.5 text-xs text-brand-800">
          <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-brand-600" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8h.01M11 12h1v4h1" />
          </svg>
          <span className="min-w-0 flex-1">
            같은 Tag 카드가 이미 있어요
            <span className="text-brand-600">
              {' '}
              ({dups[0].docName}
              {dups[0].page > 1 ? ` ${dups[0].page}쪽` : ''}
              {dups.length > 1 ? ` 외 ${dups.length - 1}개` : ''})
            </span>
            . <b className="font-semibold">카드 가져오기</b>로 내용을 가져와 연결할 수 있어요.
          </span>
          <button onClick={() => setDupHidden(tagK)} className="shrink-0 rounded-md p-0.5 text-brand-500 hover:bg-brand-100 hover:text-brand-800" aria-label="안내 닫기" title="안내 닫기">
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      )}

      {/* 아래: 사진 넣기, 지우기 */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-ink-100 px-3 py-1.5">
        <button
          onMouseDown={(e) => e.preventDefault() /* 글 속 커서 자리를 그대로 두어 그 자리에 넣음 */}
          onClick={() => fileRef.current?.click()}
          className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium text-ink-600 ring-1 ring-ink-300 hover:bg-ink-100"
          title="사진 넣기 (복사한 사진은 Ctrl+V, 끌어다 놓기도 돼요)"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5h.01" />
          </svg>
          사진 넣기
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            addImages([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        <button
          onClick={() => excelRef.current?.click()}
          className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium text-ink-600 ring-1 ring-ink-300 hover:bg-ink-100"
          title="엑셀(.xlsx, .xlsm) 첨부. 시트와 행·열 범위를 정해 메모장에서 바로 볼 수 있어요 (끌어다 놓기도 돼요)"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 3h8l4 4v14H6zM14 3v4h4M9 11l5 6M14 11l-5 6" />
          </svg>
          엑셀
        </button>
        <input
          ref={excelRef}
          type="file"
          accept={`.xlsx,.xlsm,.xls,${XLSX_TYPE},${XLSM_TYPE}`}
          multiple
          className="hidden"
          onChange={(e) => {
            attachExcel([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        {memo.inst && (
          <button
            onClick={() => setCablePick(true)}
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium text-ink-600 ring-1 ring-ink-300 hover:bg-ink-100"
            title="홈에 올려 둔 cable schedule 중 알맞은 것을 골라 이 계기 줄만 보기"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 7h4a4 4 0 014 4v2a4 4 0 004 4h4M4 7a1.5 1.5 0 100-.01M20 17a1.5 1.5 0 100 .01" />
            </svg>
            Cable
          </button>
        )}
        {memo.inst && onImportCard && (
          <button
            onClick={() => {
              flush()
              setImporting(true)
            }}
            className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium transition-colors ${
              dupHint ? 'bg-brand-600 text-white shadow-sm ring-2 ring-brand-300 hover:bg-brand-press' : 'text-ink-600 ring-1 ring-ink-300 hover:bg-ink-100'
            }`}
            title="다른 곳에 만든 같은 Tag 카드의 내용을 가져와 서로 맞추기 (어느 쪽에서 고쳐도 같아져요)"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 4v10M8 10l4 4 4-4M5 18h14" />
            </svg>
            카드 가져오기
          </button>
        )}
        <MemoHelp />
        <button onClick={onDelete} className="ml-auto shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 text-xs text-danger-500 hover:bg-danger-50">
          박스 삭제
        </button>
      </div>

      {/* 크기 조절 손잡이. 오른쪽: 왼쪽 변, 아래 변, 왼쪽 아래 모서리 / 아래: 위 변
          아이패드 등 터치: 손가락으로 잡기 쉽게 넓히고(pointer-coarse), 끄는 동안 화면이 스크롤되지 않게(touch-none) */}
      {popout || docked ? null : bottom ? (
        <div
          onPointerDown={startResizeBottom}
          className="absolute top-0 right-0 left-0 z-10 flex h-2 cursor-ns-resize touch-none justify-center pointer-coarse:h-5"
          title="끌어서 높이 조절"
        >
          <span className="mt-1 hidden h-1.5 w-12 rounded-full bg-ink-300 pointer-coarse:block" aria-hidden="true" />
        </div>
      ) : (
        <>
          <div
            onPointerDown={(e) => startResize(e, 'w')}
            className="absolute top-0 bottom-3 left-0 z-10 w-2 cursor-ew-resize touch-none pointer-coarse:bottom-10 pointer-coarse:w-4"
            title="끌어서 너비 조절"
          />
          <div
            onPointerDown={(e) => startResize(e, 's')}
            className="absolute right-0 bottom-0 left-3 z-10 h-2 cursor-ns-resize touch-none pointer-coarse:left-10 pointer-coarse:h-4"
            title="끌어서 높이 조절"
          />
          <div
            onPointerDown={(e) => startResize(e, 'sw')}
            className="absolute bottom-0 left-0 z-10 flex h-4 w-4 cursor-nesw-resize touch-none items-end pointer-coarse:h-10 pointer-coarse:w-10"
            title="끌어서 크기 조절"
          >
            <svg viewBox="0 0 16 16" className="h-4 w-4 text-ink-300 pointer-coarse:m-1 pointer-coarse:h-6 pointer-coarse:w-6 pointer-coarse:text-ink-400" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <path d="M3 7l6 6M3 11l2 2" />
            </svg>
          </div>
        </>
      )}

      {importing && (
        <Suspense fallback={null}>
          <CardImport
            memo={memo}
            docId={docId}
            docName={docName}
            items={allItems ?? []}
            otherDocs={otherDocs}
            library={library}
            onImport={onImportCard}
            onClose={() => setImporting(false)}
          />
        </Suspense>
      )}
      {cablePick && (
        <CablePicker
          store={store}
          tag={memo.inst?.tag ?? ''}
          have={memo.cables ?? []}
          onClose={() => setCablePick(false)}
          onPick={(picked) => {
            const have = memo.cables ?? []
            const add = picked.filter((p) => !have.some((c) => c.id === p.id && (c.sheet ?? '') === (p.sheet ?? '')))
            if (add.length) onChange({ cables: [...have, ...add] })
            setCablePick(false)
          }}
        />
      )}
      {viewing && (
        <PhotoViewer
          key={viewing.index}
          urls={urls}
          index={Math.min(viewing.index, urls.length - 1)}
          onIndex={(index) => setViewing((v) => ({ ...v, index }))}
          onClose={() => setViewing(null)}
        />
      )}
      {photoLink && (
        <PhotoViewer
          urls={[photoLinkUrl]}
          index={0}
          onIndex={() => {}}
          onClose={() => setPhotoLink(null)}
          title={
            <span>
              {photoLink.role && <span className="mr-1.5 rounded-md bg-surface/20 px-1.5 py-px text-xs font-semibold">{photoLink.role}</span>}
              {photoLink.name || '사진'}
            </span>
          }
        />
      )}
      {previewing && (
        <DocPreview
          store={store}
          link={previewing}
          alias={library?.aliases?.[previewing.id] ?? ''}
          onClose={() => setPreviewing(null)}
          onOpen={(link) => {
            setPreviewing(null)
            onOpenLink?.(link)
          }}
        />
      )}
    </div>
  )
}

// 같은 카드 묶음 표시 + 연결 끊기 (같은 카드가 있는 도면은 아래 관련 도면 목록에 구분과 함께 보임)
function SyncBar({ count, onUnlink }) {
  return (
    <div className="flex flex-wrap items-center gap-1 border-b border-ink-100 bg-brand-50/60 px-3 py-1 text-xs">
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 text-brand-600" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" />
      </svg>
      <span className="font-medium text-brand-700">{count ? `같은 카드 ${count}개와 맞춤` : '같은 카드와 맞춤'}</span>
      <span className="text-ink-400">· 아래 관련 도면에 보여요</span>
      <button
        onClick={onUnlink}
        className="ml-auto rounded-md px-1.5 py-0.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
        title="이 카드만 맞추기에서 빼기 (내용은 그대로, 다른 카드들은 계속 서로 맞춰요)"
      >
        연결 끊기
      </button>
    </div>
  )
}

// 여기로 연결한 박스: 누르면 그 박스로 돌아감
function Backlinks({ links, library, onOpen }) {
  return (
    <div className="border-b border-ink-100 px-3 py-1.5 text-xs">
      <div className="mb-1 text-[11px] font-semibold text-ink-500">여기로 연결한 박스</div>
      <ul className="flex flex-col gap-1">
        {links.map((l, i) => (
          <li key={`${l.id}-${l.item}-${i}`}>
            <button
              onClick={() => onOpen?.(l)}
              title="그 박스로 돌아가기"
              className="flex w-full min-w-0 items-center gap-1.5 rounded-md bg-ink-50 px-2 py-1 text-left text-ink-700 hover:bg-ink-100"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 text-brand-600" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3" />
              </svg>
              <span className="truncate font-medium">{l.itemName}</span>
              <span className="ml-auto shrink-0 truncate text-[11px] text-ink-400">
                {l.here ? '이 도면' : (library?.aliases?.[l.id] ?? l.name)}
                {l.page > 1 ? ` · ${l.page}쪽` : ''}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

// 카드 자리 고르기: 한 단추에서 오른쪽 · 아래 · 띄워 두기 · 새 창
const PLACES = [
  { id: 'right', label: '오른쪽', hint: '도면 오른쪽에 하나', icon: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M14 4v16" /></> },
  { id: 'bottom', label: '아래', hint: '도면 아래에 길게 하나', icon: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 14h18" /></> },
  { id: 'float', label: '띄워 두기', hint: '도면 위에 여러 개, 끌어서 옮김', icon: <><rect x="3" y="7" width="12" height="11" rx="2" /><path d="M8 4h11a2 2 0 012 2v9" /></> },
  { id: 'window', label: '새 창', hint: '브라우저 새 창 (다른 화면에 두기)', icon: <path d="M14 4h6v6M20 4l-8 8M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" /> },
]

function PlaceMenu({ place, onPick }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const cur = PLACES.find((p) => p.id === place) ?? PLACES[0]
  useEffect(() => {
    if (!open) return
    const doc = docOf(ref.current) // 새 창 카드면 그 창의 문서
    const away = (e) => {
      if (!ref.current?.contains(e.target)) setOpen(false)
    }
    doc.addEventListener('pointerdown', away, true)
    return () => doc.removeEventListener('pointerdown', away, true)
  }, [open])
  return (
    <div
      ref={ref}
      className="relative"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation()
          setOpen(false)
        }
      }}
    >
      <button
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`카드 자리: ${cur.label}`}
        title={`카드 자리: ${cur.label} (눌러서 오른쪽 · 아래 · 띄워 두기 · 새 창)`}
        className={`flex items-center gap-0.5 rounded-md p-1 hover:bg-ink-100 hover:text-ink-700 ${open ? 'bg-ink-100 text-ink-700' : 'text-ink-400'}`}
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {cur.icon}
        </svg>
        <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        // 한 줄 네 칸: 카드가 작아도(아래 자리 160px) 잘리지 않게
        <div role="menu" aria-label="카드 자리" className="absolute top-full right-0 z-30 mt-1 grid w-64 grid-cols-4 gap-0.5 rounded-xl bg-surface p-1 shadow-lg ring-1 ring-ink-200">
          {PLACES.map((p) => {
            const on = p.id === place
            return (
              <button
                key={p.id}
                role="menuitemradio"
                aria-checked={on}
                title={p.hint}
                onClick={() => {
                  setOpen(false)
                  onPick(p.id)
                }}
                className={`flex flex-col items-center gap-1 rounded-lg px-1 py-1.5 text-xs font-medium whitespace-nowrap transition-colors pointer-coarse:py-2.5 ${on ? 'bg-brand-50 text-brand-700' : 'text-ink-600 hover:bg-ink-50 hover:text-ink-800'}`}
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  {p.icon}
                </svg>
                {p.label}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
