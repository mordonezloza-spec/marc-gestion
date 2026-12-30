import { traerTodo } from './data'
import { hoyISO, n } from './format'
import type { Rol } from './types'

export const puedeMant = (rol?: Rol) => !!rol && ['gerencia', 'administracion', 'operaciones'].includes(rol)
export const TIPOS_EQUIPO = ['RETROEXCAVADORA', 'CAMION GRUA', 'CAMIONETA', 'MOTO', 'OTRO']
export const TIPOS_DOC = ['SOAT', 'REVISIÓN TÉCNICA', 'TARJETA DE PROPIEDAD', 'TUCE', 'CERTIFICADO DE OPERATIVIDAD', 'PÓLIZA DE SEGURO', 'OTRO']
export const CATEGORIAS = ['FILTROS', 'LUBRICANTES', 'FRENOS', 'ELÉCTRICO', 'HIDRÁULICO', 'MOTOR', 'TRANSMISIÓN', 'LLANTAS', 'FERRETERÍA', 'OTROS']
export const UNIDADES_REP = ['UNIDAD', 'GALON', 'LITRO', 'KILO', 'METRO', 'JUEGO', 'CAJA']
export const CLASES = ['REPUESTO', 'SERVICIO DE TALLER', 'PEAJE', 'VIÁTICOS', 'OTRO'] as const
export type Clase = (typeof CLASES)[number]
export const DOCS = ['FACTURA', 'BOLETA', 'NOTA DE VENTA', 'RECIBO POR HONORARIOS', 'LIBRE']
export const CAUSAS = ['DESGASTE NORMAL', 'FALTA DE PREVENTIVO', 'MAL USO DEL OPERADOR', 'ACCIDENTE', 'REPUESTO DEFECTUOSO', 'OTRA']
/** Días de aviso antes del vencimiento de un documento */
export const AVISO_DOC = 30

export interface Equipo { id: string; codigo: string; nombre: string; tipo: string; placa: string | null; operador: string | null; horometro: number | null; lectura_fecha: string | null; control: 'HORAS' | 'KM'; marca: string | null; modelo: string | null; serie: string | null; anio: number | null; activo: boolean }
export interface DocEquipo { id: string; equipo_id: string; tipo: string; numero: string | null; vence: string | null; archivo: string | null }
export interface Lectura { equipo_id: string; fecha: string; lectura: number; reinicio: boolean }
export interface Plan { id: string; equipo_id: string; tarea: string; cada_uso: number | null; cada_meses: number | null; base_lectura: number | null; base_fecha: string | null; activo: boolean }
export interface PlanRep { plan_id: string; repuesto_id: string; cantidad: number }
export interface Proveedor { id: string; razon_social: string; ruc: string | null; rubro: string | null; contacto: string | null; telefono: string | null; correo: string | null; direccion: string | null; nota: string | null; activo: boolean }
export interface Repuesto { proveedor_id: string | null; dias_reposicion: number | null; descontinuado: boolean; id: string; codigo: string; nombre: string; categoria: string; unidad: string; numero_parte: string | null; compatible: string | null; ubicacion: string | null; stock_minimo: number; stock: number; costo_promedio: number; activo: boolean }
export interface Movimiento { id: number; repuesto_id: string; fecha: string; tipo: 'INICIAL' | 'COMPRA' | 'SALIDA' | 'DEVOLUCION' | 'CONTEO'; cantidad: number; costo_unitario: number; saldo: number; mantenimiento_id: string | null; proveedor: string | null; ruc: string | null; comprobante: string | null; nota: string | null; proveedor_id: string | null; tipo_doc: string | null }
/** Gasto con comprobante de un mantenimiento. costo_unitario siempre en soles; precio en la moneda del documento. */
export interface CompraDirecta { mantenimiento_id: string; descripcion: string; cantidad: number; costo_unitario: number; orden: number; clase: Clase; fecha: string | null; proveedor_id: string | null; proveedor: string | null; tipo_doc: string | null; comprobante: string | null; moneda: 'PEN' | 'USD'; precio: number | null; tipo_cambio: number | null }
export interface Mant {
  id: string; codigo: string; equipo_id: string; equipo: string; control: 'HORAS' | 'KM'; tipo: 'PREVENTIVO' | 'CORRECTIVO'; estado: 'EN PROCESO' | 'TERMINADO' | 'ANULADO'; fecha: string; fecha_fin: string | null; lectura: number | null
  lugar: 'INTERNO' | 'TALLER'; taller: string | null; taller_ruc: string | null; taller_id: string | null; comprobante: string | null; responsable: string | null; descripcion: string; causa: string | null
  costo_mano_obra: number; costo_taller: number; costo_repuestos: number; costo_compras: number; costo_servicio: number; costo_traslado: number; costo_total: number
}
export interface DatosMant { equipos: Equipo[]; docs: DocEquipo[]; lecturas: Lectura[]; planes: Plan[]; planReps: PlanRep[]; reps: Repuesto[]; movs: Movimiento[]; mants: Mant[]; mantPlanes: { mantenimiento_id: string; plan_id: string }[]; compras: CompraDirecta[]; provs: Proveedor[] }

export async function traerMant(): Promise<DatosMant> {
  const [equipos, docs, lecturas, planes, planReps, reps, movs, mants, mantPlanes, compras, provs] = await Promise.all([
    traerTodo<Equipo>('equipos', '*', { col: 'nombre' }), traerTodo<DocEquipo>('equipo_documentos', '*', { col: 'vence' }), traerTodo<Lectura>('lecturas_equipo', '*', { col: 'fecha', asc: false }),
    traerTodo<Plan>('planes_mantenimiento', '*', { col: 'tarea' }), traerTodo<PlanRep>('plan_repuestos', '*', { col: 'plan_id' }), traerTodo<Repuesto>('repuestos', '*', { col: 'nombre' }),
    traerTodo<Movimiento>('movimientos_repuestos', '*', { col: 'id', asc: false }), traerTodo<Mant>('v_mantenimientos', '*', { col: 'fecha', asc: false }),
    traerTodo<{ mantenimiento_id: string; plan_id: string }>('mantenimiento_planes', '*', { col: 'mantenimiento_id' }), traerTodo<CompraDirecta>('mantenimiento_compras', '*', { col: 'orden' }), traerTodo<Proveedor>('proveedores', '*', { col: 'razon_social' }),
  ])
  return { equipos, docs, lecturas, planes, planReps, reps, movs, mants, mantPlanes, compras, provs }
}
/** Migración que falta según la tabla que la base no encuentra */
export const migracionFaltante = (e: string) => (/proveedores/.test(e) ? '0015_proveedores.sql' : /lecturas_equipo|repuestos|planes_mantenimiento|v_mantenimientos|mantenimiento_/.test(e) ? '0014_mantenimiento_repuestos.sql' : null)

export const dias = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
export const uni = (c: 'HORAS' | 'KM') => (c === 'KM' ? 'km' : 'h')
export const cant = (v: number | null | undefined) => (v == null ? '—' : Number(v).toLocaleString('es-PE', { maximumFractionDigits: 2 }))
const PLURAL: Record<string, [string, string]> = { UNIDAD: ['unidad', 'unidades'], GALON: ['galón', 'galones'], LITRO: ['litro', 'litros'], KILO: ['kilo', 'kilos'], METRO: ['metro', 'metros'], JUEGO: ['juego', 'juegos'], CAJA: ['caja', 'cajas'] }
/** Cantidad con su unidad: 1 galón, 8 galones */
export const unid = (u: string, q: number) => (PLURAL[u] ?? [u.toLowerCase(), u.toLowerCase()])[Number(q) === 1 ? 0 : 1]
const sumarMeses = (iso: string, m: number) => { const d = new Date(iso + 'T00:00:00Z'), dia = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + m); d.setUTCDate(Math.min(dia, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d.toISOString().slice(0, 10) }

export type Nivel = 'VENCIDO' | 'PRONTO' | 'OK' | 'SIN DATO'
export const PILL: Record<Nivel, string> = { VENCIDO: 'p-bad', PRONTO: 'p-warn', OK: 'p-ok', 'SIN DATO': 'p-mute' }
const PESO: Record<Nivel, number> = { VENCIDO: 0, PRONTO: 1, 'SIN DATO': 2, OK: 3 }

export function estadoDoc(d: DocEquipo, hoy = hoyISO()): { nivel: Nivel; txt: string } {
  if (!d.vence) return { nivel: 'OK', txt: 'Sin vencimiento' }
  const q = dias(hoy, d.vence)
  return q < 0 ? { nivel: 'VENCIDO', txt: q === -1 ? 'Venció ayer' : `Venció hace ${-q} días` } : q === 0 ? { nivel: 'PRONTO', txt: 'Vence hoy' } : { nivel: q <= AVISO_DOC ? 'PRONTO' : 'OK', txt: q === 1 ? 'Vence mañana' : `Vence en ${q} días` }
}

/** Uso promedio por día en los últimos 90 días; null si aún no hay lecturas suficientes. */
export function usoDiario(lecturas: Lectura[], equipo: string) {
  const L = lecturas.filter(l => l.equipo_id === equipo); if (L.length < 2) return null
  const corte = L.findIndex(l => l.reinicio), U = (corte >= 0 ? L.slice(0, corte + 1) : L).filter((l, _, a) => dias(l.fecha, a[0].fecha) <= 90)
  if (U.length < 2) return null
  const a = U[0], b = U[U.length - 1], d = dias(b.fecha, a.fecha), uso = n(a.lectura) - n(b.lectura)
  return d >= 7 && uso > 0 ? uso / d : null
}

export interface Tarea { p: Plan; e: Equipo; nivel: Nivel; ultLectura: number | null; ultFecha: string | null; proxLectura: number | null; proxFecha: string | null; txt: string; reps: PlanRep[] }
/** Cuándo toca cada tarea: por uso, por fecha o lo que llegue primero. */
export function tareasDe(d: DatosMant, hoy = hoyISO()): Tarea[] {
  const hechos = new Map(d.mants.filter(m => m.estado === 'TERMINADO').map(m => [m.id, m]))
  return d.planes.filter(p => p.activo).flatMap(p => {
    const e = d.equipos.find(x => x.id === p.equipo_id && x.activo); if (!e) return []
    const u = d.mantPlanes.filter(x => x.plan_id === p.id).map(x => hechos.get(x.mantenimiento_id)).filter(Boolean).sort((a, b) => b!.fecha.localeCompare(a!.fecha))[0]
    const ultFecha = u?.fecha ?? p.base_fecha, ultLectura = u ? (u.lectura == null ? null : n(u.lectura)) : p.base_lectura == null ? null : n(p.base_lectura)
    const proxLectura = p.cada_uso && ultLectura != null ? ultLectura + n(p.cada_uso) : null, proxFecha = p.cada_meses && ultFecha ? sumarMeses(ultFecha, p.cada_meses) : null
    const niveles: Nivel[] = [], partes: string[] = [], x = uni(e.control)
    if (p.cada_uso) {
      if (proxLectura == null || e.horometro == null) { niveles.push('SIN DATO'); partes.push(e.horometro == null ? 'falta la lectura del equipo' : 'falta la última lectura') }
      else {
        const q = proxLectura - n(e.horometro), ud = usoDiario(d.lecturas, e.id)
        niveles.push(q <= 0 ? 'VENCIDO' : q <= n(p.cada_uso) * 0.1 ? 'PRONTO' : 'OK')
        partes.push(q <= 0 ? `pasado por ${cant(-q)} ${x}` : `faltan ${cant(q)} ${x}${ud ? ` (unos ${Math.max(1, Math.round(q / ud))} días)` : ''}`)
      }
    }
    if (p.cada_meses) {
      if (!proxFecha) { niveles.push('SIN DATO'); partes.push('falta la última fecha') }
      else { const q = dias(hoy, proxFecha); niveles.push(q <= 0 ? 'VENCIDO' : q <= 15 ? 'PRONTO' : 'OK'); partes.push(q < 0 ? `venció hace ${-q} días` : q === 0 ? 'toca hoy' : `faltan ${q} días`) }
    }
    const nivel = [...niveles].sort((a, b) => PESO[a] - PESO[b])[0]
    return [{ p, e, nivel, ultLectura, ultFecha, proxLectura, proxFecha, txt: partes.join(' · '), reps: d.planReps.filter(r => r.plan_id === p.id) }]
  }).sort((a, b) => PESO[a.nivel] - PESO[b.nivel] || a.e.nombre.localeCompare(b.e.nombre) || a.p.tarea.localeCompare(b.p.tarea))
}
export const bajoMinimo = (r: Repuesto) => r.activo && n(r.stock) <= n(r.stock_minimo) && (n(r.stock_minimo) > 0 || n(r.stock) === 0)
/** Días que el equipo estuvo parado por el mantenimiento */
export const diasParado = (m: Mant, hoy = hoyISO()) => (m.estado === 'ANULADO' ? 0 : dias(m.fecha, m.fecha_fin ?? (m.estado === 'EN PROCESO' ? hoy : m.fecha)))
