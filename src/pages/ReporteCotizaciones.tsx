import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePageHead } from '../components/Layout'
import { MESES } from '../lib/catalogos'
import { traerCotizaciones } from '../lib/data'
import { descargarXlsx } from '../lib/excel'
import { money, monthOf, n } from '../lib/format'
import { useQuery } from '../lib/useQuery'
import type { Cotizacion } from '../lib/types'
import '../reporte.css'

interface Cuenta { total: number; acep: number; env: number; rech: number; pen: number; usd: number; clientes: Set<string>; clientesAcep: Set<string> }
const cero = (): Cuenta => ({ total: 0, acep: 0, env: 0, rech: 0, pen: 0, usd: 0, clientes: new Set(), clientesAcep: new Set() })
function sumar(c: Cuenta, r: Cotizacion) {
  c.total++; c.clientes.add(r.cliente_id)
  if (r.estado === 'ACEPTADO') { c.acep++; c.clientesAcep.add(r.cliente_id); if (r.moneda === 'USD') c.usd += n(r.venta); else c.pen += n(r.venta) }
  else if (r.estado === 'RECHAZADO') c.rech++
  else c.env++                                   // ENVIADO y EN PROCESO: aún sin respuesta
}
const contar = (rs: Cotizacion[]) => { const c = cero(); rs.forEach(r => sumar(c, r)); return c }
const r2 = (v: number) => Math.round(v * 100) / 100
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—')
const monto = (c: Cuenta) => [c.pen || !c.usd ? money(c.pen) : '', c.usd ? money(c.usd, 'USD') : ''].filter(Boolean).join(' + ')

/** Clientes con cotizaciones aprobadas por mes, frente al total de cotizaciones y su estado. */
export function ReporteCotizaciones() {
  usePageHead('Cotizaciones por cliente y mes', [{ label: 'Comercial y ventas' }])
  const nav = useNavigate()
  const { data, loading, error } = useQuery(traerCotizaciones, [])
  const [anioSel, setAnio] = useState<string | null>(null), [mes, setMes] = useState(''), [serv, setServ] = useState('')
  const [quien, setQuien] = useState<'aprobadas' | 'todos'>('aprobadas'), [busca, setBusca] = useState(''), [vista, setVista] = useState<'estado' | 'meses'>('estado')

  // Una cotización reemplazada por otra versión no se cuenta: ya está la nueva
  const todo = useMemo(() => (data ?? []).filter(r => r.estado !== 'REEMPLAZADA'), [data])
  const anios = useMemo(() => [...new Set(todo.map(r => r.fecha.slice(0, 4)))].sort().reverse(), [todo])
  const anio = anioSel ?? anios[0] ?? ''
  const servicios = useMemo(() => [...new Set(todo.map(r => r.servicio).filter(Boolean) as string[])].sort(), [todo])

  const k = useMemo(() => {
    const A = todo.filter(r => r.fecha.startsWith(anio) && (!serv || r.servicio === serv)), P = A.filter(r => !mes || monthOf(r.fecha) === Number(mes))
    const porMes = MESES.map((m, i) => ({ i, m, c: contar(A.filter(r => monthOf(r.fecha) === i)) })).filter(x => x.c.total)
    const g = new Map<string, { id: string; nombre: string; c: Cuenta; meses: Cuenta[] }>()
    P.forEach(r => {
      let x = g.get(r.cliente_id); if (!x) g.set(r.cliente_id, x = { id: r.cliente_id, nombre: r.cliente, c: cero(), meses: MESES.map(cero) })
      sumar(x.c, r); sumar(x.meses[monthOf(r.fecha)], r)
    })
    return { porMes, anual: contar(A), t: contar(P), clientes: [...g.values()].sort((a, b) => b.c.acep - a.c.acep || b.c.total - a.c.total || a.nombre.localeCompare(b.nombre)) }
  }, [todo, anio, mes, serv])

  const lista = useMemo(() => k.clientes.filter(x => (quien === 'todos' || x.c.acep > 0) && x.nombre.toLowerCase().includes(busca.trim().toLowerCase())), [k, quien, busca])
  const tl = useMemo(() => lista.reduce((t, x) => { t.total += x.c.total; t.acep += x.c.acep; t.env += x.c.env; t.rech += x.c.rech; t.pen += x.c.pen; t.usd += x.c.usd; return t }, cero()), [lista])

  if (loading && !data) return <div className="loading">Preparando el reporte…</div>
  if (error) return <div className="err">{error}</div>

  const mesesTabla = k.porMes.filter(x => !mes || x.i === Number(mes)), periodo = `${mes ? MESES[Number(mes)].toLowerCase() + ' ' : ''}${anio}`
  const ver = (cliente: string, est = '', m = mes) => nav(`/cotizaciones?${new URLSearchParams({ q: cliente, anio, ...(m !== '' ? { mes: m } : {}), ...(est ? { est } : {}), ...(serv ? { serv } : {}) })}`)

  const descargar = () => {
    const base = (c: Cuenta) => [c.total, c.acep, c.env, c.rech, c.total ? c.acep / c.total : 0], cab = ['TOTAL', 'ACEPTADAS', 'ENVIADAS', 'RECHAZADAS', '% ACEPTADAS']
    descargarXlsx(`Cotizaciones por cliente ${periodo}${serv ? ' ' + serv : ''}.xlsx`, [
      { nombre: 'Por mes', total: true, formatos: ['texto', 'entero', 'entero', 'entero', 'entero', 'pct', 'entero', 'entero', 'monto', 'monto'],
        filas: [['MES', ...cab, 'CLIENTES QUE COTIZARON', 'CLIENTES CON APROBADAS', 'APROBADO S/ (SIN IGV)', 'APROBADO US$ (SIN IGV)'],
          ...[...mesesTabla.map(x => [x.m, x.c] as const), ['TOTAL', k.t] as const].map(([m, c]) => [m, ...base(c), c.clientes.size, c.clientesAcep.size, r2(c.pen), r2(c.usd)])] },
      { nombre: 'Por cliente', total: true, formatos: ['texto', 'entero', 'entero', 'entero', 'entero', 'pct', 'monto', 'monto'],
        filas: [['CLIENTE', ...cab, 'APROBADO S/ (SIN IGV)', 'APROBADO US$ (SIN IGV)', ...mesesTabla.map(x => `${x.m} (ACEPTADAS)`)],
          ...lista.map(x => [x.nombre, ...base(x.c), r2(x.c.pen), r2(x.c.usd), ...mesesTabla.map(m => x.meses[m.i].acep)]),
          ['TOTAL', ...base(tl), r2(tl.pen), r2(tl.usd), ...mesesTabla.map(m => lista.reduce((a, x) => a + x.meses[m.i].acep, 0))]] },
    ])
  }

  return (
    <>
      <div className="toolbar">
        <select style={{ width: 'auto' }} value={anio} onChange={e => { setAnio(e.target.value); setMes('') }} aria-label="Año">{anios.map(a => <option key={a}>{a}</option>)}</select>
        <select style={{ width: 'auto' }} value={mes} onChange={e => setMes(e.target.value)} aria-label="Mes"><option value="">Todos los meses</option>{MESES.map((m, i) => <option key={m} value={i}>{m}</option>)}</select>
        <select style={{ width: 'auto' }} value={serv} onChange={e => setServ(e.target.value)} aria-label="Servicio"><option value="">Todos los servicios</option>{servicios.map(x => <option key={x}>{x}</option>)}</select>
        <span className="grow" />
        <button className="btn" onClick={() => window.print()}>Imprimir</button>
        <button className="btn pri" onClick={descargar}>Descargar Excel</button>
      </div>
      <h1 className="only-print cr-tit">Cotizaciones por cliente y mes · {periodo}{serv ? ` · ${serv}` : ''}</h1>

      <div className="kpis">
        <div className="kpi"><span>Clientes con aprobadas</span><b>{k.t.clientesAcep.size}</b><small>de {k.t.clientes.size} que cotizaron</small></div>
        <div className="kpi"><span>Total de cotizaciones</span><b>{k.t.total}</b><small>{periodo}</small></div>
        <div className="kpi"><span>Aceptadas</span><b>{k.t.acep}</b><small>{pct(k.t.acep, k.t.total)} del total</small></div>
        <div className="kpi"><span>Enviadas, sin respuesta</span><b>{k.t.env}</b><small>{pct(k.t.env, k.t.total)} del total</small></div>
        <div className="kpi"><span>Rechazadas</span><b>{k.t.rech}</b><small>{pct(k.t.rech, k.t.total)} del total</small></div>
      </div>

      <div className="card"><h2>Por mes</h2>
        <div className="rp-ley sub"><span><i className="a" />Aceptadas</span><span><i className="e" />Enviadas</span><span><i className="r" />Rechazadas</span><span className="no-print">Haz clic en un mes para ver solo sus clientes.</span></div>
        <div className="tw"><table className="rp-t">
          <thead><tr><th>Mes</th><th className="rp-b">Estado de las cotizaciones</th><th className="num">Total</th><th className="num">Aceptadas</th><th className="num">Enviadas</th><th className="num">Rechazadas</th><th className="num">% acept.</th><th className="num">Clientes con aprobadas</th><th className="num">Monto aprobado sin IGV</th></tr></thead>
          <tbody>{k.porMes.map(({ i, m, c }) => <tr key={m} className={`click ${mes === String(i) ? 'sel' : ''}`} onClick={() => setMes(mes === String(i) ? '' : String(i))}>
            <td><button type="button" className="rp-mes" aria-pressed={mes === String(i)}>{m}</button></td>
            <td className="rp-b"><Barra c={c} max={Math.max(...k.porMes.map(x => x.c.total))} /></td>
            <td className="num"><b>{c.total}</b></td><td className="num">{c.acep}</td><td className="num">{c.env}</td><td className="num">{c.rech}</td><td className="num">{pct(c.acep, c.total)}</td>
            <td className="num"><b>{c.clientesAcep.size}</b> <span className="sub">de {c.clientes.size}</span></td><td className="num">{monto(c)}</td></tr>)}
            {!k.porMes.length && <tr><td colSpan={9} className="empty">No hay cotizaciones con estos filtros.</td></tr>}</tbody>
          {k.porMes.length > 0 && <tfoot><tr><td><b>TOTAL {anio}</b></td><td className="rp-b" /><td className="num"><b>{k.anual.total}</b></td><td className="num"><b>{k.anual.acep}</b></td><td className="num"><b>{k.anual.env}</b></td><td className="num"><b>{k.anual.rech}</b></td><td className="num"><b>{pct(k.anual.acep, k.anual.total)}</b></td>
            <td className="num"><b>{k.anual.clientesAcep.size}</b> <span className="sub">de {k.anual.clientes.size}</span></td><td className="num"><b>{monto(k.anual)}</b></td></tr></tfoot>}
        </table></div>
        <p className="sub" style={{ marginBottom: 0 }}>El total de clientes no es la suma de los meses: un cliente que aprobó en varios meses se cuenta una sola vez.</p>
      </div>

      <div className="card"><h2>Clientes · {periodo}</h2>
        <div className="toolbar no-print" style={{ marginBottom: 8 }}>
          <input className="grow" placeholder="Buscar cliente" value={busca} onChange={e => setBusca(e.target.value)} aria-label="Buscar cliente" />
          <select style={{ width: 'auto' }} value={quien} onChange={e => setQuien(e.target.value as 'aprobadas' | 'todos')} aria-label="Qué clientes"><option value="aprobadas">Solo con aprobadas</option><option value="todos">Todos los que cotizaron</option></select>
          <select style={{ width: 'auto' }} value={vista} onChange={e => setVista(e.target.value as 'estado' | 'meses')} aria-label="Ver por"><option value="estado">Ver por estado</option><option value="meses">Ver mes a mes</option></select>
        </div>
        {vista === 'estado' ? <div className="tw"><table className="rp-t">
          <thead><tr><th>Cliente</th><th className="num">Total</th><th className="num">Aceptadas</th><th className="num">Enviadas</th><th className="num">Rechazadas</th><th className="num">% acept.</th><th className="num">Monto aprobado sin IGV</th></tr></thead>
          <tbody>{lista.map(x => <tr key={x.id} className="click" onClick={() => ver(x.nombre)}>
            <td className="cli">{x.nombre}</td><td className="num"><b>{x.c.total}</b></td>
            {([['ACEPTADO', x.c.acep], ['ENVIADO', x.c.env], ['RECHAZADO', x.c.rech]] as const).map(([e, v]) => <td key={e} className="num">{v || <span className="sub">0</span>}</td>)}
            <td className="num">{pct(x.c.acep, x.c.total)}</td><td className="num">{monto(x.c)}</td></tr>)}
            {!lista.length && <tr><td colSpan={7} className="empty">Ningún cliente cumple estos filtros.</td></tr>}</tbody>
          {lista.length > 0 && <tfoot><tr><td><b>{lista.length} {lista.length === 1 ? 'cliente' : 'clientes'}</b></td><td className="num"><b>{tl.total}</b></td><td className="num"><b>{tl.acep}</b></td><td className="num"><b>{tl.env}</b></td><td className="num"><b>{tl.rech}</b></td><td className="num"><b>{pct(tl.acep, tl.total)}</b></td><td className="num"><b>{monto(tl)}</b></td></tr></tfoot>}
        </table></div> : <>
          <p className="sub" style={{ margin: '0 0 8px' }}>Cada celda muestra <b>aceptadas / total</b> de ese mes.</p>
          <div className="tw"><table className="rp-t rp-m">
            <thead><tr><th>Cliente</th>{mesesTabla.map(x => <th key={x.m} className="num" title={x.m}>{x.m.slice(0, 3)}</th>)}<th className="num">Total</th></tr></thead>
            <tbody>{lista.map(x => <tr key={x.id} className="click" onClick={() => ver(x.nombre)}><td className="cli">{x.nombre}</td>
              {mesesTabla.map(m => { const c = x.meses[m.i]; return <td key={m.m} className={`num ${c.acep ? 'si' : ''}`} title={c.total ? `${m.m}: ${c.acep} aceptadas, ${c.env} enviadas, ${c.rech} rechazadas` : undefined}>{c.total ? <><b>{c.acep}</b>/{c.total}</> : <span className="sub">·</span>}</td> })}
              <td className="num"><b>{x.c.acep}</b>/{x.c.total}</td></tr>)}
              {!lista.length && <tr><td colSpan={mesesTabla.length + 2} className="empty">Ningún cliente cumple estos filtros.</td></tr>}</tbody>
          </table></div></>}
      </div>
      <p className="sub" style={{ margin: 0 }}>El mes es el de la fecha de la cotización, no el de su aprobación. Enviadas incluye las que están en proceso. Las reemplazadas por una nueva versión no se cuentan.</p>
    </>
  )
}

/** Barra apilada: largo según el total del mes, dividida por estado */
function Barra({ c, max }: { c: Cuenta; max: number }) {
  return <span className="rp-pista" style={{ width: `${(c.total / max) * 100}%` }} role="img" aria-label={`${c.acep} aceptadas, ${c.env} enviadas y ${c.rech} rechazadas`}>
    {([['a', c.acep, 'aceptadas'], ['e', c.env, 'enviadas'], ['r', c.rech, 'rechazadas']] as const).map(([k, v, t]) => v > 0 && <i key={k} className={k} style={{ flexGrow: v }} title={`${v} ${t}`} />)}</span>
}
