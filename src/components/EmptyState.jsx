import { Suspense, lazy, useRef, useState } from 'react'
import { AuthPanel, MigrationCard } from './Account'
import Library, { FolderDialog } from './Library'
import HomeCalendar from './Calendar'
import HomeDashboard from './HomeDashboard'
import { addFolder, editFolder } from '../lib/library'
import { TRASH_DAYS, daysLeft, leftLabel } from '../lib/trash'

// Equipment 표는 그 화면을 열 때 불러옴
const HomeEquipment = lazy(() => import('./HomeEquipment'))
// 사진첩도 열 때 불러옴
const HomeAlbum = lazy(() => import('./HomeAlbum'))

const STEPS = [
  { n: 1, title: '도면 열기', text: '위 칸이나 오른쪽 위 PDF 열기를 누르거나, PDF 파일을 화면 어디든 끌어다 놓으세요.' },
  { n: 2, title: 'Equipment 박스 그리기', text: '도면 위 Equipment 모드(E)에서 계기 자리에 박스를 그리면 Tag. No 를 읽어 채워요.' },
  { n: 3, title: '상태·관련 도면 관리', text: '박스를 눌러 상태와 완료 날짜를 적고, Hook-up·데이터시트를 연결해요.' },
]

export default function EmptyState({
  onOpenFile,
  onOpenSample,
  loading,
  recent,
  openIds,
  onOpenRecent,
  onOpenActivity, // 최근 수정 기록을 눌렀을 때 (도면, 기록)
  onOpenCard, // (도면, 항목 id) 도면은 안 띄우고 Equipment 카드만
  onRemoveRecent,
  trashed = [], // 휴지통 도면 [{ id, name, at }]
  onRestoreDoc,
  onPurgeDoc,
  library,
  onUpdateLibrary,
  openFolderId, // 펼쳐 본 폴더. 이때 연 PDF 는 이 폴더에 들어감
  setOpenFolderId,
  cloud, // 로그인해서 서버에 저장 중
  showLogin,
  store,
  onMigrated,
  view = 'home', // 홈 안 화면: 'home' 현황판 | 'equip' Equipment | 'docs' 도면 폴더 | 'photos' 사진첩 | 'calendar' 달력
  onView,
  equipFilter, // Equipment 화면을 열 때 거를 상태 ('issue' 포함)
  onSearch, // 찾기 창 열기
  onRefresh, // 도면 목록 다시 받기 (Equipment 상태를 한 번에 바꾼 뒤)
}) {
  const inputRef = useRef(null)
  const [folderDialog, setFolderDialog] = useState(null) // {} = 새 폴더, 폴더 객체 = 고치기
  const fetching = recent === null // 서버에서 목록을 불러오는 중
  const list = recent ?? []
  const openFolder = library.folders.find((f) => f.id === openFolderId) ?? null
  const hasRecent = list.length > 0 || fetching || library.folders.length > 0
  // card: true 면 그 자리로 가면서 Equipment 카드도 엶
  const openRow = (doc, row, card = false) => onOpenActivity(doc, { a: 'edit', id: row.id, p: row.page, r: row.rect, open: card })

  const dropZone = (big) =>
    big ? (
      <div
        className="group cursor-pointer rounded-2xl border border-dashed border-ink-300 bg-surface/90 px-6 py-12 text-center shadow-sm transition-colors hover:border-brand-400 hover:bg-brand-50/60"
        onClick={() => inputRef.current?.click()}
      >
        <svg
          viewBox="0 0 48 48"
          aria-hidden="true"
          className="mx-auto h-16 w-16 rounded-2xl bg-brand-50 p-2 text-brand-600 ring-1 ring-brand-100 transition-colors group-hover:bg-brand-100"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
        >
          <path d="M12 4h17l9 9v31H12z" strokeLinejoin="round" />
          <path d="M29 4v9h9" strokeLinejoin="round" />
          <path d="M18 34h14M18 34v-4M32 34v-4" strokeLinecap="round" />
        </svg>
        <p className="mt-4 text-lg font-semibold tracking-tight text-balance text-ink-900">{loading ? 'PDF 여는 중…' : 'PDF 도면을 여기에 끌어다 놓거나 클릭해서 여세요'}</p>
        <p className="mx-auto mt-1 max-w-lg text-sm text-pretty text-ink-500">
          {cloud
            ? '여러 개를 한 번에 열 수 있어요. PDF와 측정값은 내 계정의 서버 저장소에 저장되고, 나만 볼 수 있어요.'
            : '여러 개를 한 번에 열 수 있어요. 파일은 서버로 보내지 않고 내 브라우저에만 저장돼요.'}
        </p>
      </div>
    ) : (
      // 도면이 있을 때는 한 줄로 작게 (폴더가 위로 올라오게)
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="group flex w-full items-center gap-3 rounded-xl border border-dashed border-ink-300 bg-surface/80 px-4 py-2.5 text-left transition-colors hover:border-brand-400 hover:bg-brand-50/60 pointer-coarse:py-3.5"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 ring-1 ring-brand-100 transition-colors group-hover:bg-brand-100" aria-hidden="true">
          <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 16V4M7 9l5-5 5 5M5 20h14" />
          </svg>
        </span>
        <span className="min-w-0 flex-1 text-sm">
          <span className="font-semibold text-ink-800">{loading ? 'PDF 여는 중…' : 'PDF 끌어다 놓기 또는 눌러서 열기'}</span>
          <span className="ml-2 hidden text-ink-500 sm:inline">{openFolder ? `"${openFolder.name}" 폴더에 들어가요` : '여러 개를 한 번에 열 수 있어요'}</span>
        </span>
      </button>
    )

  // 도면이 하나도 없을 때: 처음 쓰는 사람 안내
  const welcome = (
    <div className="mx-auto w-full max-w-4xl">
      {dropZone(true)}
      <div className="text-center">
        <button onClick={onOpenSample} className="mt-4 text-sm font-medium text-brand-600 hover:underline">
          도면이 없다면? 샘플 도면으로 써 보기 →
        </button>
      </div>
      <ol className="mt-10 grid gap-3 text-left sm:grid-cols-3">
        {STEPS.map((s) => (
          <li key={s.n} className="rounded-xl bg-surface p-4 shadow-xs ring-1 ring-ink-200">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-50 text-sm font-bold text-brand-700 tabular-nums ring-1 ring-brand-100">{s.n}</div>
            <div className="mt-3 font-semibold text-ink-900">{s.title}</div>
            <div className="mt-1 text-sm text-pretty text-ink-500">{s.text}</div>
          </li>
        ))}
      </ol>
    </div>
  )

  return (
    <div className={`bg-grid flex-1 p-4 sm:p-6 ${view === 'calendar' ? 'flex min-h-0 flex-col overflow-hidden' : view === 'equip' ? 'flex min-h-0 flex-col overflow-hidden' : 'overflow-auto'}`}>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          onOpenFile([...(e.target.files ?? [])])
          e.target.value = ''
        }}
      />
      {(showLogin || cloud) && (
        <div className="mx-auto w-full max-w-[100rem]">
          {showLogin && <AuthPanel />}
          {cloud && <MigrationCard store={store} onDone={onMigrated} />}
        </div>
      )}

      {view === 'home' &&
        (!hasRecent ? (
          welcome
        ) : (
          <HomeDashboard
            list={list}
            library={library}
            openIds={openIds}
            store={store}
            onOpen={onOpenRecent}
            onOpenActivity={onOpenActivity}
            onSearch={onSearch}
            onShowEquip={(filter) => onView?.('equip', typeof filter === 'string' ? filter : null)}
            onShowDocs={() => onView?.('docs')}
          />
        ))}

      {view === 'equip' && (
        <Suspense fallback={<p className="py-12 text-center text-sm text-ink-400">Equipment 표 준비 중…</p>}>
          <HomeEquipment key={equipFilter ?? ''} list={list} library={library} store={store} initialFilter={equipFilter} onOpenRow={openRow} onOpenCard={(doc, row) => onOpenCard?.(doc, row.id, { dock: true })} openIds={openIds} onRefresh={onRefresh} />
        </Suspense>
      )}

      {view === 'photos' && (
        <Suspense fallback={<p className="py-12 text-center text-sm text-ink-400">사진첩 준비 중…</p>}>
          <HomeAlbum library={library} onUpdateLibrary={onUpdateLibrary} store={store} />
        </Suspense>
      )}

      {view === 'calendar' && (
        <div className="mx-auto flex min-h-0 w-full max-w-[100rem] flex-1 flex-col">
          <HomeCalendar full store={store} list={list} library={library} onOpenEquip={openRow} />
        </div>
      )}

      {view === 'docs' && (
        <div className="mx-auto w-full max-w-7xl">
          {hasRecent ? (
            <>
              {dropZone(false)}
              <section className="mt-6">
                {fetching ? (
                  <div className="rounded-xl bg-surface px-4 py-6 text-center text-sm text-ink-400 shadow-xs ring-1 ring-ink-200">서버에서 도면 목록을 불러오는 중…</div>
                ) : (
                  <Library
                    list={list}
                    library={library}
                    openIds={openIds}
                    cloud={cloud}
                    onOpen={onOpenRecent}
                    onRemove={onRemoveRecent}
                    onUpdateLibrary={onUpdateLibrary}
                    onEditFolder={(folder) => setFolderDialog(folder)}
                    onNewFolder={(parent) => setFolderDialog({ parent })}
                    openFolderId={openFolderId}
                    setOpenFolderId={setOpenFolderId}
                    side={
                      <>
                        <button
                          onClick={onOpenSample}
                          className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left text-sm text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800 pointer-coarse:py-2.5"
                        >
                          <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M7 3h7l4 4v14H7z" />
                            <path d="M14 3v4h4M10 13h5M10 17h3" />
                          </svg>
                          샘플 도면 열기
                        </button>
                        {trashed.length > 0 && <DocTrash trashed={trashed} cloud={cloud} onRestore={onRestoreDoc} onPurge={onPurgeDoc} />}
                      </>
                    }
                  />
                )}
              </section>
            </>
          ) : (
            <>
              {dropZone(true)}
              <div className="text-center">
                <button onClick={onOpenSample} className="mt-4 text-sm font-medium text-brand-600 hover:underline">
                  도면이 없다면? 샘플 도면으로 써 보기 →
                </button>
              </div>
            </>
          )}
          {/* 도면 목록이 있으면 휴지통은 폴더 나무 아래(Library side)에 */}
          {trashed.length > 0 && (!hasRecent || fetching) && <DocTrash className="mt-8" trashed={trashed} cloud={cloud} onRestore={onRestoreDoc} onPurge={onPurgeDoc} />}
        </div>
      )}

      {folderDialog && (
        <FolderDialog
          folder={folderDialog}
          library={library}
          onClose={() => setFolderDialog(null)}
          onSave={(name, color, parent) => {
            onUpdateLibrary((lib) =>
              folderDialog.id ? editFolder(lib, folderDialog.id, { name, color, parent }) : addFolder(lib, name, color, parent),
            )
            setFolderDialog(null)
          }}
        />
      )}
    </div>
  )
}

// 홈 아래 휴지통: 지운 도면을 7일 동안 보관. 되살리면 원래 폴더·별명 그대로 돌아옴
function DocTrash({ trashed, cloud, onRestore, onPurge, className = '' }) {
  const [open, setOpen] = useState(false)
  return (
    <section className={className}>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={`${TRASH_DAYS}일 뒤 완전 삭제`}
        className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left text-sm text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800 pointer-coarse:py-2.5"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
        </svg>
        <span className="min-w-0 flex-1 truncate">휴지통</span>
        <span className="text-xs text-ink-400 tabular-nums">{trashed.length}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true" className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <>
          <p className="px-1.5 pt-1 pb-1.5 text-xs text-ink-400">{TRASH_DAYS}일이 지나면 완전히 지워져요</p>
          <ul className="divide-y divide-ink-100 overflow-hidden rounded-xl bg-surface shadow-xs ring-1 ring-ink-200">
            {trashed.map((d) => (
              <li key={d.id} className="px-3 py-2">
                <div className="truncate text-sm font-medium text-ink-600" title={d.name}>
                  {d.name || d.id.slice(0, d.id.lastIndexOf('|'))}
                </div>
                <div className="mt-1 flex items-center gap-1.5">
                  <span className="min-w-0 flex-1 truncate text-xs text-ink-400 tabular-nums" title={leftLabel(d.at)}>
                    {daysLeft(d.at) <= 1 ? '오늘까지' : `${daysLeft(d.at)}일 남음`}
                  </span>
                  <button
                    onClick={() => onRestore(d.id)}
                    className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-brand-700 ring-1 ring-brand-200 hover:bg-brand-50 pointer-coarse:py-2"
                  >
                    되살리기
                  </button>
                  <button
                    onClick={() =>
                      window.confirm(`완전히 삭제할까요?\n${d.name}\n\nPDF와 측정값이 ${cloud ? '서버에서 ' : ''}지워지고 되돌릴 수 없어요.`) && onPurge(d.id, d.name)
                    }
                    className="shrink-0 rounded-md px-2 py-1 text-xs text-danger-500 hover:bg-danger-50 pointer-coarse:py-2"
                  >
                    완전 삭제
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
