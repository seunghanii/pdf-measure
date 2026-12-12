// 홈 달력과 크게 보기 창이 같이 쓰는 작은 그림·글 조각
export function Chevron({ dir, className = 'h-4 w-4' }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={dir === 'left' ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
    </svg>
  )
}

// 여러 날 막대의 제목: 첫 칸에서 이번 주 끝 칸까지 막대 전체 너비를 씀 (칸 하나에 갇혀 '정기...' 로 잘리지 않게)
// gap = 막대 칸 사이 간격(px), inset = 첫·끝 칸 바깥 여백(px)
export function SpanTitle({ run, gap = 0, inset = 0, className = '', children }) {
  if (run <= 1) return children
  return (
    <span
      className={`pointer-events-none absolute inset-y-0 left-0 z-[1] truncate ${className}`}
      style={{ width: `calc(${run * 100}% + ${(run - 1) * gap - inset}px)` }}
    >
      {children}
    </span>
  )
}
