import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadInstList } from './lib/instList'
import { loadCables } from './lib/cableSchedule'
import { loadPdf, setOpenPdf } from './lib/pdf'
import { fileIdOf, loadSession, localStore, saveSession } from './lib/storage'
import { createCloudStore, MAX_UPLOAD_BYTES } from './lib/cloudStore'
import { kindList } from './lib/instrument'
import { EMPTY_LIBRARY, cleanRoles, displayName, forgetDoc, loadOpenFolder, moveDoc, saveOpenFolder, setAlias } from './lib/library'
import { isExpired, setTrashedDocs, trashDoc, untrashDoc } from './lib/trash'
import { cloudConfigured, networkHint, signOut, storedUser, supabase } from './lib/supabase'
import { SYNCED_EVENT, withOffline } from './lib/offlineStore'
import OfflineBadge from './components/OfflineBadge'
import { getNet } from './lib/netState'

// 오류 이름·글 짧게 (원인을 알아볼 수 있게 안내 끝에 붙임)
const errText = (e) => `${e?.name ?? '오류'}: ${String(e?.message ?? e ?? '').slice(0, 120)}`
import Toolbar from './components/Toolbar'
import TabBar from './components/TabBar'
import EmptyState from './components/EmptyState'
import { AccountMenu, PasswordDialog } from './components/Account'
import SearchIcon from './components/SearchIcon'
import ThemeMenu from './components/ThemeMenu'
import HomeNav from './components/HomeNav'
import { isDark, loadTheme, saveTheme } from './lib/theme'

const MOD_KEY = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl+'
import { ensureIndexed, forgetIndex, reindex, replaceIndex } from './lib/indexer'
import { enqueuePageSync, isPageSyncPending, settlePageSync } from './lib/pageSync'
import { linkRevision, resolveFile } from './lib/revision'
import UndoToast from './components/UndoToast'

// 도면 작업 화면(측정·툴바·오른쪽 목록 등)은 도면을 열 때만 필요해서 따로 받음 → 홈 첫 화면 JS 가 절반 가까이 줄어듦.
// 기다리지 않게: 홈이 뜬 뒤 한가할 때, 그리고 도면을 열기 시작할 때(PDF 읽는 동안 함께) 미리 받아 둠
const loadWorkspace = () => import('./components/Workspace')
const Workspace = lazy(loadWorkspace)
// 검색 창·도면 고르기 창은 열 때 받음 (홈 첫 화면 JS 를 줄이려고)
const SearchPanel = lazy(() => import('./components/SearchPanel'))
const OpenDocPicker = lazy(() => import('./components/OpenDocPicker'))
function prefetchWorkspaceWhenIdle() {
  const run = () => loadWorkspace().catch(() => {}) // 실패해도 도면 열 때 다시 받음
  if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 3000 })
  else setTimeout(run, 1500)
}

export default function App() {
  // ---------- 로그인 ----------
  // undefined: 확인 중, null: 로그인 안 함 (이 브라우저에만 저장)
  // 이 브라우저에 로그인 정보가 남아 있으면 서버 확인을 기다리지 않고 바로 시작 (인터넷이 끊겼을 때 세션 늘리기를 30초 가까이 다시 시도해서)
  const [user, setUser] = useState(() => (cloudConfigured ? (storedUser() ?? undefined) : null))
  const [passwordDialog, setPasswordDialog] = useState(null) // 'recovery' | 'change'
  useEffect(() => {
    if (!cloudConfigured) return
    // 로그인 정보가 남아 있는데 세션을 못 받으면(인터넷 끊김) 남은 정보로 계속 (연결되면 Supabase 가 알아서 늘림)
    // 같은 사용자면 객체를 바꾸지 않음 (토큰만 바뀌어도 화면 전체가 다시 그려지지 않게)
    const keep = (u) => setUser((prev) => (prev && u && prev.id === u.id ? prev : u))
    supabase.auth
      .getSession()
      .then(({ data }) => keep(data.session?.user ?? storedUser()))
      .catch(() => keep(storedUser()))
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setPasswordDialog('recovery')
      keep(session?.user ?? (event === 'SIGNED_OUT' ? null : storedUser()))
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(prefetchWorkspaceWhenIdle, [])

  const userId = user?.id ?? null
  // 로그인하면 서버, 아니면 이 브라우저 저장소
  // 서버 저장소를 감싸서 인터넷이 끊겨도 이 컴퓨터 사본으로 쓰고, 연결되면 쌓인 변경을 보냄 (lib/offlineStore.js)
  const store = useMemo(() => (userId ? withOffline(createCloudStore(supabase, { id: userId }), userId) : localStore), [userId])
  // 브라우저가 공간이 모자랄 때 받아 둔 도면을 함부로 지우지 않게
  useEffect(() => {
    if (userId) navigator.storage?.persist?.().catch(() => {})
  }, [userId])

  if (user === undefined)
    return (
      <div className="flex h-full items-center justify-center bg-ink-100 text-sm text-ink-500">서버에 연결하는 중…</div>
    )

  return (
    <>
      {/* 계정이 바뀌면 탭·목록을 새로 시작 */}
      <Session
        key={userId ?? 'local'}
        store={store}
        user={user}
        onLogout={() => setUser(null)}
        onChangePassword={() => setPasswordDialog('change')}
      />
      {passwordDialog && (
        <PasswordDialog recovery={passwordDialog === 'recovery'} onClose={() => setPasswordDialog(null)} />
      )}
    </>
  )
}

// 한 계정(또는 로그인 안 한 상태)의 열린 탭과 최근 목록
function Session({ store, user, onLogout, onChangePassword }) {
  const [docs, setDocs] = useState([]) // 열린 탭: { id, name, pdfDoc, savedState, store }
  const [activeId, setActiveId] = useState(null) // null = 홈(최근 파일)
  const [openFolderId, setOpenFolderId] = useState(loadOpenFolder) // 홈 화면에서 펼쳐 본 폴더
  // 도면 오른쪽 목록 (모든 탭 공통). 새로 열면 펼침, 단 폰처럼 좁거나 낮은 화면은 도면을 넓게 보도록 접어서 시작
  const [notepadOpen, setNotepadOpen] = useState(false) // 도면 화면 왼쪽 아래 메모장 (모든 탭 공통)
  const [sidebarOpen, setSidebarOpen] = useState(() => !window.matchMedia?.('(max-width: 767px), (max-height: 500px)').matches)
  useEffect(() => saveOpenFolder(openFolderId), [openFolderId])
  useEffect(() => loadInstList(store), [store]) // Inst list: Equipment Tag. No 로 Description·Type 채우기
  useEffect(() => loadCables(store), [store]) // Cable schedule 목록: Equipment 카드에서 골라 그 계기 줄만
  const [recent, setRecent] = useState(store.kind === 'cloud' ? null : []) // null = 서버에서 불러오는 중
  const [library, setLibrary] = useState(EMPTY_LIBRARY) // 홈 화면 폴더
  const [undoToast, setUndoToast] = useState(null) // 도면 지운 뒤 '되돌리기' 알림 { text, onUndo, key }
  const hideUndo = useCallback(() => setUndoToast(null), [])
  const [error, setError] = useState('')
  const [warning, setWarning] = useState('')
  const [uploading, setUploading] = useState([]) // 서버에 올리는 중인 파일 이름
  const [loading, setLoading] = useState(false)
  const [restored, setRestored] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false) // 찾기·명령 창 (⌘K / Ctrl+K)
  // 홈 안 화면: 'home' 현황판 | 'equip' Equipment | 'docs' 도면 폴더 | 'photos' 사진첩 | 'calendar' 달력 (이 탭 동안만 기억)
  const [homeView, setHomeView] = useState(() => {
    try {
      return sessionStorage.getItem('pdf-measure:home-view') || 'home'
    } catch {
      return 'home'
    }
  })
  const [equipFilter, setEquipFilter] = useState(null)
  const showHome = useCallback((view, filter = null) => {
    setHomeView(view)
    setEquipFilter(filter)
    setActiveId(null)
    try {
      sessionStorage.setItem('pdf-measure:home-view', view)
    } catch {
      // 무시
    }
  }, [])
  const homeFileRef = useRef(null)
  const pickPdf = useCallback(() => homeFileRef.current?.click(), [])
  const [pickerOpen, setPickerOpen] = useState(false) // 탭 줄 + 버튼: 도면 골라 새 탭으로
  const [searchJump, setSearchJump] = useState(null) // 검색에서 고른 위치 { id, page, rect }
  const [pendingRev, setPendingRev] = useState(null) // 열자마자 개정판 바꾸기 창을 띄울 도면 { id, file, nonce }
  const docsRef = useRef(docs)
  const opening = useRef(new Set())
  const libPending = useRef(0) // 저장 중인 폴더 정보 변경 수
  const libVersion = useRef(0) // 이 창에서 폴더 정보를 바꾼 횟수

  useEffect(() => {
    docsRef.current = docs
  }, [docs])

  const userId = user?.id ?? null
  const storeRef = useRef(store) // 이 Session 동안 바뀌지 않음
  const cloud = store.kind === 'cloud'

  const refreshRecent = useCallback(() => {
    const s = storeRef.current
    s.listRecent()
      .then(setRecent)
      .catch((e) => {
        setRecent([])
        if (s.kind === 'cloud') setError(networkHint(e) ?? '서버에서 도면 목록을 불러오지 못했어요.')
      })
    const ver = libVersion.current
    s.getLibrary()
      // 받는 사이에 이 창에서 바꾼 게 있으면 그 저장 결과를 씀
      .then((lib) => libPending.current === 0 && libVersion.current === ver && setLibrary(lib))
      .catch((e) => console.warn('폴더 정보를 불러오지 못함', e))
  }, [])

  // 폴더 정보 바꾸기: 화면에 먼저 반영하고, 저장은 서버의 지금 폴더 정보에 같은 변경을 적용해서
  // (다른 기기에서 그사이 바꾼 폴더·별명을 덮어쓰지 않게). 저장이 모두 끝나면 서버 결과로 맞춤
  const updateLibrary = useCallback((change) => {
    setLibrary((prev) => change(prev))
    libPending.current += 1
    libVersion.current += 1
    storeRef.current.updateLibrary(change).then(
      (lib) => {
        libPending.current -= 1
        if (libPending.current === 0) setLibrary(lib)
      },
      (e) => {
        libPending.current -= 1
        setError(networkHint(e) ?? '폴더 정보를 저장하지 못했어요.')
      },
    )
  }, [])

  // 끊긴 동안 쌓인 변경을 다 보냈으면 목록·폴더 정보를 서버 것으로 다시 받음
  useEffect(() => {
    window.addEventListener(SYNCED_EVENT, refreshRecent)
    return () => window.removeEventListener(SYNCED_EVENT, refreshRecent)
  }, [refreshRecent])

  // 창으로 돌아오면 (다른 기기에서 바꿨을 수 있는) 폴더 정보와 도면 목록을 다시 받음
  useEffect(() => {
    let last = Date.now()
    const back = () => {
      if (document.visibilityState === 'hidden' || Date.now() - last < 5000) return
      last = Date.now()
      refreshRecent()
    }
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    return () => {
      window.removeEventListener('focus', back)
      document.removeEventListener('visibilitychange', back)
    }
  }, [refreshRecent])

  // ---------- 도면 휴지통 ----------
  // 홈에서 지운 도면은 바로 지우지 않고 library.trash 에 7일 동안 둠 (홈·검색·연결 목록에서는 숨김)
  const libraryRef = useRef(library)
  useEffect(() => {
    libraryRef.current = library
    setTrashedDocs(library.trash)
  }, [library])
  const liveRecent = useMemo(() => (recent ? recent.filter((d) => !library.trash?.[d.id]) : recent), [recent, library.trash])
  const trashedDocs = useMemo(
    () =>
      Object.entries(library.trash ?? {})
        .map(([id, t]) => ({ id, name: t.name, at: t.at }))
        .sort((a, b) => b.at - a.at),
    [library.trash],
  )
  // 완전 삭제: 서버(또는 브라우저)에서 PDF·측정값·사진·글자 색인까지 지움
  const purging = useRef(new Set())
  const purgeDoc = useCallback(
    async (id, name) => {
      if (purging.current.has(id)) return
      purging.current.add(id)
      try {
        await storeRef.current.removeFile(id)
        forgetIndex(storeRef.current, id)
        updateLibrary((lib) => forgetDoc(lib, id))
      } catch (e) {
        setError(networkHint(e) ?? `삭제하지 못했어요: ${name}`)
      } finally {
        purging.current.delete(id)
      }
      refreshRecent()
    },
    [refreshRecent, updateLibrary],
  )
  // 7일 지난 도면은 앱을 열 때(폴더 정보를 불러올 때) 완전 삭제. 탭으로 열려 있는 도면은 건너뜀
  useEffect(() => {
    for (const [id, t] of Object.entries(library.trash ?? {}))
      if (isExpired(t.at) && !docsRef.current.some((d) => d.id === id)) purgeDoc(id, t.name)
  }, [library.trash, purgeDoc])

  // 계기 종류 목록: 기본 약어 + 사용자가 더한 것 (폴더 정보와 함께 저장, 모든 도면 공통)
  const instKinds = useMemo(() => kindList(library.kinds), [library.kinds])
  const addKind = useCallback(
    (k) => updateLibrary((lib) => (kindList(lib.kinds).includes(k) ? lib : { ...lib, kinds: [...(lib.kinds ?? []), k] })),
    [updateLibrary],
  )
  // 관련 문서 종류 목록 바꾸기 (더하기·이름 바꾸기·빼기, 모든 도면 공통)
  const setDocRoles = useCallback((roles) => updateLibrary((lib) => ({ ...lib, docRoles: cleanRoles(roles) })), [updateLibrary])
  // 도면 구분 기본값 (P&ID, Location …): 그 도면 Equipment 카드가 따로 안 정했으면 이 값 (lib/instrument.js cardRole)
  const setDocType = useCallback(
    (docId, role) =>
      updateLibrary((lib) => {
        const docTypes = { ...(lib.docTypes ?? {}) }
        if (role) docTypes[docId] = role
        else delete docTypes[docId]
        return { ...lib, docTypes }
      }),
    [updateLibrary],
  )

  const watchUpload = useCallback((upload, name) => {
    setUploading((u) => [...u, name])
    upload
      .catch((e) => {
        console.warn(e)
        setWarning(
          e?.code === 'too_large'
            ? `50MB 가 넘어 PDF 파일은 서버에 올리지 못했어요: ${name}. 측정값은 서버에 저장되고, 다른 컴퓨터에서는 같은 PDF 를 직접 열면 이어서 볼 수 있어요.`
            : `"${name}" PDF 를 서버에 올리지 못했어요. ${networkHint(e) ?? '다음에 이 파일을 열 때 다시 올려요.'}`,
        )
      })
      .finally(() =>
        setUploading((u) => {
          const i = u.indexOf(name)
          return i < 0 ? u : [...u.slice(0, i), ...u.slice(i + 1)]
        }),
      )
  }, [])

  // id 로 식별되는 PDF 를 새 탭으로 열기 (이미 열려 있으면 그 탭으로 이동)
  const openDoc = useCallback(
    async (id, file, { fromRecent = false, activate = true, bg = false } = {}) => {
      const s = storeRef.current
      if (docsRef.current.some((d) => d.id === id)) {
        if (activate) setActiveId(id)
        s.touchFile(id).catch(() => {})
        return true
      }
      if (opening.current.has(id)) return false
      opening.current.add(id)
      loadWorkspace().catch(() => {}) // PDF 를 읽는 동안 작업 화면 코드도 함께 받음
      try {
        const pdfDoc = await loadPdf(await file.arrayBuffer())
        let record = null
        try {
          record = fromRecent ? await s.touchFile(id) : await s.rememberFile(id, file)
        } catch (e) {
          console.warn(e)
          setWarning(
            s.kind === 'cloud'
              ? `서버에 저장하지 못했어요: ${file.name}. ${networkHint(e) ?? ''}`
              : '브라우저 저장 공간이 부족해 이 도면은 새로고침하면 사라질 수 있어요.',
          )
        }
        if (record?.upload) watchUpload(record.upload, file.name)
        const doc = {
          id,
          name: record?.name ?? file.name,
          pdfDoc,
          savedState: record?.state ?? null,
          savedStamp: record?.updatedAt, // 서버 저장 시각 (다른 기기에서 고쳤는지 알아보기)
          savedSize: record?.size ?? file.size, // 서버 PDF 크기 (다른 기기에서 페이지·판을 바꿨는지)
          store: s,
          bg: bg && !activate, // 카드만 보려고 뒤에서 연 도면 (탭 줄에 안 보임, 카드를 닫으면 닫힘)
        }
        setOpenPdf(id, pdfDoc)
        setDocs((prev) => (prev.some((d) => d.id === id) ? prev : [...prev, doc]))
        if (activate) setActiveId(id)
        // 휴지통에 있던 도면을 다시 열면(같은 PDF 를 다시 열거나 연결로 열기) 휴지통에서 꺼냄
        if (libraryRef.current.trash?.[id]) updateLibrary((lib) => untrashDoc(lib, id))
        // 검색용 글자 색인이 없으면 뒤에서 만들어 저장 (스캔본은 OCR)
        ensureIndexed(s, id, doc.name, () => (pdfDoc.loadingTask?.destroyed ? null : pdfDoc))
        return true
      } finally {
        opening.current.delete(id)
      }
    },
    [watchUpload, updateLibrary],
  )

  // 저장소에 있는 PDF 로 열기 (예전 판 PDF 를 열려고 할 때 지금 판으로)
  const openStored = useCallback(
    async (id, name) => {
      const blob = await storeRef.current.getFile(id)
      if (!blob) throw new Error('missing')
      await openDoc(id, new File([blob], name, { type: 'application/pdf' }), { fromRecent: true })
    },
    [openDoc],
  )

  const openFile = useCallback(
    async (file) => {
      if (!file) return
      setError('')
      setLoading(true)
      try {
        if (storeRef.current.kind === 'cloud' && file.size > MAX_UPLOAD_BYTES)
          setWarning(`50MB 가 넘어 PDF 파일은 서버에 올라가지 않아요: ${file.name}. 측정값은 서버에 저장돼요.`)
        // 개정판으로 바꾼 도면의 새 판(또는 예전 판) PDF 면 그 도면으로
        const { id, stale } = resolveFile(libraryRef.current, file)
        if (stale) {
          setWarning(`예전 판 PDF 라서 지금 판으로 열었어요: ${file.name}. 예전 판은 도면 안 '개정' 에서 볼 수 있어요.`)
          await openStored(id, file.name)
          return id
        }
        await openDoc(id, file)
        return id
      } catch (e) {
        console.error(e)
        setError(`이 PDF 를 열 수 없어요: ${file.name}. 암호가 걸려 있거나 손상된 파일인지 확인해 주세요.`)
      } finally {
        setLoading(false)
        refreshRecent()
      }
    },
    [openDoc, openStored, refreshRecent],
  )

  // 탭은 열지 않고 PDF 를 저장소에 올리기 (관련 도면 연결에서 컴퓨터의 PDF 를 바로 올릴 때).
  // folderId 가 있으면 그 폴더에 넣음. 돌려주는 값: { id, name, pages }
  const importFile = useCallback(
    async (file, folderId) => {
      const s = storeRef.current
      let pages = 1
      try {
        const pdfDoc = await loadPdf(await file.arrayBuffer())
        pages = pdfDoc.numPages
        pdfDoc.loadingTask?.destroy()
      } catch (e) {
        console.warn(e)
        throw Object.assign(new Error('bad pdf'), { code: 'bad_pdf' })
      }
      if (s.kind === 'cloud' && file.size > MAX_UPLOAD_BYTES)
        setWarning(`50MB 가 넘어 PDF 파일은 서버에 올라가지 않아요: ${file.name}. 이 컴퓨터에서만 미리보기·열기가 돼요.`)
      // 개정판으로 바꾼 도면의 PDF 면 그 도면으로 (예전 판이면 저장된 지금 판을 그대로 둠)
      const { id, stale } = resolveFile(libraryRef.current, file)
      const record = stale ? await s.touchFile(id) : await s.rememberFile(id, file)
      if (record?.upload) watchUpload(record.upload, file.name)
      // 이미 폴더에 정리돼 있던 도면은 그 자리 그대로 (새로 올린 도면만 고른 폴더로)
      if (folderId)
        updateLibrary((lib) => (lib.folders.some((f) => f.id === folderId) && !lib.assign[id] ? moveDoc(lib, id, folderId) : lib))
      // 휴지통에 있던 같은 PDF 를 다시 올리면 휴지통에서 꺼냄
      if (libraryRef.current.trash?.[id]) updateLibrary((lib) => untrashDoc(lib, id))
      // 검색용 글자 색인은 뒤에서 (파일은 저장소에서 다시 읽음)
      ensureIndexed(s, id, record?.name ?? file.name, () => null)
      refreshRecent()
      return { id, name: record?.name ?? file.name, pages }
    },
    [watchUpload, updateLibrary, refreshRecent],
  )

  // 개정판으로 바꾸기 (도면 안 '개정' 창에서): PDF 만 바꾸고 측정값·마크업은 새 판에 맞춘 nextState 로 저장.
  // keepKey: 지금 PDF 를 보관할 이름, buildState(kept): 보관 여부를 받아 저장할 state,
  // dropRevKey: 예전 판으로 되돌릴 때 목록에서 빠지는 그 판 (보관한 PDF 도 지움)
  const replaceDoc = useCallback(
    async (id, { file, pdfDoc, keepKey, buildState, dropRevKey, notice, index, background, afterSave, onSyncFail }) => {
      const s = storeRef.current
      // 페이지 편집: 화면은 바로 새 PDF 로, 서버 저장(PDF 업로드·상태·색인)은 뒤에서 (lib/pageSync.js)
      if (background) {
        const state = buildState(!!keepKey)
        replaceIndex(s, id, file.name, index, () => (pdfDoc.loadingTask?.destroyed ? null : pdfDoc))
        enqueuePageSync(id, {
          keep: !!keepKey,
          run: async () => {
            const { kept } = await s.replaceFile(id, file, { keepKey })
            const st = kept === !!keepKey ? state : buildState(kept)
            const stamp = await s.saveState(id, st)
            updateLibrary((lib) => linkRevision(lib, id, fileIdOf(file)))
            afterSave?.(kept)
            refreshRecent()
            return { stamp, state: st }
          },
          onGiveUp: (e) => {
            onSyncFail?.(e)
            setError('페이지를 바꾼 PDF 를 서버에 저장하지 못했어요 (50MB 넘음). 새로고침하면 예전 PDF 로 돌아가요.')
          },
        })
        const old = docsRef.current.find((d) => d.id === id)?.pdfDoc
        setOpenPdf(id, pdfDoc)
        setDocs((prev) =>
          prev.map((d) => (d.id === id ? { ...d, name: file.name, pdfDoc, savedState: state, savedSize: file.size, rev: (d.rev ?? 0) + 1, notice } : d)),
        )
        if (old && old !== pdfDoc) setTimeout(() => old.loadingTask?.destroy(), 1000)
        return
      }
      const { kept } = await s.replaceFile(id, file, { keepKey })
      const state = buildState(kept)
      const stamp = await s.saveState(id, state)
      if (dropRevKey) s.removeRevisionFile(id, dropRevKey).catch((e) => console.warn('예전 판 PDF 지우기 실패', e))
      updateLibrary((lib) => linkRevision(lib, id, fileIdOf(file)))
      // 페이지 편집은 쪽 순서만 바뀌므로 만들어 둔 색인을 새 순서로 (index: undefined 면 개정판처럼 다시 만듦)
      if (index !== undefined) await replaceIndex(s, id, file.name, index, () => (pdfDoc.loadingTask?.destroyed ? null : pdfDoc))
      else await reindex(s, id, file.name, () => (pdfDoc.loadingTask?.destroyed ? null : pdfDoc))
      const old = docsRef.current.find((d) => d.id === id)?.pdfDoc
      setOpenPdf(id, pdfDoc)
      setDocs((prev) =>
        prev.map((d) => (d.id === id ? { ...d, name: file.name, pdfDoc, savedState: state, savedStamp: stamp, savedSize: file.size, rev: (d.rev ?? 0) + 1, notice } : d)),
      )
      // 화면이 새 PDF 로 바뀐 뒤 예전 PDF 메모리 해제
      if (old && old !== pdfDoc) setTimeout(() => old.loadingTask?.destroy(), 1000)
      refreshRecent()
    },
    [updateLibrary, refreshRecent],
  )

  // 다른 기기(창)에서 이 도면의 PDF 를 바꿨을 때 (페이지 편집·개정판): PDF 와 저장된 상태를 새로 받아 탭을 다시 그림
  const reloadDoc = useCallback(
    async (id) => {
      const s = storeRef.current
      try {
        const blob = await s.getFile(id)
        const cur = docsRef.current.find((d) => d.id === id)
        if (!blob || !cur) return
        const pdfDoc = await loadPdf(await blob.arrayBuffer())
        const row = await s.getState(id)
        forgetIndex(s, id) // 글자 색인도 그쪽에서 새 순서로 저장했으므로 다시 받음
        const old = cur.pdfDoc
        setOpenPdf(id, pdfDoc)
        setDocs((prev) =>
          prev.map((d) =>
            d.id === id
              ? {
                  ...d,
                  pdfDoc,
                  savedState: row?.state ?? null,
                  savedStamp: row?.updatedAt,
                  savedSize: row?.size ?? blob.size,
                  rev: (d.rev ?? 0) + 1,
                  notice: '다른 기기(창)에서 이 도면의 페이지나 판이 바뀌어서 새로 불러왔어요.',
                }
              : d,
          ),
        )
        if (old && old !== pdfDoc) setTimeout(() => old.loadingTask?.destroy(), 1000)
        refreshRecent()
      } catch (e) {
        console.warn('도면 다시 불러오기 실패', e)
        setError(networkHint(e) ?? '다른 기기에서 바뀐 도면을 다시 불러오지 못했어요. 탭을 닫고 다시 열어 주세요.')
      }
    },
    [refreshRecent],
  )

  const openRecent = useCallback(
    async (item, opts = {}) => {
      setError('')
      if (!opts.bg) setLoading(true)
      try {
        // 페이지 편집을 아직 서버에 올리는 중이면 끝난 뒤에 받음 (예전 PDF 를 열지 않게)
        if (isPageSyncPending(item.id)) await settlePageSync(item.id)
        const blob = await storeRef.current.getFile(item.id)
        if (!blob) throw new Error('missing')
        return (await openDoc(item.id, new File([blob], item.name, { type: 'application/pdf' }), { fromRecent: true, ...opts })) !== false
      } catch (e) {
        console.error(e)
        setError(
          e?.code === 'no_file'
            ? `"${item.name}" 의 PDF 파일은 서버에 없어요. 같은 PDF 를 다시 열면 저장된 측정값이 그대로 이어져요.`
            : (networkHint(e) ?? `다시 열 수 없어요: ${item.name}. 페이지를 새로고침한 뒤 다시 열어 보고, 그래도 안 되면 알려 주세요. (${errText(e)})`),
        )
      } finally {
        setLoading(false)
        refreshRecent()
      }
    },
    [openDoc, refreshRecent],
  )

  // 메모 범위에 연결한 도면 열기 (이미 열려 있으면 그 탭으로), 고른 페이지(와 자리)로 이동
  const openLinked = useCallback(
    async (link) => {
      if (!link?.id) return
      // 이미 열린 탭이면 PDF 를 다시 받지 않고 그 탭으로
      if (docsRef.current.some((d) => d.id === link.id)) setActiveId(link.id)
      else await openRecent({ id: link.id, name: link.name })
      // rect: 계기 목록에서 다른 도면의 카드로 갈 때 그 자리 (검색 이동처럼 확대하고 깜빡임)
      // item: 박스 연결. 그 도면이 박스의 지금 자리를 찾아 감 (Workspace)
      if (link.rect || link.item || link.openId || docsRef.current.some((d) => d.id === link.id) || link.page > 1)
        setSearchJump({ id: link.id, page: Math.max(1, link.page || 1), rect: link.rect, item: link.item ?? null, openId: link.openId ?? null, nonce: Date.now() })
    },
    [openRecent],
  )

  // ---------- 박스 고르기: 도면 연결이 다른(또는 같은) 도면의 박스 하나를 가리키게 ----------
  // { from: 연결 박스가 있는 도면, fromName, memoId, index, fresh, target: { id, name, role }, result }
  // target 도면 탭에서 박스를 누르면 result 를 채우고 from 탭으로 돌아감 → from 탭이 연결을 저장하고 지움
  const [boxPick, setBoxPick] = useState(null)
  const boxPickRef = useRef(null)
  useEffect(() => {
    boxPickRef.current = boxPick
  }, [boxPick])
  const startBoxPick = useCallback(
    async (req) => {
      const fromName = displayName(library, req.from, req.fromName)
      let opened = true
      if (docsRef.current.some((d) => d.id === req.target.id)) setActiveId(req.target.id)
      else opened = await openRecent({ id: req.target.id, name: req.target.name })
      // 못 열었으면 (파일 없음 등) 돌아와서 취소로 처리
      if (!opened) {
        setBoxPick({ ...req, fromName, result: { cancelled: true } })
        return
      }
      setBoxPick({ ...req, fromName, result: null })
      // '열 페이지' 에 적은 쪽으로 바로 가서 고르기 (Workspace 가 쪽 수 넘으면 맞춤)
      const page = Math.max(1, Number(req.target.page) || 1)
      setSearchJump({ id: req.target.id, page, nonce: Date.now() })
    },
    [library, openRecent],
  )
  const finishBoxPick = useCallback((result) => {
    const bp = boxPickRef.current
    if (!bp || bp.result) return
    if (docsRef.current.some((d) => d.id === bp.from)) {
      setActiveId(bp.from)
      setBoxPick({ ...bp, result })
    } else setBoxPick(null) // 연결 박스가 있던 탭을 닫았으면 그만둠
  }, [])
  const boxPickApplied = useCallback(() => setBoxPick((bp) => (bp?.result ? null : bp)), [])
  // 고르는 도면 탭을 닫으면 그만둠
  useEffect(() => {
    if (boxPick && !boxPick.result && !docs.some((d) => d.id === boxPick.target.id)) finishBoxPick({ cancelled: true })
  }, [docs, boxPick, finishBoxPick])

  // 관련 도면 연결에서 같은 도면 번호의 PDF 를 고르고 "개정판으로 바꾸기": 그 도면 탭을 열고 개정 창에 이 파일을 넣어 둠
  const reviseLinked = useCallback(
    async (doc, file) => {
      await openRecent({ id: doc.id, name: doc.name })
      setPendingRev({ id: doc.id, file, nonce: Date.now() }) // 못 열었으면 Workspace 가 없어 쓰이지 않고, 1분 뒤엔 무시됨
    },
    [openRecent],
  )

  const openSample = useCallback(async () => {
    const res = await fetch(`${import.meta.env.BASE_URL}sample.pdf`)
    const blob = await res.blob()
    openFile(new File([blob], '샘플 평면도.pdf', { type: 'application/pdf' }))
  }, [openFile])

  const closeTab = useCallback(
    (id) => {
      const list = docsRef.current
      const idx = list.findIndex((d) => d.id === id)
      if (idx < 0) return
      setOpenPdf(id, null)
      list[idx].pdfDoc.loadingTask?.destroy() // 워커 메모리 해제
      const rest = list.filter((d) => d.id !== id)
      setDocs(rest)
      const shown = rest.filter((d) => !d.bg)
      if (activeId === id) setActiveId(shown[Math.min(idx, shown.length - 1)]?.id ?? null)
      refreshRecent()
    },
    [activeId, refreshRecent],
  )

  // ---------- 도면 없이 Equipment 카드만 띄우기 (Equipment 목록에서 누름) ----------
  // 열린 도면이면 그 Workspace 가 카드를 띄움(보고 있는 탭이면 그 자리로 안 가고 카드만). 안 열렸으면 탭 줄에 안 보이게 뒤에서 열고 띄움
  const [cardReq, setCardReq] = useState(null) // { docId, itemId, dock: 홈 Equipment 목록 오른쪽 칸에, nonce }
  const [cardOpening, setCardOpening] = useState(false)
  const openCardOnly = useCallback(
    async (item, itemId, { dock = false } = {}) => {
      if (!item?.id || !itemId) return
      if (!docsRef.current.some((d) => d.id === item.id)) {
        setCardOpening(true)
        try {
          if (!(await openRecent(item, { activate: false, bg: true }))) return
        } finally {
          setCardOpening(false)
        }
      }
      setCardReq({ docId: item.id, itemId, dock, nonce: Date.now() })
    },
    [openRecent],
  )
  // 뒤에서 연 도면을 보게 되면(도면 칸·연결 등) 보통 탭으로
  useEffect(() => {
    if (activeId && docs.some((d) => d.id === activeId && d.bg)) setDocs((prev) => prev.map((d) => (d.id === activeId ? { ...d, bg: false } : d)))
  }, [activeId, docs])
  const tabDocs = useMemo(() => docs.filter((d) => !d.bg), [docs])

  // 새로고침 전에 열려 있던 탭 복원
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const session = loadSession(userId)
      const restoredIds = []
      for (const id of session.open) {
        try {
          const blob = await store.getFile(id)
          if (!blob || cancelled) continue
          const name = id.slice(0, id.lastIndexOf('|'))
          const ok = await openDoc(id, new File([blob], name, { type: 'application/pdf' }), {
            fromRecent: true,
            activate: false,
          })
          if (ok) restoredIds.push(id)
        } catch (e) {
          console.warn('탭 복원 실패', id, e)
        }
      }
      if (cancelled) return
      if (restoredIds.includes(session.active)) setActiveId(session.active)
      else if (restoredIds.length) setActiveId(restoredIds[restoredIds.length - 1])
      setRestored(true)
      refreshRecent()
    })()
    return () => {
      cancelled = true
    }
  }, [store, userId, openDoc, refreshRecent])

  useEffect(() => {
    if (restored) saveSession(userId, { open: docs.filter((d) => !d.bg).map((d) => d.id), active: activeId })
  }, [docs, activeId, restored, userId])

  // 홈 화면으로 돌아올 때 최근 목록 새로 고침
  useEffect(() => {
    if (activeId === null) refreshRecent()
  }, [activeId, refreshRecent])

  // 계정을 바꾸면 이 Session 이 사라지므로 열린 PDF 메모리 해제
  useEffect(
    () => () => {
      for (const d of docsRef.current) {
        setOpenPdf(d.id, null)
        d.pdfDoc.loadingTask?.destroy()
      }
    },
    [],
  )

  // 로그아웃: 탭을 닫아 마지막 변경을 서버에 보낸 뒤 로그아웃
  const logout = useCallback(async () => {
    const s = storeRef.current
    const { pending, online } = getNet()
    if (pending && !online && !window.confirm(`아직 서버에 못 보낸 변경이 ${pending}개 있어요. 이 컴퓨터에 남아 있다가 같은 계정으로 다시 로그인하고 인터넷이 연결되면 보내요. 로그아웃할까요?`)) return
    setActiveId(null)
    setDocs([])
    await new Promise((r) => setTimeout(r, 50))
    await s.whenIdle?.()
    try {
      await signOut()
    } catch (e) {
      console.warn(e)
    }
    onLogout() // 서버에 닿지 않아도 이 브라우저에서는 로그아웃
  }, [onLogout])

  // 찾기·명령 창: 어디서든 ⌘K / Ctrl+K, 홈에서는 Ctrl+F 도 (도면 안 Ctrl+F 는 오른쪽 검색 칸)
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
      const k = e.code === 'KeyK' || e.key.toLowerCase() === 'k'
      const f = activeId === null && e.key.toLowerCase() === 'f'
      if (k || f) {
        e.preventDefault()
        setSearchOpen((v) => (k ? !v : true))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeId])

  // 찾기·명령 창의 명령 (도면 안 명령은 열린 도면 화면에 jcp:command 로 전함)
  const commands = useMemo(() => {
    const docCmd = (cmd) => () => {
      setSearchOpen(false)
      window.dispatchEvent(new CustomEvent('jcp:command', { detail: { id: activeId, cmd } }))
    }
    const home = (view) => () => {
      setSearchOpen(false)
      showHome(view)
    }
    const list = []
    if (activeId !== null)
      list.push(
        { id: 'mode-view', label: '보기 모드', hint: '선택·이동·글자 복사', icon: 'M5 3l14 8-6 2-3 6z', run: docCmd('mode:view') },
        { id: 'mode-equip', label: 'Equipment 모드', hint: 'Equipment·링크·메모 박스', keys: 'E', icon: 'M5 10a7 7 0 1014 0 7 7 0 10-14 0zM12 10l3.5-3', run: docCmd('mode:equip') },
        { id: 'mode-measure', label: '측정 모드', hint: '길이·면적·각도', keys: 'L', words: '길이 면적 각도 축척', icon: 'M3 12h18M3 8v8M21 8v8', run: docCmd('mode:measure') },
        { id: 'mode-markup', label: '마크업 모드', hint: '형광펜·텍스트·펜·도형', words: '형광펜 텍스트 펜 도형 화살표 사진', icon: 'M3 17c3-1 4-6 7-6s2 6 5 6 4-4 6-5', run: docCmd('mode:markup') },
        { id: 'tagfind', label: 'Tag 찾기', hint: '도면 글자에서 Tag 를 찾아 Equipment 만들기', icon: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4', run: docCmd('tagfind') },
        { id: 'equiplist', label: '이 도면 Equipment 목록', icon: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01', run: docCmd('equiplist') },
        { id: 'pages', label: '페이지 탐색', hint: '쪽 추가·삭제·순서', icon: 'M3 3h7v9H3zM14 3h7v9h-7zM3 15h7v6H3zM14 15h7v6h-7z', run: docCmd('pages') },
        { id: 'fit', label: '화면에 맞춤', keys: `${MOD_KEY}0`, icon: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', run: docCmd('fit') },
        { id: 'export', label: 'PDF 내보내기', hint: '마크업·측정을 그려 넣은 PDF', keys: `${MOD_KEY}S`, icon: 'M12 4v11M7 10l5 5 5-5M5 20h14', run: docCmd('export') },
      )
    list.push(
      { id: 'home', label: '홈 현황판', icon: 'M3 11l9-7 9 7v9H3z', run: home('home') },
      { id: 'equip', label: 'Equipment 화면', hint: '모든 도면 Equipment 표', words: '진척 상태 issue', icon: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01', run: home('equip') },
      { id: 'docs', label: '도면 폴더', words: '폴더 휴지통', icon: 'M3 6h6l2 2h10v11H3z', run: home('docs') },
      { id: 'photos', label: '사진첩', words: '사진 현장 명판 photo', icon: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a3 3 0 100 6 3 3 0 000-6z', run: home('photos') },
      { id: 'calendar', label: '달력', words: '일정 휴무', icon: 'M3 5h18v16H3zM3 10h18M8 3v4M16 3v4', run: home('calendar') },
      {
        id: 'open',
        label: 'PDF 열기',
        hint: '컴퓨터에서 PDF 고르기',
        icon: 'M12 5v14M5 12h14',
        run: () => {
          setSearchOpen(false)
          pickPdf()
        },
      },
      {
        id: 'theme',
        label: isDark(loadTheme()) ? '밝게 보기' : '어둡게 보기',
        words: '다크 모드 테마',
        icon: 'M12 3a9 9 0 109 9 7 7 0 01-9-9z',
        run: () => {
          setSearchOpen(false)
          const next = isDark(loadTheme()) ? 'light' : 'dark'
          saveTheme(next)
          window.dispatchEvent(new CustomEvent('jcp:theme', { detail: next }))
        },
      },
    )
    return list
    // searchOpen: 열 때마다 테마 이름을 새로
  }, [activeId, showHome, searchOpen, pickPdf]) // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl+Tab 대신 Alt+←/→ 로 탭 이동
  useEffect(() => {
    const onKey = (e) => {
      if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
      const list = docsRef.current.filter((d) => !d.bg)
      if (!list.length) return
      e.preventDefault()
      const idx = list.findIndex((d) => d.id === activeId)
      const next = e.key === 'ArrowRight' ? idx + 1 : idx - 1
      setActiveId(list[(next + list.length) % list.length].id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeId])

  // 서버에 올리는 중에 창을 닫으려 하면 물어봄
  useEffect(() => {
    if (!uploading.length) return
    const onBeforeUnload = (e) => e.preventDefault()
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [uploading.length])

  // 창 어디에나 PDF 끌어다 놓기 (여러 개도 가능)
  const [dragOver, setDragOver] = useState(false)
  // 안내 끄기: 창 밖으로 빼거나 Esc 로 취소하면 dragleave 가 안쪽 요소에서만 오거나
  // 아예 안 올 때가 있어서, 창 전체에서 drop/dragend/blur 와 창 밖으로 나감을 보고,
  // 끌고 있는 동안 계속 오는 dragover 가 잠시 끊겨도 끔.
  useEffect(() => {
    if (!dragOver) return
    let timer
    const hide = () => {
      clearTimeout(timer)
      setDragOver(false)
    }
    const alive = () => {
      clearTimeout(timer)
      timer = setTimeout(hide, 400)
    }
    const onLeave = (e) => {
      if (!e.relatedTarget) hide() // 창 밖으로 나감
    }
    alive()
    window.addEventListener('dragover', alive, true)
    window.addEventListener('dragleave', onLeave, true)
    window.addEventListener('drop', hide, true) // 메모장처럼 안쪽에서 drop 을 멈춰도 끔
    window.addEventListener('dragend', hide, true)
    window.addEventListener('blur', hide)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('dragover', alive, true)
      window.removeEventListener('dragleave', onLeave, true)
      window.removeEventListener('drop', hide, true)
      window.removeEventListener('dragend', hide, true)
      window.removeEventListener('blur', hide)
    }
  }, [dragOver])
  const onDrop = async (e) => {
    e.preventDefault()
    setDragOver(false)
    const files = [...e.dataTransfer.files].filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
    )
    await openFiles(files)
  }

  // 홈 화면에서 폴더를 열어 둔 채 PDF 를 열면 그 폴더에 넣음.
  // 이미 다른 폴더에 있던 도면은 그대로 둠.
  const openFiles = async (files) => {
    const folderId = activeId === null && library.folders.some((f) => f.id === openFolderId) ? openFolderId : null
    for (const f of files) {
      const id = await openFile(f)
      if (id && folderId) updateLibrary((lib) => (lib.assign[id] ? lib : moveDoc(lib, id, folderId)))
    }
  }

  return (
    <div
      className="flex h-full flex-col bg-ink-100 text-ink-800"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return // 홈 화면에서 도면을 폴더로 끌 때
        e.preventDefault()
        setDragOver(true)
      }}
      onDrop={onDrop}
    >
      <TabBar docs={tabDocs} library={library} activeId={activeId} onSelect={setActiveId} onClose={closeTab} onHome={() => setActiveId(null)} onAdd={() => {
        setPickerOpen(true)
        refreshRecent()
      }} onSetAlias={(id, alias) => updateLibrary((lib) => setAlias(lib, id, alias))} onReorder={(ids) =>
        setDocs((prev) => {
          const at = new Map(prev.map((d) => [d.id, d]))
          const next = [...ids.map((id) => at.get(id)).filter(Boolean), ...prev.filter((d) => d.bg)]
          // 끄는 사이 열리거나 닫힌 탭이 있으면 그대로 둠
          return next.length === prev.length ? next : prev
        })
      } />

      {/* PDF 열기 (홈 툴바 단추, 찾기·명령 창) */}
      <input
        ref={homeFileRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          openFiles([...(e.target.files ?? [])])
          e.target.value = ''
        }}
      />
      {activeId === null && (
        <Toolbar
          left={<HomeNav view={homeView} onView={(v) => showHome(v)} />}
          right={
            <>
              <button
                onClick={() => setSearchOpen(true)}
                title="도면 이름·별명, Tag. No, 도면 속 글자 찾기와 명령 (⌘K / Ctrl+K)"
                className="flex items-center gap-1.5 rounded-lg border border-ink-200 bg-surface px-2.5 py-1.5 text-sm text-ink-600 shadow-xs transition-colors hover:border-ink-300 hover:bg-ink-50 hover:text-ink-900"
              >
                <SearchIcon />
                <span className="hidden sm:inline">찾기</span>
                <kbd className="hidden rounded-md bg-ink-100 px-1 font-sans text-[11px] text-ink-500 lg:inline">{MOD_KEY}K</kbd>
              </button>
              <button
                onClick={() => homeFileRef.current?.click()}
                className="flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium whitespace-nowrap text-white shadow-xs transition-colors hover:bg-brand-press"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span className="hidden sm:inline">PDF 열기</span>
              </button>
              {user && <OfflineBadge always />}
              <ThemeMenu />
              {cloudConfigured && <AccountMenu user={user} onLogout={logout} onChangePassword={onChangePassword} />}
            </>
          }
        />
      )}

      {(error || warning) && (
        <div
          className={`flex items-center justify-between border-b px-4 py-2 text-sm ${
            error ? 'border-danger-200 bg-danger-50 text-danger-700' : 'border-warn-200 bg-warn-50 text-warn-800'
          }`}
        >
          <span>{error || warning}</span>
          <button
            className="ml-4 opacity-60 hover:opacity-100"
            onClick={() => {
              setError('')
              setWarning('')
            }}
          >
            닫기
          </button>
        </div>
      )}

      {cardOpening && (
        <div role="status" className="pointer-events-none fixed top-16 right-6 z-50 flex items-center gap-2 rounded-full border border-ink-200 bg-surface px-3 py-1.5 text-sm text-ink-700 shadow-lg">
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-brand-300 border-t-brand-700" />
          카드 여는 중…
        </div>
      )}
      {uploading.length > 0 && (
        <div className="flex items-center gap-2 border-b border-brand-200 bg-brand-50 px-4 py-2 text-sm text-brand-800">
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-brand-300 border-t-brand-700" />
          서버에 PDF 올리는 중: {uploading.join(', ')} (끝날 때까지 창을 닫지 마세요)
        </div>
      )}

      {/* 탭 순서를 바꿔도 화면 칸은 옮기지 않음 (DOM 이 옮겨지면 보던 스크롤 자리가 사라짐) */}
      {[...docs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map((doc) => (
        <Suspense key={`${doc.id}:${doc.rev ?? 0}`} fallback={doc.id === activeId ? <WorkspaceLoading /> : null}>
        <Workspace
          doc={doc}
          onReplaceFile={(args) => replaceDoc(doc.id, args)}
          onReloadDoc={() => reloadDoc(doc.id)}
          active={doc.id === activeId}
          cardReq={cardReq?.docId === doc.id ? cardReq : null}
          onOpenCardOnly={openCardOnly}
          onCardsGone={() => doc.bg && closeTab(doc.id)}
          onActivate={() => setActiveId(doc.id)}
          searchJump={searchJump?.id === doc.id ? searchJump : null}
          onOpenLink={openLinked}
          boxPick={boxPick && !boxPick.result && boxPick.target.id === doc.id ? boxPick : null}
          boxPickResult={boxPick?.result && boxPick.from === doc.id ? boxPick : null}
          onStartBoxPick={startBoxPick}
          onFinishBoxPick={finishBoxPick}
          onBoxPickApplied={boxPickApplied}
          library={library}
          onImportFile={importFile}
          onReviseDoc={reviseLinked}
          pendingRevision={pendingRev?.id === doc.id ? pendingRev : null}
          onPendingRevisionDone={() => setPendingRev(null)}
          instKinds={instKinds}
          onAddKind={addKind}
          onSetDocRoles={setDocRoles}
          onSetDocType={setDocType}
          sidebarOpen={sidebarOpen}
          notepadOpen={notepadOpen}
          setNotepadOpen={setNotepadOpen}
          setSidebarOpen={setSidebarOpen}
        />
        </Suspense>
      ))}

      {activeId === null && (
        <EmptyState
          onOpenFile={openFiles}
          onOpenSample={openSample}
          loading={loading}
          recent={liveRecent}
          trashed={trashedDocs}
          onRestoreDoc={(id) => updateLibrary((lib) => untrashDoc(lib, id))}
          onPurgeDoc={purgeDoc}
          openIds={docs.map((d) => d.id)}
          onOpenRecent={openRecent}
          onOpenCard={openCardOnly}
          onOpenActivity={async (item, ev) => {
            // 최근 수정 기록: 그 도면을 열고 그 쪽·항목 자리로 (지운 항목·여러 개 묶음은 그 쪽으로만)
            await openRecent(item)
            const rect = ev.r && ev.a !== 'del' ? { x: ev.r[0], y: ev.r[1], w: ev.r[2], h: ev.r[3] } : null
            setSearchJump({ id: item.id, page: ev.p ?? 1, rect, peekId: rect ? ev.id : null, openId: ev.open ? ev.id : null, nonce: Date.now() })
          }}
          library={library}
          onUpdateLibrary={updateLibrary}
          openFolderId={openFolderId}
          setOpenFolderId={setOpenFolderId}
          onRemoveRecent={(item) => {
            // 휴지통으로 (폴더·별명은 그대로 두어 되살리면 제자리로). 탭으로 열려 있으면 탭도 닫음 (닫을 때 저장됨)
            closeTab(item.id)
            const name = displayName(libraryRef.current, item.id, item.name)
            updateLibrary((lib) => trashDoc(lib, item.id, name))
            setUndoToast({ text: `"${name}" 도면을 휴지통으로 옮겼어요.`, onUndo: () => updateLibrary((lib) => untrashDoc(lib, item.id)), key: Date.now() })
          }}
          cloud={cloud}
          showLogin={cloudConfigured && !user}
          store={store}
          onMigrated={refreshRecent}
          view={homeView}
          onView={showHome}
          equipFilter={equipFilter}
          onSearch={() => setSearchOpen(true)}
          onRefresh={refreshRecent}
        />
      )}

      {searchOpen && (
        <Suspense fallback={null}>
          <SearchPanel
            commands={commands}
            store={store}
            recent={liveRecent}
            library={library}
            onClose={() => setSearchOpen(false)}
            onOpenDoc={(item) => {
              setSearchOpen(false)
              openRecent(item)
            }}
            onOpenHit={async (item, hit) => {
              setSearchOpen(false)
              await openRecent(item)
              setSearchJump({ id: item.id, page: hit.page, rect: hit.rect, peekId: hit.hidden ? hit.itemId : null, nonce: Date.now() })
            }}
          />
        </Suspense>
      )}

      {pickerOpen && (
        <Suspense fallback={null}>
          <OpenDocPicker
            recent={liveRecent}
            library={library}
            openIds={docs.map((d) => d.id)}
            activeId={activeId}
            onClose={() => setPickerOpen(false)}
            onOpen={openRecent}
            onOpenFiles={async (files, folderId) => {
              // 고른 폴더에 넣음 (이미 다른 폴더에 있던 도면은 그대로)
              for (const f of files) {
                const id = await openFile(f)
                if (id && folderId) updateLibrary((lib) => (lib.assign[id] || !lib.folders.some((x) => x.id === folderId) ? lib : moveDoc(lib, id, folderId)))
              }
            }}
          />
        </Suspense>
      )}

      {dragOver && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-brand-600/20">
          <div className="rounded-xl border-2 border-dashed border-brand-600 bg-surface px-8 py-6 text-lg font-semibold text-brand-700">
            여기에 PDF를 놓으세요
          </div>
        </div>
      )}
      {!activeId && <UndoToast key={undoToast?.key} toast={undoToast} onDone={hideUndo} />}
    </div>
  )
}

// 작업 화면 코드를 아직 못 받았을 때 (보통은 미리 받아 둬서 안 보임)
function WorkspaceLoading() {
  return (
    <div className="flex flex-1 items-center justify-center gap-2 text-sm text-ink-500">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-ink-200 border-t-brand-600" />
      도면 화면 준비 중…
    </div>
  )
}
