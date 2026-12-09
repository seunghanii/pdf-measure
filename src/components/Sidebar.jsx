import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { TYPE_INFO, describe } from '../lib/measure'
import { UNITS, calibrationInput, formatArea, formatLength, parseNumber } from '../lib/units'
import { isMarkup, kindName } from '../lib/markup'
import { CATEGORY_COLORS, CATEGORY_PRESETS, categoryTotals } from '../lib/categories'
import { listGroup, statusOf } from '../lib/instrument'
import { PANELS } from '../lib/workMode'
import { TRASH_DAYS, leftLabel } from '../lib/trash'
import { loadUncalHidden, saveUncalHidden } from '../lib/scalePanel'
import { loadFolded, saveFolded } from '../lib/sectionFold'
import { useInstLabelsOff } from '../lib/instLabels'
import { SIDEBAR_DEFAULT_W, clampSidebarWidth, setSidebarWidth, useSidebarWidth } from '../lib/sidebarWidth'
import StatusMark from './StatusMark'

export default function Sidebar({
  calibration,
  mmPerPt,
  unit,
  setUnit,
  measurements,
  pageNum,
  numPages, // 지금 PDF 쪽 수 (개정판에서 없어진 쪽의 항목 표시)
  selectedIds,
  onSelect,
  onDelete,
  onToggleHidden,
  onSetAllHidden,
  onRename,
  categories,
  activeCategory,
  onSetActiveCategory,
  onAddCategory,
  onUpdateCategory,
  onDeleteCategory,
  onAssignCategory,
  onClear,
  calibrating, // 지금 기준선 긋는 중 (기준 길이 도구)
  onStartCalibrate,
  onEditCalibration,
  onApplyRatio,
  onResetCalibration,
  fileName,
  top, // 맨 위 (도면 안 검색 창)
  onOpenInstruments, // ('list' | 'find') 계기 목록 창 열기
  collapsed, // 접힘: 숨기기만 함
  trash = [], // 휴지통 [{ item, at }]
  onRestore, // (ids) 되살리기
  onPurge, // (ids | undefined) 완전 삭제, 없으면 비우기
  panel = 'equip', // 보이는 탭 'equip' | 'measure' | 'markup' (작업 모드를 따라감)
  onPanel,
  styleBar, // 마크업 설정 바 (넓은 화면에서 탭 아래에 붙임)
}) {
  const [ratioText, setRatioText] = useState('100')
  const [showRatio, setShowRatio] = useState(false)
  // 축척 설정 창: 축척이 정해져 있으면 기본으로 접어 두고, 머리줄 버튼으로 열고 닫음
  const [scaleOpen, setScaleOpen] = useState(false)
  // 축척이 없을 때도 접을 수 있음 (접은 상태는 이 브라우저에 기억)
  const [uncalHidden, setUncalHidden] = useState(loadUncalHidden)
  const [folded, setFolded] = useState(loadFolded)
  const [sheetFull, setSheetFull] = useState(false) // 좁은 화면 시트 높이
  const toggleFold = (g) =>
    setFolded((list) => {
      const next = list.includes(g) ? list.filter((x) => x !== g) : [...list, g]
      saveFolded(next)
      return next
    })
  const scaleShown = mmPerPt ? scaleOpen : !uncalHidden
  const toggleScale = () => {
    if (mmPerPt) setScaleOpen((v) => !v)
    else {
      const hide = !uncalHidden
      saveUncalHidden(hide)
      setUncalHidden(hide)
      // 긋는 중에 접으면 기준선 긋기도 그만 (선택 도구로)
      if (hide && calibrating) onStartCalibrate()
    }
  }

  const measures = useMemo(() => measurements.filter((m) => !isMarkup(m.type)), [measurements])
  const markups = useMemo(() => measurements.filter((m) => listGroup(m) === 'markup'), [measurements])
  const boxes = useMemo(() => measurements.filter((m) => listGroup(m) === 'box'), [measurements])
  const [labelsOff, setLabelsOff] = useInstLabelsOff()
  const cards = useMemo(() => measurements.filter((m) => listGroup(m) === 'inst'), [measurements])
  const totals = useMemo(() => categoryTotals(measures, categories), [measures, categories])
  // 분류 줄을 누르면 그 분류 항목만 목록에 보여 줌 (null: 전체, '': 분류 없음)
  const [catFilter, setCatFilter] = useState(null)
  const filterOn = catFilter !== null && (catFilter === '' || categories.some((c) => c.id === catFilter))
  const catOf = (m) => (m.cat && categories.some((c) => c.id === m.cat) ? m.cat : '')
  const shownMeasures = useMemo(
    () => (filterOn ? measures.filter((m) => (m.cat && categories.some((c) => c.id === m.cat) ? m.cat : '') === catFilter) : measures),
    [filterOn, measures, catFilter, categories],
  )
  const selectedMeasureIds = measures.filter((m) => selectedIds.includes(m.id)).map((m) => m.id)

  const exportCsv = () => {
    const catName = new Map(categories.map((c) => [c.id, c.name]))
    const rows = [['이름', '분류', '종류', '쪽', '값', '둘레']]
    for (const m of measures) {
      const d = describe(m, mmPerPt, unit)
      rows.push([m.name, catName.get(m.cat) ?? '', kindName(m, TYPE_INFO), m.page, d.main, d.sub?.replace('둘레 ', '') ?? ''])
    }
    if (categories.length) {
      rows.push([], ['분류별 합계', '개수', '길이 합계', '면적 합계', '둘레 합계'])
      for (const c of [...categories, { id: '', name: '분류 없음' }]) {
        const t = totals.get(c.id)
        if (!t) continue
        rows.push([
          c.name,
          t.count,
          t.lengthCount ? formatLength(t.length, mmPerPt, unit) : '',
          t.areaCount ? formatArea(t.area, mmPerPt, unit) : '',
          t.areaCount ? formatLength(t.perimeter, mmPerPt, unit) : '',
        ])
      }
    }
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n')
    // 엑셀에서 한글이 깨지지 않도록 BOM 추가
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${fileName.replace(/\.pdf$/i, '') || '측정'}_측정결과.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  // 목록 줄마다 넘기는 함수는 늘 같은 것으로 (부모가 다시 그려져도 바뀌지 않은 줄은 다시 그리지 않게)
  const handlers = useRef(null)
  useLayoutEffect(() => {
    handlers.current = { onSelect, onDelete, onToggleHidden, onRename, onAssignCategory }
  })
  const rowActions = useMemo(
    () => ({
      onSelect: (m, additive) => handlers.current.onSelect(m, additive),
      onDelete: (id) => handlers.current.onDelete(id),
      onToggleHidden: (id) => handlers.current.onToggleHidden(id),
      onRename: (id, name) => handlers.current.onRename(id, name),
      onAssign: (id, catId) => handlers.current.onAssignCategory([id], catId),
    }),
    [],
  )
  const sidebarW = useSidebarWidth()
  const rowProps = { mmPerPt, unit, pageNum, numPages, selectedIds, onSetAllHidden, rowActions, categories }

  return (
    <aside
      className={`${collapsed ? 'hidden' : 'flex'} flex-col border-ink-200 bg-surface max-lg:absolute max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-30 max-lg:rounded-t-2xl max-lg:border-t max-lg:shadow-[0_-8px_28px_rgba(0,0,0,0.18)] ${
        sheetFull ? 'max-lg:h-[85%]' : 'max-lg:h-[45%]'
      } lg:relative lg:w-(--sb-w) lg:shrink-0 lg:border-l`}
      style={{ '--sb-w': `${clampSidebarWidth(sidebarW)}px` }}
    >
      {!collapsed && <ResizeHandle width={sidebarW} />}
      {/* 좁은 화면(아이패드 세로 등): 아래에서 올라오는 시트. 손잡이를 누르면 반쯤 ↔ 크게 */}
      <button
        onClick={() => setSheetFull((v) => !v)}
        aria-label={sheetFull ? '목록 작게' : '목록 크게'}
        className="flex w-full shrink-0 justify-center pt-2 pb-1 lg:hidden"
      >
        <span className="h-1.5 w-10 rounded-full bg-ink-300" />
      </button>
      {top}
      {/* 탭: 작업 모드를 바꾸면 그 탭으로 바뀌고, 여기서 직접 골라 볼 수도 있음 */}
      <div className="border-b border-ink-200 px-3 py-2">
      <div className="flex gap-0.5 rounded-xl bg-ink-100 p-0.5" role="tablist" aria-label="목록">
        {PANELS.map((p) => {
          const n = p.id === 'equip' ? cards.length + boxes.length : p.id === 'measure' ? measures.length : markups.length
          const on = panel === p.id
          return (
            <button
              key={p.id}
              role="tab"
              aria-selected={on}
              onClick={() => onPanel?.(p.id)}
              className={`flex min-w-0 flex-auto items-center justify-center gap-1 rounded-[10px] px-2 py-1 text-sm font-medium whitespace-nowrap transition-colors pointer-coarse:py-2.5 ${
                on ? 'bg-raised text-ink-900 shadow-xs' : 'text-ink-500 hover:bg-raised/60 hover:text-ink-800'
              }`}
            >
              <span className="truncate">{p.label}</span>
              <span className={`text-xs tabular-nums ${on ? 'text-ink-500' : 'text-ink-400'}`}>{n}</span>
            </button>
          )
        })}
      </div>
      </div>
      {styleBar && <div className="hidden lg:block">{styleBar}</div>}
      {/* 계기 카드: 목록 보기, 도면 글자에서 태그 찾기 */}
      {panel === 'equip' && (
      <div className="flex items-center gap-1.5 border-b border-ink-200 px-4 py-2">
        <span className="text-xs text-ink-500">모든 도면</span>
        {/* 좁아도 글자가 두 줄로 잘리지 않게 (줄 이름이 이미 Equipment 라서 단추는 '목록') */}
        <button onClick={() => onOpenInstruments?.('list')} className="ml-auto shrink-0 rounded-md bg-surface px-2 py-1 text-xs font-medium whitespace-nowrap text-ink-700 shadow-xs ring-1 ring-ink-200 transition-colors hover:bg-ink-50 hover:ring-ink-300 pointer-coarse:py-2" title="이 도면과 다른 도면의 Equipment 목록 열기">
          Equipment 목록
        </button>
        <button onClick={() => onOpenInstruments?.('find')} className="shrink-0 rounded-md bg-surface px-2 py-1 text-xs font-medium whitespace-nowrap text-ink-700 shadow-xs ring-1 ring-ink-200 transition-colors hover:bg-ink-50 hover:ring-ink-300 pointer-coarse:py-2" title="도면 글자에서 FT-1001 같은 Tag 를 찾아 Equipment 만들기">
          Tag 찾기
        </button>
      </div>
      )}
      {/* 축척 */}
      {panel === 'measure' && (
      <section className="border-b border-ink-200 p-4">
        <button
          onClick={toggleScale}
          aria-expanded={scaleShown}
          title={scaleShown ? '축척 설정 접기' : '축척 설정 펼치기'}
          className="-mx-2 -my-1 flex w-[calc(100%+1rem)] items-center gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-ink-50"
        >
          <h3 className="text-xs font-semibold tracking-wide text-ink-500">축척</h3>
          {mmPerPt ? (
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-ref-700 tabular-nums">
              {calibration.mode === 'ratio'
                ? `1 : ${calibration.ratio}`
                : `기준 ${calibrationInput(calibration).value} ${calibrationInput(calibration).unit}`}
              <span className="ml-1.5 font-normal text-ink-400">· {unit}</span>
            </span>
          ) : (
            <span className="min-w-0 flex-1 truncate text-sm text-ink-400">{calibrating ? '기준선 긋는 중…' : '기준 길이 없음'}</span>
          )}
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            className={`h-4 w-4 shrink-0 text-ink-400 transition-transform ${scaleShown ? 'rotate-180' : ''}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
        {!scaleShown ? null : mmPerPt ? (
          <div className="mt-2 rounded-lg bg-ref-50 p-3 ring-1 ring-ref-200">
            <div className="flex items-center justify-between gap-2">
              {calibration.mode === 'ratio' ? (
                <ValueEditor
                  key={calibration.ratio}
                  prefix="도면 축척 1 :"
                  value={calibration.ratio}
                  onCommit={(value) => onApplyRatio(value)}
                />
              ) : (
                <ValueEditor
                  key={`${calibrationInput(calibration).value}|${calibrationInput(calibration).unit}`}
                  prefix="기준"
                  value={calibrationInput(calibration).value}
                  unit={calibrationInput(calibration).unit}
                  onCommit={(value, u) => onEditCalibration({ value, unit: u })}
                />
              )}
              {calibration.mode === 'line' && (
                <EyeButton hidden={calibration.hidden} onClick={() => onToggleHidden('calibration')} label="기준선" />
              )}
            </div>
            <div className="mt-0.5 text-xs text-ref-700">
              {calibration.mode === 'line'
                ? `${calibration.page}쪽 기준선 · 숫자만 고치면 선은 그대로 두고 모든 값이 다시 계산돼요`
                : '숫자를 고치면 바로 다시 계산돼요. PDF가 실제 용지 크기로 저장된 경우에만 정확해요'}
            </div>
            <div className="mt-2 flex gap-3 text-xs">
              <button className="font-medium text-ref-700 hover:underline" onClick={onStartCalibrate}>
                {calibrating ? '선을 그어 주세요 · 다시 누르면 취소' : '선 다시 긋기'}
              </button>
              <button className="text-ink-500 hover:underline" onClick={onResetCalibration}>
                해제
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-2 rounded-lg bg-ink-50 p-3 text-sm">
            <p className="text-ink-600">
              먼저 <b className="text-ref-600">기준선 긋기</b>(C 키)로 치수를 아는 선을 그어 주세요.
            </p>
            <button
              className={`mt-2 w-full rounded-md px-3 py-1.5 text-sm font-semibold ${calibrating ? 'bg-ref-600 text-white ring-2 ring-ref-300' : 'bg-ref-500 text-white hover:bg-ref-600'}`}
              onClick={onStartCalibrate}
              aria-pressed={!!calibrating}
            >
              {calibrating ? '선을 그어 주세요 · 다시 누르면 취소' : '기준선 긋기'}
            </button>
            <button className="mt-2 text-xs text-ink-500 hover:underline" onClick={() => setShowRatio((v) => !v)}>
              또는 도면 축척(1:N)을 알고 있다면 →
            </button>
            {showRatio && (
              <form
                className="mt-2 flex items-center gap-1"
                onSubmit={(e) => {
                  e.preventDefault()
                  const n = parseNumber(ratioText)
                  if (n) onApplyRatio(n)
                }}
              >
                <span className="text-ink-600">1 :</span>
                <input
                  value={ratioText}
                  onChange={(e) => setRatioText(e.target.value)}
                  inputMode="decimal"
                  className="w-20 rounded-md border border-ink-300 px-2 py-1"
                />
                <button className="rounded-md bg-ink-700 px-2 py-1 text-xs text-surface">적용</button>
              </form>
            )}
          </div>
        )}

        {scaleShown && (
          <div className="mt-3 flex items-center justify-between">
            <span className="text-sm text-ink-600">표시 단위</span>
            <div className="flex rounded-lg bg-ink-100 p-0.5">
              {Object.keys(UNITS).map((u) => (
                <button
                  key={u}
                  onClick={() => setUnit(u)}
                  className={`rounded-md px-3 py-0.5 text-sm transition-colors ${unit === u ? 'bg-raised font-semibold text-ink-900 shadow-xs' : 'text-ink-500 hover:text-ink-800'}`}
                >
                  {u}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
      )}

      {/* 측정 목록 · 마크업 목록 */}
      <div className="min-h-0 flex-1 overflow-auto">
        {panel === 'measure' && (
        <ItemSection
          title="측정 목록"
          items={shownMeasures}
          total={measures.length}
          empty={filterOn ? '이 분류에 든 항목이 없어요.' : '아직 측정한 항목이 없어요.'}
          head={
            <CategoryPanel
              categories={categories}
              totals={totals}
              mmPerPt={mmPerPt}
              unit={unit}
              filter={filterOn ? catFilter : null}
              setFilter={setCatFilter}
              active={activeCategory}
              setActive={onSetActiveCategory}
              onAdd={onAddCategory}
              onUpdate={onUpdateCategory}
              onDelete={onDeleteCategory}
              selectedIds={selectedMeasureIds}
              selectedCat={selectedMeasureIds.length ? sameOrNull(measures.filter((m) => selectedIds.includes(m.id)).map(catOf)) : null}
              onAssign={onAssignCategory}
            />
          }
          actions={
            <>
              <button className="text-brand-600 hover:underline" onClick={exportCsv}>
                엑셀로 내보내기
              </button>
              <button
                className="text-danger-500 hover:underline"
                onClick={() => window.confirm('모든 측정을 삭제할까요? 삭제한 항목은 휴지통에 7일 동안 남아요.') && onClear('measure')}
              >
                전체 삭제
              </button>
            </>
          }
          group="measure"
          folded={folded.includes('measure')}
          onToggleFold={() => toggleFold('measure')}
          {...rowProps}
        />
        )}
        {panel === 'markup' && (
        <ItemSection
          title="마크업"
          items={markups}
          empty="형광펜, 텍스트, 펜, 도형, 화살표, 사진으로 표시를 남겨 보세요."
          actions={
            <button
              className="text-danger-500 hover:underline"
              onClick={() => window.confirm('모든 마크업을 삭제할까요? Equipment·메모·링크 박스는 그대로 두고, 삭제한 마크업은 휴지통에 7일 동안 남아요.') && onClear('markup')}
            >
              전체 삭제
            </button>
          }
          group="markup"
          folded={folded.includes('markup')}
          onToggleFold={() => toggleFold('markup')}
          {...rowProps}
        />
        )}
        {/* 계기 카드는 마크업과 따로: "마크업 전체 삭제"에 들어가지 않음, 한꺼번에 지우는 버튼도 없음 */}
        {panel === 'equip' && (
        <>
        <ItemSection
          title="Equipment"
          items={cards}
          empty="왼쪽 도구 줄의 Equipment(E)로 박스를 그리거나, 위 'Tag 찾기'로 만들어요."
          group="inst"
          folded={folded.includes('inst')}
          onToggleFold={() => toggleFold('inst')}
          {...rowProps}
          actions={
            <button className="text-ink-500 hover:underline" onClick={() => setLabelsOff((v) => !v)} title="도면 위 Equipment 박스 이름표를 모두 숨기거나 보이기 (모든 도면)">
              {labelsOff ? '이름표 보이기' : '이름표 숨기기'}
            </button>
          }
        />
        <ItemSection
          title="메모·링크 박스"
          items={boxes}
          empty="메모 박스(N)는 누르면 메모장이, 링크 박스(K)는 연결한 도면이 열려요."
          group="box"
          folded={folded.includes('box')}
          onToggleFold={() => toggleFold('box')}
          {...rowProps}
        />
        </>
        )}
        <TrashSection trash={trash} onRestore={onRestore} onPurge={onPurge} />
      </div>

      <details className="group border-t border-ink-200 px-4 py-3 text-xs text-ink-500">
        <summary className="-mx-1.5 flex cursor-pointer list-none items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-ink-600 transition-colors hover:bg-ink-50 hover:text-ink-800 [&::-webkit-details-marker]:hidden">
          <svg viewBox="0 0 24 24" aria-hidden="true" className="h-3.5 w-3.5 shrink-0 -rotate-90 text-ink-400 transition-transform group-open:rotate-0" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 9l6 6 6-6" />
          </svg>
          사용 팁 · 단축키
        </summary>
        <ul className="mt-2 list-disc space-y-1 pl-4">
          <li>위 가운데 보기 · Equipment · 측정 · 마크업 중 하나를 고르면 왼쪽 도구 줄과 이 목록이 그 일에 맞게 바뀌어요. 단축키로 도구를 고르면 모드도 따라 바뀌어요</li>
          <li>Ctrl + 마우스 휠: 확대/축소, 스페이스바 누른 채 드래그: 화면 이동</li>
          <li>Shift 누른 채 클릭: 수평/수직/45° 로 고정 (자석이 켜져 있으면 그 방향의 선에 붙음)</li>
          <li>자석(S 키로 켜고 끄기): 도면 선의 끝점·교차점·선 위와 이미 찍은 점에 커서가 붙어요. 스캔한 이미지 도면은 선이 없어서 찍은 점에만 붙어요</li>
          <li>기준 길이 숫자는 오른쪽 축척 칸에서 바로 고치거나, 선택 도구로 기준선을 더블클릭해서 고쳐요</li>
          <li>선택 도구로 점이나 도형을 끌어 옮기고(다른 쪽으로도), Delete 로 삭제 · Ctrl+D 복제</li>
          <li>선택 도구로 빈 곳을 끌면 상자 안의 항목을 한꺼번에 선택, Shift/Ctrl+클릭으로 하나씩 더하거나 빼기, Ctrl+A 전체 선택</li>
          <li>고른 항목 Ctrl+C 복사 · Ctrl+X 잘라내기 · Ctrl+V 붙여넣기 (마우스 자리에, 다른 도면에도. 박스는 글·사진·엑셀·Equipment 정보까지 함께)</li>
          <li>메모 박스(N): 누르면 메모장이 열려요 · 링크 박스(K): 누르면 연결한 도면·박스로 가요 · Equipment(E): Tag. No·상태 칸이 있는 박스</li>
          <li>글자 복사(X): 도면 글자를 누르면 그 줄이, 끌면 상자 안 글자가 복사돼요</li>
          <li>텍스트: 클릭한 곳에 입력, Enter 완료 · Shift+Enter 줄바꿈, 선택 도구로 더블클릭하면 고치기</li>
          <li>형광펜·펜·도형·화살표: 누른 채 끌어서 그리기</li>
          <li>사진: 사진 버튼(I 키)으로 고르거나, 복사한 사진을 Ctrl+V 로 붙여넣거나, 사진 파일을 도면에 끌어다 놓기. 모서리를 끌면 비율 유지(Shift: 자유롭게), 더블클릭하면 자르기</li>
          <li>길이: 점을 이어 찍으면 총 길이, 마지막 점 다시 클릭·더블클릭·Enter 로 완료</li>
          <li>면적: 첫 점 클릭·더블클릭·Enter 로 완료, Backspace/우클릭으로 한 점 취소</li>
          <li>눈 아이콘: 도면 위에서 숨기기/보이기 (값은 그대로 남아요)</li>
          <li>여러 쪽은 위아래로 스크롤, PageUp/PageDown 으로 쪽 이동</li>
          <li>
            숫자 키: 1 선택 · 2 이동 · 3 기준선 · 4 길이 · 5 면적 · 6 각도 · 7 형광펜 · 8 텍스트 · 9 펜 · 0 도형
          </li>
          <li>글자 키: X 글자 복사 · W 화살표 · N 박스 · E Equipment · I 사진 · S 자석</li>
          <li>Ctrl+S PDF 내보내기 · Ctrl+Z 되돌리기 · Ctrl+0 화면에 맞춤</li>
        </ul>
      </details>
    </aside>
  )
}

// 축척 칸의 숫자 입력: Enter 나 다른 곳 클릭으로 적용, Esc 로 취소
function ValueEditor({ prefix, value, unit, onCommit }) {
  const [text, setText] = useState(String(value))
  const [u, setU] = useState(unit)
  const commit = (nextUnit = u) => {
    const n = parseNumber(text)
    if (!n) {
      setText(String(value))
      return
    }
    if (n !== value || nextUnit !== unit) onCommit(n, nextUnit)
  }
  return (
    <form
      className="flex min-w-0 items-center gap-1 font-semibold text-ref-800"
      onSubmit={(e) => {
        e.preventDefault()
        commit()
        e.currentTarget.querySelector('input')?.blur()
      }}
    >
      <span className="shrink-0">{prefix}</span>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => commit()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setText(String(value))
        }}
        onFocus={(e) => e.target.select()}
        inputMode="decimal"
        title="숫자를 고치고 Enter"
        className="w-24 min-w-0 rounded-md border border-ref-300 bg-surface px-1.5 py-0.5 tabular-nums outline-none focus:border-ref-500 focus:ring-2 focus:ring-ref-200"
      />
      {unit && (
        <select
          value={u}
          onChange={(e) => {
            setU(e.target.value)
            commit(e.target.value)
          }}
          className="rounded-md border border-ref-300 bg-surface px-1 py-0.5 text-sm"
        >
          {Object.keys(UNITS).map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      )}
    </form>
  )
}

// 눈 아이콘: 도면 위에서 숨기기/보이기
function EyeButton({ hidden, onClick, label }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      title={hidden ? `${label} 보이기` : `${label} 숨기기`}
      aria-pressed={!!hidden}
      className={`shrink-0 rounded-md p-1 hover:bg-ink-100 ${hidden ? 'text-ink-400' : 'text-ink-500 hover:text-ink-800'}`}
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {hidden ? (
          <>
            <path d="M3 3l18 18" />
            <path d="M10.6 5.1A10 10 0 0112 5c5 0 9 4.5 10 7a13 13 0 01-2.9 4.1M6.1 6.1C3.9 7.6 2.5 9.7 2 12c1 2.5 5 7 10 7a9.6 9.6 0 004.4-1.1" />
            <path d="M9.9 9.9a3 3 0 004.2 4.2" />
          </>
        ) : (
          <>
            <path d="M2 12c1-2.5 5-7 10-7s9 4.5 10 7c-1 2.5-5 7-10 7S3 14.5 2 12z" />
            <circle cx="12" cy="12" r="3" />
          </>
        )}
      </svg>
    </button>
  )
}

function ItemSection({ title, items, total = items.length, head, empty, actions, group, mmPerPt, unit, pageNum, numPages, selectedIds, onSetAllHidden, rowActions, categories, folded, onToggleFold }) {
  const allHidden = items.length > 0 && items.every((m) => m.hidden)
  return (
    <section className="border-b border-ink-100 last:border-b-0">
      <div className={`flex items-center justify-between gap-2 px-4 ${folded ? 'py-2.5' : 'pt-4 pb-2'}`}>
        {/* 제목을 누르면 이 칸을 접고 펼침 (모든 도면 공통, 이 브라우저에 기억) */}
        <button
          onClick={onToggleFold}
          aria-expanded={!folded}
          title={folded ? `${title} 펼치기` : `${title} 접기`}
          className="-mx-1.5 -my-0.5 flex min-w-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-left transition-colors hover:bg-ink-50"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 text-ink-400 transition-transform ${folded ? '-rotate-90' : ''}`} fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 9l6 6 6-6" />
          </svg>
          <h3 className="truncate text-xs font-semibold tracking-wide text-ink-500">
            {title} ({total === items.length ? total : `${items.length}/${total}`})
          </h3>
        </button>
        {!folded && total > 0 && (
          <div className="flex items-center gap-3 text-xs">
            <button
              className="text-ink-500 hover:underline"
              onClick={() => onSetAllHidden(!allHidden, group)}
              title={allHidden ? '모두 화면에 보이기' : '모두 화면에서 숨기기'}
            >
              {allHidden ? '모두 보이기' : '모두 숨기기'}
            </button>
            {actions}
          </div>
        )}
      </div>
      {!folded && (
        <>
          {head}
          <ul className="px-2 pb-3">
            {items.length === 0 && <li className="px-2 py-3 text-center text-[13px] leading-relaxed text-pretty text-ink-500">{empty}</li>}
            {items.map((m) => (
              <ItemRow
                key={m.id}
                m={m}
                mmPerPt={mmPerPt}
                unit={unit}
                otherPage={m.page !== pageNum}
                gonePage={numPages > 0 && m.page > numPages}
                selected={selectedIds.includes(m.id)}
                actions={rowActions}
                categories={isMarkup(m.type) ? null : categories}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

// 측정·마크업 목록 한 줄. 값이 그대로면 다시 그리지 않음 (끌어서 옮기는 동안 목록 전체가 다시 그려지지 않게)
const ItemRow = memo(function ItemRow({ m, mmPerPt, unit, otherPage, gonePage, selected, actions, categories }) {
  const { onSelect, onDelete, onToggleHidden, onRename, onAssign } = actions
  const d = describe(m, mmPerPt, unit)
  const color = m.color ?? TYPE_INFO[m.type].color
  const markup = isMarkup(m.type)
  return (
    <li
      onClick={(e) => onSelect(m, e.shiftKey || e.ctrlKey || e.metaKey)}
      className={`group flex cursor-pointer items-start gap-2 rounded-lg px-2 py-2 ${
        selected ? 'bg-brand-50 ring-1 ring-brand-200' : 'hover:bg-ink-50'
      } ${m.hidden ? 'opacity-50' : ''}`}
    >
      {m.inst ? (
        <span className="mt-1 shrink-0" title={statusOf(m.inst.status).label}>
          <StatusMark status={m.inst.status} className="h-3 w-3" />
        </span>
      ) : (
        <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          <input
            value={m.name}
            onChange={(e) => onRename(m.id, e.target.value)}
            onClick={(e) => e.stopPropagation()}
            className="min-w-0 flex-1 truncate rounded-md bg-transparent px-1 text-sm text-ink-600 hover:bg-surface focus:bg-surface focus:outline focus:outline-brand-300"
          />
          {otherPage && (
            <span
              className={`shrink-0 text-xs ${gonePage ? 'text-warn-600' : 'text-ink-400'}`}
              title={gonePage ? '개정판에 없는 쪽이라 도면에 보이지 않아요 (예전 판으로 복원하면 다시 보여요)' : undefined}
            >
              {m.page}쪽{gonePage && ' 없음'}
            </span>
          )}
        </div>
        {markup ? (
          d.main && <div className="truncate px-1 text-sm text-ink-700">{d.main}</div>
        ) : (
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1 truncate px-1 font-semibold tabular-nums" style={{ color: mmPerPt || m.type === 'angle' ? color : '#94a3b8' }}>
              {d.main}
            </div>
            {categories?.length > 0 && <CategorySelect m={m} categories={categories} onAssign={onAssign} />}
          </div>
        )}
        {d.sub && <div className="px-1 text-xs text-ink-500 tabular-nums">{d.sub}</div>}
      </div>
      <EyeButton hidden={m.hidden} onClick={() => onToggleHidden(m.id)} label={m.name} />
      <button
        onClick={(e) => {
          e.stopPropagation()
          onDelete(m.id)
        }}
        className="rounded-md p-1 text-ink-300 opacity-0 group-hover:opacity-100 hover:bg-danger-50 hover:text-danger-500"
        title="삭제"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
        </svg>
      </button>
    </li>
  )
})

// 고른 항목들의 분류가 모두 같으면 그 분류, 다르면 null
function sameOrNull(list) {
  return list.every((x) => x === list[0]) ? list[0] : null
}

// 측정 줄 오른쪽 작은 분류 고르기
function CategorySelect({ m, categories, onAssign }) {
  const cat = categories.find((c) => c.id === m.cat)
  return (
    <select
      value={cat ? cat.id : ''}
      onChange={(e) => onAssign(m.id, e.target.value || null)}
      onClick={(e) => e.stopPropagation()}
      aria-label={`${m.name} 분류`}
      title="분류"
      className={`max-w-24 shrink-0 cursor-pointer truncate rounded-md border px-1 py-0.5 text-xs ${
        cat ? 'font-medium' : 'border-ink-200 text-ink-400'
      }`}
      style={cat ? { color: cat.color, borderColor: cat.color, background: `${cat.color}10` } : undefined}
    >
      <option value="">분류 없음</option>
      {categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  )
}

// 분류(벽, 창호 …) 목록과 분류별 합계. 줄을 누르면 그 분류만 보기, 연필로 이름·색 바꾸기
function CategoryPanel({ categories, totals, mmPerPt, unit, filter, setFilter, active, setActive, onAdd, onUpdate, onDelete, selectedIds, selectedCat, onAssign }) {
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null) // 고치는 분류 id
  const activeOk = active && categories.some((c) => c.id === active)
  const add = (name) => {
    name = name.trim()
    if (!name) return
    const exists = categories.find((c) => c.name === name)
    const cat = exists ?? onAdd(name)
    if (!exists && selectedIds.length) onAssign(selectedIds, cat.id) // 고른 항목이 있으면 바로 그 분류로
    setAdding(false)
  }
  const unused = CATEGORY_PRESETS.filter((n) => !categories.some((c) => c.name === n))
  const uncategorized = totals.get('')
  return (
    <div className="mx-2 mb-2 rounded-lg bg-ink-50 p-2 ring-1 ring-ink-100">
      <div className="flex items-center justify-between px-1">
        <h4 className="text-xs font-semibold text-ink-500">분류별 합계</h4>
        {!adding && (
          <button className="text-xs font-medium text-brand-600 hover:underline" onClick={() => setAdding(true)}>
            + 분류 추가
          </button>
        )}
      </div>

      {!categories.length && !adding && (
        <p className="px-1 pt-1 text-xs text-ink-500">Cable Tray, Conduit 처럼 분류를 만들어 항목에 붙이면 분류별 길이·면적 합계를 보여 드려요.</p>
      )}

      {adding && (
        <CategoryNameForm
          placeholder="분류 이름 (예: Cable Tray)"
          submitLabel="추가"
          onSubmit={add}
          onCancel={() => setAdding(false)}
          presets={unused}
        />
      )}

      {categories.length > 0 && (
        <ul className="mt-1 space-y-0.5">
          {categories.map((c) =>
            editing === c.id ? (
              <li key={c.id}>
                <CategoryEditor
                  cat={c}
                  onSave={(patch) => {
                    onUpdate(c.id, patch)
                    setEditing(null)
                  }}
                  onCancel={() => setEditing(null)}
                  onDelete={() => {
                    if (!window.confirm(`"${c.name}" 분류를 삭제할까요? 항목은 남고 분류만 빠져요.`)) return
                    if (filter === c.id) setFilter(null)
                    onDelete(c.id)
                    setEditing(null)
                  }}
                />
              </li>
            ) : (
              <CategoryRow
                key={c.id}
                color={c.color}
                name={c.name}
                total={totals.get(c.id)}
                mmPerPt={mmPerPt}
                unit={unit}
                on={filter === c.id}
                onClick={() => setFilter(filter === c.id ? null : c.id)}
                onEdit={() => setEditing(c.id)}
              />
            ),
          )}
          {uncategorized && (
            <CategoryRow
              name="분류 없음"
              total={uncategorized}
              mmPerPt={mmPerPt}
              unit={unit}
              on={filter === ''}
              onClick={() => setFilter(filter === '' ? null : '')}
            />
          )}
        </ul>
      )}

      {categories.length > 0 && (
        <div className="mt-2 space-y-1.5 border-t border-ink-200 px-1 pt-2 text-xs">
          <label className="flex items-center justify-between gap-2">
            <span className="text-ink-600">새로 재는 항목</span>
            <CategoryPicker categories={categories} value={activeOk ? active : ''} onChange={(id) => setActive(id || null)} />
          </label>
          {selectedIds.length > 0 && (
            <label className="flex items-center justify-between gap-2">
              <span className="text-ink-600">고른 {selectedIds.length}개를</span>
              <CategoryPicker
                categories={categories}
                value={selectedCat ?? (selectedIds.length > 1 ? 'mixed' : '')}
                mixed={selectedCat === null}
                onChange={(id) => onAssign(selectedIds, id || null)}
              />
            </label>
          )}
        </div>
      )}
    </div>
  )
}

function CategoryPicker({ categories, value, onChange, mixed }) {
  const cat = categories.find((c) => c.id === value)
  return (
    <select
      value={value}
      onChange={(e) => e.target.value !== 'mixed' && onChange(e.target.value)}
      className="min-w-0 max-w-36 rounded-md border border-ink-300 bg-surface px-1.5 py-0.5 text-xs font-medium"
      style={cat ? { color: cat.color } : undefined}
    >
      {mixed && (
        <option value="mixed" disabled>
          여러 분류
        </option>
      )}
      <option value="">분류 없음</option>
      {categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  )
}

function CategoryRow({ color, name, total, mmPerPt, unit, on, onClick, onEdit }) {
  const parts = []
  if (total?.lengthCount) parts.push(`길이 ${formatLength(total.length, mmPerPt, unit)}`)
  if (total?.areaCount) parts.push(`면적 ${formatArea(total.area, mmPerPt, unit)}`)
  return (
    <li
      onClick={onClick}
      aria-pressed={on}
      title={on ? '전체 항목 보기' : `${name} 항목만 보기`}
      className={`group flex cursor-pointer items-start gap-2 rounded-md px-1.5 py-1 transition-colors ${on ? 'bg-surface ring-1 ring-brand-300' : 'hover:bg-surface'}`}
    >
      <span
        className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${color ? '' : 'ring-1 ring-ink-300 ring-inset'}`}
        style={color ? { background: color } : undefined}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1.5 text-sm">
          <span className={`truncate font-medium ${color ? 'text-ink-800' : 'text-ink-500'}`}>{name}</span>
          <span className="shrink-0 text-xs text-ink-400 tabular-nums">{total?.count ?? 0}개</span>
        </div>
        {parts.length > 0 && <div className="text-xs font-semibold text-ink-700 tabular-nums" style={color && mmPerPt ? { color } : undefined}>{parts.join(' · ')}</div>}
      </div>
      {onEdit && (
        <button
          onClick={(e) => {
            e.stopPropagation()
            onEdit()
          }}
          aria-label={`${name} 분류 고치기`}
          title="이름·색 고치기"
          className="shrink-0 rounded-md p-0.5 text-ink-400 opacity-0 transition-colors group-hover:opacity-100 hover:bg-ink-100 hover:text-ink-700 focus-visible:opacity-100"
        >
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 20h4L19 9l-4-4L4 16z" />
          </svg>
        </button>
      )}
    </li>
  )
}

// 새 분류 이름 입력 (자주 쓰는 이름은 눌러서 바로 추가)
function CategoryNameForm({ placeholder, submitLabel, onSubmit, onCancel, presets }) {
  const [text, setText] = useState('')
  return (
    <div className="mt-1.5 px-1">
      <form
        className="flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault()
          onSubmit(text)
        }}
      >
        <input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && onCancel()}
          placeholder={placeholder}
          maxLength={30}
          className="min-w-0 flex-1 rounded-md border border-ink-300 bg-surface px-2 py-1 text-sm outline-none focus:border-brand-500"
        />
        <button className="rounded-md bg-brand-600 px-2 py-1 text-xs font-semibold text-white hover:bg-brand-press">{submitLabel}</button>
        <button type="button" className="px-1 text-xs text-ink-500 hover:underline" onClick={onCancel}>
          취소
        </button>
      </form>
      {presets.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {presets.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => onSubmit(n)}
              className="rounded-full bg-surface px-2 py-0.5 text-xs text-ink-600 ring-1 ring-ink-200 transition-colors hover:text-brand-700 hover:ring-brand-300"
            >
              + {n}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// 분류 이름·색 고치기, 지우기
function CategoryEditor({ cat, onSave, onCancel, onDelete }) {
  const [name, setName] = useState(cat.name)
  const [color, setColor] = useState(cat.color)
  const save = () => {
    const patch = {}
    if (name.trim() && name.trim() !== cat.name) patch.name = name.trim()
    if (color !== cat.color) patch.color = color
    if (Object.keys(patch).length) onSave(patch)
    else onCancel()
  }
  return (
    <form
      className="rounded-md bg-surface p-1.5 ring-1 ring-brand-300"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
        maxLength={30}
        aria-label="분류 이름"
        className="w-full rounded-md border border-ink-300 px-2 py-1 text-sm outline-none focus:border-brand-500"
      />
      <div className="mt-1.5 flex flex-wrap gap-1" role="radiogroup" aria-label="분류 색">
        {CATEGORY_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={color === c}
            aria-label={c}
            onClick={() => setColor(c)}
            className={`h-5 w-5 rounded-full ${color === c ? 'ring-2 ring-ink-800 ring-offset-1' : ''}`}
            style={{ background: c }}
          />
        ))}
      </div>
      <div className="mt-1.5 flex items-center gap-2 text-xs">
        <button className="rounded-md bg-brand-600 px-2 py-1 font-semibold text-white hover:bg-brand-press">저장</button>
        <button type="button" className="text-ink-500 hover:underline" onClick={onCancel}>
          취소
        </button>
        <button type="button" className="ml-auto text-danger-500 hover:underline" onClick={onDelete}>
          분류 삭제
        </button>
      </div>
    </form>
  )
}

// 휴지통: 지운 항목을 7일 동안 보관. 되살리면 원래 자리로 돌아감
function TrashSection({ trash, onRestore, onPurge }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="border-t border-ink-200">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-4 py-3 text-left hover:bg-ink-50"
      >
        <TrashCan className="h-4 w-4 shrink-0 text-ink-400" />
        <span className="text-xs font-semibold tracking-wide text-ink-500">휴지통 ({trash.length})</span>
        <span className="min-w-0 flex-1 truncate text-xs text-ink-400">{TRASH_DAYS}일 뒤 완전 삭제</span>
        <svg viewBox="0 0 24 24" aria-hidden="true" className={`h-4 w-4 shrink-0 text-ink-400 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="px-2 pb-3">
          {trash.length === 0 ? (
            <p className="px-2 py-3 text-center text-[13px] leading-relaxed text-pretty text-ink-500">비어 있어요. 지운 측정·마크업·메모·Equipment가 여기 {TRASH_DAYS}일 동안 남아요.</p>
          ) : (
            <>
              <div className="flex justify-end gap-3 px-2 pb-1 text-xs">
                <button className="font-medium text-brand-600 hover:underline" onClick={() => onRestore(trash.map((t) => t.item.id))}>
                  모두 되살리기
                </button>
                <button
                  className="text-danger-500 hover:underline"
                  onClick={() => window.confirm(`휴지통의 ${trash.length}개 항목을 완전히 삭제할까요? 되돌릴 수 없어요.`) && onPurge()}
                >
                  비우기
                </button>
              </div>
              <ul>
                {trash.map(({ item: m, at }) => (
                  <li key={m.id} className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-ink-50">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full opacity-60" style={{ background: m.color ?? TYPE_INFO[m.type]?.color ?? '#94a3b8' }} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm text-ink-600">{m.name || '(이름 없음)'}</div>
                      <div className="truncate text-xs text-ink-400">
                        {trashKind(m)} · {m.page}쪽 · {leftLabel(at)}
                      </div>
                    </div>
                    <button
                      onClick={() => onRestore([m.id])}
                      title="원래 자리로 되살리기"
                      className="shrink-0 rounded-md px-2 py-0.5 text-xs font-medium text-brand-700 ring-1 ring-brand-200 hover:bg-brand-50"
                    >
                      되살리기
                    </button>
                    <button
                      onClick={() => window.confirm(`완전히 삭제할까요? 되돌릴 수 없어요.\n${m.name}`) && onPurge([m.id])}
                      title="완전 삭제"
                      className="shrink-0 rounded-md p-1 text-ink-300 hover:bg-danger-50 hover:text-danger-500"
                    >
                      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
                      </svg>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  )
}

const trashKind = (m) => (itemGroup(m) === 'inst' ? 'Equipment' : TYPE_INFO[m.type] ? kindName(m, TYPE_INFO) : m.type)

function TrashCan({ className }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
    </svg>
  )
}


// 오른쪽 목록 왼쪽 가장자리: 끌어서 넓이 조절 (넓은 화면만). 두 번 누르면 기본 넓이
function ResizeHandle({ width }) {
  const onPointerDown = (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    const el = e.currentTarget
    el.setPointerCapture?.(e.pointerId)
    const startX = e.clientX
    const startW = clampSidebarWidth(width)
    let last = startW
    let raf = 0
    document.documentElement.classList.add('sidebar-resizing')
    const move = (ev) => {
      last = clampSidebarWidth(startW + (startX - ev.clientX))
      if (!raf)
        raf = requestAnimationFrame(() => {
          raf = 0
          setSidebarWidth(last, false)
        })
    }
    const up = () => {
      cancelAnimationFrame(raf)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      document.documentElement.classList.remove('sidebar-resizing')
      setSidebarWidth(last)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="오른쪽 목록 넓이"
      aria-valuenow={clampSidebarWidth(width)}
      tabIndex={0}
      title="끌어서 넓이 조절 · 두 번 누르면 기본 넓이"
      onPointerDown={onPointerDown}
      onDoubleClick={() => setSidebarWidth(SIDEBAR_DEFAULT_W)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        e.stopPropagation()
        setSidebarWidth(clampSidebarWidth(clampSidebarWidth(width) + (e.key === 'ArrowLeft' ? 20 : -20)))
      }}
      className="group absolute inset-y-0 -left-1.5 z-10 hidden w-3 cursor-col-resize touch-none lg:block"
    >
      <div className="mx-auto h-full w-0.5 bg-transparent transition-colors group-hover:bg-brand-400 group-focus-visible:bg-brand-500 group-active:bg-brand-500" />
    </div>
  )
}
