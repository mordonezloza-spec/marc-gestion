import { strFromU8, unzipSync } from 'fflate'
import type { CostoReal } from './types'

/** Lee el cuadro "UTILIDAD - <RQ>.xlsx" de MARC y lo convierte en filas de Costos reales. */

type Celda = string | number | null
type Hoja = Celda[][]
export interface FilaExcel extends CostoReal { fila: number; incluir: boolean; aviso?: string }
export interface CuadroExcel {
  archivo: string; numero: string | null; titulo: string; filas: FilaExcel[]
  presupuesto: number | null; totalExcel: number | null; utilidadExcel: number | null; gastosAdmPct: number; avisos: string[]
}

const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100
const num = (v: Celda | undefined) => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0)
const txt = (v: Celda | undefined) => String(v ?? '').replace(/\s+/g, ' ').trim()
const norm = (v: Celda | undefined) => txt(v).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/* ---------- Lectura del .xlsx (zip + XML), con los valores ya calculados por Excel ---------- */
const xml = (b?: Uint8Array) => (b ? new DOMParser().parseFromString(strFromU8(b), 'application/xml') : null)
const tags = (n: Document | Element, t: string) => Array.from(n.getElementsByTagNameNS('*', t))
const pos = (ref: string): [number, number] => {
  const m = /^([A-Z]+)(\d+)$/.exec(ref)!
  return [Number(m[2]) - 1, [...m[1]].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1]
}
export function leerHojas(datos: Uint8Array): Hoja[] {
  const z = unzipSync(datos, { filter: f => /sharedStrings\.xml$|worksheets\/[^/]+\.xml$/.test(f.name) })
  const comp = xml(z['xl/sharedStrings.xml'])
  // se omite el texto fonético (rPh), que no es parte del valor
  const textos = comp ? tags(comp, 'si').map(si => tags(si, 't').filter(t => t.parentElement?.localName !== 'rPh').map(t => t.textContent).join('')) : []
  return Object.keys(z).filter(k => k.includes('worksheets/')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map(k => {
    const d = xml(z[k])!, h: Hoja = []
    tags(d, 'c').forEach(c => {
      const ref = c.getAttribute('r'); if (!ref) return
      const [f, col] = pos(ref), t = c.getAttribute('t'), v = tags(c, 'v')[0]?.textContent
      const val: Celda = t === 's' ? textos[Number(v)] ?? null : t === 'inlineStr' ? tags(c, 't').map(x => x.textContent).join('')
        : t === 'e' || v == null || v === '' ? null : t === 'str' || t === 'd' ? v : Number(v)
      ;(h[f] ??= [])[col] = val
    })
    // Celdas combinadas hacia abajo (una factura con varios ítems): repite el valor
    tags(d, 'mergeCell').forEach(m => {
      const [a, b] = (m.getAttribute('ref') || '').split(':'); if (!a || !b) return
      const [f1, c1] = pos(a), [f2, c2] = pos(b); if (c1 !== c2) return
      for (let f = f1 + 1; f <= f2; f++) (h[f] ??= [])[c1] = h[f1]?.[c1] ?? null
    })
    return Array.from(h, x => Array.from(x ?? [], y => y ?? null))
  })
}

export const isoDe = (v: Celda): string | null => {
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10)
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(txt(v)); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return /^\d{4}-\d{2}-\d{2}/.test(txt(v)) ? txt(v).slice(0, 10) : null
}
const comprobanteDe = (v: Celda) => {
  const s = norm(v)
  if (/HONORARIO/.test(s)) return 'RECIBO POR HONORARIOS'
  if (!s || /^NO /.test(s) || /LIBRE|SIN/.test(s)) return 'SIN COMPROBANTE'
  if (/BOLETA/.test(s)) return 'BOLETA'
  if (/NOTA/.test(s)) return 'NOTA DE VENTA'
  if (/TICKET/.test(s)) return 'TICKET'
  return /FACT/.test(s) ? 'FACTURA' : 'SIN COMPROBANTE'
}

/** Número de RQ con el formato del sistema: AA-NNNN-MM-AAAA */
const rqDe = (s: string) => { const m = /(\d{2})\s*-\s*(\d{3,4})\s*-\s*(\d{2})\s*-\s*(20\d{2})/.exec(s); return m ? `${m[1]}-${m[2].padStart(4, '0')}-${m[3]}-${m[4]}` : null }

export function interpretar(archivo: string, datos: Uint8Array): CuadroExcel {
  const h = leerHojas(datos).find(x => x.some(f => f.some(c => /^COSTOS DE PERSONAL/.test(norm(c)))))
  if (!h) throw new Error('No es un cuadro de utilidad: falta la sección "COSTOS DE PERSONAL".')
  const avisos: string[] = [], filas: FilaExcel[] = []

  let numero: string | null = null, titulo = ''
  for (const f of h.slice(0, 4)) for (const c of f) {
    if (typeof c !== 'string' || !c.trim()) continue
    const rq = rqDe(c)
    if (rq) numero ??= rq
    else if (!titulo && !/^COSTOS DE/.test(norm(c))) titulo = txt(c)
  }
  const rqArchivo = rqDe(archivo)
  if (numero && rqArchivo && numero !== rqArchivo) avisos.push(`El nombre del archivo dice ${rqArchivo} y el cuadro ${numero}: se usa el del cuadro.`)
  numero ??= rqArchivo
  const anio = numero ? Number(numero.slice(-4)) : null

  // Valor a la derecha de una etiqueta del resumen
  const valor = (re: RegExp) => {
    for (const f of h) { const i = f.findIndex(c => typeof c === 'string' && re.test(norm(c))); if (i >= 0) { const v = f.slice(i + 1).find(c => typeof c === 'number'); if (v !== undefined) return v as number } }
    return null
  }

  let sec: 'PERSONAL' | 'MATERIALES' | 'MAQUINARIA' | null = null, col: Record<string, number> = {}
  h.forEach((f, i) => {
    const cab = f.map(norm), t = cab.find(Boolean) || ''
    if (/^COSTOS DE PERSONAL/.test(t)) { sec = 'PERSONAL'; col = {}; return }
    if (/^COSTOS DE MATERIAL/.test(t)) { sec = 'MATERIALES'; col = {}; return }
    if (/^COSTOS DE ALQUILER/.test(t)) { sec = 'MAQUINARIA'; col = {}; return }
    if (cab.some(c => /^TOTAL/.test(c))) { sec = null; return }
    if (!sec) return
    if (cab.includes('FECHA')) { cab.forEach((c, j) => { if (c && !(c in col)) col[c] = j }); return }
    const busca = (re: RegExp) => { const k = Object.keys(col).find(x => re.test(x)); return k ? f[col[k]] ?? null : null }

    let aviso: string | undefined, fecha = isoDe(busca(/^FECHA/))
    if (fecha && anio && (Number(fecha.slice(0, 4)) < anio || Number(fecha.slice(0, 4)) > anio + 1)) {
      aviso = `El Excel dice año ${fecha.slice(0, 4)}; se corrigió a ${anio}.`; fecha = anio + fecha.slice(4)
    }
    const base = { fila: i + 1, incluir: true, fecha, horas_extra: 0, costo_he: 0 }

    if (sec === 'PERSONAL') {
      const nombre = txt(busca(/NOMBRE/)), he = r2(num(busca(/^COSTO H/))), total = num(busca(/^COSTO$/)) || num(busca(/^COSTO POR DIA/)) + he
      if (!nombre && !total) return
      filas.push({ ...base, rubro: 'PERSONAL', descripcion: nombre || 'SIN NOMBRE', cargo: txt(busca(/^CARGO/)) || null, ruc: null, comprobante: null, numero: null,
        proveedor: null, cantidad: 1, costo_unitario: r2(total - num(busca(/^COSTO H\.? ?E/))), horas_extra: num(busca(/EXTRA/)), costo_he: r2(num(busca(/^COSTO H\.? ?E/))), aviso })
      return
    }
    const desc = txt(busca(/^(MAQUINAS|DESCRIPCION)/)), total = num(busca(/^COSTO TOTAL/))
    if (!desc && !total) return
    if (!total) { avisos.push(`Fila ${i + 1}: "${desc}" no tiene costo y no se importa.`); return }
    let cantidad = num(busca(/^CANTIDAD/)) || 1
    const usd = num(busca(/UNITARIO \$/)), prov = txt(busca(/^EMPRESA/)) || null, propio = norm(prov) === 'MARC'
    let costo = r2(total / cantidad)
    // Precio unitario con más de 2 decimales: conserva el total del Excel y anota la cantidad
    let nota = usd ? ` (US$ ${usd.toLocaleString('en-US')} × ${r2(total / (usd * cantidad))})` : ''
    if (Math.abs(costo * cantidad - total) >= 0.005) { if (cantidad !== 1) nota += ` (${cantidad} UND)`; costo = r2(total); cantidad = 1 }
    const ruc = txt(busca(/^RUC/)).replace(/\D/g, '') || null
    if (ruc && ruc.length !== 11) aviso = `${aviso ? aviso + ' ' : ''}El RUC tiene ${ruc.length} dígitos.`
    filas.push({ ...base, rubro: propio ? 'MAQUINARIA' : sec, descripcion: (desc || 'SIN DESCRIPCIÓN') + nota, cargo: null, ruc,
      comprobante: propio ? null : comprobanteDe(busca(/^COMPROBANTE/)), numero: txt(busca(/^N.? ?FACT/)) || null, proveedor: prov, cantidad, costo_unitario: costo, aviso })
  })
  if (!filas.length) throw new Error('El cuadro no tiene costos registrados.')

  // Posible doble registro: mismo RUC, mismo comprobante y mismo monto
  const vistos = new Map<string, number>()
  filas.forEach(x => {
    if (!x.ruc || !x.numero) return
    const k = [x.ruc, x.numero.toUpperCase().replace(/[^A-Z0-9]/g, ''), montoFila(x)].join('|'), antes = vistos.get(k)
    if (antes) x.aviso = `${x.aviso ? x.aviso + ' ' : ''}Posible duplicado de la fila ${antes}: mismo RUC, comprobante y monto.`
    else vistos.set(k, x.fila)
  })

  const totalExcel = valor(/^TOTAL DE COSTOS/), ga = valor(/^GASTOS ADMINISTRATIVOS/) || 0, suma = filas.reduce((a, x) => a + montoFila(x), 0)
  if (totalExcel != null && Math.abs(totalExcel - suma) > 1) avisos.push(`La suma de las filas (${suma.toFixed(2)}) no coincide con el total del Excel (${totalExcel.toFixed(2)}): revisa las fórmulas de total.`)
  return { archivo, numero, titulo, filas, avisos, totalExcel, presupuesto: valor(/^PRESUPUESTO/), utilidadExcel: valor(/^UTILIDAD/),
    gastosAdmPct: totalExcel ? r2((ga / totalExcel) * 100) : 0 }
}
export const montoFila = (x: CostoReal) => r2(x.cantidad * x.costo_unitario + x.costo_he)
