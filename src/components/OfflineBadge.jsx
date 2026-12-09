// 인터넷 없이 쓰기 표시: "오프라인 · 보낼 변경 N개", 보내는 중, 도면 받는 중.
// 누르면 설명과 '지금 보내기'·'모든 도면 받아 두기' (lib/offlineStore.js, lib/netState.js)
// always: 홈처럼 할 일이 없어도 작은 아이콘을 늘 보여 줌 (도면 화면에서는 할 일이 있을 때만)
import { useEffect, useRef, useState } from 'react'
import { netActions, useNet } from '../lib/netState'
import { prefetchEnabled, setPrefetchEnabled } from '../lib/offlineStore'

const CLOUD = 'M7 18a4 4 0 01-.5-8 6 6 0 0111.5 1.5A3.5 3.5 0 0117.5 18z'
const OFF = 'M7 18a4 4 0 01-.5-8 6 6 0 015-5.9M17.5 18A3.5 3.5 0 0018 11.5M4 4l16 16'
const CHECK = 'M9.5 13.5l2 2 3.5-3.5'

function Icon({ d, className = 'h-4 w-4' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {[].concat(d).map((p) => (
        <path key={p} d={p} />
      ))}
    </svg>
  )
}

const timeText = (ms) => {
  if (!ms) return ''
  const d = new Date(ms)
  const today = new Date().toDateString() === d.toDateString()
  return d.toLocaleString('ko-KR', today ? { hour: 'numeric', minute: '2-digit' } : { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export default function OfflineBadge({ always = false }) {
  const net = useNet()
  const [open, setOpen] = useState(false)
  const [auto, setAuto] = useState(prefetchEnabled)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false)
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', esc)
    }
  }, [open])

  const { online, pending, syncing, failed, prefetch } = net
  let look = null // [색, 아이콘, 글]
  if (!online) look = ['bg-warn-50 text-warn-800 ring-warn-200', OFF, pending ? `오프라인 · 보낼 변경 ${pending}개` : '오프라인']
  else if (syncing && pending) look = ['bg-brand-50 text-brand-700 ring-brand-200', CLOUD, `보내는 중 · ${pending}개`]
  else if (failed && pending) look = ['bg-danger-50 text-danger-700 ring-danger-200', CLOUD, `못 보낸 변경 ${pending}개`]
  else if (pending) look = ['bg-brand-50 text-brand-700 ring-brand-200', CLOUD, `보낼 변경 ${pending}개`]
  else if (prefetch && always) look = ['text-ink-500 ring-transparent', CLOUD, `도면 받는 중 ${prefetch.done}/${prefetch.total}`]
  if (!look && !always) return null

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="인터넷 없이 쓰기"
        title={look ? undefined : '인터넷 없이 쓰기: 도면을 이 컴퓨터에 받아 둠'}
        className={
          look
            ? `flex h-[30px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap ring-1 transition-colors ${look[0]}`
            : 'flex h-[34px] w-[34px] items-center justify-center rounded-lg text-ink-400 transition-colors hover:bg-ink-50 hover:text-ink-700'
        }
      >
        <Icon d={look ? look[1] : [CLOUD, CHECK]} className={look ? 'h-4 w-4' : 'h-[18px] w-[18px]'} />
        {look && <span className="tabular-nums">{look[2]}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-1 w-72 rounded-lg bg-surface p-3 text-sm text-ink-700 shadow-lg ring-1 ring-ink-200">
          <div className="flex items-center gap-1.5 font-semibold text-ink-900">
            <span className={`h-2 w-2 rounded-full ${online ? 'bg-ok-500' : 'bg-warn-500'}`} />
            {online ? '서버에 연결됨' : '인터넷 끊김 · 이 컴퓨터에 저장 중'}
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-ink-500">
            {online
              ? '고친 내용은 바로 서버에 저장돼요. 인터넷이 끊겨도 받아 둔 도면은 열고 고칠 수 있고, 다시 연결되면 자동으로 보내요.'
              : '받아 둔 도면은 그대로 열고 고칠 수 있어요. 고친 내용은 이 컴퓨터에 쌓아 두었다가 연결되면 자동으로 보내요. 새 도면 올리기·개정·페이지 편집·완전 삭제는 연결된 뒤에 돼요.'}
          </p>
          {pending > 0 && (
            <div className="mt-2.5 flex items-center justify-between gap-2 rounded-md bg-ink-50 px-2.5 py-2">
              <span className="text-xs">
                보낼 변경 <b className="tabular-nums">{pending}</b>개{failed && online ? ' · 보내지 못해 잠시 뒤 다시 해요' : ''}
              </span>
              <button
                onClick={() => netActions.syncNow?.()}
                disabled={syncing}
                className="rounded-md bg-brand-600 px-2 py-1 text-xs font-medium text-white hover:bg-brand-press disabled:opacity-50"
              >
                {syncing ? '보내는 중…' : online ? '지금 보내기' : '연결 확인'}
              </button>
            </div>
          )}
          <div className="mt-2.5 border-t border-ink-100 pt-2.5">
            <label className="flex cursor-pointer items-start gap-2 text-xs">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={auto}
                onChange={(e) => {
                  setAuto(e.target.checked)
                  setPrefetchEnabled(e.target.checked)
                  if (e.target.checked) netActions.prefetchNow?.()
                }}
              />
              <span>
                모든 도면을 이 컴퓨터에 받아 두기
                <span className="block text-ink-400">끄면 열어 본 도면만 받아 둬요</span>
              </span>
            </label>
            <div className="mt-2 flex items-center justify-between gap-2 text-xs text-ink-500">
              <span className="tabular-nums">
                {prefetch
                  ? `받는 중 ${prefetch.done}/${prefetch.total}`
                  : `받아 둔 도면 ${net.saved}개${net.lastPrefetch ? ` · ${timeText(net.lastPrefetch)}` : ''}`}
              </span>
              {online && !prefetch && (
                <button onClick={() => netActions.prefetchNow?.()} className="rounded-md px-1.5 py-0.5 text-brand-700 hover:bg-brand-50">
                  지금 받기
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
