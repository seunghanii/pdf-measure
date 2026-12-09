import { createContext, useContext, useRef } from 'react'
import OfflineBadge from './OfflineBadge'
import { TOOLS, digitForTool } from '../lib/tools'
import { toggleSnap, useSnapEnabled } from '../lib/snapSetting'
import { MEMO_COLORS } from '../lib/memo'
import { MAX_ZOOM, MIN_ZOOM } from '../lib/zoom'
import { DEFAULT_BOX_OPACITY, HIGHLIGHT_COLORS, IMAGE_BORDER_COLORS, IMAGE_BORDER_WIDTHS, MARKUP_COLORS, SHAPES, STROKE_TYPES, STROKE_WIDTHS, TEXT_SIZES } from '../lib/markup'


import { BOX_TOOLS, LINK_ICON, MEMO_ICON } from '../lib/boxKinds'
import ToolTips from './ToolTip'
import { MODES } from '../lib/workMode'

// 맥은 Cmd(⌘), 그 밖은 Ctrl
const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl+'

function Icon({ d }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  )
}

export default function Toolbar({
  pdfDoc,
  pageNum,
  setPageNum,
  zoom,
  setZoom,
  onFit,
  canUndo,
  onUndo,
  canRedo,
  onRedo,
  mode, // 작업 모드 'view' | 'equip' | 'measure' | 'markup' (lib/workMode.js)
  onMode,
  styleBar, // 마크업 설정 바 내용 (없으면 안 보임) { kind, title, style, onChange, showStroke, showShape, imageActions, memoActions }
  styleDocked, // 오른쪽 목록이 열려 있어 설정 바를 거기 붙임 (넓은 화면에서는 여기 띄우지 않음)
  onSave,
  onRevision, // 도면 개정 창 열기 (개정판으로 바꾸기·예전 판)
  revLabel, // 지금 판 이름 (바꾼 적 있을 때)
  saving,
  syncStatus, // 서버 저장 상태: 'saved' | 'saving' | 'error' (로그인했을 때만)
  right, // 홈 화면 오른쪽 (계정)
  left, // 홈 화면 로고 옆 (홈 안 화면 고르기)
}) {
  const numPages = pdfDoc?.numPages ?? 0
  const headerRef = useRef(null)

  return (
    <header ref={headerRef} className="relative z-20 border-b border-ink-200 bg-surface">
      <ToolTips rootRef={headerRef} />
      {/* 좁은 화면(폰·세로 아이패드)에서는 줄을 바꾸지 않고 한 줄로 옆으로 밀어 봄 */}
      <div className="no-scrollbar flex flex-wrap items-center gap-x-2.5 gap-y-2 px-3 py-2 max-lg:flex-nowrap max-lg:overflow-x-auto max-lg:overscroll-x-contain max-lg:*:shrink-0">
      {/* 도면을 볼 때는 로고·앱 이름 없이 도구만 */}
      {!pdfDoc && (
        <div className="flex items-center gap-2">
          <Logo />
          <span className="hidden text-[15px] font-semibold tracking-tight text-ink-900 xl:inline">JCP 도면 관리</span>
        </div>
      )}
      {!pdfDoc && left}

      {/* PDF 열기는 홈의 '도면 열기' 칸과 탭 줄 + 버튼에서 */}
      {pdfDoc && (
        <>
          {/* 가운데: 작업 모드 고르기 + 되돌리기 (도구는 왼쪽 세로 도구 줄 ToolRail) */}
          <div className="flex min-w-0 flex-1 items-center justify-center-safe gap-x-2.5 max-lg:flex-none max-lg:justify-start max-lg:*:shrink-0">
            <ModeSwitch mode={mode} onMode={onMode} />
            <div className="flex items-center gap-0.5" role="group" aria-label="되돌리기">
              <HistoryButton label="되돌리기" keys={`${MOD}Z`} onClick={onUndo} disabled={!canUndo} d="M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 010 11H11" />
              <HistoryButton label="다시 실행" keys={`${MOD}Shift+Z`} onClick={onRedo} disabled={!canRedo} d="M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 000 11H13" />
            </div>
          </div>

          <div className="flex items-center gap-2">
            {syncStatus && <OfflineBadge />}
            {syncStatus && <SyncBadge status={syncStatus} />}
            {/* 개정·내보내기: 아이콘만 (이름은 마우스를 올리면 뜸). 개정판 이름이 있으면 옆에 작게 */}
            <div className="flex items-center gap-0.5" role="group" aria-label="도면">
              {onRevision && (
                <button
                  className={`${ICON_BTN} gap-1 ${revLabel ? 'w-auto px-2' : ''}`}
                  onClick={onRevision}
                  aria-label="도면 개정"
                  data-tip={revLabel ? `도면 개정 · 지금 ${revLabel}` : '도면 개정: 새 판으로 바꾸기 · 예전 판 보기'}
                >
                  <Icon d="M4 12a8 8 0 0 1 14-5.3M20 4v4h-4M20 12a8 8 0 0 1-14 5.3M4 20v-4h4" />
                  {revLabel && <span className="text-xs font-semibold text-ink-700 tabular-nums">{revLabel}</span>}
                </button>
              )}
              <button
                className={`${ICON_BTN} disabled:opacity-50`}
                onClick={onSave}
                disabled={saving}
                aria-label={saving ? '내보내는 중…' : 'PDF 내보내기'}
                data-tip={saving ? '내보내는 중…' : 'PDF 내보내기 · 마크업과 측정을 그려 넣은 PDF'}
                data-key={`${MOD}S`}
              >
                {saving ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-ink-200 border-t-ink-600" aria-hidden="true" /> : <Icon d="M12 4v11M7 10l5 5 5-5M5 20h14" />}
              </button>
            </div>
            <span className="h-5 w-px bg-ink-200" aria-hidden="true" />
            {numPages > 1 && (
              <div className="flex items-center gap-1 text-sm">
                <SmallButton onClick={() => setPageNum(Math.max(1, pageNum - 1))} disabled={pageNum <= 1}>
                  ‹
                </SmallButton>
                <input
                  aria-label="쪽 번호"
                  inputMode="numeric"
                  className="w-10 rounded-md border border-ink-200 px-1 py-0.5 text-center tabular-nums pointer-coarse:py-1.5"
                  value={pageNum}
                  onChange={(e) => {
                    const n = Number(e.target.value)
                    if (n >= 1 && n <= numPages) setPageNum(n)
                  }}
                />
                <span className="text-ink-500">/ {numPages}</span>
                <SmallButton onClick={() => setPageNum(Math.min(numPages, pageNum + 1))} disabled={pageNum >= numPages}>
                  ›
                </SmallButton>
              </div>
            )}
            <div className="flex items-center gap-0.5 rounded-xl bg-ink-100 p-0.5 text-sm" role="group" aria-label="확대·축소">
              <SmallButton onClick={() => setZoom(Math.max(MIN_ZOOM, zoom / 1.25))} aria-label="축소" data-tip="축소" data-key="-">
                −
              </SmallButton>
              <span className="w-12 text-center font-medium text-ink-700 tabular-nums">{Math.round(zoom * 100)}%</span>
              <SmallButton onClick={() => setZoom(Math.min(MAX_ZOOM, zoom * 1.25))} aria-label="확대" data-tip="확대" data-key="+">
                +
              </SmallButton>
              <SmallButton onClick={onFit} aria-label="화면에 맞춤" data-tip="화면에 맞춤">
                <Icon d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
              </SmallButton>
            </div>
          </div>
        </>
      )}
      {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
      </div>
      {/* 마크업 설정 바: 오른쪽 목록이 열려 있으면 목록 맨 위에 붙고(도면을 가리지 않음), 닫혀 있거나 좁은 화면이면 툴바 아래에 떠서 보임 */}
      {pdfDoc && styleBar && (
        <div className={`absolute top-full left-1/2 z-20 mt-2 max-w-[calc(100%-1rem)] -translate-x-1/2 max-lg:w-max ${styleDocked ? 'lg:hidden' : ''}`}>
          <MarkupStyleBar {...styleBar} />
        </div>
      )}
    </header>
  )
}

// 앱 표시: 청사진 파랑 바탕에 흰 자 눈금
function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="h-7 w-7" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="var(--color-brand-600)" />
      <path d="M7 22.5L22.5 7l2.5 2.5L9.5 25z" fill="#fff" />
      <path d="M11.2 18.3l1.6 1.6M13.8 15.7l2.4 2.4M16.4 13.1l1.6 1.6M19 10.5l2.4 2.4" stroke="var(--color-brand-600)" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}

function SyncBadge({ status }) {
  const look = {
    saved: ['text-ink-400', '서버에 저장됨', 'M7 18a4 4 0 01-.5-8 6 6 0 0111.5 1.5A3.5 3.5 0 0117.5 18zM9.5 13.5l2 2 3.5-3.5'],
    saving: ['text-brand-600', '저장 중…', 'M7 18a4 4 0 01-.5-8 6 6 0 0111.5 1.5A3.5 3.5 0 0117.5 18z'],
    error: ['text-danger-600', '서버 저장 실패', 'M7 18a4 4 0 01-.5-8 6 6 0 0111.5 1.5A3.5 3.5 0 0117.5 18zM12 11v3M12 16.5v.01'],
  }[status]
  return (
    <span
      className={`flex items-center gap-1 text-xs whitespace-nowrap ${look[0]}`}
      title={status === 'error' ? '인터넷 연결을 확인하세요. 다음 변경 때 다시 저장을 시도해요.' : '측정값과 마크업은 자동으로 서버에 저장돼요'}
    >
      <Icon d={look[2]} />
      <span className="hidden min-[2000px]:inline">{look[1]}</span>
    </span>
  )
}

function SmallButton({ children, ...props }) {
  return (
    <button
      className="flex h-7 w-7 items-center justify-center rounded-[10px] text-base pointer-coarse:h-9 pointer-coarse:w-9 text-ink-600 transition-colors hover:bg-raised hover:text-ink-900 disabled:opacity-30 disabled:hover:bg-transparent"
      {...props}
    >
      {children}
    </button>
  )
}

// 자석 켜고 끄기: 켜져 있으면 도면 선의 끝점·교차점·선 위와 찍은 점에 붙음
function SnapButton({ rail }) {
  const on = useSnapEnabled()
  return (
    <button
      data-tip-side={rail ? 'right' : undefined}
      onClick={toggleSnap}
      aria-pressed={on}
      aria-label="자석"
      data-tip={on ? '자석 켜짐: 선 끝점·교차점·선 위에 붙어요. 누르면 꺼짐' : '자석 꺼짐: 누르면 선에 붙게 켜요'}
      data-key="S"
      className={[
        rail ? RAIL_BTN : 'flex select-none items-center gap-1.5 rounded-[10px] px-2 py-1.5 text-sm font-medium whitespace-nowrap xl:px-2.5 transition-colors pointer-coarse:px-3 pointer-coarse:py-2.5',
        on ? 'bg-snap-50 text-snap-600 ring-1 ring-snap-200 hover:bg-snap-100' : 'text-ink-500 hover:bg-ink-100 hover:text-ink-800',
      ].join(' ')}
    >
      <Icon d={on ? 'M6 4v8a6 6 0 0012 0V4h-4v8a2 2 0 01-4 0V4zM6 8h4M14 8h4' : 'M6 4v8a6 6 0 0012 0V4h-4v8a2 2 0 01-4 0V4zM3 3l18 18'} />
    </button>
  )
}

// 되돌리기·다시 실행
function HistoryButton({ label, keys, onClick, disabled, d }) {
  return (
    <button
      data-tip={label}
      data-key={keys}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-8 w-8 select-none items-center justify-center rounded-lg text-ink-600 transition-colors hover:bg-ink-100 hover:text-ink-900 disabled:text-ink-300 disabled:hover:bg-transparent pointer-coarse:h-10 pointer-coarse:w-10"
    >
      <Icon d={d} />
    </button>
  )
}

// 툴바 도구는 아이콘만 (이름표는 마우스를 올리거나 길게 누르면 바로 뜸, ToolTip.jsx)
function ToolButton({ t, active, onClick, rail }) {
  const digit = digitForTool(t.id)
  return (
    <button
      data-tip-side={rail ? 'right' : undefined}
      data-tip={t.label}
      data-key={digit ? `${digit} · ${t.key}` : t.key}
      aria-label={t.label}
      aria-keyshortcuts={t.key}
      aria-pressed={active}
      onClick={onClick}
      className={[
        rail ? RAIL_BTN : 'flex select-none items-center gap-1.5 rounded-[10px] px-2 py-1.5 text-sm font-medium whitespace-nowrap xl:px-2.5 transition-colors pointer-coarse:px-3 pointer-coarse:py-2.5',
        active
          ? t.accent === 'orange'
            ? 'bg-ref-500 text-white shadow-xs'
            : 'bg-brand-600 text-white shadow-xs'
          : rail
            ? 'text-ink-600 hover:bg-ink-100 hover:text-ink-900'
            : 'text-ink-600 hover:bg-raised hover:text-ink-900',
      ].join(' ')}
    >
      <Icon d={t.icon} />
    </button>
  )
}

// 텍스트 정렬 버튼: [값, 이름, 아이콘]
const ALIGN_BUTTONS = [
  ['left', '왼쪽', 'M4 6h16M4 10h10M4 14h16M4 18h10'],
  ['center', '가운데', 'M4 6h16M7 10h10M4 14h16M7 18h10'],
  ['right', '오른쪽', 'M4 6h16M10 10h10M4 14h16M10 18h10'],
]

// 마크업 색상, 선 굵기, 글자 크기, 텍스트 상자 배경 투명도
function MarkupStyle({ kind, title, style, onChange, showStroke, showShape, imageActions, memoActions }) {
  const barClass = useBarClass('gap-1')
  if (kind === 'memo') return <MemoStyle style={style} onChange={onChange} actions={memoActions} />
  if (kind === 'image') return <ImageStyle title={title === '선택한 마크업' ? '사진' : title} style={style} onChange={onChange} actions={imageActions} />
  const isHighlight = kind === 'highlight'
  const colors = isHighlight ? HIGHLIGHT_COLORS : MARKUP_COLORS
  const current = isHighlight ? style.highlightColor : style.color
  // 예전에 저장된 크기처럼 목록에 없는 값도 그대로 보이게
  const sizes = TEXT_SIZES.includes(style.fontSize) ? TEXT_SIZES : [...TEXT_SIZES, style.fontSize].sort((a, b) => a - b)
  const widths = STROKE_WIDTHS.includes(style.strokeWidth) ? STROKE_WIDTHS : [...STROKE_WIDTHS, style.strokeWidth].sort((a, b) => a - b)
  const transparency = Math.round((1 - (style.boxOpacity ?? DEFAULT_BOX_OPACITY)) * 100)
  return (
    <div className={barClass}>
      {title && <span className="mr-1.5 text-xs font-semibold whitespace-nowrap text-ink-700">{title}</span>}
      {(kind === 'rect' || showShape) && (
        <div className="mr-1.5 flex items-center rounded-md border border-ink-300 bg-surface" role="group" aria-label="도형 모양">
          {SHAPES.map(([value, label, d]) => (
            <button
              key={value}
              title={label}
              aria-pressed={(style.shape ?? 'rect') === value}
              onClick={() => onChange({ shape: value })}
              className={`flex h-6 items-center gap-1 px-1.5 text-xs pointer-coarse:h-8 pointer-coarse:px-2.5 font-medium whitespace-nowrap first:rounded-l last:rounded-r ${
                (style.shape ?? 'rect') === value ? 'bg-ink-800 text-surface' : 'text-ink-600 hover:bg-ink-100'
              }`}
            >
              <Icon d={d} />
              {label}
            </button>
          ))}
        </div>
      )}
      {colors.map((c) => (
        <button
          key={c}
          title="색상"
          onClick={() => onChange(isHighlight ? { highlightColor: c } : { color: c })}
          className={`h-5 w-5 shrink-0 rounded-full border pointer-coarse:h-7 pointer-coarse:w-7 border-black/10 ${current === c ? 'ring-2 ring-ink-700 ring-offset-1' : ''}`}
          style={{ background: c }}
        />
      ))}
      {(STROKE_TYPES.includes(kind) || showStroke) && (
        <label className="ml-2 flex items-center gap-1 text-xs text-ink-600" title="선 굵기 (pt). 화살촉은 굵기에 맞춰 커져요">
          굵기
          <select
            value={style.strokeWidth}
            onChange={(e) => onChange({ strokeWidth: Number(e.target.value) })}
            className="rounded-md border border-ink-300 bg-surface px-1 py-0.5 text-xs tabular-nums pointer-coarse:py-1.5"
          >
            {widths.map((n) => (
              <option key={n} value={n}>
                {Math.round(n * 100) / 100}
              </option>
            ))}
          </select>
          <svg viewBox="0 0 24 12" className="h-3 w-6" aria-hidden="true">
            <line x1="2" y1="6" x2="22" y2="6" stroke={style.color} strokeWidth={Math.min(10, Math.max(0.75, style.strokeWidth))} strokeLinecap="round" />
          </svg>
        </label>
      )}
      {kind === 'text' && (
        <>
          <label className="ml-2 flex items-center gap-1 text-xs text-ink-600" title="글자 크기 (pt)">
            크기
            <select
              value={style.fontSize}
              onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
              className="rounded-md border border-ink-300 bg-surface px-1 py-0.5 text-xs tabular-nums pointer-coarse:py-1.5"
            >
              {sizes.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <div className="ml-2 flex items-center rounded-md border border-ink-300 bg-surface" role="group" aria-label="정렬">
            {ALIGN_BUTTONS.map(([value, label, d]) => (
              <button
                key={value}
                title={`${label} 정렬`}
                aria-pressed={(style.textAlign ?? 'left') === value}
                onClick={() => onChange({ textAlign: value })}
                className={`flex h-6 w-6 items-center justify-center first:rounded-l pointer-coarse:h-8 pointer-coarse:w-8 last:rounded-r ${
                  (style.textAlign ?? 'left') === value ? 'bg-ink-800 text-surface' : 'text-ink-600 hover:bg-ink-100'
                }`}
              >
                <Icon d={d} />
              </button>
            ))}
          </div>
          <label className="ml-2 flex items-center gap-1 text-xs whitespace-nowrap text-ink-600" title="텍스트 상자 배경 투명도 (100% = 배경 없음)">
            배경 투명도
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value={transparency}
              onChange={(e) => onChange({ boxOpacity: 1 - Number(e.target.value) / 100 }, { live: true })}
              className="w-20 accent-ink-700"
            />
            <span className="w-8 text-right tabular-nums">{transparency}%</span>
          </label>
        </>
      )}
    </div>
  )
}

// 사진 설정: 자르기, 테두리(켜고 끄기·색·굵기), 숨기기
function ImageStyle({ title, style, onChange, actions }) {
  const on = !!style.imageBorder
  const widths = IMAGE_BORDER_WIDTHS.includes(style.imageBorderWidth)
    ? IMAGE_BORDER_WIDTHS
    : [...IMAGE_BORDER_WIDTHS, style.imageBorderWidth].sort((a, b) => a - b)
  const btn = (active) =>
    `flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap pointer-coarse:py-1.5 ${
      active ? 'bg-ink-800 text-surface' : 'text-ink-700 ring-1 ring-ink-300 hover:bg-ink-100'
    }`
  return (
    <div className={useBarClass('gap-1.5')}>
      <span className="mr-1 text-xs font-semibold whitespace-nowrap text-ink-700">{title}</span>
      {actions && (
        <>
          <button
            className={btn(actions.cropping)}
            onClick={actions.onToggleCrop}
            aria-pressed={actions.cropping}
            title={actions.cropping ? '자르기 끝내기 (Enter 또는 Esc)' : '자르기: 테두리의 검은 손잡이를 끌어 필요한 부분만 남겨요 (사진 더블클릭도 돼요)'}
          >
            <Icon d="M6 2v14a2 2 0 002 2h14M2 6h14a2 2 0 012 2v14" />
            {actions.cropping ? '자르기 끝' : '자르기'}
          </button>
          {actions.cropped && (
            <button className={btn(false)} onClick={actions.onResetCrop} title="자르기 전의 사진 전체로 되돌리기">
              원래대로
            </button>
          )}
        </>
      )}
      <span className="mx-1 h-4 w-px bg-ink-200" />
      <button className={btn(on)} onClick={() => onChange({ imageBorder: !on })} aria-pressed={on} title="사진 테두리 켜고 끄기">
        <Icon d="M4 4h16v16H4z" />
        테두리 {on ? '켬' : '끔'}
      </button>
      {on && (
        <>
          {IMAGE_BORDER_COLORS.map((c) => (
            <button
              key={c}
              title="테두리 색"
              onClick={() => onChange({ imageBorderColor: c })}
              className={`h-5 w-5 shrink-0 rounded-full border pointer-coarse:h-7 pointer-coarse:w-7 border-black/15 ${style.imageBorderColor === c ? 'ring-2 ring-ink-700 ring-offset-1' : ''}`}
              style={{ background: c }}
            />
          ))}
          <label className="ml-1 flex items-center gap-1 text-xs text-ink-600" title="테두리 굵기 (pt)">
            굵기
            <select
              value={style.imageBorderWidth}
              onChange={(e) => onChange({ imageBorderWidth: Number(e.target.value) })}
              className="rounded-md border border-ink-300 bg-surface px-1 py-0.5 text-xs tabular-nums pointer-coarse:py-1.5"
            >
              {widths.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {actions && (
        <>
          <span className="mx-1 h-4 w-px bg-ink-200" />
          <button className={btn(false)} onClick={actions.onHide} title="화면과 저장한 PDF에서 숨기기 (오른쪽 목록의 눈 아이콘으로 다시 보여요)">
            <Icon d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.9 5.1A9.8 9.8 0 0112 5c5 0 9 4.5 10 7a13 13 0 01-3.2 4.3M6.2 6.2A13 13 0 002 12c1 2.5 5 7 10 7a9.6 9.6 0 004.1-.9" />
            숨기기
          </button>
        </>
      )}
    </div>
  )
}

// 박스 설정: 새로 그릴 박스 색(종류는 툴바 메모·링크·Equipment 단추로 고름). 선택했을 때는 메모 열기·도면 연결
function MemoStyle({ style, onChange, actions }) {
  const btn = (active) =>
    `flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap pointer-coarse:py-1.5 ${
      active ? 'bg-ink-800 text-surface' : 'text-ink-700 ring-1 ring-ink-300 hover:bg-ink-100'
    }`
  const kind = style.memoKind ?? 'note'
  const title = actions ? '박스' : kind === 'inst' ? 'Equipment 박스' : kind === 'link' ? '링크 박스' : '메모 박스'
  return (
    <div className={useBarClass('gap-1.5')}>
      <span className="mr-1 text-xs font-semibold whitespace-nowrap text-ink-700">{title}</span>
      {actions ? (
        <>
          <button className={btn(false)} onClick={actions.onOpen} title="메모장 열기 (박스를 두 번 눌러도 돼요)">
            <Icon d={MEMO_ICON} />
            메모 열기
          </button>
          <button className={btn(false)} onClick={actions.onLink} title="관련 도면(Hook-up, 데이터시트 …) 연결">
            <Icon d={LINK_ICON} />
            {actions.linked ? '도면 더 연결' : '도면 연결'}
          </button>
        </>
      ) : kind === 'inst' ? (
        <span className="text-xs whitespace-nowrap text-ink-500">Tag. No·Description·Type·상태 칸이 있는 박스. 상태에 따라 색이 바뀌어요</span>
      ) : (
        <span className="text-xs whitespace-nowrap text-ink-500">
          {kind === 'link' ? '박스를 누르면 연결한 도면이나 박스로 가요' : '박스를 누르면 메모장이 열려요 (제목·목록·표, 사진)'}
        </span>
      )}
      {(actions || kind !== 'inst') && <span className="mx-1 h-4 w-px bg-ink-200" />}
      {(actions || kind !== 'inst') && MEMO_COLORS.map((c) => (
        <button
          key={c}
          title="박스 색"
          onClick={() => onChange({ memoColor: c })}
          className={`h-5 w-5 shrink-0 rounded-full border pointer-coarse:h-7 pointer-coarse:w-7 border-black/10 ${style.memoColor === c ? 'ring-2 ring-ink-700 ring-offset-1' : ''}`}
          style={{ background: c }}
        />
      ))}
      {!actions && kind !== 'inst' && <span className="ml-1 hidden text-xs whitespace-nowrap text-ink-400 lg:inline">도면에서 끌어 박스를 그리세요</span>}
    </div>
  )
}

// 설정 바가 오른쪽 목록에 붙었는지 (붙으면 그림자 없이 줄바꿈해서 넓이에 맞춤)
const BarDock = createContext(false)
function useBarClass(gap) {
  const docked = useContext(BarDock)
  return docked
    ? `flex flex-wrap items-center ${gap} border-b border-ink-200 bg-ink-50 px-4 py-2.5 [&_span]:whitespace-normal`
    : `flex flex-wrap items-center ${gap} rounded-lg border border-ink-200 bg-surface/95 px-2.5 py-1.5 shadow-md backdrop-blur max-lg:max-w-full max-lg:flex-nowrap max-lg:overflow-x-auto max-lg:*:shrink-0 no-scrollbar pointer-coarse:py-2`
}

export function MarkupStyleBar({ docked = false, ...props }) {
  return (
    <BarDock.Provider value={docked}>
      <MarkupStyle {...props} />
    </BarDock.Provider>
  )
}

// 작업 모드 고르기 (보기 · Equipment · 측정 · 마크업)
function ModeSwitch({ mode, onMode }) {
  return (
    <div className="flex items-center gap-0.5 rounded-xl bg-ink-100 p-0.5" role="radiogroup" aria-label="작업 모드">
      {MODES.map((m) => {
        const on = mode === m.id
        return (
          <button
            key={m.id}
            role="radio"
            aria-checked={on}
            data-tip={m.hint}
            onClick={() => onMode(m.id)}
            className={[
              'rounded-[10px] px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors pointer-coarse:px-4 pointer-coarse:py-2.5 max-sm:px-2',
              // 진한 파랑은 고른 도구(왼쪽 도구 줄)에만. 모드는 홈 화면 고르기와 같은 떠 있는 칸
              on ? 'bg-raised text-ink-900 shadow-xs' : 'text-ink-500 hover:bg-raised/60 hover:text-ink-900',
            ].join(' ')}
          >
            {m.label}
          </button>
        )
      })}
    </div>
  )
}

// 왼쪽 세로 도구 줄: 어느 모드에서나 선택·이동·글자 복사, 그 아래 지금 모드의 도구
export function ToolRail({ mode, tool, setTool, markupStyle, onChangeMarkupStyle, onInsertImage }) {
  const railRef = useRef(null)
  const memoKind = markupStyle?.memoKind ?? 'note'
  const pick = (id) => setTool(id)
  const tools = (ids) => ids.map((id) => TOOLS.find((t) => t.id === id))
  return (
    <nav
      ref={railRef}
      aria-label="도구"
      className="no-scrollbar z-10 flex w-12 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-ink-200 bg-surface py-2 pointer-coarse:w-14"
    >
      <ToolTips rootRef={railRef} />
      {tools(['select', 'pan', 'textcopy']).map((t) => (
        <ToolButton key={t.id} t={t} rail active={tool === t.id} onClick={() => pick(t.id)} />
      ))}
      {mode !== 'view' && <div className="my-1 h-px w-6 shrink-0 bg-ink-200" />}
      {mode === 'equip' &&
        [...BOX_TOOLS].reverse().map((t) => (
          <ToolButton
            key={t.id}
            t={t}
            rail
            active={tool === 'memo' && memoKind === t.kind}
            onClick={() => {
              setTool('memo')
              if (memoKind !== t.kind) onChangeMarkupStyle({ memoKind: t.kind })
            }}
          />
        ))}
      {mode === 'measure' && (
        <>
          {tools(['length', 'area', 'angle']).map((t) => (
            <ToolButton key={t.id} t={t} rail active={tool === t.id} onClick={() => pick(t.id)} />
          ))}
          <SnapButton rail />
        </>
      )}
      {mode === 'markup' && (
        <>
          {tools(['highlight', 'text', 'pen', 'rect', 'arrow']).map((t) => (
            <ToolButton key={t.id} t={t} rail active={tool === t.id} onClick={() => pick(t.id)} />
          ))}
          <button
            data-tip="사진 넣기 · 복사한 사진은 Ctrl+V, 사진 파일을 도면에 끌어다 놓아도 돼요"
            data-tip-side="right"
            data-key="I"
            aria-label="사진 넣기"
            onClick={onInsertImage}
            className={RAIL_BTN + ' text-ink-600 hover:bg-ink-100 hover:text-ink-900'}
          >
            <Icon d="M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5h.01" />
          </button>
        </>
      )}
    </nav>
  )
}

// 툴바의 아이콘만 있는 단추 (테두리 없이, 올리면 옅은 회색)
const ICON_BTN = 'flex h-8 w-8 shrink-0 select-none items-center justify-center rounded-lg text-ink-600 transition-colors hover:bg-ink-100 hover:text-ink-900 pointer-coarse:h-10 pointer-coarse:w-10'

const RAIL_BTN = 'flex h-9 w-9 shrink-0 select-none items-center justify-center rounded-[10px] transition-colors pointer-coarse:h-11 pointer-coarse:w-11'
