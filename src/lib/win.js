// 카드를 새 창(팝업)으로 띄웠을 때, 그 안의 화면이 쓸 브라우저 창.
// 새 창에 그려도 코드는 이 앱(원래 창)에서 돌기 때문에 전역 window·document 는 원래 창을 가리킴.
// 그래서 키·끌기·선택 영역 등은 이 값(또는 요소의 ownerDocument)으로 받아야 새 창에서도 동작함.
import { createContext, useContext } from 'react'

export const WinContext = createContext(typeof window === 'undefined' ? null : window)
export const useWin = () => useContext(WinContext)
// 요소가 있는 창·문서 (없으면 원래 창)
export const docOf = (node) => node?.ownerDocument ?? document
export const winOf = (node) => docOf(node).defaultView ?? window

const DEFAULT_W = 440
const DEFAULT_H = 680

// 새 창 열기. rect: 지금 카드 자리·크기(화면 px)가 있으면 그 크기로, 원래 창 오른쪽 위에
// 같은 카드는 같은 이름의 창 (이미 열려 있으면 그 창을 다시 씀)
export function openCardWindow(id, rect) {
  const w = Math.round(Math.max(360, rect?.width ?? DEFAULT_W))
  const h = Math.round(Math.max(DEFAULT_H, rect?.height ?? 0))
  const left = Math.round((window.screenX ?? 0) + Math.max(0, (window.outerWidth ?? w) - w - 32))
  const top = Math.round((window.screenY ?? 0) + 72)
  const name = `jcp-card-${String(id).replace(/[^\w-]/g, '_')}`
  try {
    return window.open('', name, `popup=yes,width=${w},height=${h},left=${left},top=${top}`)
  } catch {
    return null
  }
}
