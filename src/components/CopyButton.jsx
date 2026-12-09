// 글 복사 단추 (아이콘만). 누르면 잠깐 ✓ 로 바뀜
import { useEffect, useRef, useState } from 'react'
import { useWin } from '../lib/win'

// win: 단추가 있는 창 (새 창으로 띄운 카드면 그 창의 클립보드·문서를 써야 함)
async function copyText(text, win = window) {
  const document = win.document
  try {
    await win.navigator.clipboard.writeText(text)
    return true
  } catch {
    // 클립보드 권한이 없을 때 (예전 사파리 등)
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    let ok = false
    try {
      ok = document.execCommand('copy')
    } catch {
      ok = false
    }
    ta.remove()
    return ok
  }
}

export default function CopyButton({ text, label = '복사', className = '' }) {
  const win = useWin()
  const [done, setDone] = useState(false)
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  const empty = !String(text ?? '').trim()
  return (
    <button
      type="button"
      disabled={empty}
      onMouseDown={(e) => e.preventDefault()}
      onClick={async (e) => {
        e.stopPropagation()
        if (await copyText(String(text).trim(), win)) {
          setDone(true)
          clearTimeout(timer.current)
          timer.current = setTimeout(() => setDone(false), 1200)
        }
      }}
      aria-label={done ? '복사했어요' : label}
      title={done ? '복사했어요' : `${label}: ${String(text ?? '').trim()}`}
      className={`flex w-7 shrink-0 items-center justify-center rounded-md py-1 transition-colors disabled:opacity-30 ${done ? 'text-ok-600' : 'text-ink-500 ring-1 ring-ink-200 hover:bg-ink-50 hover:text-ink-800'} ${className}`}
    >
      {done ? (
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M5 15V6a2 2 0 012-2h9" />
        </svg>
      )}
    </button>
  )
}
