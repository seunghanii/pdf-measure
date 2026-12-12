// 홈 달력(components/Calendar.jsx)과 크게 보기 창(components/CalendarDialog.jsx)이 같이 쓰는 훅·스타일
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { weekLanes } from './calEvents'

export const navBtn = 'flex h-7 w-7 items-center justify-center rounded-md text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800'

export const timeOf = (e) => (e.time ? `${e.time} ` : '')

export const dayTone = (isToday, off, inMonth) =>
  isToday ? 'bg-brand-600 font-semibold text-white' : off ? (inMonth ? 'text-danger-600' : 'text-danger-300') : inMonth ? 'text-ink-700' : 'text-ink-300'

// 마우스 휠로 달 넘기기. 페이지가 같이 스크롤되지 않게 막고(passive: false),
// 트랙패드의 잔 움직임·관성은 모아서 한 번에 한 달씩만 넘김
export function useWheelMonth(ref, onStep) {
  const stepRef = useRef(onStep)
  useLayoutEffect(() => {
    stepRef.current = onStep
  })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let acc = 0
    let last = 0
    const onWheel = (e) => {
      if (e.ctrlKey) return // 핀치 확대는 그대로
      let d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX
      if (!d) return
      e.preventDefault()
      if (e.deltaMode === 1) d *= 40
      const now = performance.now()
      if (now - last < 350) {
        last = now // 넘긴 직후 관성은 버림
        acc = 0
        return
      }
      acc += d
      if (Math.abs(acc) >= 40) {
        stepRef.current(acc > 0 ? 1 : -1)
        acc = 0
        last = now
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [ref])
}

// 큰 달 칸 한 칸에 보일 줄 수 (화면 너비에 따라)
export function useCellLines() {
  const get = () => (window.matchMedia?.('(min-width: 1024px)').matches ? 3 : window.matchMedia?.('(min-width: 640px)').matches ? 2 : 1)
  const [n, setN] = useState(get)
  useEffect(() => {
    const on = () => setN(get())
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return n
}

// 주마다 일정 줄 배치 (여러 날 일정이 같은 줄에 이어진 막대로 보이게)
export function useSlotMap(cells, events) {
  return useMemo(() => {
    const map = new Map()
    for (let w = 0; w < cells.length; w += 7) {
      const keys = cells.slice(w, w + 7).map((c) => c.key)
      weekLanes(keys, events).forEach((col, i) => map.set(keys[i], col))
    }
    return map
  }, [events, cells])
}
