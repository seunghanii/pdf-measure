// Equipment 표 머리 칸: 이름을 누르면 정렬(오름 → 내림 → 풀기), ▾ 를 누르면 엑셀처럼 값 고르기 + 정렬 메뉴.
// filter: lib/equipFilter.js useEquipFilter 값. col: EQUIP_COLUMNS 의 id
import { useState } from 'react'
import { EQUIP_COLUMNS } from '../lib/equipFilter'
import ValueFilterMenu, { FunnelIcon, SortGlyph } from './ValueFilterMenu'

export default function EquipTh({ filter, col, label, className = '' }) {
  const def = EQUIP_COLUMNS[col]
  const name = label ?? def.label
  const [menu, setMenu] = useState(null) // { x, y | bottom }
  const dir = filter.sort?.col === col ? filter.sort.dir : 0
  const picked = filter.picks[col] ?? null
  const canFilter = def.filter !== false

  const cycle = () => filter.setSort(dir === 0 ? { col, dir: 1 } : dir === 1 ? { col, dir: -1 } : null)
  const openMenu = (e) => {
    e.stopPropagation()
    if (menu) return setMenu(null)
    const b = e.currentTarget.getBoundingClientRect()
    const below = window.innerHeight - b.bottom
    setMenu({
      x: Math.max(8, Math.min(b.left - 8, window.innerWidth - 240)),
      y: below > 340 ? b.bottom + 4 : null,
      bottom: below > 340 ? null : window.innerHeight - b.top + 4,
    })
  }

  return (
    <th className={`font-semibold ${className}`} aria-sort={dir === 1 ? 'ascending' : dir === -1 ? 'descending' : undefined}>
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onClick={cycle}
          className={`-mx-1 flex items-center gap-1 rounded-md px-1 py-0.5 whitespace-nowrap hover:bg-ink-100 hover:text-ink-800 ${dir ? 'text-brand-700' : ''}`}
          title={dir === 0 ? `${name} 순으로 정렬` : dir === 1 ? '내림차순으로 바꾸기' : '정렬 풀기 (Tag 순)'}
        >
          {name}
          <SortGlyph dir={dir} />
        </button>
        <button
          type="button"
          onClick={openMenu}
          aria-label={`${name} 필터·정렬`}
          aria-expanded={!!menu}
          title={picked ? `필터 걸림 (${picked.size}개 값) · 눌러서 바꾸기` : canFilter ? '값 골라 거르기' : '정렬'}
          className={`ml-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md text-[10px] leading-none pointer-coarse:h-7 pointer-coarse:w-7 ${
            picked ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-400' : 'text-ink-400 hover:bg-ink-100 hover:text-ink-700'
          }`}
        >
          {picked ? <FunnelIcon /> : '▾'}
        </button>
      </div>
      {menu && (
        <ValueFilterMenu
          title={`${name} 필터`}
          values={canFilter ? filter.valuesFor(col) : null}
          picked={picked}
          pos={menu}
          sort={{
            dir,
            onSort: (d) => {
              filter.setSort(d ? { col, dir: d } : null)
              setMenu(null)
            },
          }}
          onApply={(set) => {
            filter.setPick(col, set)
            setMenu(null)
          }}
          onClose={() => setMenu(null)}
        />
      )}
    </th>
  )
}

// '필터 N개 · 모두 풀기' 칩 (칸 필터가 걸렸을 때만)
export function ClearPicks({ filter, size = 'md' }) {
  if (!filter.pickCount) return null
  return (
    <button
      onClick={filter.clearPicks}
      title="칸 필터를 모두 풀기"
      className={`flex items-center gap-1 rounded-full font-medium text-brand-700 ring-1 ring-brand-300 hover:bg-brand-50 ${size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-3 py-1 text-sm pointer-coarse:py-2'}`}
    >
      <FunnelIcon size={size === 'sm' ? 9 : 10} />
      필터 {filter.pickCount}개 · 모두 풀기
    </button>
  )
}
