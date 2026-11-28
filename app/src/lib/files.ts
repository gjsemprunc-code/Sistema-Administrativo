// Exportar a Excel (.xlsx) y leer listas desde archivos (.xlsx, .csv, .txt).
type Cell = string | number | null | undefined

const fileName = (n: string) => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w -]/g, '').replace(/\s+/g, '_')

function save(blob: Blob, name: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

/** Descarga una hoja de Excel real (.xlsx) con encabezado en negrita y fijo. */
export async function downloadXlsx(name: string, header: string[], rows: Cell[][], widths: number[] = []) {
  const { default: write } = await import('write-excel-file/universal')
  const data: any[] = [header.map((v) => ({ value: v, fontWeight: 'bold' })), ...rows.map((r) => r.map((v) => (v === null || v === undefined || v === '' ? null : { value: v })))]
  const blob = await write(data, { columns: header.map((h, i) => ({ width: widths[i] || Math.max(10, h.length + 2) })), stickyRowsCount: 1 } as any).toBlob()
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
    return rows.map((r) => r.map((v) => (v === null || v === undefined ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim())))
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
