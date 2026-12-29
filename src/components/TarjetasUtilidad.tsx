import { fdate, money, n } from '../lib/format'
import { pct } from '../lib/utilidad'
import type { UtilidadProyecto } from '../lib/types'

/** Una tarjeta por cotización: ingreso, costo, utilidad y margen. */
export function TarjetasUtilidad({ filas, onAbrir }: { filas: UtilidadProyecto[]; onAbrir: (r: UtilidadProyecto) => void }) {
  return <div className="ut-cards">{filas.map(r => {
    const con = r.registros > 0, u = n(r.utilidad), i = n(r.ingreso), parte = i > 0 ? Math.min(100, (n(r.costo_total) / i) * 100) : 0, perdida = con && r.utilidad != null && u < 0
    return <button key={r.id} type="button" className={`ut-card ${!con ? 'vacia' : perdida ? 'mal' : ''}`} onClick={() => onAbrir(r)}>
      <span className="ut-card-h"><b>{r.numero}</b><span className={`pill ${!con ? 'p-mute' : r.costos_cerrados ? 'p-ok' : 'p-warn'}`}>{!con ? 'Sin costos' : r.costos_cerrados ? 'Cerrado' : 'En proceso'}</span></span>
      <span className="cli">{r.cliente}</span><span className="sub ut-card-d">{fdate(r.fecha)} · {r.proyecto}</span>
      <span className="ut-card-u"><span className="sub">{perdida ? 'Pérdida' : 'Utilidad'}</span>
        {con && r.utilidad != null ? <><b className={perdida ? 'neg' : 'pos'}>{money(u)}</b><span>{pct(u, i)}</span></> : <b className="sub">{con ? 'Falta tipo de cambio' : 'Por calcular'}</b>}</span>
      {con && r.utilidad != null && <span className="ut-parte" title={`El costo es ${pct(n(r.costo_total), i)} del ingreso`}><i className={perdida ? 'neg' : ''} style={{ width: `${parte}%` }} /></span>}
      <span className="ut-card-p"><span>Ingreso <b>{r.ingreso == null ? money(r.venta, r.moneda) : money(r.ingreso)}</b></span><span>Costo <b>{con ? money(r.costo_total) : '—'}</b></span></span>
    </button>
  })}</div>
}
