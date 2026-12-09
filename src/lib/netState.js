// 인터넷(서버) 연결 상태와 아직 서버에 못 보낸 변경 개수. 화면 위 "오프라인 · 보낼 변경 N개" 표시용 (components/OfflineBadge.jsx).
// 실제 쌓아 두기·보내기는 lib/offlineStore.js.
import { useSyncExternalStore } from 'react'

let state = {
  online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  pending: 0, // 보낼 변경 개수
  syncing: false, // 보내는 중
  failed: false, // 연결은 됐는데 보내다 실패 (잠시 뒤 다시)
  prefetch: null, // 도면 미리 받기 진행 { done, total } | null
  saved: 0, // 이 컴퓨터에 받아 둔 도면 수
  lastPrefetch: 0, // 마지막으로 모든 도면을 받은 때 (ms)
}
const listeners = new Set()

export function setNet(patch) {
  const next = { ...state, ...patch }
  if (Object.keys(patch).every((k) => next[k] === state[k])) return
  state = next
  listeners.forEach((fn) => fn())
}
export const getNet = () => state
export function subscribeNet(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export const useNet = () => useSyncExternalStore(subscribeNet, getNet)

// 브라우저가 이미 끊겼다고 알고 있으면 서버에 물어보지도 않음 (기다리지 않게)
export const browserOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false

// 서버에 닿지 못한 오류인지 (서버가 거절한 오류와 구분: 그건 쌓아 둬도 다시 실패함)
export function isNetError(e) {
  if (!e) return false
  if (e.code === 'offline') return true
  if (browserOffline()) return true
  const msg = `${e.name ?? ''} ${e.message ?? ''} ${e.details ?? ''} ${e.originalError?.message ?? ''}`
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|err_internet|err_network|err_name_not_resolved|timeout|AuthRetryableFetchError/i.test(msg)
}

export function offlineError(message = 'offline') {
  return Object.assign(new Error(message), { code: 'offline' })
}

// 표시 쪽에서 부르는 일 (lib/offlineStore.js 가 채움): 지금 보내기, 지금 도면 받기
export const netActions = { syncNow: null, prefetchNow: null }
