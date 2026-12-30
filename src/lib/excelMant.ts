import { isoDe, leerHojas } from './excelUtilidad'
import type { Clase } from './mantenimiento'

/** Lee la hoja "COMPRAS DE MANTENIMIENTO - <equipo>" del Excel de utilidad por equipo. */
export interface FilaMant { fila: number; fecha: string; proveedor: string; descripcion: string; tipo_doc: string; correctivo: boolean; moneda: 'PEN' | 'USD'; precio: number; cantidad: number; tc: number; total: number; clase: Clase }
export interface HojaMant { titulo: string; filas: FilaMant[]; omitidas: number }
const norm = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const claseDe = (d: string): Clase => (/PEAJE/.test(d) ? 'PEAJE' : /CENA|ALMUERZO|DESAYUNO|HOSPEDAJE|HOTEL|PASAJE|VIATICO|ALIMENT/.test(d) ? 'VIÁTICOS' : /SERVICIO|SERV\.|MANO DE OBRA|REPARACION/.test(d) ? 'SERVICIO DE TALLER' : 'REPUESTO')
const docDe = (d: string) => (/FACTURA/.test(d) && !/^NO /.test(d) ? 'FACTURA' : /BOLETA/.test(d) ? 'BOLETA' : /NOTA/.test(d) ? 'NOTA DE VENTA' : /HONORARIO/.test(d) ? 'RECIBO POR HONORARIOS' : /LIBRE|^NO /.test(d) ? 'LIBRE' : '')

export function leerMantenimiento(datos: Uint8Array): HojaMant {
  const h = leerHojas(datos).find(x => x.slice(0, 3).some(f => f.some(c => /COMPRAS? DE MANTENIMIENTO/.test(norm(c)))))
  if (!h) throw new Error('no tiene la hoja "COMPRAS DE MANTENIMIENTO".')
  const titulo = String(h.slice(0, 3).flat().find(c => /COMPRAS? DE MANTENIMIENTO/.test(norm(c)))).trim()
  const ic = h.findIndex(f => f.some(c => /^FECHA/.test(norm(c)))), cab = (h[ic] ?? []).map(norm), col = (re: RegExp) => cab.findIndex(c => re.test(c))
  const C = { fecha: col(/^FECHA/), nombre: col(/^NOMBRE/), desc: col(/^DESCRIPCION/), doc: col(/DOCUMENTO/), tipo: col(/TIPO DE MANT/), pen: col(/UNIDAD S\//), usd: col(/UNIDAD \$/), cant: col(/^CANTIDAD$/), tc: col(/^T\.? ?C/), tot: col(/TOTAL S\//) }
  if (ic < 0 || C.desc < 0 || C.tot < 0) throw new Error('la hoja de mantenimiento no tiene las columnas esperadas.')
  const filas: FilaMant[] = []; let omitidas = 0
  h.slice(ic + 1).forEach((f, k) => {
    const v = (i: number) => (i < 0 ? null : f[i] ?? null), num = (i: number) => Number(v(i)) || 0
    if (f.some(c => /^TOTAL/.test(norm(c)))) return
    const descripcion = String(v(C.desc) ?? '').replace(/\s+/g, ' ').trim(), total = num(C.tot); if (!descripcion && !total) return
    const fecha = isoDe(v(C.fecha)), cantidad = num(C.cant) || 1, usd = num(C.usd), tc = num(C.tc), enUsd = usd > 0 && tc > 0, precio = enUsd ? usd : num(C.pen) || total / cantidad
    if (!fecha || !descripcion || !(precio > 0)) { omitidas++; return }
    filas.push({ fila: ic + k + 2, fecha, descripcion, proveedor: String(v(C.nombre) ?? '').replace(/\s+/g, ' ').trim().toUpperCase(), tipo_doc: docDe(norm(v(C.doc))), correctivo: !/PREVENTIV/.test(norm(v(C.tipo))), moneda: enUsd ? 'USD' : 'PEN', precio, cantidad, tc: enUsd ? tc : 0, total: Math.round(precio * cantidad * (enUsd ? tc : 1) * 100) / 100, clase: claseDe(norm(descripcion)) })
  })
  return { titulo, filas, omitidas }
}
/** Agrupa en un mismo trabajo las filas del mismo tipo con fechas seguidas (hasta 1 día de diferencia). */
export function agrupar(filas: FilaMant[]): FilaMant[][] {
  const g: FilaMant[][] = []
  ;[true, false].forEach(c => {
    let a: FilaMant[] | null = null
    filas.filter(f => f.correctivo === c).sort((x, y) => x.fecha.localeCompare(y.fecha) || x.fila - y.fila).forEach(f => { if (a && (Date.parse(f.fecha) - Date.parse(a[a.length - 1].fecha)) / 86400000 <= 1) a.push(f); else g.push(a = [f]) })
  })
  return g
}
