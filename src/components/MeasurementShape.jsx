import { memo } from 'react'
import { angleArcPath, distance, polygonCentroid } from '../lib/geometry'
import { formatLength } from '../lib/units'
import { TYPE_INFO, describe } from '../lib/measure'
import { DEFAULT_BOX_OPACITY, FONT_FAMILY, RESIZE_DIRS, cropOf, fullImageRect, isMarkup, rectOf, resizeHandlePos, strokeOf, textMetricsOf } from '../lib/markup'
import { useImageUrl } from '../lib/images'
import { isLinkOnly, memoSummary } from '../lib/memo'
import { instLabelText, statusOf } from '../lib/instrument'
import { EQUIP_ICON, LINK_ICON, MEMO_ICON } from '../lib/boxKinds'
import { StatusGlyph } from './StatusMark'

function Label({ x, y, text, sub, color }) {
  return (
    <g pointerEvents="none">
      <text
        x={x}
        y={y}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize="13"
        fontWeight="700"
        fill={color}
        stroke="white"
        strokeWidth="4"
        paintOrder="stroke"
        strokeLinejoin="round"
      >
        {text}
      </text>
      {sub && (
        <text
          x={x}
          y={y + 16}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize="11"
          fill={color}
          stroke="white"
          strokeWidth="3.5"
          paintOrder="stroke"
          strokeLinejoin="round"
        >
          {sub}
        </text>
      )}
    </g>
  )
}

function SmallLabel({ x, y, text, color }) {
  return (
    <text
      x={x}
      y={y}
      textAnchor="middle"
      dominantBaseline="middle"
      fontSize="10.5"
      fill={color}
      stroke="white"
      strokeWidth="3"
      paintOrder="stroke"
      strokeLinejoin="round"
      pointerEvents="none"
    >
      {text}
    </text>
  )
}

// 선 방향에 수직으로 살짝 띄운 라벨 위치
function offsetLabel(a, b, dist = 14) {
  const mx = (a.x + b.x) / 2
  const my = (a.y + b.y) / 2
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
  let nx = -(b.y - a.y) / len
  let ny = (b.x - a.x) / len
  if (ny > 0) {
    nx = -nx
    ny = -ny
  }
  return { x: mx + nx * dist, y: my + ny * dist }
}

// cropping: 사진 자르기 중 (원본 전체를 흐리게 보여 주고 자르기 손잡이 표시)
// exporting: PDF 저장용. 사진은 따로 넣으므로 테두리만 그림
function MeasurementShape({ m, zoom, mmPerPt, unit, selected, showHandles, showResize, noResize, draft, closeHint, endHint, cropping, exporting }) {
  // noResize: 여러 개를 고른 동안에는 크기 손잡이를 숨김 (잡으면 함께 옮기기)
  if (m.type === 'image') return <ImageShape m={m} zoom={zoom} selected={selected && (!noResize || cropping)} showHandles={showHandles} cropping={cropping} exporting={exporting} />
  if (isMarkup(m.type)) return <MarkupShape m={m} zoom={zoom} selected={selected && !noResize} showHandles={showHandles} showResize={showResize} draft={draft} />
  const color = m.color ?? TYPE_INFO[m.type].color // 분류가 있으면 분류 색
  const pts = m.points.map((p) => ({ x: p.x * zoom, y: p.y * zoom }))
  const strokeWidth = selected ? 3 : 2
  const dash = draft ? '6 4' : undefined
  const common = { stroke: color, strokeWidth, strokeDasharray: dash, strokeLinecap: 'round', strokeLinejoin: 'round' }

  let body = null
  let label = null
  const info = draft && m.type === 'calibrate' ? { main: '' } : m.type === 'calibrate' ? { main: m.label } : describe(m, mmPerPt, unit)

  if (m.type === 'length' && pts.length > 2) {
    // 여러 구간: 구간마다 작은 길이, 마지막 점 옆에 총 길이
    const last = pts[pts.length - 1]
    const prev = pts[pts.length - 2]
    body = (
      <>
        <polyline points={pts.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" {...common} />
        <EndTick p={pts[0]} q={pts[1]} color={color} />
        <EndTick p={last} q={prev} color={color} />
      </>
    )
    const segLabels = mmPerPt
      ? pts.slice(1).map((b, i) => {
          const a = pts[i]
          const lp = offsetLabel(a, b, 10)
          return (
            <SmallLabel key={i} {...lp} color={color} text={formatLength(distance(m.points[i], m.points[i + 1]), mmPerPt, unit)} />
          )
        })
      : null
    const dx = last.x - prev.x
    const dy = last.y - prev.y
    const len = Math.hypot(dx, dy) || 1
    label = (
      <>
        {segLabels}
        <Label x={last.x + (dx / len) * 18} y={last.y + (dy / len) * 18 - 4} text={info.main ? `총 ${info.main}` : ''} color={color} />
      </>
    )
  } else if (m.type === 'length' || m.type === 'calibrate') {
    const [a, b] = pts
    if (b) {
      body = (
        <>
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} {...common} />
          <EndTick p={a} q={b} color={color} />
          <EndTick p={b} q={a} color={color} />
        </>
      )
      const lp = offsetLabel(a, b)
      if (info.main) label = <Label {...lp} text={info.main} color={color} />
    }
  } else if (m.type === 'area') {
    const d = pts.map((p) => `${p.x},${p.y}`).join(' ')
    const closed = !draft || closeHint
    body =
      pts.length >= 3 && closed ? (
        <polygon points={d} fill={color} fillOpacity={selected ? 0.25 : 0.15} {...common} />
      ) : (
        <>
          {pts.length >= 3 && <polygon points={d} fill={color} fillOpacity={0.08} stroke="none" />}
          <polyline points={d} fill="none" {...common} />
        </>
      )
    if (pts.length >= 3) {
      const c = polygonCentroid(pts)
      label = <Label x={c.x} y={c.y} text={info.main} sub={info.sub} color={color} />
    }
  } else if (m.type === 'angle') {
    const [a, v, b] = pts
    if (v) {
      body = <polyline points={[a, v, b].filter(Boolean).map((p) => `${p.x},${p.y}`).join(' ')} fill="none" {...common} />
      if (b) {
        const r = Math.min(30, Math.hypot(a.x - v.x, a.y - v.y) * 0.6, Math.hypot(b.x - v.x, b.y - v.y) * 0.6)
        const arc = angleArcPath(a, v, b, Math.max(r, 8))
        const lr = Math.max(r, 8) + 22
        body = (
          <>
            {body}
            <path d={arc.d} fill="none" stroke={color} strokeWidth={1.5} />
          </>
        )
        label = (
          <Label
            x={v.x + Math.cos(arc.midAngle) * lr}
            y={v.y + Math.sin(arc.midAngle) * lr}
            text={info.main}
            color={color}
          />
        )
      }
    }
  }

  return (
    <g data-shape={draft ? undefined : m.id} style={{ cursor: showHandles ? 'pointer' : undefined }}>
      {/* 클릭하기 쉽게 투명한 굵은 선 */}
      {!draft && showHandles && m.type !== 'area' && (
        <polyline
          points={pts.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="none"
          stroke="transparent"
          strokeWidth={12}
        />
      )}
      {body}
      {label}
      {pts.map((p, i) => (
        <circle
          key={i}
          cx={p.x}
          cy={p.y}
          r={showHandles ? 5 : draft ? 3 : 2.5}
          fill={showHandles ? 'white' : color}
          stroke={color}
          strokeWidth={showHandles ? 2 : 0}
          data-handle={showHandles ? '' : undefined}
          data-id={m.id}
          data-index={i}
          style={{ cursor: showHandles ? 'move' : undefined }}
        />
      ))}
      {closeHint && <circle cx={pts[0].x} cy={pts[0].y} r={9} fill="none" stroke={color} strokeWidth={2} />}
      {endHint && (
        <circle cx={pts[pts.length - 1].x} cy={pts[pts.length - 1].y} r={9} fill="none" stroke={color} strokeWidth={2} />
      )}
    </g>
  )
}

// 치수선 끝의 짧은 수직 표시
function EndTick({ p, q, color }) {
  const len = Math.hypot(q.x - p.x, q.y - p.y) || 1
  const nx = (-(q.y - p.y) / len) * 6
  const ny = ((q.x - p.x) / len) * 6
  return <line x1={p.x - nx} y1={p.y - ny} x2={p.x + nx} y2={p.y + ny} stroke={color} strokeWidth={2} />
}

// 마크업: 형광펜, 텍스트 상자, 펜, 도형(사각형·원), 화살표. 굵기와 글자 크기는 도면과 함께 확대됩니다.
function MarkupShape({ m, zoom, selected, showHandles, showResize, draft }) {
  const color = m.color ?? TYPE_INFO[m.type].color
  const pts = m.points.map((p) => ({ x: p.x * zoom, y: p.y * zoom }))
  const sw = Math.max(0.75, strokeOf(m) * zoom)
  let body = null
  let bounds = null
  let handles = false
  let resizable = false
  let textResizable = false // 텍스트 상자는 좌우 손잡이로 너비만 조절 (줄이면 자동 줄바꿈)

  if (m.type === 'highlight' || m.type === 'rect') {
    const r = rectOf(pts[0], pts[1] ?? pts[0])
    bounds = r
    resizable = true
    body =
      m.type === 'highlight' ? (
        <rect x={r.x} y={r.y} width={r.w} height={r.h} fill={color} fillOpacity={0.38} style={{ mixBlendMode: 'multiply' }} />
      ) : m.shape === 'ellipse' ? (
        <ellipse cx={r.x + r.w / 2} cy={r.y + r.h / 2} rx={r.w / 2} ry={r.h / 2} fill="transparent" stroke={color} strokeWidth={sw} />
      ) : (
        <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="transparent" stroke={color} strokeWidth={sw} />
      )
  } else if (m.type === 'memo') {
    // 메모 범위: 평소엔 아주 옅게 (마우스를 올리면 index.css 에서 조금 진하게)
    const r = rectOf(pts[0], pts[1] ?? pts[0])
    bounds = r
    resizable = true
    const link = isLinkOnly(m)
    const s = 16
    const ix = r.x + r.w - s - 3
    const iy = r.y + 3
    body = (
      <>
        <title>{memoSummary(m) || (link ? '연결된 도면 열기' : '메모 열기')}</title>
        <rect
          className={draft ? undefined : 'memo-area'}
          x={r.x}
          y={r.y}
          width={r.w}
          height={r.h}
          rx={3}
          fill={color}
          fillOpacity={draft ? 0.12 : undefined}
          stroke={color}
          strokeWidth={1.2}
          strokeDasharray="5 3"
        />
        {/* 계기 카드: 범위 위에 이름표 (기본 Description, 없으면 Tag. No / 카드에서 Tag. No·숨김 고름, 오른쪽 목록에서 모두 숨기기) */}
        {!draft && instLabelText(m.inst) && (
          <text
            className="inst-label"
            x={r.x + (m.inst?.issue ? 9 : 1)}
            y={r.y - 4}
            fontSize="11"
            fontWeight="700"
            fill={color}
            stroke="white"
            strokeWidth="3"
            paintOrder="stroke"
            strokeLinejoin="round"
            pointerEvents="none"
          >
            {instLabelText(m.inst)}
          </text>
        )}
        {/* 이슈 체크가 켜진 Equipment: 왼쪽 위 빨간 ! (화면 크기와 관계없이 박스 크기에 맞춰 조금 작게) */}
        {!draft && m.inst?.issue && (
          <g className="inst-issue" pointerEvents="none">
            <circle cx={r.x} cy={r.y} r={7} fill="#dc2626" stroke="white" strokeWidth={1.5} />
            <path d={`M${r.x} ${r.y - 3.6}v4.2M${r.x} ${r.y + 3.2}v.1`} stroke="white" strokeWidth={2} strokeLinecap="round" />
          </g>
        )}
        {/* Equipment 상태 모양 (왼쪽 아래 안쪽): 색을 구분하기 어려워도 상태를 알아보게. 모양은 목록·카드와 같음 */}
        {!draft && m.inst && r.w > 18 && r.h > 18 && (
          <g className="inst-status" pointerEvents="none" transform={`translate(${r.x + 3} ${r.y + r.h - 14})`}>
            <rect x={-1} y={-1} width={13} height={13} rx={3} fill="white" fillOpacity={0.85} />
            <StatusGlyph shape={statusOf(m.inst.status).shape} color={statusOf(m.inst.status).color} />
          </g>
        )}
        {!draft && r.w > s + 6 && r.h > s + 6 && (
          <g className="memo-icon" pointerEvents="none">
            <rect x={ix} y={iy} width={s} height={s} rx={3} fill={color} />
            {/* 종류별 아이콘 = 툴바 단추와 같은 모양 (24 칸을 12 로 줄여 가운데에) */}
            <path
              d={m.inst ? EQUIP_ICON : link ? LINK_ICON : MEMO_ICON}
              transform={`translate(${ix + 2} ${iy + 2}) scale(0.5)`}
              stroke="white"
              strokeWidth={2.6}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </g>
        )}
      </>
    )
  } else if (m.type === 'arrow') {
    const [a, b] = pts
    if (b) {
      handles = true
      const ang = Math.atan2(b.y - a.y, b.x - a.x)
      const head = Math.max(8, sw * 5)
      const p1 = { x: b.x - head * Math.cos(ang - 0.45), y: b.y - head * Math.sin(ang - 0.45) }
      const p2 = { x: b.x - head * Math.cos(ang + 0.45), y: b.y - head * Math.sin(ang + 0.45) }
      body = (
        <>
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={Math.max(12, sw * 4)} />
          <line x1={a.x} y1={a.y} x2={b.x - Math.cos(ang) * head * 0.6} y2={b.y - Math.sin(ang) * head * 0.6} stroke={color} strokeWidth={sw} strokeLinecap="round" />
          <polygon points={`${b.x},${b.y} ${p1.x},${p1.y} ${p2.x},${p2.y}`} fill={color} />
        </>
      )
    }
  } else if (m.type === 'pen') {
    const d = pts.map((p) => `${p.x},${p.y}`).join(' ')
    body = (
      <>
        <polyline points={d} fill="none" stroke="transparent" strokeWidth={Math.max(12, sw * 4)} strokeLinecap="round" strokeLinejoin="round" />
        <polyline points={d} fill="none" stroke={color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
      </>
    )
  } else if (m.type === 'text') {
    const size = m.fontSize ?? 13
    const box = textMetricsOf(m)
    const x = pts[0].x
    const y = pts[0].y
    bounds = { x, y, w: box.width * zoom, h: box.height * zoom }
    textResizable = true
    // 정렬: 왼쪽(기본) / 가운데 / 오른쪽
    const align = m.align ?? 'left'
    const tx = align === 'center' ? x + (box.width * zoom) / 2 : align === 'right' ? x + (box.width - box.pad) * zoom : x + box.pad * zoom
    const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start'
    body = (
      <>
        <rect x={x} y={y} width={box.width * zoom} height={box.height * zoom} fill="white" fillOpacity={m.boxOpacity ?? DEFAULT_BOX_OPACITY} stroke={color} strokeWidth={Math.max(0.75, 0.8 * zoom)} rx={2 * zoom} />
        <text fontSize={size * zoom} fontFamily={FONT_FAMILY} fill={color} textAnchor={anchor}>
          {box.lines.map((line, i) => (
            <tspan key={i} x={tx} y={y + (box.pad + box.lineHeight * i + size * 1.02) * zoom} xmlSpace="preserve">
              {line || ' '}
            </tspan>
          ))}
        </text>
      </>
    )
  }

  return (
    <g data-shape={draft ? undefined : m.id} data-type={m.type} style={{ cursor: showHandles ? (m.type === 'memo' ? 'pointer' : 'move') : undefined }} opacity={draft ? 0.8 : 1}>
      {body}
      {/* 선택한 사각형·형광펜: 모서리와 변의 손잡이로 크기 조절. 텍스트는 좌우 변 전체를 잡아 너비 조절 */}
      {(showHandles || showResize) && selected && textResizable && !draft &&
        ['w', 'e'].map((dir) => (
          <rect
            key={`edge-${dir}`}
            x={(dir === 'w' ? bounds.x : bounds.x + bounds.w) - 6}
            y={bounds.y}
            width={12}
            height={bounds.h}
            fill="transparent"
            data-handle=""
            data-id={m.id}
            data-resize={dir}
            style={{ cursor: 'ew-resize' }}
          />
        ))}
      {(showHandles || showResize) &&
        selected &&
        (resizable || textResizable) &&
        !draft &&
        (textResizable ? ['w', 'e'] : RESIZE_DIRS).map((dir) => {
          const p = resizeHandlePos(bounds, dir)
          const common = { 'data-handle': '', 'data-id': m.id, 'data-resize': dir, style: { cursor: `${dir}-resize` } }
          return (
            <g key={dir}>
              {/* 눈에 보이는 손잡이보다 넓게 잡히도록 (터치·트랙패드) */}
              <rect x={p.x - 10} y={p.y - 10} width={20} height={20} fill="transparent" {...common} />
              <rect x={p.x - 5} y={p.y - 5} width={10} height={10} fill="white" stroke="#2563eb" strokeWidth={1.5} {...common} />
            </g>
          )
        })}
      {showHandles &&
        handles &&
        !draft &&
        pts.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={5} fill="white" stroke={color} strokeWidth={2} data-handle="" data-id={m.id} data-index={i} style={{ cursor: 'crosshair' }} />
        ))}
    </g>
  )
}

// 사진. points 두 점은 보이는(잘라 낸) 부분의 사각형, crop 은 원본에서 보이는 부분(0~1)
function ImageShape({ m, zoom, selected, showHandles, cropping, exporting }) {
  const url = useImageUrl(m.imageId)
  const r0 = rectOf(m.points[0], m.points[1] ?? m.points[0])
  const r = { x: r0.x * zoom, y: r0.y * zoom, w: r0.w * zoom, h: r0.h * zoom }
  const c = cropOf(m)
  const iw = m.imgW || 1
  const ih = m.imgH || 1
  const full = fullImageRect(r, c)
  const sw = Math.max(0.75, strokeOf(m) * zoom)
  const border = m.border && <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke={m.color ?? '#111827'} strokeWidth={sw} pointerEvents="none" />
  if (exporting) return border || null

  const picture = (rect, viewBox, opacity) =>
    url ? (
      <svg x={rect.x} y={rect.y} width={Math.max(rect.w, 0.01)} height={Math.max(rect.h, 0.01)} viewBox={viewBox} preserveAspectRatio="none" overflow="hidden" opacity={opacity}>
        <image href={url} width={iw} height={ih} preserveAspectRatio="none" />
      </svg>
    ) : null
  const handles = (showHandles || cropping) && selected
  return (
    <g data-shape={m.id} data-type="image" style={{ cursor: showHandles ? 'move' : undefined }}>
      {/* 자르는 중: 잘려 나간 부분도 흐리게 보여 줌 */}
      {cropping && picture(full, `0 0 ${iw} ${ih}`, 0.35)}
      {cropping && <rect x={full.x} y={full.y} width={full.w} height={full.h} fill="none" stroke="#64748b" strokeDasharray="4 3" strokeWidth={1} pointerEvents="none" />}
      {/* 클릭이 잘 잡히도록 (사진을 불러오는 동안에는 회색 상자) */}
      <rect x={r.x} y={r.y} width={r.w} height={r.h} fill={url ? 'transparent' : '#e2e8f0'} />
      {!url && (
        <text x={r.x + r.w / 2} y={r.y + r.h / 2} textAnchor="middle" dominantBaseline="middle" fontSize={12} fill="#64748b" fontFamily={FONT_FAMILY} pointerEvents="none">
          사진
        </text>
      )}
      {picture(r, `${c.x * iw} ${c.y * ih} ${c.w * iw} ${c.h * ih}`)}
      {border}
      {handles &&
        RESIZE_DIRS.map((dir) => {
          const p = resizeHandlePos(r, dir)
          const common = { 'data-handle': '', 'data-id': m.id, 'data-resize': dir, 'data-crop': cropping ? '' : undefined, style: { cursor: `${dir}-resize` } }
          return (
            <g key={dir}>
              <rect x={p.x - 10} y={p.y - 10} width={20} height={20} fill="transparent" {...common} />
              {cropping ? <CropMark p={p} dir={dir} {...common} /> : <rect x={p.x - 5} y={p.y - 5} width={10} height={10} fill="white" stroke="#2563eb" strokeWidth={1.5} {...common} />}
            </g>
          )
        })}
    </g>
  )
}

// 자르기 손잡이: 모서리는 ㄱ자, 변은 짧은 막대 (검은 선에 흰 테두리)
function CropMark({ p, dir, ...rest }) {
  const L = 12
  let d
  if (dir.length === 2) {
    const sx = dir.includes('w') ? 1 : -1
    const sy = dir.includes('n') ? 1 : -1
    d = `M${p.x} ${p.y + sy * L}L${p.x} ${p.y}L${p.x + sx * L} ${p.y}`
  } else if (dir === 'n' || dir === 's') d = `M${p.x - L} ${p.y}L${p.x + L} ${p.y}`
  else d = `M${p.x} ${p.y - L}L${p.x} ${p.y + L}`
  return (
    <g {...rest}>
      <path d={d} fill="none" stroke="white" strokeWidth={6} strokeLinecap="square" />
      <path d={d} fill="none" stroke="#111827" strokeWidth={3} strokeLinecap="square" />
    </g>
  )
}

// 측정값이 많을 때 바뀐 것만 다시 그림
export default memo(MeasurementShape)
