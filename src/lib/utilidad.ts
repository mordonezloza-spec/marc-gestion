import { traerTodo } from './data'
import { hoyISO } from './format'
import type { Compromiso, Rol, UtilidadProyecto } from './types'

export const puedeVerUtilidad = (rol?: Rol) => rol === 'gerencia' || rol === 'administracion'
export const traerUtilidad = () => traerTodo<UtilidadProyecto>('v_utilidad_proyecto', '*', { col: 'numero' })

/** Suma los proyectos con ingreso en soles y costos registrados. */
export function sumarUtilidad(filas: UtilidadProyecto[]) {
  const f = filas.filter(r => r.utilidad != null), s = (k: keyof UtilidadProyecto) => f.reduce((a, r) => a + (Number(r[k]) || 0), 0)
  return { proyectos: f.length, ingreso: s('ingreso'), personal: s('personal'), materiales: s('materiales'), maquinaria: s('maquinaria'), otros: s('otros'),
    propio: s('equipo_propio'), adm: s('gastos_adm'), directo: s('costo_directo'), costo: s('costo_total'), utilidad: s('utilidad') }
}

export const pct = (u: number, i: number) => (i > 0 ? `${((u / i) * 100).toLocaleString('es-PE', { maximumFractionDigits: 1 })}%` : '—')
export const traerFijos = () => traerTodo<Compromiso>('compromisos', '*', { col: 'concepto' })

/** Meses (AAAA-MM) de los años elegidos, sin pasar del mes actual. mes: '' = todos, '0' = enero… */
export function mesesPeriodo(anios: string[], mes: string, hoy = hoyISO()) {
  const ms = mes === '' ? Array.from({ length: 12 }, (_, i) => i) : [Number(mes)]
  return anios.flatMap(a => ms.map(m => `${a}-${String(m + 1).padStart(2, '0')}`)).filter(m => m <= hoy.slice(0, 7))
}
/** Suma cada gasto fijo en los meses en que estuvo vigente. */
export function gastosFijosDe(fijos: Compromiso[], meses: string[]) {
  const g: Record<string, number> = {}
  fijos.filter(f => f.activo).forEach(f => {
    const q = meses.filter(m => (!f.desde || m >= f.desde.slice(0, 7)) && (!f.hasta || m <= f.hasta.slice(0, 7))).length
    if (q) g[f.tipo] = (g[f.tipo] || 0) + q * Number(f.monto)
  })
  return { total: Object.values(g).reduce((a, b) => a + b, 0), porTipo: Object.entries(g).sort((a, b) => b[1] - a[1]) }
}
