import { traerTodo } from './data'
import type { Rol, UtilidadProyecto } from './types'

export const puedeVerUtilidad = (rol?: Rol) => rol === 'gerencia' || rol === 'administracion'
export const traerUtilidad = () => traerTodo<UtilidadProyecto>('v_utilidad_proyecto', '*', { col: 'numero' })

/** Suma los proyectos con ingreso en soles y costos registrados. */
export function sumarUtilidad(filas: UtilidadProyecto[]) {
  const f = filas.filter(r => r.utilidad != null), s = (k: keyof UtilidadProyecto) => f.reduce((a, r) => a + (Number(r[k]) || 0), 0)
  return { proyectos: f.length, ingreso: s('ingreso'), personal: s('personal'), materiales: s('materiales'), maquinaria: s('maquinaria'), otros: s('otros'),
    propio: s('equipo_propio'), adm: s('gastos_adm'), costo: s('costo_total'), utilidad: s('utilidad') }
}
