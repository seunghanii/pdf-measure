// 도면 그리기를 화면과 떨어진 곳(웹 워커)에서 하기.
// pdf.js 가 화면 쪽에서 그리면 선·글자가 많은 도면은 스크롤·확대할 때 그리는 동안 화면이 잠깐씩 멈춤.
// 워커(ocrRender.worker.js, OCR 조각 그리기와 같은 파일)가 그려서 완성된 그림(ImageBitmap)만 넘겨주면 화면은 붙이기만 함.
// 워커가 준비되기 전(도면을 막 열었을 때)이나 못 쓰는 브라우저에서는 null 을 돌려주고, 부르는 쪽이 예전처럼 화면 쪽에서 그림.
// 탭(도면)이 여러 개여도 워커는 하나: pdf.js 를 도면마다 따로 띄우지 않아 메모리를 덜 씀 (아이패드).

const IDLE_CLOSE_MS = 60_000 // 이만큼 그릴 일이 없는 도면은 워커에서 닫아 메모리를 돌려줌 (다시 필요하면 새로 엶)
const supported = typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function'

let shared = null // { worker, waiting: Map, seq, failed, open: 열린 도면 수 }
let keySeq = 0
const entries = new WeakMap() // PDFDocumentProxy → { key, ready, failed, timer }

function getWorker() {
  if (shared) return shared
  const worker = new Worker(new URL('./ocrRender.worker.js', import.meta.url), { type: 'module' })
  const w = { worker, waiting: new Map(), seq: 0, failed: false, open: 0 }
  worker.onmessage = ({ data }) => {
    const job = w.waiting.get(data.id)
    w.waiting.delete(data.id)
    if (data.error) job?.reject(new Error(data.error))
    else job?.resolve(data)
  }
  worker.onerror = (e) => {
    console.warn('도면 그리기 워커를 쓸 수 없어 화면 쪽에서 그림', e?.message ?? e)
    w.failed = true
    for (const job of w.waiting.values()) job.reject(new Error('render worker failed'))
    w.waiting.clear()
    worker.terminate()
  }
  shared = w
  return w
}

function ask(w, msg, transfer) {
  const id = ++w.seq
  const promise = new Promise((resolve, reject) => {
    w.waiting.set(id, { resolve, reject })
    w.worker.postMessage({ ...msg, id }, transfer)
  })
  return { id, promise }
}

function open(pdfDoc) {
  const w = getWorker()
  const entry = { key: `d${++keySeq}`, ready: false, failed: w.failed, timer: null }
  if (entry.failed) return entry
  w.open++
  ;(async () => {
    try {
      const data = await pdfDoc.getData() // 사본 (화면이 쓰는 문서는 그대로)
      await ask(w, { type: 'open', key: entry.key, data, fonts: true }, [data.buffer]).promise
      if (!entry.failed && !w.failed) entry.ready = true
    } catch (e) {
      console.warn('도면 그리기 워커에서 도면을 열지 못해 화면 쪽에서 그림', e)
      entry.failed = true
    }
  })()
  return entry
}

function close(pdfDoc, entry) {
  clearTimeout(entry.timer)
  if (entries.get(pdfDoc) === entry) entries.delete(pdfDoc)
  const w = shared
  if (!w || w.failed) return
  w.worker.postMessage({ type: 'close', key: entry.key })
  w.open--
  // 열린 도면이 하나도 없으면 워커도 닫음
  if (w.open <= 0 && !w.waiting.size) {
    w.worker.terminate()
    shared = null
  }
}

function touch(pdfDoc, entry) {
  clearTimeout(entry.timer)
  entry.timer = setTimeout(() => {
    if (shared?.waiting.size) return touch(pdfDoc, entry)
    close(pdfDoc, entry)
  }, IDLE_CLOSE_MS)
}

// 페이지의 한 부분을 그린 그림. { promise: Promise<ImageBitmap>, cancel() } 또는 null (워커를 지금 못 씀 → 화면 쪽에서 그릴 것)
// scale: 배율(화면 배율 × 화면 픽셀 비율), left·top·w·h: 그 배율에서의 픽셀 자리와 크기
export function renderInWorker(pdfDoc, { page, scale, left = 0, top = 0, w, h }) {
  if (!supported || pdfDoc.loadingTask?.destroyed) {
    const old = entries.get(pdfDoc)
    if (old) close(pdfDoc, old) // 닫힌 탭의 도면은 워커에서도 닫음
    return null
  }
  let entry = entries.get(pdfDoc)
  // 워커가 죽었다가 새로 떴으면 이 도면도 새 워커에 다시 엶
  if (entry && !entry.failed && entry.ready && (!shared || shared.failed)) entry = null
  if (!entry) entries.set(pdfDoc, (entry = open(pdfDoc)))
  if (entry.failed || shared?.failed) return null
  touch(pdfDoc, entry)
  if (!entry.ready) return null
  const sw = shared
  const { id, promise } = ask(sw, { type: 'bitmap', key: entry.key, page, scale, left, top, w, h })
  return {
    promise: promise.then((d) => d.bitmap),
    cancel: () => {
      if (!sw.waiting.has(id)) return
      sw.worker.postMessage({ type: 'cancel', target: id })
      // 늦게 도착한 그림은 바로 버림
      sw.waiting.set(id, { resolve: (d) => d.bitmap?.close?.(), reject: () => {} })
    },
  }
}
