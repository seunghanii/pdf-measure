// 카드를 브라우저 새 창으로 띄우기.
// 새 창은 빈 창(about:blank)이고, 이 앱(원래 창)이 그 안에 카드를 그림(React portal).
// 그래서 원래 창과 같은 데이터·저장을 그대로 쓰고, 어느 쪽에서 고쳐도 바로 같아짐.
// 원래 창의 스타일(Tailwind CSS)·화면 모드(밝게/어둡게)를 새 창에도 똑같이 넣음.
// 창 열기(lib/win.js openCardWindow)는 누른 그 순간에 해야 함 (나중에 열면 사파리 등이 팝업으로 막음)
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { WinContext } from '../lib/win'

// 원래 창 <head> 의 스타일을 새 창으로 복사 (link 는 절대 주소로)
function copyStyle(node, doc) {
  if (node.tagName === 'LINK') {
    if (!/stylesheet/i.test(node.rel)) return null
    const l = doc.createElement('link')
    l.rel = 'stylesheet'
    l.href = node.href
    if (node.crossOrigin) l.crossOrigin = node.crossOrigin
    return l
  }
  if (node.tagName === 'STYLE') {
    const s = doc.createElement('style')
    s.textContent = node.textContent
    return s
  }
  return null
}

// win: openCardWindow 로 연 창, title: 창 제목, onClosed: 사용자가 새 창을 닫음
export default function CardWindow({ win, title, onClosed, children }) {
  const [root, setRoot] = useState(null)
  const closedRef = useRef(onClosed)
  useLayoutEffect(() => {
    closedRef.current = onClosed
  })

  useLayoutEffect(() => {
    const doc = win.document
    const src = document.documentElement
    // 머리: 글자 모양·화면 크기 + 원래 창 스타일
    doc.head.replaceChildren()
    const meta = doc.createElement('meta')
    meta.setAttribute('charset', 'utf-8')
    const vp = doc.createElement('meta')
    vp.name = 'viewport'
    vp.content = 'width=device-width, initial-scale=1'
    doc.head.append(meta, vp)
    for (const n of document.head.querySelectorAll('link[rel~="stylesheet"], style')) {
      const c = copyStyle(n, doc)
      if (c) doc.head.append(c)
    }
    // 나중에 생기는 스타일(늦게 불러온 화면 조각 등)도 따라 넣음
    const headObs = new MutationObserver((list) => {
      for (const m of list)
        for (const n of m.addedNodes) {
          const c = n.nodeType === 1 ? copyStyle(n, doc) : null
          if (c) doc.head.append(c)
        }
    })
    headObs.observe(document.head, { childList: true })
    // 화면 모드(html.dark 등)·글꼴 크기를 원래 창과 같게
    const syncHtml = () => {
      doc.documentElement.className = src.className
      doc.documentElement.lang = src.lang || 'ko'
      const st = src.getAttribute('style')
      if (st) doc.documentElement.setAttribute('style', st)
      else doc.documentElement.removeAttribute('style')
    }
    syncHtml()
    const htmlObs = new MutationObserver(syncHtml)
    htmlObs.observe(src, { attributes: true, attributeFilter: ['class', 'style', 'lang'] })

    // 몸통: 창 가득 카드 하나
    doc.body.replaceChildren()
    doc.body.className = document.body.className
    doc.documentElement.style.height = '100%'
    doc.body.style.cssText = 'margin:0;height:100%;overflow:hidden'
    const div = doc.createElement('div')
    div.style.cssText = 'height:100%'
    doc.body.append(div)
    setRoot(div)

    // 사용자가 새 창을 닫음 → 알림 (pagehide 가 안 오는 브라우저도 있어 한 번 더 확인)
    let gone = false
    const closed = () => {
      if (gone) return
      gone = true
      closedRef.current?.()
    }
    win.addEventListener('pagehide', closed)
    const poll = setInterval(() => win.closed && closed(), 1000)
    // 원래 창을 닫거나 새로고침하면 새 창도 닫음 (주인 없는 빈 창이 남지 않게)
    const closeWin = () => win.close()
    window.addEventListener('pagehide', closeWin)
    return () => {
      headObs.disconnect()
      htmlObs.disconnect()
      win.removeEventListener('pagehide', closed)
      clearInterval(poll)
      window.removeEventListener('pagehide', closeWin)
      setRoot(null)
    }
  }, [win])

  useEffect(() => {
    win.document.title = title ? `${title} · JCP` : 'JCP 카드'
  }, [win, title])

  if (!root) return null
  return createPortal(<WinContext.Provider value={win}>{children}</WinContext.Provider>, root)
}
