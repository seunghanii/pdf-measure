// 엑셀(.xlsx) 파일 만들기 (라이브러리 없이 fflate 로 압축만).
// sheets: [{ name, head: [글], rows: [[칸...]], widths?: [글자 수] }]
// 칸: 글 | 숫자 | { v, fill: '#rrggbb', bold } | { date: 'YYYY-MM-DD' } | { pct: 0.42 } | null
// 첫 줄(head)은 굵게 + 옅은 바탕, 틀 고정, 자동 필터.
import { zipSync, strToU8 } from 'fflate'

const esc = (s) =>
  String(s)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const colName = (n) => {
  let s = ''
  for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

const DAY = 86400000
const EPOCH = Date.UTC(1899, 11, 30)
function serial(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? '')
  return m ? (Date.UTC(+m[1], +m[2] - 1, +m[3]) - EPOCH) / DAY : null
}

// 꾸밈(xf) 모음: 같은 모양은 한 번만
function makeStyles() {
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>']
  const fillIds = new Map()
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']
  const xfIds = new Map([['0|0|0', 0]])
  const fillOf = (hex) => {
    if (!hex) return 0
    const rgb = 'FF' + hex.replace('#', '').toUpperCase()
    if (!fillIds.has(rgb)) {
      fillIds.set(rgb, fills.length)
      fills.push(`<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`)
    }
    return fillIds.get(rgb)
  }
  const xf = ({ bold = false, fill = null, fmt = 0 } = {}) => {
    const f = fillOf(fill)
    const key = `${bold ? 1 : 0}|${f}|${fmt}`
    if (!xfIds.has(key)) {
      xfIds.set(key, xfs.length)
      xfs.push(
        `<xf numFmtId="${fmt}" fontId="${bold ? 1 : 0}" fillId="${f}" borderId="0" xfId="0"${fmt ? ' applyNumberFormat="1"' : ''}${bold ? ' applyFont="1"' : ''}${f ? ' applyFill="1"' : ''}/>`,
      )
    }
    return xfIds.get(key)
  }
  const xml = () =>
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts>' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>' +
    `<fills count="${fills.length}">${fills.join('')}</fills>` +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>'
  return { xf, xml }
}

const HEAD_FILL = '#E8ECF4'

function sheetXml(sheet, styles) {
  const head = sheet.head ?? []
  const all = [head.map((h) => ({ v: h, bold: true, fill: HEAD_FILL })), ...(sheet.rows ?? [])]
  const width = Math.max(1, head.length, ...all.map((r) => r.length))
  const rowsXml = all
    .map((r, ri) => {
      const cells = []
      r.forEach((raw, ci) => {
        if (raw == null || raw === '') return
        const ref = `${colName(ci)}${ri + 1}`
        const c = typeof raw === 'object' ? raw : { v: raw }
        if (c.date !== undefined) {
          const n = serial(c.date)
          if (n == null) return
          cells.push(`<c r="${ref}" s="${styles.xf({ fmt: 164, fill: c.fill, bold: c.bold })}"><v>${n}</v></c>`)
          return
        }
        if (c.pct !== undefined) {
          cells.push(`<c r="${ref}" s="${styles.xf({ fmt: 9, fill: c.fill, bold: c.bold })}"><v>${Number(c.pct) || 0}</v></c>`)
          return
        }
        const s = styles.xf({ fill: c.fill, bold: c.bold })
        if (typeof c.v === 'number' && Number.isFinite(c.v)) cells.push(`<c r="${ref}"${s ? ` s="${s}"` : ''}><v>${c.v}</v></c>`)
        else if (c.v != null && c.v !== '') cells.push(`<c r="${ref}" t="inlineStr"${s ? ` s="${s}"` : ''}><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`)
      })
      return `<row r="${ri + 1}">${cells.join('')}</row>`
    })
    .join('')
  const widths = sheet.widths ?? []
  const cols = Array.from({ length: width }, (_, i) => {
    const w = widths[i] ?? Math.min(50, Math.max(8, ...all.slice(0, 300).map((r) => String(typeof r[i] === 'object' && r[i] ? (r[i].v ?? r[i].date ?? '') : (r[i] ?? '')).length + 2)))
    return `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`
  }).join('')
  const ref = `A1:${colName(width - 1)}${Math.max(1, all.length)}`
  return {
    ref,
    xml:
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="15"/>' +
      `<cols>${cols}</cols>` +
      `<sheetData>${rowsXml}</sheetData>` +
      (head.length ? `<autoFilter ref="${ref}"/>` : '') +
      '</worksheet>',
  }
}

// 시트 이름: 엑셀이 받지 않는 글자 빼고 31글자, 겹치지 않게
function sheetNames(sheets) {
  const used = new Set()
  return sheets.map((s, i) => {
    let base = String(s.name ?? '').replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || `Sheet${i + 1}`
    let name = base
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, 28)} (${n})`
    used.add(name.toLowerCase())
    return name
  })
}

export function buildXlsx(sheets) {
  const styles = makeStyles()
  const names = sheetNames(sheets)
  const files = {}
  const defined = []
  sheets.forEach((s, i) => {
    const { xml, ref } = sheetXml(s, styles)
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(xml)
    if (s.head?.length) defined.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${esc(names[i].replace(/'/g, "''"))}'!${ref.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}</definedName>`)
  })
  files['[Content_Types].xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '</Types>',
  )
  files['_rels/.rels'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>',
  )
  files['xl/workbook.xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<bookViews><workbookView/></bookViews><sheets>' +
      names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
      '</sheets>' +
      (defined.length ? `<definedNames>${defined.join('')}</definedNames>` : '') +
      '</workbook>',
  )
  files['xl/_rels/workbook.xml.rels'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      '</Relationships>',
  )
  files['xl/styles.xml'] = strToU8(styles.xml())
  return new Blob([zipSync(files, { level: 6 })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

// 오늘 날짜 (파일 이름용) 2026-11-28
export function today() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function downloadXlsx(sheets, fileName) {
  const url = URL.createObjectURL(buildXlsx(sheets))
  const a = document.createElement('a')
  a.href = url
  a.download = /\.xlsx$/i.test(fileName) ? fileName : `${fileName}.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
