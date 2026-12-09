// 가운데(또는 위쪽)에 뜨는 창의 공통 틀: 어두운 바탕 + 창.
// - 바탕을 누르면 닫힘, 창 안을 누르면 그대로
// - Esc 는 창 안에 포커스가 없어도 맨 위 창 하나만 닫음 (창 안 입력 칸이 Esc 를 먼저 쓰고 stopPropagation 하면 그대로 둠)
// - 열릴 때 창 안에 포커스가 없으면 창에 포커스 (키보드 바로 쓰게)
// as="form" 이면 창이 <form> (onSubmit 등은 panelProps 로)
import { useEffect, useRef } from 'react'
import { useWin } from '../lib/win'

const stack = [] // 열린 창 (나중에 연 것이 뒤)

const ALIGN = {
  center: 'items-center',
  top: 'items-start pt-[10vh]',
}

export default function Dialog({
  onClose, // 바탕 누름·Esc
  onEscape, // Esc 만 다르게 (없으면 onClose)
  canClose = true, // false 면 바탕·Esc 로 닫지 않음 (일하는 중)
  as: Panel = 'div',
  align = 'center',
  z = 'z-50',
  backdrop = 'bg-black/40',
  className = '', // 창 모양
  label, // aria-label
  labelledBy, // aria-labelledby
  overlayProps, // 바탕에 더 줄 것 (끌어놓기 등)
  panelProps, // 창에 더 줄 것 (onSubmit, onPaste, onKeyDown 등)
  children,
}) {
  const panelRef = useRef(null)
  const latest = useRef(null)
  const win = useWin() // 새 창으로 띄운 카드 안의 창이면 그 창의 키를 받음
  useEffect(() => {
    latest.current = { onClose, onEscape, canClose }
  })

  useEffect(() => {
    const me = {}
    stack.push(me)
    const el = panelRef.current
    if (el && !el.contains(win.document.activeElement)) el.focus({ preventScroll: true })
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || stack[stack.length - 1] !== me) return
      const { onClose: close, onEscape: esc, canClose: ok } = latest.current
      if (!ok) return
      e.preventDefault()
      ;(esc ?? close)?.()
    }
    win.addEventListener('keydown', onKey)
    return () => {
      win.removeEventListener('keydown', onKey)
      stack.splice(stack.indexOf(me), 1)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div
      className={`fixed inset-0 ${z} flex justify-center overscroll-contain ${ALIGN[align] ?? ALIGN.center} ${backdrop} p-4`}
      onMouseDown={() => canClose && onClose?.()}
      {...overlayProps}
    >
      <Panel
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-labelledby={labelledBy}
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
        className={`outline-none ${className}`}
        {...panelProps}
      >
        {children}
      </Panel>
    </div>
  )
}
