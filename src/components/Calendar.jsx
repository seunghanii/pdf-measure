// 홈 왼쪽 위 작은 달력 + 크게 보기 Calendar 창.
// 오늘은 파랗게, 주말(기본 금요일)은 빨갛게. 주말 요일은 Calendar 창에서 바꿈 (lib/calendar.js, 이 브라우저에 저장).
// 일정: 등록·수정·삭제 (lib/calEvents.js, 로그인했으면 서버에 저장).
// Equipment 작업 완료 날짜(inst.done)는 그날 칸에 "Tag. No - 작업" 으로 표시, 칸에 다 안 들어가면 +N.
// 마우스 휠(트랙패드 위아래)로 이전 달·다음 달.
// 기본 공휴일(lib/holidays.js): 사우디는 휴무(빨간 숫자), 한국은 이름만.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  WEEKDAYS,
  addMonths,
  loadWeekend,
  monthGrid,
  monthLabel,
  sameDay,
  saveWeekend,
  startOfMonth,
  weekdayOrder,
} from '../lib/calendar'
import { EMPTY_CAL, equipByDay } from '../lib/calEvents'
import { holidaysOn, isPublicOff, loadPublicShow, savePublicShow } from '../lib/holidays'
import { dayTone, navBtn, timeOf, useSlotMap, useWheelMonth } from '../lib/calendarUi'
import { Chevron, SpanTitle } from './CalendarParts'

// 크게 보기 창은 누를 때 받음 (홈 첫 화면 JS 를 줄이려고)
const CalendarDialog = lazy(() => import('./CalendarDialog'))

// 오늘 날짜: 자정이 지나거나 창으로 돌아오면 새로 고침
function useToday() {
  const [today, setToday] = useState(() => new Date())
  useEffect(() => {
    const refresh = () => setToday((t) => (sameDay(t, new Date()) ? t : new Date()))
    const now = new Date()
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5)
    const timer = setTimeout(() => setToday(new Date()), next - now)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [today])
  return today
}

// full: 홈 '달력' 화면처럼 큰 달력을 그 자리에 바로 (창으로 띄우지 않음)
export default function HomeCalendar({ store, list = [], library, onOpenEquip, full = false }) {
  const today = useToday()
  const [weekend, setWeekend] = useState(loadWeekend)
  const [month, setMonth] = useState(() => startOfMonth(new Date()))
  const [big, setBig] = useState(null) // null 닫힘, Date = 처음 고를 날
  const [cal, setCal] = useState(EMPTY_CAL)
  const [saveError, setSaveError] = useState(false)
  const gridRef = useRef(null)
  useWheelMonth(gridRef, (n) => setMonth((m) => addMonths(m, n)))

  useEffect(() => {
    let alive = true
    store
      ?.getCalendar?.()
      .then((c) => alive && setCal(c))
      .catch((e) => console.warn('일정을 불러오지 못함', e))
    return () => {
      alive = false
    }
  }, [store])

  const saveCal = (patch) => {
    const next = { ...cal, ...patch, at: Date.now() }
    setCal(next)
    setSaveError(false)
    store
      ?.saveCalendar?.(next)
      .catch((e) => {
        console.warn('일정 저장 실패', e)
        setSaveError(true)
      })
  }

  const saveEvents = (events) => saveCal({ events })
  const holidays = useMemo(() => new Set(cal.holidays ?? []), [cal.holidays])
  const toggleHoliday = (key) => saveCal({ holidays: holidays.has(key) ? [...holidays].filter((k) => k !== key) : [...holidays, key].sort() })
  const equip = useMemo(() => equipByDay(list), [list])
  const [pubShow, setPubShow] = useState(loadPublicShow)
  const changePubShow = (v) => {
    setPubShow(v)
    savePublicShow(v)
  }
  const changeWeekend = (days) => {
    setWeekend(days)
    saveWeekend(days)
  }

  if (full)
    return (
      <Suspense fallback={null}>
        <CalendarDialog
          inline
          initial={today}
          today={today}
          weekend={weekend}
          onWeekend={changeWeekend}
          pubShow={pubShow}
          onPubShow={changePubShow}
          events={cal.events}
          onSaveEvents={saveEvents}
          holidays={holidays}
          onToggleHoliday={toggleHoliday}
          equip={equip}
          library={library}
          onOpenEquip={(item) => onOpenEquip?.(item.doc, item.row)}
          onClose={() => {}}
        />
      </Suspense>
    )

  return (
    <section>
      <div className="mb-2 flex items-center gap-2 px-1 text-xs font-semibold tracking-wide text-ink-500">
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M3 10h18M8 3v4M16 3v4" />
        </svg>
        달력
        {saveError && <span className="ml-auto font-normal text-danger-500">일정 저장 못 함 (이 브라우저에는 남아 있어요)</span>}
      </div>
      <div className="rounded-xl bg-surface p-3 shadow-sm">
        <div className="mb-1 flex items-center gap-1">
          <button onClick={() => setMonth((m) => addMonths(m, -1))} className={navBtn} title="이전 달" aria-label="이전 달">
            <Chevron dir="left" />
          </button>
          <button
            onClick={() => setMonth(startOfMonth(today))}
            title="이번 달로"
            className="min-w-0 flex-1 truncate rounded-md px-1 py-0.5 text-sm font-semibold text-ink-800 tabular-nums hover:bg-ink-100"
          >
            {monthLabel(month)}
          </button>
          <button onClick={() => setMonth((m) => addMonths(m, 1))} className={navBtn} title="다음 달" aria-label="다음 달">
            <Chevron dir="right" />
          </button>
          <button onClick={() => setBig(today)} className={navBtn} title="크게 보기" aria-label="달력 크게 보기">
            <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />
            </svg>
          </button>
        </div>
        <div ref={gridRef} title="마우스 휠로 이전·다음 달">
          <MonthGrid month={month} today={today} weekend={weekend} holidays={holidays} pubShow={pubShow} events={cal.events} equip={equip} onPick={(d) => setBig(d)} />
        </div>
      </div>
      {big && (
        <Suspense fallback={null}>
          <CalendarDialog
            initial={big}
            today={today}
            weekend={weekend}
            onWeekend={changeWeekend}
            pubShow={pubShow}
            onPubShow={changePubShow}
            events={cal.events}
            onSaveEvents={saveEvents}
            holidays={holidays}
            onToggleHoliday={toggleHoliday}
            equip={equip}
            library={library}
            onOpenEquip={(item) => {
              setBig(null)
              onOpenEquip?.(item.doc, item.row)
            }}
            onClose={(m) => {
              setBig(null)
              if (m) setMonth(m)
            }}
          />
        </Suspense>
      )}
    </section>
  )
}


// 작은 달력 글씨: 9px 은 윈도우(맑은 고딕)에서 획이 뭉개져 10px 로, 자간을 조금 좁혀 한 칸에 더 들어가게
const MINI_TEXT = 'text-[10px] leading-[14px] font-medium tracking-[-0.03em]'
const MINI_LINES = 2 // 작은 달력 한 칸 줄 수 (넘치면 마지막 줄이 +N)


// 작은 달력: 칸마다 일정·Equipment 를 작게 그대로 보여 주고, 넘치면 +N. 누르면 그날로 큰 창
function MonthGrid({ month, today, weekend, holidays, pubShow, events, equip, onPick }) {
  const order = weekdayOrder()
  const cells = useMemo(() => monthGrid(month), [month])
  const slotMap = useSlotMap(cells, events)
  return (
    <div>
      <div className="grid grid-cols-7 text-center text-xs tabular-nums">
        {order.map((d) => (
          <div key={d} className={`py-1 font-medium ${weekend.includes(d) ? 'text-danger-500' : 'text-ink-400'}`}>
            {WEEKDAYS[d]}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {cells.map(({ date, key, inMonth }) => {
          const isToday = sameDay(date, today)
          const holiday = holidays.has(key)
          const pub = holidaysOn(date, pubShow)
          const off = holiday || isPublicOff(pub) || weekend.includes(date.getDay())
          const slots = slotMap.get(key) ?? []
          const eq = equip.get(key) ?? []
          const rows = [...slots.map((x) => (x ? { type: 'ev', s: x } : { type: 'gap' })), ...eq.map((q) => ({ type: 'eq', q }))]
          const fit = rows.length <= MINI_LINES ? rows.length : MINI_LINES - 1
          const rest = rows.slice(fit).filter((r) => r.type !== 'gap').length
          const tip = [
            isToday && '오늘',
            ...pub.map((h) => h.name),
            holiday && '휴무',
            ...slots.filter(Boolean).map((x) => `${timeOf(x.e)}${x.e.title}`),
            ...eq.map((q) => `${q.tag} - ${q.label}`),
          ]
            .filter(Boolean)
            .join('\n')
          return (
            <button
              key={key}
              onClick={() => onPick(date)}
              title={tip || undefined}
              className={`group flex h-[3.25rem] min-w-0 flex-col items-stretch gap-px rounded-md pt-0.5 transition-colors hover:bg-ink-100 ${inMonth ? '' : 'opacity-60'}`}
            >
              <span className={`mx-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-0.5 text-xs tabular-nums ${dayTone(isToday, off, inMonth)}`}>
                {date.getDate()}
              </span>
              {rows.slice(0, fit).map((r, i) => {
                if (r.type === 'gap') return <span key={`g${i}`} className="h-3.5 shrink-0" aria-hidden="true" />
                if (r.type === 'eq')
                  return (
                    <span key={r.q.key} className={`${MINI_TEXT} mx-px overflow-hidden rounded-sm px-0.5 text-left whitespace-nowrap`} style={{ color: r.q.color, backgroundColor: `${r.q.color}1f` }}>
                      {r.q.tag}
                    </span>
                  )
                const { e, contLeft, contRight, showTitle, run } = r.s
                const title = showTitle ? e.title || '·' : '\u00a0'
                // 하루 일정 하나뿐이면 두 줄까지 접어서 보여 줌
                const wrap = run <= 1 && rows.length === 1 && rest === 0
                return (
                  <span
                    key={e.id}
                    className={`${MINI_TEXT} relative shrink-0 px-0.5 text-left text-white ${
                      wrap ? 'line-clamp-2 break-all' : run > 1 ? 'h-3.5' : 'h-3.5 overflow-hidden whitespace-nowrap'
                    } ${contLeft ? 'rounded-l-none' : 'ml-px rounded-l-sm'} ${contRight ? 'rounded-r-none' : 'mr-px rounded-r-sm'}`}
                    style={{ backgroundColor: e.color }}
                  >
                    <SpanTitle run={run} inset={2} className="px-0.5">
                      {title}
                    </SpanTitle>
                  </span>
                )
              })}
              {rest > 0 && <span className={`${MINI_TEXT} text-ink-500`}>+{rest}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

// 크게 보기 Calendar 창
