// 진척 현황: Equipment 를 시스템·도면별로 상태마다 세기, Inst list 에 있는데 카드가 없는 태그 찾기.
// 시스템 = KKS 태그(00AAA00AA000)의 앞 다섯 글자(호기 2자리 + 시스템 3글자, 예: 02LAC). 그 모양이 아니면 '기타'.
// 진척은 계기 기준: 같은 Tag. No 카드가 여러 도면에 있으면 하나로 세고 가장 앞선 상태를 씀 (Tag 없는 카드는 하나씩).
import { INST_STATUSES, tagKey } from './instrument'
import { listKey, lookupTag } from './instList'

export const OTHER_SYSTEM = '기타'
const KKS = /(\d{2}[A-Z]{3})\d{2}[A-Z]{2}\d{3}/
const KKS_HEAD = /^(\d{2}[A-Z]{3})\d{2}/

export function systemOf(tag) {
  const k = String(tag ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  return k.match(KKS_HEAD)?.[1] ?? k.match(KKS)?.[1] ?? OTHER_SYSTEM
}

const RANK = new Map(INST_STATUSES.map((s, i) => [s.id, i]))
export const statusRank = (id) => RANK.get(id) ?? 0

// 카드 줄들 → 계기 하나씩 [{ key, tag, status, issue, rows: [카드 줄] }]
export function uniqueEquip(rows) {
  const byKey = new Map()
  for (const r of rows) {
    const k = tagKey(r.tag)
    const key = k || `#${r.docId}:${r.id}`
    const cur = byKey.get(key)
    if (!cur) byKey.set(key, { key, tag: r.tag, desc: r.desc, kind: r.kind, status: r.status, issue: !!r.issue, rows: [r] })
    else {
      cur.rows.push(r)
      if (statusRank(r.status) > statusRank(cur.status)) cur.status = r.status
      if (r.issue) cur.issue = true
      if (!cur.desc && r.desc) cur.desc = r.desc
    }
  }
  return [...byKey.values()]
}

// 목록용: 같은 Tag. No 카드 줄을 한 줄로 (Tag 없는 카드는 하나씩). 순서는 처음 나온 자리 그대로.
// 상태·완료 날짜는 가장 앞선 카드 것, Issue 는 하나라도 있으면, 숨김은 모두 숨겼을 때만.
// 줄에 cards: [같은 Tag 카드 줄들] (도면 순서), synced: 모두 같은 카드 묶음(sync)인지
export function mergeByTag(rows) {
  const byKey = new Map()
  const out = []
  for (const r of rows) {
    const k = tagKey(r.tag)
    const g = k ? byKey.get(k) : null
    if (g) g.push(r)
    else {
      const list = [r]
      if (k) byKey.set(k, list)
      out.push(list)
    }
  }
  return out.map((cards) => {
    if (cards.length === 1) return { ...cards[0], cards }
    let rep = cards[0]
    for (const c of cards) if (statusRank(c.status) > statusRank(rep.status)) rep = c
    const withIssue = cards.find((c) => c.issue)
    return {
      ...rep,
      desc: rep.desc || cards.find((c) => c.desc)?.desc || '',
      kind: rep.kind || cards.find((c) => c.kind)?.kind || '',
      issue: withIssue ? withIssue.issue : rep.issue,
      iss: withIssue ? withIssue.iss : rep.iss,
      hidden: cards.every((c) => c.hidden) ? rep.hidden : 0,
      cards,
      synced: !!rep.sync && cards.every((c) => c.sync === rep.sync),
    }
  })
}

const emptyCounts = () => new Map(INST_STATUSES.map((s) => [s.id, 0]))

// 항목들을 keyOf 로 묶어 상태별로 셈 → [{ key, total, counts, issues }]
export function groupCounts(items, keyOf) {
  const groups = new Map()
  for (const it of items) {
    const k = keyOf(it)
    let g = groups.get(k)
    if (!g) groups.set(k, (g = { key: k, total: 0, counts: emptyCounts(), issues: 0 }))
    g.total++
    g.counts.set(it.status, (g.counts.get(it.status) ?? 0) + 1)
    if (it.issue) g.issues++
  }
  return [...groups.values()]
}

export function totals(items) {
  return groupCounts(items, () => '')[0] ?? { key: '', total: 0, counts: emptyCounts(), issues: 0 }
}

// Inst list 줄 중 어느 카드와도 맞지 않는 것. 카드 태그는 lookupTag 로 목록 줄을 찾음 (카드에 '목록 값' 표시와 같은 규칙)
export function missingTags(listRows, cardRows) {
  if (!listRows.length) return []
  const have = new Set()
  for (const r of cardRows) {
    if (!r.tag) continue
    const hit = lookupTag(r.tag)
    have.add(listKey(hit ? hit.tag : r.tag))
  }
  return listRows.filter((r) => !have.has(listKey(r.tag)))
}

const collator = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' })
export const compareKeys = (a, b) => (a === OTHER_SYSTEM) - (b === OTHER_SYSTEM) || collator.compare(a, b)
