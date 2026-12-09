import { useEffect, useRef, useState } from 'react'
import { getOpenPdf, loadPdf } from '../lib/pdf'
import PhotoViewer from './PhotoViewer'

// 렌더 크기: 긴 변 기준 이 정도 픽셀이면 확대해도 글자가 읽힘 (메모리는 4M 픽셀 안쪽)
const MAX_PIXELS = 4_000_000
const LONG_SIDE = 2600

// 관련 도면 미리보기: 사진 크게 보기처럼 그 페이지를 띄우고, "파일 열기" 로 도면 탭을 엶.
// link: { id, name, page, role }, alias: 별명 (있으면 별명과 원래 파일 이름을 함께 보여 줌)
export default function DocPreview({ store, link, alias, onOpen, onClose }) {
  const [pdf, setPdf] = useState(null)
  const [pages, setPages] = useState(0)
  const [index, setIndex] = useState(Math.max(0, (link.page || 1) - 1))
  const [urls, setUrls] = useState({}) // 쪽 번호(0부터) → 그림 주소
  const [error, setError] = useState('')
  const rendering = useRef(new Set())
  const madeUrls = useRef([])

  // PDF 불러오기
  useEffect(() => {
    let cancelled = false
    let doc = null // 미리보기가 새로 연 PDF (탭으로 열려 있던 것은 닫지 않음)
    ;(async () => {
      try {
        let pdf = getOpenPdf(link.id)
        if (!pdf) {
          const blob = await store.getFile(link.id)
          if (!blob) throw new Error('missing')
          doc = pdf = await loadPdf(await blob.arrayBuffer())
        }
        if (cancelled) return doc?.loadingTask?.destroy()
        setPages(pdf.numPages)
        setIndex((i) => Math.min(i, pdf.numPages - 1))
        setPdf(pdf)
      } catch (e) {
        console.warn(e)
        if (!cancelled)
          setError(e?.code === 'no_file' ? '이 도면의 PDF 파일이 서버에 없어요. 같은 PDF 를 다시 열면 이어져요.' : '도면을 불러오지 못했어요.')
      }
    })()
    return () => {
      cancelled = true
      doc?.loadingTask?.destroy()
    }
  }, [store, link.id])

  useEffect(
    () => () => {
      for (const u of madeUrls.current) URL.revokeObjectURL(u)
    },
    [],
  )

  // 보고 있는 쪽 그리기 (한 번 그린 쪽은 다시 쓰고, 옆 쪽은 미리 그려 둠)
  useEffect(() => {
    if (!pdf) return
    let cancelled = false
    const draw = async (i) => {
      if (i < 0 || i >= pdf.numPages || rendering.current.has(i)) return
      rendering.current.add(i)
      try {
        const page = await pdf.getPage(i + 1)
        const base = page.getViewport({ scale: 1 })
        let scale = LONG_SIDE / Math.max(base.width, base.height)
        scale = Math.min(scale, Math.sqrt(MAX_PIXELS / (base.width * base.height)))
        const vp = page.getViewport({ scale })
        const canvas = document.createElement('canvas')
        canvas.width = Math.floor(vp.width)
        canvas.height = Math.floor(vp.height)
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise
        // 박스 연결이면 그 박스 자리를 노란 테로 표시 (고를 때 자리, 배율 1 페이지 좌표)
        if (link.rect && i + 1 === (link.page || 1)) {
          const r = link.rect
          const pad = 4 / scale
          ctx.save()
          ctx.lineWidth = Math.max(3, scale * 1.5)
          ctx.strokeStyle = '#f59e0b'
          ctx.fillStyle = 'rgba(251, 191, 36, 0.25)'
          ctx.beginPath()
          ctx.rect((r.x - pad) * scale, (r.y - pad) * scale, (r.w + pad * 2) * scale, (r.h + pad * 2) * scale)
          ctx.fill()
          ctx.stroke()
          ctx.restore()
        }
        const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'))
        canvas.width = canvas.height = 0
        if (!blob) throw new Error('render')
        const url = URL.createObjectURL(blob)
        madeUrls.current.push(url)
        setUrls((u) => ({ ...u, [i]: url }))
      } catch (e) {
        rendering.current.delete(i)
        if (!cancelled) console.warn('미리보기 그리기 실패', e)
      }
    }
    draw(index).then(() => !cancelled && draw(index + 1))
    return () => {
      cancelled = true
    }
  }, [pdf, index, link.rect, link.page])

  const list = Array.from({ length: Math.max(1, pages) }, (_, i) => urls[i] ?? null)

  return (
    <PhotoViewer
      urls={list}
      index={Math.min(index, list.length - 1)}
      onIndex={setIndex}
      onClose={onClose}
      unit="쪽"
      loadingText={error || '도면 불러오는 중…'}
      title={
        <span>
          {link.role && <span className="mr-1.5 rounded-md bg-white/20 px-1.5 py-px text-xs font-semibold">{link.role}</span>}
          {link.item && link.itemName && <span className="mr-1.5 rounded-md bg-warn-400/30 px-1.5 py-px text-xs font-semibold">{link.itemName}</span>}
          {alias || link.name}
          {alias && <span className="ml-2 text-xs text-white/50">{link.name}</span>}
          {pages > 0 && <span className="ml-2 text-white/60 tabular-nums">{index + 1} / {pages}쪽</span>}
        </span>
      }
      actions={
        <button
          onClick={() => onOpen(index + 1 === (link.page || 1) ? link : { ...link, page: index + 1, item: null, rect: null })}
          disabled={!!error}
          title="이 도면을 탭으로 열기"
          className="flex h-9 items-center gap-1.5 rounded-full bg-brand-600 px-3.5 text-sm font-semibold text-white hover:bg-brand-500 disabled:opacity-40"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M14 4h6v6M20 4l-9 9M18 14v5H5V6h5" />
          </svg>
          파일 열기
        </button>
      }
    />
  )
}
