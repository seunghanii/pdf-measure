import { useEffect, useLayoutEffect, useRef, useState } from 'react'

const LONG_PRESS_MS = 350

// 끌어서 순서 바꾸기 (마우스·터치 공통). 탭 줄, 관련 도면 목록에서 씀.
// - 마우스: 5px 넘게 끌면 시작
// - 터치: 0.35초 꾹 누르면 시작 (그 전에 움직이면 화면 스크롤로 둠)
//   handle: true 인 손잡이(touch-none)는 터치도 바로 시작
// 끄는 동안 항목은 그 자리에 두고, 놓일 자리에 파란 줄만 보여 줌 (크기 다른 항목끼리 왔다 갔다 하지 않게)
// axis: 'x' 면 좌우 반으로, 'y' 면 위아래 반으로 앞/뒤를 정함
// scrollRef: 가장자리에 가면 그 칸을 자동으로 밀어 줌 (탭이 많을 때)
export function useDragReorder(keys, onCommit, { axis = 'x', scrollRef } = {}) {
  const [drag, setDrag] = useState(null) // { key, over, before }
  const items = useRef(new Map())
  const gesture = useRef(null)
  const swallowClick = useRef(false)
  const latest = useRef({ keys, onCommit })
  useLayoutEffect(() => {
    latest.current = { keys, onCommit }
  })

  useEffect(() => () => gesture.current?.stop(), [])

  const start = (e, key, { handle = false } = {}) => {
    swallowClick.current = false
    if ((e.pointerType === 'mouse' && e.button !== 0) || !e.isPrimary) return
    if (e.target.closest('[data-no-reorder], input, textarea')) return
    if (keys.length < 2) return
    gesture.current?.stop()
    const touch = e.pointerType !== 'mouse'
    const sx = e.clientX
    const sy = e.clientY
    const st = { active: false, over: null, before: true, x: sx, y: sy, raf: 0 }
    if (handle && touch) e.preventDefault()

    const findTarget = (x, y) => {
      let best = null
      let bestD = Infinity
      for (const [k, el] of items.current) {
        const r = el.getBoundingClientRect()
        if (!r.width) continue
        const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0
        const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0
        const d = Math.hypot(dx, dy)
        if (d < bestD) {
          bestD = d
          best = { k, r }
        }
      }
      if (!best) return
      const { k, r } = best
      st.over = k
      st.before = axis === 'y' ? y < r.top + r.height / 2 : x < r.left + r.width / 2
    }

    const begin = (x, y) => {
      st.active = true
      swallowClick.current = true
      document.body.classList.add('folder-reordering')
      if (touch) navigator.vibrate?.(10)
      findTarget(x, y)
      setDrag({ key, over: st.over, before: st.before })
    }
    const timer = touch && !handle ? setTimeout(() => begin(sx, sy), LONG_PRESS_MS) : null
    if (touch && handle) begin(sx, sy)

    // 가장자리 자동 스크롤 (손가락·마우스를 가만히 둬도 계속)
    const edgeScroll = () => {
      st.raf = 0
      const el = scrollRef?.current
      if (!st.active || !el) return
      const r = el.getBoundingClientRect()
      const zone = 36
      let v = 0
      if (axis === 'y') {
        if (st.y < r.top + zone) v = -(r.top + zone - st.y)
        else if (st.y > r.bottom - zone) v = st.y - (r.bottom - zone)
      } else if (st.x < r.left + zone) v = -(r.left + zone - st.x)
      else if (st.x > r.right - zone) v = st.x - (r.right - zone)
      if (!v) return
      const step = Math.max(-18, Math.min(18, v / 2))
      if (axis === 'y') el.scrollTop += step
      else el.scrollLeft += step
      findTarget(st.x, st.y)
      setDrag({ key, over: st.over, before: st.before })
      st.raf = requestAnimationFrame(edgeScroll)
    }

    const onMove = (ev) => {
      if (ev.pointerId !== e.pointerId) return
      st.x = ev.clientX
      st.y = ev.clientY
      if (!st.active) {
        const d = Math.hypot(ev.clientX - sx, ev.clientY - sy)
        if (touch) {
          if (d > 8) stop() // 꾹 누르기 전에 움직이면 스크롤로 둠
          return
        }
        if (d < 5) return
        begin(ev.clientX, ev.clientY)
      }
      findTarget(ev.clientX, ev.clientY)
      setDrag({ key, over: st.over, before: st.before })
      if (!st.raf) st.raf = requestAnimationFrame(edgeScroll)
    }
    const onUp = (ev) => {
      if (ev.pointerId !== e.pointerId) return
      const { active, over, before } = st
      stop()
      if (!active || over == null) return
      const cur = latest.current.keys
      const next = reorderKeys(cur, key, over, before)
      if (next.some((k, i) => k !== cur[i])) latest.current.onCommit(next)
    }
    const onCancel = (ev) => ev.pointerId === e.pointerId && stop()
    // 끄는 동안 터치 스크롤과 길게 누르기 메뉴 막기
    const onTouchMove = (ev) => st.active && ev.cancelable && ev.preventDefault()
    const onContextMenu = (ev) => ev.preventDefault()
    const onKey = (ev) => ev.key === 'Escape' && stop()

    function stop() {
      clearTimeout(timer)
      cancelAnimationFrame(st.raf)
      st.raf = 0
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('contextmenu', onContextMenu, true)
      window.removeEventListener('keydown', onKey)
      if (st.active) document.body.classList.remove('folder-reordering')
      st.active = false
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

  // 항목에 붙일 것: ref 등록 + (handle 이 아니면) 누르기 시작
  const itemProps = (key, { startHere = true } = {}) => ({
    ref: (el) => {
      if (el) items.current.set(key, el)
      else items.current.delete(key)
    },
    ...(startHere ? { onPointerDown: (e) => start(e, key) } : {}),
    // 끌기가 끝난 뒤 따라오는 누르기(탭 고르기·미리보기)는 무시
    onClickCapture: (e) => {
      if (!swallowClick.current) return
      swallowClick.current = false
      e.preventDefault()
      e.stopPropagation()
    },
  })
  // 손잡이(터치에서도 바로 끌기). 손잡이엔 touch-none 클래스를 꼭 붙일 것
  const handleProps = (key) => ({
    onPointerDown: (e) => {
      e.stopPropagation() // 줄(itemProps)의 누르기와 겹치지 않게
      start(e, key, { handle: true })
    },
  })

  // 이 항목 앞/뒤에 놓일 자리 표시를 그릴지: 'before' | 'after' | null
  const markOf = (key) => {
    if (!drag || drag.over !== key) return null
    // 제자리면 표시 안 함
    const next = reorderKeys(keys, drag.key, drag.over, drag.before)
    if (next.every((k, i) => k === keys[i])) return null
    return drag.before ? 'before' : 'after'
  }

  return { drag, itemProps, handleProps, markOf }
}

// key 를 over 앞(before) 또는 뒤로 옮긴 새 순서
export function reorderKeys(keys, key, over, before) {
  if (key === over) return keys
  const rest = keys.filter((k) => k !== key)
  let to = rest.indexOf(over)
  if (to < 0) return keys
  if (!before) to += 1
  rest.splice(to, 0, key)
  return rest
}
