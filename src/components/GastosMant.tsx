import { NumInput } from './NumInput'
import { CampoProveedor, provDe, type ValorProv } from './Proveedores'
import { money } from '../lib/format'
import { CLASES, DOCS, type Clase, type CompraDirecta, type Proveedor } from '../lib/mantenimiento'

export interface LineaGasto { clase: Clase; descripcion: string; fecha: string; prov: ValorProv; tipo_doc: string; comprobante: string; moneda: 'PEN' | 'USD'; cantidad: number; precio: number; tc: number }
export const gastoVacio = (clase: Clase, fecha: string, prov: ValorProv = { id: '', texto: '' }): LineaGasto => ({ clase, descripcion: clase === 'PEAJE' ? 'PEAJE' : '', fecha, prov, tipo_doc: 'FACTURA', comprobante: '', moneda: 'PEN', cantidad: 1, precio: 0, tc: 0 })
export const gastoDe = (c: CompraDirecta, provs: Proveedor[], fecha: string): LineaGasto => ({ clase: c.clase, descripcion: c.descripcion, fecha: c.fecha ?? fecha, prov: provDe(provs, c.proveedor_id, c.proveedor ?? ''), tipo_doc: c.tipo_doc ?? '', comprobante: c.comprobante ?? '', moneda: c.moneda, cantidad: Number(c.cantidad), precio: Number(c.precio ?? c.costo_unitario), tc: Number(c.tipo_cambio) || 0 })
/** Total de la línea en soles */
export const totalGasto = (g: LineaGasto) => Math.round((g.cantidad * g.precio * (g.moneda === 'USD' ? g.tc : 1) + Number.EPSILON) * 100) / 100
/** En peajes y viáticos basta el nombre; en repuestos y talleres el proveedor debe estar registrado. */
export const pideProveedor = (c: Clase) => c === 'REPUESTO' || c === 'SERVICIO DE TALLER'
export const filaGasto = (g: LineaGasto) => ({ clase: g.clase, descripcion: g.descripcion, fecha: g.fecha || null, proveedor_id: g.prov.id || null, proveedor: g.prov.texto, tipo_doc: g.tipo_doc, comprobante: g.comprobante, moneda: g.moneda, cantidad: g.cantidad, precio: g.precio, tipo_cambio: g.moneda === 'USD' ? g.tc : null })
/** Primer problema de la lista, o null */
export function revisarGastos(l: LineaGasto[]) {
  for (const [i, g] of l.entries()) {
    const n = `Gasto ${i + 1}`
    if (!g.descripcion.trim()) return `${n}: falta la descripción.`
    if (g.cantidad <= 0 || g.precio <= 0) return `${n}: falta la cantidad o el precio.`
    if (g.moneda === 'USD' && g.tc <= 0) return `${n}: indica el tipo de cambio.`
    if (pideProveedor(g.clase) && g.prov.texto.trim() && !g.prov.id) return `${n}: registra a ${g.prov.texto.trim()} como proveedor o elígelo de la lista.`
  }
  return null
}

/** Gastos con comprobante de un mantenimiento: repuestos comprados, taller, peajes y viáticos. */
export function GastosMant({ lineas, provs, fecha, taller, onCambio, recargar }: { lineas: LineaGasto[]; provs: Proveedor[]; fecha: string; taller: ValorProv; onCambio: (f: (l: LineaGasto[]) => LineaGasto[]) => void; recargar: () => Promise<void> }) {
  const set = (i: number, d: Partial<LineaGasto>) => onCambio(l => l.map((x, j) => (j === i ? { ...x, ...d } : x)))
  // El tipo de cambio de la última línea en dólares se repite en la siguiente
  const tcPrevio = [...lineas].reverse().find(x => x.moneda === 'USD' && x.tc)?.tc ?? 0
  const mas = (c: Clase, t: string, p?: ValorProv) => <button type="button" className="btn sm" onClick={() => onCambio(l => [...l, gastoVacio(c, fecha, p)])}>+ {t}</button>
  return (
    <div className="gm">
      {lineas.map((g, i) => <div key={i} className="gm-l">
        <div className="gm-h"><b>{i + 1}</b><select value={g.clase} onChange={e => set(i, { clase: e.target.value as Clase })} aria-label="Clase de gasto">{CLASES.map(c => <option key={c}>{c}</option>)}</select><span className="grow" /><b>{money(totalGasto(g))}</b><button type="button" className="btn sm ghost danger" aria-label="Quitar gasto" onClick={() => onCambio(l => l.filter((_, j) => j !== i))}>✕</button></div>
        <div className="mt-g4">
          <label className="s2">Descripción<input value={g.descripcion} onChange={e => set(i, { descripcion: e.target.value })} placeholder={g.clase === 'SERVICIO DE TALLER' ? 'Ej.: mano de obra eléctrica' : 'Ej.: sensor de carga'} /></label>
          {pideProveedor(g.clase) ? <CampoProveedor className="s2" valor={g.prov} provs={provs} onCambio={v => set(i, { prov: v })} recargar={recargar} /> : <label className="s2">Empresa o persona<input value={g.prov.texto} onChange={e => set(i, { prov: { id: '', texto: e.target.value } })} placeholder="Opcional" /></label>}
          <label>Fecha<input type="date" value={g.fecha} onChange={e => set(i, { fecha: e.target.value })} /></label>
          <label>Documento<select value={g.tipo_doc} onChange={e => set(i, { tipo_doc: e.target.value })}><option value="">Por definir</option>{DOCS.map(d => <option key={d}>{d}</option>)}</select></label>
          <label className="s2">N° de documento<input value={g.comprobante} onChange={e => set(i, { comprobante: e.target.value })} placeholder={g.tipo_doc === 'LIBRE' ? 'Sin comprobante' : 'F001-…'} /></label>
          <label>Moneda<select value={g.moneda} onChange={e => set(i, { moneda: e.target.value as 'PEN' | 'USD', tc: e.target.value === 'USD' && !g.tc ? tcPrevio : g.tc })}><option value="PEN">Soles</option><option value="USD">Dólares</option></select></label>
          <label>Cantidad<NumInput value={g.cantidad} onValue={v => set(i, { cantidad: Number(v) || 0 })} /></label>
          <label>Precio unitario {g.moneda === 'USD' ? 'US$' : 'S/'}<NumInput value={g.precio} onValue={v => set(i, { precio: Number(v) || 0 })} /></label>
          {g.moneda === 'USD' && <label>Tipo de cambio<NumInput value={g.tc} onValue={v => set(i, { tc: Number(v) || 0 })} /></label>}
        </div></div>)}
      <div className="toolbar">{mas('REPUESTO', 'Repuesto comprado')}{mas('SERVICIO DE TALLER', 'Servicio de taller', taller.id ? taller : undefined)}{mas('PEAJE', 'Peaje')}{mas('VIÁTICOS', 'Viáticos')}</div>
    </div>
  )
}
