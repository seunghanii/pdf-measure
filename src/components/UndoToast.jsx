import { useEffect, useState } from 'react'

// 지우기·일괄 변경 뒤 화면 아래 가운데에 잠깐 뜨는 '되돌리기' 알림.
// toast: { text, onUndo, key } (key 가 바뀌면 다시 셈). 6초 뒤(마우스를 올려 두면 멈춤) 또는 닫기·되돌리기 누르면 onDone
const SHOW_MS = 6000

export default function UndoToast({ toast, onDone }) {
  const [hover, setHover] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!toast || hover || busy) return
    const t = setTimeout(onDone, SHOW_MS)
    return () => clearTimeout(t)
  }, [toast, hover, busy, onDone])
  if (!toast) return null
  return (
    <div
      role="status"
      aria-live="polite"
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      className="fixed bottom-5 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-xl bg-ink-800 py-2 pr-2 pl-4 text-sm text-surface shadow-lg"
    >
      <span className="min-w-0 truncate">{toast.text}</span>
      {toast.onUndo && (
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await toast.onUndo()
            } finally {
              setBusy(false)
              onDone()
            }
          }}
          className="shrink-0 rounded-lg px-2.5 py-1 font-semibold ring-1 ring-surface/30 transition-colors hover:bg-surface/15 disabled:opacity-60 pointer-coarse:py-2"
        >
          {busy ? '되돌리는 중…' : '되돌리기'}
        </button>
      )}
      <button onClick={onDone} aria-label="알림 닫기" className="shrink-0 rounded-lg p-1 opacity-70 transition-opacity hover:opacity-100">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  )
}
