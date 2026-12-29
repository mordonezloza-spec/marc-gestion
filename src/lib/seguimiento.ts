import { traerTodo } from './data'
import { addDays, hoyISO, monthOf, n } from './format'
import type { Cotizacion } from './types'

export const DIAS_ALERTA = 7
export const MEDIOS = ['LLAMADA', 'WHATSAPP', 'CORREO', 'VISITA', 'OTRO'] as const
export const SIN_ASESORA = 'SIN ASESORA'
export interface Seguimiento { id: string; cotizacion_id: string; fecha: string; medio: string; nota: string | null; proximo: string | null; resultado: string; created_at: string }
export interface Meta { asesor: string; anio: number; mes: number; monto: number }
export type CotCom = Pick<Cotizacion, 'id' | 'numero' | 'fecha' | 'cliente_id' | 'cliente' | 'descripcion' | 'servicio' | 'asesor' | 'motivo_contacto' | 'estado' | 'estado_pago' | 'moneda' | 'venta' | 'motivo_rechazo' | 'contacto' | 'telefono' | 'correo'> & { respuesta: string | null }
export type ItemHora = { cotizacion_id: string; cantidad: number; precio_unitario: number; dias: number | null }

export async function traerSeguimiento() {
  const [cots, resp, segs, metas, items] = await Promise.all([
    traerTodo<CotCom>('v_cotizaciones', 'id,numero,fecha,cliente_id,cliente,descripcion,servicio,asesor,motivo_contacto,estado,estado_pago,moneda,venta,motivo_rechazo,contacto,telefono,correo', { col: 'id' }),
    traerTodo<{ id: string; fecha_respuesta: string | null }>('cotizaciones', 'id,fecha_respuesta', { col: 'id' }),
    traerTodo<Seguimiento>('seguimientos', '*', { col: 'created_at', asc: false }),
    traerTodo<Meta>('metas_comerciales', '*', { col: 'asesor' }),
    traerTodo<ItemHora & { unidad: string }>('cotizacion_items', 'id,cotizacion_id,cantidad,precio_unitario,dias,unidad', { col: 'id' }),
  ])
  const fr = new Map(resp.map(x => [x.id, x.fecha_respuesta]))
  // Las reemplazadas por otra versión no se cuentan: ya está la nueva
  return { cots: cots.filter(c => c.estado !== 'REEMPLAZADA').map(c => ({ ...c, respuesta: fr.get(c.id) ?? null, asesor: c.asesor || SIN_ASESORA })), segs, metas: metas.map(m => ({ ...m, monto: n(m.monto) })), items: items.filter(i => i.unidad === 'HORAS') }
}

const dias = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
export const sinResponder = (c: CotCom) => c.estado === 'ENVIADO' || c.estado === 'EN PROCESO'
export interface Pendiente { c: CotCom; edad: number; segs: Seguimiento[]; sinContacto: number; situacion: 'VENCIDA' | 'PROGRAMADA' | 'AL DÍA' }
/** Una cotización pide atención si llegó la fecha acordada o si pasaron más de 7 días sin contacto. */
export function pendientesDe(cots: CotCom[], segs: Seguimiento[], hoy = hoyISO()): Pendiente[] {
  const peso = { VENCIDA: 0, 'AL DÍA': 1, PROGRAMADA: 2 }
  return cots.filter(sinResponder).map(c => {
    const s = segs.filter(x => x.cotizacion_id === c.id), u = s[0], sinContacto = dias(u && u.fecha > c.fecha ? u.fecha : c.fecha, hoy)
    const situacion: Pendiente['situacion'] = u?.proximo ? (u.proximo <= hoy ? 'VENCIDA' : 'PROGRAMADA') : sinContacto > DIAS_ALERTA ? 'VENCIDA' : 'AL DÍA'
    return { c, edad: dias(c.fecha, hoy), segs: s, sinContacto, situacion }
  }).sort((a, b) => peso[a.situacion] - peso[b.situacion] || n(b.c.venta) - n(a.c.venta) || b.edad - a.edad)
}

export interface Resumen { id: string; q: number; acep: number; rech: number; pend: number; pen: number; usd: number; nPen: number; horas: number; montoHoras: number }
export function resumir(cots: CotCom[], items: ItemHora[], clave: (c: CotCom) => string): Resumen[] {
  const g = new Map<string, Resumen>(), porCot = new Map<string, ItemHora[]>()
  items.forEach(i => { const l = porCot.get(i.cotizacion_id); if (l) l.push(i); else porCot.set(i.cotizacion_id, [i]) })
  cots.forEach(c => {
    const k = clave(c); let x = g.get(k); if (!x) g.set(k, x = { id: k, q: 0, acep: 0, rech: 0, pend: 0, pen: 0, usd: 0, nPen: 0, horas: 0, montoHoras: 0 })
    x.q++
    if (c.estado === 'ACEPTADO') {
      x.acep++
      if (c.moneda === 'USD') x.usd += n(c.venta)
      else {
        x.pen += n(c.venta); if (n(c.venta) > 0) x.nPen++
        porCot.get(c.id)?.forEach(i => { const h = n(i.cantidad) * (i.dias == null ? 1 : n(i.dias)); x!.horas += h; x!.montoHoras += h * n(i.precio_unitario) })
      }
    } else if (c.estado === 'RECHAZADO') x.rech++; else x.pend++
  })
  return [...g.values()]
}

/** Clientes que cotizaron cada mes: nuevos = su primera cotización del sistema es de ese mes. */
export function nuevosPorMes(todas: CotCom[], anio: string) {
  const primera = new Map<string, string>()
  todas.forEach(c => { const p = primera.get(c.cliente_id); if (!p || c.fecha < p) primera.set(c.cliente_id, c.fecha) })
  const m = Array.from({ length: 12 }, () => ({ nuevos: new Set<string>(), rec: new Set<string>() }))
  todas.filter(c => c.fecha.startsWith(anio)).forEach(c => m[monthOf(c.fecha)][primera.get(c.cliente_id)!.slice(0, 7) === c.fecha.slice(0, 7) ? 'nuevos' : 'rec'].add(c.cliente_id))
  return m.map((x, i) => ({ i, nuevos: x.nuevos.size, rec: x.rec.size }))
}
export const proximoSugerido = () => addDays(hoyISO(), DIAS_ALERTA)
/** Enlace de WhatsApp para un celular peruano; null si el número no es un celular */
export const waDe = (t: string | null) => { const d = (t || '').replace(/\D/g, '').replace(/^51(?=9\d{8}$)/, ''); return /^9\d{8}$/.test(d) ? `https://wa.me/51${d}` : null }
