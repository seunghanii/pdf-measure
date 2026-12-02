// 박스 고르기 중 강조할 같은 Tag 자리: 도면 글자·OCR 색인과 같은 Tag 를 가진 박스
// → [{ page, rect: {x,y,w,h}, box? }]  (01 과 01A 처럼 숫자 뒤 영문 한 글자가 더 붙은 건 다른 계기로 봄)
import { searchIndex, searchKey } from './textIndex'
import { itemRect } from './activity'

const MAX_MARKS = 60

// 글(다듬은 글자)에 tag 가 '끝까지' 들어 있는지: 바로 뒤에 영문·숫자가 이어지면 다른 태그
function hasWholeTag(text, key) {
  const t = searchKey(text)
  for (let at = t.indexOf(key); at >= 0; at = t.indexOf(key, at + 1)) {
    const next = t[at + key.length]
    if (!next || !/[a-z0-9]/.test(next)) return true
  }
  return false
}

export function tagMarks(tag, index, items, selfId) {
  const key = searchKey(tag)
  if (key.length < 3) return []
  const out = []
  for (const m of items ?? []) {
    if (m.id === selfId || m.hidden || !m.inst) continue
    if (searchKey(m.inst.tag) !== key) continue
    const r = itemRect(m)
    if (r) out.push({ page: m.page ?? 1, rect: r, box: true })
  }
  if (index) {
    for (const h of searchIndex(index, tag, MAX_MARKS)) {
      if (!hasWholeTag(h.text, key)) continue
      // 박스 안에 든 글자는 박스 강조와 겹치니 뺌
      const c = { x: h.rect.x + h.rect.w / 2, y: h.rect.y + h.rect.h / 2 }
      if (out.some((o) => o.box && o.page === h.page && c.x >= o.rect.x && c.x <= o.rect.x + o.rect.w && c.y >= o.rect.y && c.y <= o.rect.y + o.rect.h)) continue
      out.push({ page: h.page, rect: h.rect })
    }
  }
  // 쪽 → 위 → 왼쪽 순서 (안내 줄 단추로 차례로 볼 때)
  out.sort((a, b) => a.page - b.page || a.rect.y - b.rect.y || a.rect.x - b.rect.x)
  return out.slice(0, MAX_MARKS)
}
