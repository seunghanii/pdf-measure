// 홈 Equipment 목록 오른쪽 카드 칸.
// HomeEquipment 가 칸(el)을 알려 주고, 카드를 가진 도면(Workspace, 뒤에서 열린 탭)이 그 칸에 createPortal 로 카드를 그림.
// docked: 지금 칸에 보이는 카드 { docId, itemId } (한 번에 하나)
import { useSyncExternalStore } from 'react'

let state = { el: null, docked: null }
const subs = new Set()
const emit = () => subs.forEach((f) => f())

export function setDockEl(el) {
  if (state.el === el) return
  state = { ...state, el }
  emit()
}
export function setDocked(docked) {
  state = { ...state, docked }
  emit()
}
export function getCardDock() {
  return state
}
export function useCardDock() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => state,
  )
}

// 칸 넓이 (사용자가 끌어서 바꾼 px, 이 브라우저에 기억). 없으면 목록 칸의 1/3
const W_KEY = 'pdf-measure:equip-card-w'
export function loadDockW() {
  try {
    const w = Number(localStorage.getItem(W_KEY))
    return w > 0 ? w : null
  } catch {
    return null
  }
}
export function saveDockW(w) {
  try {
    if (w) localStorage.setItem(W_KEY, String(Math.round(w)))
    else localStorage.removeItem(W_KEY)
  } catch {
    // 저장 못 해도 이번에는 그 넓이로 보임
  }
}
