import { money, n } from '../lib/format'
import { gastosFijosDe, mesesPeriodo, pct, sumarUtilidad } from '../lib/utilidad'
import type { Compromiso, UtilidadProyecto } from '../lib/types'

/** Utilidad de la empresa en el periodo: lo que dejan los proyectos menos los gastos fijos. */
export function ResumenEmpresa({ filas, fijos, anios, mes, periodo, onFijos, onSin, onAbrir }: {
  filas: UtilidadProyecto[]; fijos: Compromiso[]; anios: string[]; mes: string; periodo: string; onFijos: () => void; onSin: () => void; onAbrir: (r: UtilidadProyecto) => void
}) {
  const con = filas.filter(r => r.utilidad != null), t = sumarUtilidad(con), faltan = filas.length - con.length
  const meses = mesesPeriodo(anios, mes), gf = gastosFijosDe(fijos, meses), hayFijos = gf.total > 0
  // Sin el % de gastos administrativos: ese % es una estimación de los mismos gastos fijos
  const aporte = t.ingreso - t.directo, empresa = aporte - gf.total, completo = hayFijos && !faltan && con.length > 0
  const orden = [...con].sort((a, b) => n(b.utilidad) - n(a.utilidad)), mejor = orden[0], perdidas = orden.filter(r => n(r.utilidad) < 0), peor = perdidas[perdidas.length - 1]
  const cl: Record<string, number> = {}; con.forEach(r => { cl[r.cliente] = (cl[r.cliente] || 0) + n(r.utilidad) })
  const topCl = Object.entries(cl).sort((a, b) => b[1] - a[1])[0]
  const mayor = filas.filter(r => r.registros === 0).sort((a, b) => n(b.ingreso) - n(a.ingreso))[0]
  const lk = (r: UtilidadProyecto) => <button type="button" className="ut-lk" onClick={() => onAbrir(r)}>{r.numero}</button>
  return (
    <div className="ut-emp">
      <div className="card ut-hero">
        <div className="toolbar"><h2 className="grow" style={{ margin: 0 }}>Utilidad de la empresa · {periodo}</h2>
          <span className={`pill ${completo ? 'p-ok' : 'p-warn'}`}>{completo ? 'Completa' : 'Preliminar'}</span></div>
        {hayFijos && con.length > 0 ? <><b className={`ut-cifra ${empresa < 0 ? 'neg' : 'pos'}`}>{money(empresa)}</b><span className="sub">{pct(empresa, t.ingreso)} del ingreso</span></>
          : <b className="ut-cifra ut-pend">{con.length ? 'Faltan los gastos fijos' : 'Faltan costos de proyectos'}</b>}
        <div className="ut-cuenta">
          <span>Ingresos de {con.length} {con.length === 1 ? 'cotización' : 'cotizaciones'} con costos</span><b>{money(t.ingreso)}</b>
          <span>− Costos directos de esos servicios</span><b>{money(t.directo)}</b>
          <span className="tt">Lo que dejan los servicios</span><b className="tt">{money(aporte)}</b>
          <span>− Gastos fijos ({meses.length} {meses.length === 1 ? 'mes' : 'meses'})</span><b>{hayFijos ? money(gf.total) : 'Sin registrar'}</b>
          {gf.porTipo.map(([k, v]) => <span key={k} className="ut-sub"><span>{k}</span><span>{money(v)}</span></span>)}
        </div>
        <div className="toolbar no-print"><button className="btn sm" onClick={onFijos}>{hayFijos ? 'Ver gastos fijos' : 'Registrar gastos fijos'}</button></div>
      </div>
      <div className="card"><h2>Resumen gerencial</h2>
        <ul className="ut-lista">
          {mejor && n(mejor.utilidad) > 0 && <li><span className="sub">Mayor utilidad</span><span>{lk(mejor)} · {mejor.cliente}</span><b className="pos">{money(mejor.utilidad)}</b></li>}
          {topCl && topCl[1] > 0 && <li><span className="sub">Cliente que más deja</span><span>{topCl[0]}</span><b className="pos">{money(topCl[1])}</b></li>}
          {con.length > 0 && <li><span className="sub">Servicios con pérdida</span><span>{peor ? <>{perdidas.length}. La mayor: {lk(peor)} · {peor.cliente}</> : 'Ninguno'}</span>{peor && <b className="neg">{money(peor.utilidad)}</b>}</li>}
          <li><span className="sub">Costos registrados</span><span>{con.length} de {filas.length} cotizaciones aceptadas</span><b>{pct(t.ingreso, filas.reduce((a, r) => a + n(r.ingreso), 0))} de la venta</b></li>
          {mayor && <li><span className="sub">Siguiente por completar</span><span>{lk(mayor)} · {mayor.cliente}</span><b>{mayor.ingreso == null ? money(mayor.venta, mayor.moneda) : money(mayor.ingreso)}</b></li>}
        </ul>
        {!completo && <div className="warnbox">{faltan > 0 && <>Faltan {faltan} cotizaciones por costear{hayFijos ? ', pero los gastos fijos ya se restan completos: la utilidad de la empresa todavía no es definitiva. ' : '. '}<button type="button" className="ut-lk no-print" onClick={onSin}>Ver cuáles</button></>}
          {!faltan && 'Registra los gastos fijos para obtener la utilidad de la empresa.'}</div>}
      </div>
    </div>
  )
}
