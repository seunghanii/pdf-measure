// Equipment 상태 표시 하나의 모양: 색 + 모양(색약도 구분). 홈·목록·카드·도면 박스가 모두 이것을 씀.
// Not Installed ○ · Hook-up ▲ · Cable Pulling ■ · Termination ◆ · Loop Check ✓(동그라미 안)
import { statusOf } from '../lib/instrument'

// SVG 안에 바로 그리는 모양 (12×12 칸). color: 채움색, inner: ✓ 색
export function StatusGlyph({ shape, color, inner = 'white' }) {
  switch (shape) {
    case 'ring':
      return <circle cx="6" cy="6" r="4.3" fill="none" stroke={color} strokeWidth="2" />
    case 'triangle':
      return <path d="M6 .9L11.3 10.6H.7Z" fill={color} />
    case 'square':
      return <rect x="1.5" y="1.5" width="9" height="9" rx="1" fill={color} />
    case 'diamond':
      return <path d="M6 .4L11.6 6 6 11.6.4 6Z" fill={color} />
    default:
      return (
        <>
          <circle cx="6" cy="6" r="5.6" fill={color} />
          <path d="M3.3 6.2l1.9 1.9 3.6-3.8" fill="none" stroke={inner} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )
  }
}

// 글 옆 작은 표시. onColor: 상태 색 바탕 위(글자 흰색)에 놓일 때
export default function StatusMark({ status, className = 'h-2.5 w-2.5', onColor = false }) {
  const st = statusOf(status)
  return (
    <svg viewBox="0 0 12 12" className={`shrink-0 ${className}`} aria-hidden="true">
      <StatusGlyph shape={st.shape} color={onColor ? 'currentColor' : st.color} inner={onColor ? st.color : 'white'} />
    </svg>
  )
}

// 상태 칩 (옅은 상태 색 바탕 + 모양 + 이름). 목록·표에서 상태를 보여 줄 때 늘 이 모양
export function StatusChip({ status, className = '' }) {
  const st = statusOf(status)
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${className}`}
      style={{ background: `${st.color}1f`, color: st.color }}
    >
      <StatusMark status={st.id} />
      {st.label}
    </span>
  )
}
