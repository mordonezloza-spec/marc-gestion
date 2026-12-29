import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { usePageHead } from '../components/Layout'
import { GastosFijos } from '../components/GastosFijos'
import { ResumenEmpresa } from '../components/ResumenEmpresa'
import { TarjetasUtilidad } from '../components/TarjetasUtilidad'
import { ImportarUtilidad } from '../components/ImportarUtilidad'
import { useAuth } from '../lib/auth'
import { MESES } from '../lib/catalogos'
import { fdate, money, monthOf, n } from '../lib/format'
import { useQuery } from '../lib/useQuery'
import { pct, puedeVerUtilidad, sumarUtilidad, traerFijos, traerUtilidad } from '../lib/utilidad'
import type { UtilidadProyecto } from '../lib/types'
import '../utilidad.css'

type Grupo = 'cliente' | 'servicio' | 'mes'
const signo = (v: number) => (v < 0 ? 'neg' : 'pos')

export function Utilidad() {
  usePageHead('Utilidad por proyecto', [{ label: 'Inteligencia gerencial' }])
  const nav = useNavigate(), { perfil } = useAuth(), puede = puedeVerUtilidad(perfil?.rol)
  const { data, loading, error, reload } = useQuery(async () => (puede ? traerUtilidad() : []), [puede])
  const fijos = useQuery(async () => (puede ? traerFijos() : []), [puede])
  const [sp, setSp] = useSearchParams(), vista = sp.get('vista') === 'cotizaciones' ? 'cotizaciones' : 'resumen'
  const verVista = (v: string) => setSp(v === 'resumen' ? {} : { vista: v }, { replace: true })
  const [forma, setForma] = useState<'tarjetas' | 'tabla'>('tarjetas'), [busca, setBusca] = useState(''), [verFijos, setVerFijos] = useState(false)
  const [anioSel, setAnio] = useState<string | null>(null)
  const [mes, setMes] = useState(''), [cli, setCli] = useState(''), [serv, setServ] = useState(''), [sit, setSit] = useState('')
  const [orden, setOrden] = useState('mayor'), [grupo, setGrupo] = useState<Grupo>('cliente')
  const [tab, setTab] = useState<'con' | 'sin'>('con'), [importar, setImportar] = useState(false)

  const todo = useMemo(() => data ?? [], [data])
  const anios = useMemo(() => [...new Set(todo.map(r => r.fecha.slice(0, 4)))].sort().reverse(), [todo])
  const anio = anioSel ?? anios[0] ?? ''
  const delAnio = useMemo(() => todo.filter(r => !anio || r.fecha.startsWith(anio)), [todo, anio])
  const unicos = (k: 'cliente' | 'servicio') => [...new Set(delAnio.map(r => r[k]).filter(Boolean) as string[])].sort()

  const k = useMemo(() => {
    const R = delAnio.filter(r => (!mes || monthOf(r.fecha) === Number(mes)) && (!cli || r.cliente === cli) && (!serv || r.servicio === serv)
      && (vista === 'resumen' || !busca.trim() || `${r.numero} ${r.cliente} ${r.proyecto ?? ''}`.toLowerCase().includes(busca.trim().toLowerCase())))
    const con = R.filter(r => r.registros > 0 && (!sit || (sit === 'cerrado') === r.costos_cerrados))
    con.sort((a, b) => orden === 'fecha' ? b.fecha.localeCompare(a.fecha) : orden === 'menor' ? n(a.utilidad) - n(b.utilidad) : n(b.utilidad) - n(a.utilidad))
    const sinC = R.filter(r => r.registros === 0).sort((a, b) => n(b.ingreso) - n(a.ingreso))
    return { R, con, sinC, t: sumarUtilidad(con), ventaTotal: R.reduce((a, r) => a + n(r.ingreso), 0) }
  }, [delAnio, mes, cli, serv, sit, orden, vista, busca])

  const porGrupo = useMemo(() => {
    const g: Record<string, { u: number; i: number; q: number }> = {}
    k.con.filter(r => r.utilidad != null).forEach(r => {
      const c = grupo === 'mes' ? r.fecha.slice(0, 7) : r[grupo] || 'OTRO', x = (g[c] ??= { u: 0, i: 0, q: 0 })
      x.u += n(r.utilidad); x.i += n(r.ingreso); x.q++
    })
    const l = Object.entries(g).map(([c, x]) => ({ id: c, n: grupo === 'mes' ? `${MESES[Number(c.slice(5)) - 1]} ${c.slice(0, 4)}` : c, v: x.u, d: `${x.q} proy. · margen ${pct(x.u, x.i)}` }))
    return grupo === 'mes' ? l.sort((a, b) => a.id.localeCompare(b.id)) : l.sort((a, b) => b.v - a.v).slice(0, 12)
  }, [k, grupo])

  if (!puede) return <div className="err">Solo gerencia y administración pueden ver la utilidad de los proyectos.</div>
  if (loading && !data) return <div className="loading">Calculando la utilidad…</div>
  if (error) return <div className="err">{error}{/v_utilidad_proyecto/.test(error) && <> Falta ejecutar <b>supabase/migrations/0012_utilidad_proyectos.sql</b> en Supabase.</>}</div>

  const { t } = k, enProceso = k.con.filter(r => !r.costos_cerrados).length, sinTc = k.con.filter(r => r.ingreso == null).length
  const ir = (r: UtilidadProyecto) => nav(`/cotizaciones/${r.id}/costos`)
  const periodo = `${mes ? MESES[Number(mes)].toLowerCase() + ' ' : ''}${anio || 'todos los años'}`
  return (
    <>
      <div className="tabs no-print">
        <button className={vista === 'resumen' ? 'on' : ''} onClick={() => verVista('resumen')}>Resumen gerencial</button>
        <button className={vista === 'cotizaciones' ? 'on' : ''} onClick={() => verVista('cotizaciones')}>Por cotización</button>
      </div>
      <div className="toolbar">
        <select style={{ width: 'auto' }} value={anio} onChange={e => setAnio(e.target.value)} aria-label="Año">{anios.map(a => <option key={a}>{a}</option>)}<option value="">Todos los años</option></select>
        <select style={{ width: 'auto' }} value={mes} onChange={e => setMes(e.target.value)} aria-label="Mes"><option value="">Todos los meses</option>{MESES.map((m, i) => <option key={m} value={i}>{m}</option>)}</select>
        <select style={{ width: 'auto', maxWidth: 240 }} value={cli} onChange={e => setCli(e.target.value)} aria-label="Cliente"><option value="">Todos los clientes</option>{unicos('cliente').map(x => <option key={x}>{x}</option>)}</select>
        <select style={{ width: 'auto' }} value={serv} onChange={e => setServ(e.target.value)} aria-label="Servicio"><option value="">Todos los servicios</option>{unicos('servicio').map(x => <option key={x}>{x}</option>)}</select>
        <select style={{ width: 'auto' }} value={sit} onChange={e => setSit(e.target.value)} aria-label="Situación"><option value="">Cerrados y en proceso</option><option value="cerrado">Solo cerrados</option><option value="proceso">Solo en proceso</option></select>
        <span className="grow" />
        <button className="btn" onClick={() => window.print()}>Imprimir</button>
        <button className="btn pri" onClick={() => setImportar(true)}>Importar Excel</button>
      </div>

      {vista === 'resumen' && <ResumenEmpresa filas={delAnio.filter(r => !mes || monthOf(r.fecha) === Number(mes))} fijos={fijos.data ?? []} anios={anio ? [anio] : anios} mes={mes} periodo={periodo}
        onFijos={() => setVerFijos(true)} onSin={() => { setTab('sin'); verVista('cotizaciones') }} onAbrir={ir} />}
      {fijos.error && <div className="err">No se pudieron leer los gastos fijos: {fijos.error}</div>}
      {vista === 'resumen' && (cli || serv || sit) && <div className="hint">Los filtros de cliente, servicio y situación solo cambian lo que sigue. La utilidad de la empresa usa todas las cotizaciones del periodo.</div>}

      <div className="kpis">
        <div className="kpi"><span>Utilidad de cotizaciones</span><b className={t.utilidad < 0 ? 'neg' : ''}>{money(t.utilidad)}</b><small>{k.con.length} {k.con.length === 1 ? 'proyecto' : 'proyectos'}{enProceso ? `, ${enProceso} en proceso` : ''}</small></div>
        <div className="kpi"><span>Margen sobre el ingreso</span><b>{pct(t.utilidad, t.ingreso)}</b><small>Utilidad ÷ ingreso sin IGV</small></div>
        <div className="kpi"><span>Ingresos sin IGV</span><b>{money(t.ingreso)}</b></div>
        <div className="kpi"><span>Costo total</span><b>{money(t.costo)}</b>{t.propio > 0 && <small>{money(t.propio)} son equipos propios</small>}</div>
        <div className="kpi"><span>Proyectos con costos</span><b>{k.R.length - k.sinC.length} de {k.R.length}</b><small>{pct(k.R.filter(r => r.registros > 0).reduce((a, r) => a + n(r.ingreso), 0), k.ventaTotal)} de la venta aceptada</small></div>
      </div>
      {vista === 'cotizaciones' && k.sinC.length > 0 && <div className="hint">El total solo suma los proyectos que ya tienen costos. Faltan los costos de {k.sinC.length}: están en la pestaña <b>Sin costos</b>, del más grande al más pequeño.</div>}
      {sinTc > 0 && <div className="warnbox">{sinTc} en dólares sin tipo de cambio: no entran en el total hasta que registres el monto final en soles.</div>}

      {vista === 'resumen' && k.con.length > 0 && <div className="grid2">
        <div className="card"><h2>Utilidad por proyecto</h2>
          <Barras filas={k.con.filter(r => r.utilidad != null).slice(0, 12).map(r => ({ id: r.id, n: `${r.numero} · ${r.cliente}`, v: n(r.utilidad), d: `margen ${pct(n(r.utilidad), n(r.ingreso))}`, on: () => ir(r) }))} />
          {k.con.length > 12 && <p className="sub" style={{ marginBottom: 0 }}>Se muestran 12; el resto está en Por cotización.</p>}</div>
        <div className="card"><div className="toolbar" style={{ marginBottom: 12 }}><h2 className="grow" style={{ margin: 0 }}>Utilidad por {grupo}</h2>
          <select style={{ width: 'auto' }} value={grupo} onChange={e => setGrupo(e.target.value as Grupo)} aria-label="Agrupar por"><option value="cliente">Cliente</option><option value="servicio">Servicio</option><option value="mes">Mes de cotización</option></select></div>
          <Barras filas={porGrupo} /></div>
      </div>}

      {vista === 'cotizaciones' && <div className="card">
        <div className="toolbar no-print" style={{ marginBottom: 8 }}>
          <input className="grow" placeholder="Buscar por N°, cliente o descripción" value={busca} onChange={e => setBusca(e.target.value)} aria-label="Buscar" />
          <select style={{ width: 'auto' }} value={forma} onChange={e => setForma(e.target.value as 'tarjetas' | 'tabla')} aria-label="Ver como"><option value="tarjetas">Ver tarjetas</option><option value="tabla">Ver tabla</option></select></div>
        <div className="tabs no-print">
          <button className={tab === 'con' ? 'on' : ''} onClick={() => setTab('con')}>Con costos ({k.con.length})</button>
          <button className={tab === 'sin' ? 'on' : ''} onClick={() => setTab('sin')}>Sin costos ({k.sinC.length})</button>
          <span style={{ flex: 1 }} />
          {tab === 'con' && <select style={{ width: 'auto' }} value={orden} onChange={e => setOrden(e.target.value)} aria-label="Ordenar"><option value="mayor">Mayor utilidad</option><option value="menor">Menor utilidad</option><option value="fecha">Más recientes</option></select>}
        </div>
        {forma === 'tarjetas' ? (() => {
          const l = tab === 'con' ? k.con : k.sinC
          return l.length ? <><TarjetasUtilidad filas={l.slice(0, 60)} onAbrir={ir} />{l.length > 60 && <p className="sub">Se muestran 60 de {l.length}. Usa los filtros o el buscador.</p>}</>
            : <p className="empty">{tab === 'con' ? 'Todavía no hay cotizaciones con costos en este filtro. Usa Importar Excel o abre una desde Sin costos.' : 'Todas las cotizaciones tienen costos registrados.'}</p>
        })() : tab === 'con' ? <div className="tw"><table className="ut-t">
          <thead><tr><th>Proyecto</th><th className="num">Ingreso</th><th className="num">Personal</th><th className="num">Materiales</th><th className="num">Maquinaria</th><th className="num">Otros</th><th className="num">G. adm.</th><th className="num">Costo total</th><th className="num">Utilidad</th><th className="num">Margen</th></tr></thead>
          <tbody>
            {k.con.map(r => <tr key={r.id} className="click" onClick={() => ir(r)}>
              <td><b>{r.numero}</b> <span className={`pill ${r.costos_cerrados ? 'p-ok' : 'p-warn'}`}>{r.costos_cerrados ? 'Cerrado' : 'En proceso'}</span><div className="cli">{r.cliente}</div><div className="sub">{r.proyecto}</div></td>
              <td className="num">{r.ingreso == null ? <span className="pill p-warn">Falta T.C.</span> : money(r.ingreso)}</td>
              {[r.personal, r.materiales, r.maquinaria, r.otros, r.gastos_adm, r.costo_total].map((v, i) => <td key={i} className="num">{money(v)}</td>)}
              <td className="num"><b className={signo(n(r.utilidad))}>{money(r.utilidad)}</b></td><td className="num">{r.utilidad == null ? '—' : pct(n(r.utilidad), n(r.ingreso))}</td></tr>)}
            {!k.con.length && <tr><td colSpan={10} className="empty">Todavía no hay proyectos con costos en este filtro. Usa Importar Excel o abre uno desde Sin costos.</td></tr>}
          </tbody>
          {k.con.length > 0 && <tfoot><tr><td><b>TOTAL</b></td>{[t.ingreso, t.personal, t.materiales, t.maquinaria, t.otros, t.adm, t.costo].map((v, i) => <td key={i} className="num"><b>{money(v)}</b></td>)}
            <td className="num"><b className={signo(t.utilidad)}>{money(t.utilidad)}</b></td><td className="num"><b>{pct(t.utilidad, t.ingreso)}</b></td></tr></tfoot>}
        </table></div> : <div className="tw"><table>
          <thead><tr><th>N° RQ</th><th>Fecha</th><th>Cliente</th><th>Servicio</th><th className="num">Ingreso sin IGV</th><th /></tr></thead>
          <tbody>{k.sinC.slice(0, 200).map(r => <tr key={r.id} className="click" onClick={() => ir(r)}>
            <td style={{ whiteSpace: 'nowrap' }}><b>{r.numero}</b></td><td>{fdate(r.fecha)}</td><td><div className="cli">{r.cliente}</div><div className="sub">{r.proyecto}</div></td><td>{r.servicio}</td>
            <td className="num">{r.ingreso == null ? money(r.venta, r.moneda) : money(r.ingreso)}</td><td className="num"><span className="btn sm">Registrar costos</span></td></tr>)}
            {!k.sinC.length && <tr><td colSpan={6} className="empty">Todos los proyectos tienen costos registrados.</td></tr>}</tbody>
        </table></div>}
      </div>}
      <p className="sub" style={{ margin: 0 }}>Solo cotizaciones aceptadas, ubicadas en el mes de la cotización. La utilidad por cotización descuenta sus propios costos; la de la empresa descuenta además los gastos fijos, y usa esos gastos en lugar del % administrativo.</p>
      {importar && <ImportarUtilidad proyectos={todo} onCerrar={() => setImportar(false)} onGuardado={reload} />}
      {verFijos && <GastosFijos filas={fijos.data ?? []} onCerrar={() => setVerFijos(false)} onCambio={fijos.reload} />}
    </>
  )
}

/** Barras horizontales con el cero común: ganancia hacia la derecha, pérdida hacia la izquierda */
function Barras({ filas }: { filas: { id: string; n: string; v: number; d: string; on?: () => void }[] }) {
  const max = Math.max(0, ...filas.map(f => f.v)), min = Math.min(0, ...filas.map(f => f.v)), r = max - min || 1, cero = (-min / r) * 100
  return <div className="ut-bars">{filas.map(f => {
    const w = (Math.abs(f.v) / r) * 100, T = f.on ? 'button' : 'div'
    return <T key={f.id} className="ut-bar" onClick={f.on} title={`${f.n}\n${money(f.v)} · ${f.d}`}>
      <span className="ut-n">{f.n}</span><b>{money(f.v)}</b>
      <span className="ut-pista"><i style={{ left: `${cero}%` }} /><span className={f.v < 0 ? 'neg' : ''} style={{ width: `${w}%`, left: `${f.v < 0 ? cero - w : cero}%` }} /></span>
      <span className="sub ut-d">{f.d}</span></T>
  })}</div>
}
