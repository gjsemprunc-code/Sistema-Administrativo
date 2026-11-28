import { sb } from './supabase'

/** Trae todas las filas de una consulta paginando de 1000 en 1000 (límite de la API). */
export async function fetchAll<T = any>(build: () => any, max = 20000): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await build().range(from, from + 999)
    if (error) throw new Error(error.message)
    out.push(...(data as T[])); if (!data || data.length < 1000) break
  }
  return out
}

/** Descarga un CSV que abre Excel. Neutraliza textos que empiezan con = + - @ (inyección de fórmulas). */
export function downloadCsv(name: string, rows: (string | number | null | undefined)[][]) {
  const safe = (x: unknown) => { const s = String(x ?? ''); return typeof x === 'string' && /^[=+\-@\t\r]/.test(s) && !/^-?[\d.,]+$/.test(s) ? "'" + s : s }
  const txt = '﻿' + rows.map((r) => r.map((x) => { const s = safe(x); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s }).join(';')).join('\n')
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }))
  a.download = name.replace(/[^\wÁÉÍÓÚáéíóúñÑ -]/g, '').replace(/\s+/g, '_') + '.csv'; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

export const audit = (company: string, action: string) => sb.from('audit_log').insert({ company_id: company, action })
export const EXPENSE_CATS = ['Alquiler', 'Servicios (luz, agua, internet)', 'Nómina', 'Transporte o flete', 'Mantenimiento', 'Impuestos', 'Compras menores', 'Otros']
