// Exportar a Excel (.xlsx) y leer listas desde archivos (.xlsx, .csv, .txt).
type Cell = string | number | null | undefined

const fileName = (n: string) => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w -]/g, '').replace(/\s+/g, '_')

function save(blob: Blob, name: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

/** Descarga una hoja de Excel real (.xlsx) con encabezado en negrita y fijo. */
export async function downloadXlsx(name: string, header: string[], rows: Cell[][], widths: number[] = [], formats: (string | undefined)[] = []) {
  const { default: write } = await import('write-excel-file/universal')
  const data: any[] = [header.map((v) => ({ value: v, fontWeight: 'bold', wrap: true })), ...rows.map((r) => r.map((v, i) => (v === null || v === undefined || v === '' ? (formats[i] ? { type: Number, value: null, format: formats[i] } : null) : typeof v === 'number' && formats[i] ? { value: v, format: formats[i] } : { value: v })))]
  const blob = await write(data, { columns: header.map((h, i) => ({ width: widths[i] || Math.max(10, h.length + 2) })), stickyRowsCount: 1 } as any).toBlob()
  save(blob, fileName(name) + '.xlsx')
}

export type Sheet = { name: string; header: string[]; rows: Cell[][]; formats?: (string | undefined)[] }
/** Descarga un libro de Excel con varias hojas (respaldo). */
export async function downloadXlsxBook(name: string, sheets: Sheet[]) {
  const { default: write } = await import('write-excel-file/universal')
  const cell = (v: Cell, f?: string) => (v === null || v === undefined || v === '' ? (f ? { type: Number, value: null, format: f } : null) : typeof v === 'number' && f ? { value: v, format: f } : { value: v })
  const book = sheets.map((sh) => ({
    sheet: sh.name.slice(0, 31), stickyRowsCount: 1,
    columns: sh.header.map((h, i) => ({ width: Math.min(40, Math.max(10, h.length + 2, ...sh.rows.slice(0, 200).map((r) => String(r[i] ?? '').length + 1))) })),
    data: [sh.header.map((v) => ({ value: v, fontWeight: 'bold', wrap: true })), ...sh.rows.map((r) => r.map((v, i) => cell(v, sh.formats?.[i])))],
  }))
  const blob = await write(book as any).toBlob()
  save(blob, fileName(name) + '.xlsx')
}

/** Lee la primera hoja de un .xlsx, o un .csv/.txt separado por punto y coma, tabulación o coma. */
export async function readTable(file: File): Promise<string[][]> {
  if (file.size > 5 * 1024 * 1024) throw new Error('El archivo es muy pesado (máximo 5 MB)')
  const n = file.name.toLowerCase()
  if (n.endsWith('.xlsx')) {
    const { readSheet } = await import('read-excel-file/universal')
    let rows: any[][]
    try { rows = await readSheet(file) as any[][] } catch { throw new Error('No se pudo leer el archivo de Excel') }
    const shown = await shownDecimals(file).catch(() => new Map<string, string>())
    return rows.map((r, i) => r.map((v, j) => (v === null || v === undefined ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : shown.get(i + ',' + j) ?? String(v).trim())))
  }
  if (n.endsWith('.xls')) throw new Error('Ese es el formato antiguo de Excel (.xls). Guárdalo como .xlsx o .csv e inténtalo de nuevo')
  if (!/\.(csv|txt|tsv)$/.test(n)) throw new Error('Usa un archivo de Excel (.xlsx) o CSV')
  let txt = await file.text(); txt = txt.replace(/^﻿/, '')
  const lines = txt.split(/\r?\n/).filter((l) => l.trim())
  const sep = /\t/.test(lines[0] || '') ? '\t' : /;/.test(lines[0] || '') ? ';' : ','
  return lines.map((l) => splitLine(l, sep))
}

function splitLine(l: string, sep: string): string[] {
  const out: string[] = []; let cur = '', q = false
  for (let i = 0; i < l.length; i++) {
    const ch = l[i]
    if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++ } else if (ch === '"') q = false; else cur += ch }
    else if (ch === '"') q = true; else if (ch === sep) { out.push(cur.trim()); cur = '' } else cur += ch
  }
  out.push(cur.trim()); return out
}

/**
 * Celdas numéricas con formato de 3 decimales fijos ("0.000" o "#,##0.000"): devuelve el texto como se ve.
 * Pasa cuando alguien escribe 1.290 en un Excel que usa punto decimal: guarda 1,29 pero muestra "1.290".
 * Con el texto visible, la importación en Chile lo lee como mil doscientos noventa. Clave: "fila,columna" desde 0.
 */
async function shownDecimals(file: File): Promise<Map<string, string>> {
  const { unzipSync, strFromU8 } = await import('fflate')
  const z = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (f) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|styles\.xml|worksheets\/[^/]+\.xml)$/.test(f.name) })
  const txt = (n: string) => (z[n] ? strFromU8(z[n]) : ''), out = new Map<string, string>()
  const rid = txt('xl/workbook.xml').match(/<(?:\w+:)?sheet\b[^>]*\br:id="([^"]+)"/)?.[1]
  const rel = [...txt('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => r.includes(`Id="${rid}"`))
  const target = rel?.match(/Target="([^"]+)"/)?.[1]; if (!target) return out
  const sheet = txt(target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, ''))
  const styles = txt('xl/styles.xml'), fmt3 = new Set<number>()
  for (const m of styles.matchAll(/<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)) if (/^(#,##)?0\.000$/.test(m[2])) fmt3.add(Number(m[1]))
  if (!fmt3.size) return out
  const xfs = (styles.match(/<cellXfs\b[\s\S]*?<\/cellXfs>/)?.[0] || '').match(/<xf\b[^>]*>/g) || []
  const styl3 = new Set(xfs.map((x, i) => (fmt3.has(Number(x.match(/numFmtId="(\d+)"/)?.[1])) ? i : -1)).filter((i) => i >= 0))
  for (const m of sheet.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const at = m[1], s = Number(at.match(/\bs="(\d+)"/)?.[1]), t = at.match(/\bt="(\w+)"/)?.[1] || 'n'
    if (!styl3.has(s) || t !== 'n') continue
    const v = Number(m[2]?.match(/<v>([^<]*)<\/v>/)?.[1]), ref = at.match(/\br="([A-Z]+)(\d+)"/); if (!ref || !Number.isFinite(v)) continue
    const col = [...ref[1]].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1
    out.set(Number(ref[2]) - 1 + ',' + col, v.toFixed(3))
  }
  return out
}
