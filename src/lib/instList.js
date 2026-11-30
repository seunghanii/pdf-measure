// Inst list: 사용자가 올린 계기 목록 (Tag. No → Description, Type).
// Equipment 박스에 Tag. No 가 들어가면(직접 입력·박스 읽기·태그 찾기) 이 목록에서 찾아 Description 과 Type 을 채움.
// 저장 모양: { rows: [{ tag, desc, type }], name: 올린 파일 이름, at: 올린 시각(ms) }
// 로그인했으면 documents 특별한 줄 __inst_list__ (스키마 변경 없음), 아니면 이 브라우저. 올릴 때마다 전체를 바꿈.
// 화면 여러 곳(홈 설정 창, 도면 안 Equipment 칸)이 같은 목록을 보도록 모듈 하나에 들고 있음.
import { useSyncExternalStore } from 'react'

const KEY = 'pdf-measure:inst-list'
export const EMPTY_INST_LIST = { rows: [], name: '', at: 0, edited: 0 }
export const MAX_ROWS = 50000

// 비교용 열쇠: 기호·띄어쓰기 모두 뺌 ("FT-1001" = "FT 1001" = "ft1001")
export const listKey = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9가-힣]/g, '')

const str = (v, n) => String(v ?? '').trim().slice(0, n)

// Description 글 다듬기: 탭·줄바꿈·여러 칸 띄어쓰기를 한 칸으로, 괄호 안쪽 공백 빼기 ("( SPARE)" → "(SPARE)")
export const cleanDesc = (v) =>
  String(v ?? '')
    .replace(/[\t\r\n\u00a0]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/\( /g, '(')
    .replace(/ \)/g, ')')
    .trim()

// 한 칸에 적힌 Tag. No 를 실제 태그들로 (KKS 형식 00AAA00AA000)
// - 숫자로 시작하는 태그는 띄어쓰기·줄바꿈을 모두 뺌 ("00PGB 18CT001" → "00PGB18CT001")
// - 계통 번호를 / 로 묶은 것: "02LAC11/12/13CP501" → 02LAC11CP501, 02LAC12CP501, 02LAC13CP501
// - 끝 번호를 / 로 묶은 것: "00PGB18CT302/304/306" → 00PGB18CT302, 00PGB18CT304, 00PGB18CT306
// 그 밖의 글(장비 이름 등)은 그대로
export function splitTag(raw) {
  let t = String(raw ?? '').toUpperCase().trim()
  if (/^\d{2}/.test(t)) t = t.replace(/\s+/g, '')
  if (!t.includes('/')) return [t]
  let m = t.match(/^(\d{2}[A-Z]{3})(\d{2}(?:\/\d{2})+)([A-Z]{2}\d{3}[A-Z]?)$/)
  if (m) return m[2].split('/').map((n) => m[1] + n + m[3])
  m = t.match(/^(\d{2}[A-Z]{3}\d{2}[A-Z]{2})(\d{3}[A-Z]?(?:\/\d{3}[A-Z]?)+)$/)
  if (m) return m[2].split('/').map((n) => m[1] + n)
  return [t]
}

export function normalizeInstList(l) {
  if (!l || !Array.isArray(l.rows)) return EMPTY_INST_LIST
  const rows = []
  for (const r of l.rows.slice(0, MAX_ROWS)) {
    const desc = cleanDesc(r?.desc).slice(0, 300)
    const type = str(r?.type, 20).toUpperCase()
    for (const tag of splitTag(str(r?.tag, 80))) if (listKey(tag)) rows.push({ tag, desc, type })
  }
  return { rows, name: str(l.name, 200), at: Number(l.at) || 0, edited: Number(l.edited) || 0 }
}

const keyOf = (scope) => (scope ? `${KEY}:${scope}` : KEY)

export function loadLocalInstList(scope) {
  try {
    return normalizeInstList(JSON.parse(localStorage.getItem(keyOf(scope))))
  } catch {
    return EMPTY_INST_LIST
  }
}

export function saveLocalInstList(list, scope) {
  try {
    localStorage.setItem(keyOf(scope), JSON.stringify(list))
  } catch {
    // 저장소가 꽉 찼거나 못 쓰는 환경(시크릿 모드 등)
  }
}

// ---------- 지금 목록 (모듈 하나에 보관, 바뀌면 알림) ----------
let current = EMPTY_INST_LIST
let index = null // { exact: Map(열쇠 → 줄), keys: [[열쇠, 줄]] }
const listeners = new Set()

function setCurrent(list) {
  current = list
  index = null
  for (const fn of listeners) fn()
}

const subscribe = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export const getInstList = () => current
export const useInstList = () => useSyncExternalStore(subscribe, getInstList)

let loadedFrom = null
// 로그인 상태(store)가 바뀔 때마다 한 번 불러옴
export function loadInstList(store) {
  if (!store || loadedFrom === store) return
  loadedFrom = store
  setCurrent(EMPTY_INST_LIST)
  store
    .getInstList?.()
    .then((l) => {
      if (loadedFrom !== store) return
      const list = normalizeInstList(l)
      setCurrent(list)
      // 예전에 올린 목록에 묶인 태그·띄어쓰기가 있었으면 나눈 목록으로 한 번 다시 저장
      const before = Array.isArray(l?.rows) ? l.rows.map((r) => r?.tag).join('\n') : ''
      if (list.rows.length && before !== list.rows.map((r) => r.tag).join('\n'))
        store.saveInstList?.(list)?.catch?.((e) => console.warn('Inst list 다시 저장 실패', e))
    })
    .catch((e) => console.warn('Inst list 를 불러오지 못함', e))
}

// 새 목록으로 통째로 바꾸고 저장
export async function replaceInstList(store, list) {
  const next = normalizeInstList({ ...list, at: Date.now() })
  setCurrent(next)
  await store?.saveInstList?.(next)
  return next
}

// ---------- 앱 안에서 고치기 (Inst list 창 표) ----------
// 한 칸 고칠 때마다 목록 전체를 저장. 저장은 차례대로 하나씩, 저장하는 사이 또 고치면 마지막 것만 한 번 더
let saving = null
let queued = null
function saveInOrder(store, list) {
  if (!store?.saveInstList) return Promise.resolve()
  if (saving) {
    queued = { store, list }
    return saving
  }
  saving = Promise.resolve(store.saveInstList(list))
    .catch((e) => {
      console.warn('Inst list 저장 실패', e)
      throw e
    })
    .finally(() => {
      saving = null
      if (queued) {
        const q = queued
        queued = null
        saveInOrder(q.store, q.list).catch(() => {})
      }
    })
  return saving
}

// 줄 목록을 통째로 바꾸고 저장 (이름·올린 파일은 그대로, 고친 시각만)
export function setInstRows(store, rows) {
  const now = Date.now()
  const next = normalizeInstList({ ...current, rows, at: now, edited: now })
  setCurrent(next)
  return saveInOrder(store, next)
}

// 한 줄 고치기: tag 로 찾은 줄에 patch ({ tag?, desc?, type? }). Tag 를 바꿀 때 다른 줄과 겹치면 'dup'
export function editInstRow(store, tag, patch) {
  const k = listKey(tag)
  const i = current.rows.findIndex((r) => listKey(r.tag) === k)
  if (i < 0) return { error: 'missing' }
  const row = { ...current.rows[i], ...patch }
  if ('tag' in patch) {
    row.tag = String(patch.tag ?? '').toUpperCase().trim()
    if (!listKey(row.tag)) return { error: 'empty' }
    const keys = splitTag(row.tag).map(listKey)
    if (current.rows.some((r, j) => j !== i && keys.includes(listKey(r.tag)))) return { error: 'dup' }
  }
  const prev = current.rows[i]
  const rows = current.rows.slice()
  rows[i] = row
  const saved = setInstRows(store, rows)
  // 카드에 옮길 것 (lib/instListCards.js). / 로 여러 태그가 되면 Tag 는 옮기지 않음
  const one = splitTag(row.tag).length === 1
  const after = { tag: one ? row.tag.toUpperCase() : prev.tag, desc: cleanDesc(row.desc), type: str(row.type, 20).toUpperCase() }
  return { saved, change: { from: prev.tag, old: { desc: prev.desc, type: prev.type }, row: after } }
}

// 줄 더하기 (맨 위에). 이미 있는 Tag 면 'dup'
export function addInstRow(store, row) {
  const tag = String(row?.tag ?? '').toUpperCase().trim()
  if (!listKey(tag)) return { error: 'empty' }
  const keys = splitTag(tag).map(listKey)
  if (current.rows.some((r) => keys.includes(listKey(r.tag)))) return { error: 'dup' }
  const saved = setInstRows(store, [{ tag, desc: row.desc ?? '', type: row.type ?? '' }, ...current.rows])
  const change = keys.length === 1 ? { from: tag, old: { desc: '', type: '' }, row: { tag, desc: cleanDesc(row.desc), type: str(row.type, 20).toUpperCase() } } : null
  return { saved, change }
}

// 줄 지우기 (Tag 여러 개)
export function removeInstRows(store, tags) {
  const drop = new Set(tags.map(listKey))
  return { saved: setInstRows(store, current.rows.filter((r) => !drop.has(listKey(r.tag)))) }
}

function getIndex() {
  if (!index) {
    const exact = new Map()
    for (const r of current.rows) exact.set(listKey(r.tag), r)
    index = { exact, keys: [...exact] }
  }
  return index
}

// Tag. No → 목록 줄 (없으면 null)
// 정확히 같은 것 먼저. 없으면 번호 부분만 읽힌 경우("02GCX30CP001" → "PT-02GCX30CP001"):
// 목록 태그가 '영문 글자 + 이 번호' 이고 그런 줄이 하나뿐일 때 (번호 6글자 이상, 숫자로 시작)
export function lookupTag(tag) {
  const k = listKey(tag)
  if (!k || !current.rows.length) return null
  const { exact, keys } = getIndex()
  if (exact.has(k)) return exact.get(k)
  if (k.length < 6 || !/^\d/.test(k)) return null
  let found = null
  for (const [key, row] of keys) {
    if (key.endsWith(k) && /^[A-Z]+$/.test(key.slice(0, -k.length))) {
      if (found) return null
      found = row
    }
  }
  return found
}

// ---------- 파일 읽기 (CSV, 엑셀) ----------

// 글자 인코딩: UTF-8 이 아니면 한국어 윈도우 엑셀이 저장한 CSV(CP949)로 봄
function decode(buf) {
  const bytes = new Uint8Array(buf)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '')
  } catch {
    try {
      return new TextDecoder('euc-kr').decode(bytes)
    } catch {
      return new TextDecoder('utf-8').decode(bytes)
    }
  }
}

// CSV 글 → [[칸, ...], ...] (따옴표로 묶은 칸, 칸 안 쉼표·줄바꿈, "" 지원). 구분자는 첫 줄로 짐작 (, ; 탭)
export function parseCsv(text) {
  const firstLine = text.slice(0, text.search(/\r?\n|$/))
  const counts = [',', ';', '\t'].map((d) => [d, firstLine.split(d).length])
  const sep = counts.sort((a, b) => b[1] - a[1])[0][1] > 1 ? counts[0][0] : ','
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i++
        } else quoted = false
      } else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === sep) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

// 제목 칸 글 → 어느 열인지 ('tag' | 'desc' | 'type' | null). 영문·한글만 남겨 소문자로 비교
const HEAD_LEN = 30
export function headKind(cell) {
  const c = String(cell ?? '').toLowerCase().replace(/[^a-z가-힣]/g, '')
  if (!c || c.length > HEAD_LEN) return null
  if (/^(tag|tagno|tagnumber|tagname|태그|태그번호)$/.test(c) || /^(inst|instrument|equipment|equip|item)tag(no|number|name)?$/.test(c)) return 'tag'
  if (/^(desc|description|servicedescription|service|설명|서비스)$/.test(c) || /description$/.test(c)) return 'desc'
  if (/^(type|kind|종류|타입|형식)$/.test(c) || /^(inst|instrument|equipment|equip)type$/.test(c)) return 'type'
  return null
}

// 제목 줄 찾기: 위에서 HEAD_ROWS 줄 안에서 제목 칸이 가장 많이 맞는 줄 (Tag 칸 2점, 나머지 1점, 같으면 위쪽)
// → { row, tag, desc, type } (열 번호, 없으면 -1) | null
const HEAD_ROWS = 50
function findHeader(table) {
  let best = null
  for (let r = 0; r < Math.min(table.length, HEAD_ROWS); r++) {
    const col = { row: r, tag: -1, desc: -1, type: -1 }
    const cells = table[r] ?? []
    for (let c = 0; c < cells.length; c++) {
      const k = headKind(cells[c])
      if (k && col[k] < 0) col[k] = c
    }
    const score = (col.tag >= 0 ? 2 : 0) + (col.desc >= 0 ? 1 : 0) + (col.type >= 0 ? 1 : 0)
    if (score && (!best || score > best.score)) best = { ...col, score }
  }
  return best
}

const emptyResult = () => ({ byKey: new Map(), skipped: 0, dup: 0 })

// 표 하나를 읽어 acc 에 더함. 제목 줄은 어디에 있어도 찾음 (예: D3 에 Description → D열 4행부터).
// 제목을 못 찾으면 fallback 일 때만 1행 제목·A/B/C 로 읽음. 읽은 Tag 수, Tag 열을 못 찾으면 -1
function addTable(table, acc, fallback) {
  const found = findHeader(table)
  const col = found ?? (fallback ? { row: 0, tag: 0, desc: 1, type: 2 } : null)
  if (!col || col.tag < 0) return -1
  let n = 0
  for (let i = col.row + 1; i < table.length; i++) {
    const r = table[i] ?? []
    const tags = splitTag(str(r[col.tag], 80)).filter((t) => listKey(t))
    if (!tags.length) {
      if (r.some((c) => str(c, 1))) acc.skipped++
      continue
    }
    const desc = col.desc >= 0 ? str(r[col.desc], 300) : ''
    const type = col.type >= 0 ? str(r[col.type], 20).toUpperCase() : ''
    for (const tag of tags) {
      const k = listKey(tag)
      if (acc.byKey.has(k)) acc.dup++ // 같은 Tag. No 가 또 나오면 아래 줄(뒤 시트)로
      acc.byKey.set(k, { tag, desc, type })
      n++
    }
  }
  return n
}

// 표(2차원 배열) → { rows, skipped, dup }
export function rowsFromTable(table) {
  const acc = emptyResult()
  addTable(table, acc, true)
  return { rows: [...acc.byKey.values()], skipped: acc.skipped, dup: acc.dup }
}

// 엑셀 시트 여러 개 → 보이는 시트를 모두 합쳐 { rows, skipped, dup, sheets: [{ name, count }] }
// count -1 = 제목(Tag. No) 칸을 못 찾아 건너뛴 시트
export function rowsFromSheets(sheets) {
  const shown = sheets.filter((s) => !s.hidden)
  const list = shown.length ? shown : sheets
  const acc = emptyResult()
  const info = list.map((s) => ({ name: s.sheet ?? '', count: addTable(s.data ?? [], acc, list.length === 1) }))
  return { rows: [...acc.byKey.values()], skipped: acc.skipped, dup: acc.dup, sheets: info }
}

// 올린 파일 → { rows, skipped, dup, sheets? }. CSV 가 기본, .xlsx/.xlsm 은 보이는 시트를 모두 합침
export async function readInstFile(file) {
  if (/\.xls[xm]$/i.test(file.name)) {
    const { parseXlsx } = await import('./xlsx')
    return rowsFromSheets(await parseXlsx(file))
  }
  if (/\.xls$/i.test(file.name)) throw new Error('예전 엑셀(.xls)은 못 읽어요. CSV 로 저장해서 올려 주세요.')
  return rowsFromTable(parseCsv(decode(await file.arrayBuffer())))
}

// 올린 파일 → 시트 표 [{ sheet, data, hidden }] (CSV 는 시트 하나). 다른 기능(상태 일괄 변경)도 씀
export async function readTables(file) {
  if (/\.xls[xm]$/i.test(file.name)) {
    const { parseXlsx } = await import('./xlsx')
    return (await parseXlsx(file)).map((s) => ({ sheet: s.sheet, data: s.data ?? [], hidden: s.hidden }))
  }
  if (/\.xls$/i.test(file.name)) throw new Error('예전 엑셀(.xls)은 못 읽어요. CSV 나 .xlsx 로 저장해서 올려 주세요.')
  return [{ sheet: file.name, data: parseCsv(decode(await file.arrayBuffer())), hidden: false }]
}

// ---------- 내보내기 ----------
const csvCell = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)

export function instListCsv(rows) {
  const lines = [['Tag. No', 'Description', 'Type'], ...rows.map((r) => [r.tag, r.desc, r.type])]
  return '﻿' + lines.map((l) => l.map((c) => csvCell(String(c ?? ''))).join(',')).join('\r\n') + '\r\n'
}

export function downloadCsv(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
