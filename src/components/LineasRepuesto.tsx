import { NumInput } from './NumInput'
import { cant, unid, type Repuesto } from '../lib/mantenimiento'
import { money, n } from '../lib/format'

export interface LineaRep { repuesto_id: string; cantidad: number }
/** Lista de repuestos del almacén con cantidad. disponible: stock que se puede usar (para avisar si no alcanza). */
export function LineasRepuesto({ lineas, reps, onCambio, disponible, costo }: { lineas: LineaRep[]; reps: Repuesto[]; onCambio: (l: LineaRep[]) => void; disponible?: (id: string) => number; costo?: boolean }) {
  const set = (i: number, d: Partial<LineaRep>) => onCambio(lineas.map((x, j) => (j === i ? { ...x, ...d } : x)))
  const usados = new Set(lineas.map(l => l.repuesto_id))
  return (
    <div className="mt-lineas">
      {lineas.map((l, i) => {
        const r = reps.find(x => x.id === l.repuesto_id), hay = r && disponible ? disponible(r.id) : null, falta = hay != null && l.cantidad > hay
        return <div key={i} className="mt-linea">
          <select value={l.repuesto_id} onChange={e => set(i, { repuesto_id: e.target.value })} aria-label="Repuesto"><option value="">Elige un repuesto…</option>
            {reps.filter(x => (x.activo && !usados.has(x.id)) || x.id === l.repuesto_id).map(x => <option key={x.id} value={x.id}>{x.nombre}{x.numero_parte ? ` · ${x.numero_parte}` : ''} ({cant(x.stock)} {unid(x.unidad, x.stock)})</option>)}</select>
          <NumInput value={l.cantidad} aria-label="Cantidad" onValue={v => set(i, { cantidad: Number(v) || 0 })} />
          {costo && <span className="num">{r ? money(l.cantidad * n(r.costo_promedio)) : '—'}</span>}
          <button type="button" className="btn sm ghost danger" aria-label="Quitar repuesto" onClick={() => onCambio(lineas.filter((_, j) => j !== i))}>✕</button>
          {falta && <small className="neg">Solo hay {cant(hay)}. Registra la compra o corrige la cantidad.</small>}
        </div>
      })}
      <div><button type="button" className="btn sm" onClick={() => onCambio([...lineas, { repuesto_id: '', cantidad: 1 }])}>+ Repuesto del almacén</button>{!reps.length && <span className="sub"> Primero registra los repuestos en el Almacén.</span>}</div>
    </div>
  )
}
