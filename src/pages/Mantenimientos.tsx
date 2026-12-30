import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { usePageHead } from '../components/Layout'
import { ImportarMant } from '../components/ImportarMant'
import { MantenimientoForm } from '../components/MantenimientoForm'
import { PlanForm } from '../components/PlanForm'
import { useAuth } from '../lib/auth'
import { fdate, money, n } from '../lib/format'
import { cant, diasParado, migracionFaltante, PILL, puedeMant, tareasDe, traerMant, uni, type Mant, type Plan } from '../lib/mantenimiento'
import { useQuery } from '../lib/useQuery'
import '../mantenimiento.css'

const NOM = { VENCIDO: 'Toca ahora', PRONTO: 'Pronto', OK: 'Al día', 'SIN DATO': 'Falta dato' }
export function Mantenimientos() {
  usePageHead('Mantenimientos y plan', [{ label: 'Mantenimiento y activos' }])
  const { perfil } = useAuth(), puede = puedeMant(perfil?.rol)
  const { data, loading, error, reload } = useQuery(async () => (puede ? traerMant() : null), [puede])
  const [sp, setSp] = useSearchParams(), vista = sp.get('vista') === 'plan' ? 'plan' : 'registro', eq = sp.get('equipo') || ''
  const [anioSel, setAnio] = useState<string | null>(null), [tipo, setTipo] = useState(''), [busca, setBusca] = useState('')
  const [form, setForm] = useState<{ mant?: Mant; planId?: string } | null>(null), [plan, setPlan] = useState<{ plan?: Plan } | null>(null), [importar, setImportar] = useState(false)
  const ir = (d: Record<string, string>) => { const s = new URLSearchParams(sp); Object.entries(d).forEach(([k, v]) => (v ? s.set(k, v) : s.delete(k))); setSp(s, { replace: true }) }
  const tareas = useMemo(() => (data ? tareasDe(data).filter(t => !eq || t.e.id === eq) : []), [data, eq])
  const anios = useMemo(() => [...new Set((data?.mants ?? []).map(m => m.fecha.slice(0, 4)))].sort().reverse(), [data]), anio = anioSel ?? ''
  const k = useMemo(() => {
    const V = (data?.mants ?? []).filter(m => m.estado !== 'ANULADO' && (!anio || m.fecha.startsWith(anio)) && (!eq || m.equipo_id === eq))
    const porEq = (data?.equipos ?? []).map(e => { const l = V.filter(m => m.equipo_id === e.id); return { e, prev: l.filter(m => m.tipo === 'PREVENTIVO').length, corr: l.filter(m => m.tipo === 'CORRECTIVO').length, rep: l.reduce((s, m) => s + n(m.costo_repuestos) + n(m.costo_compras), 0), mo: l.reduce((s, m) => s + n(m.costo_mano_obra), 0), ta: l.reduce((s, m) => s + n(m.costo_servicio), 0), tr: l.reduce((s, m) => s + n(m.costo_traslado), 0), tot: l.reduce((s, m) => s + n(m.costo_total), 0), dias: l.reduce((s, m) => s + diasParado(m), 0), q: l.length } }).filter(x => x.q).sort((a, b) => b.tot - a.tot)
    const t: Record<string, { q: number; tot: number; dias: number; ter: number }> = {}
    V.filter(m => m.lugar === 'TALLER' && m.taller).forEach(m => { const x = (t[m.taller!] ??= { q: 0, tot: 0, dias: 0, ter: 0 }); x.q++; x.tot += n(m.costo_servicio); if (m.fecha_fin) { x.ter++; x.dias += diasParado(m) } })
    return { V, tot: V.reduce((s, m) => s + n(m.costo_total), 0), prev: V.filter(m => m.tipo === 'PREVENTIVO'), corr: V.filter(m => m.tipo === 'CORRECTIVO'), porEq, talleres: Object.entries(t).sort((a, b) => b[1].tot - a[1].tot), dias: V.reduce((s, m) => s + diasParado(m), 0) }
  }, [data, anio, eq])

  if (!puede) return <div className="err">Solo gerencia, administración y operaciones pueden ver los mantenimientos.</div>
  if (loading && !data) return <div className="loading">Cargando mantenimientos…</div>
  if (error && !data) return <div className="err">{error}{migracionFaltante(error) && <> Falta ejecutar <b>supabase/migrations/{migracionFaltante(error)}</b> en Supabase.</>}</div>
  const d = data!, toca = tareas.filter(t => t.nivel === 'VENCIDO').length, q = busca.trim().toLowerCase()
  const lista = d.mants.filter(m => (!anio || m.fecha.startsWith(anio)) && (!eq || m.equipo_id === eq) && (!tipo || m.tipo === tipo) && (!q || `${m.codigo} ${m.equipo} ${m.descripcion} ${m.taller ?? ''}`.toLowerCase().includes(q)))
  const suma = (l: Mant[]) => l.reduce((s, m) => s + n(m.costo_total), 0)

  return (
    <>
      <div className="tabs no-print"><button className={vista === 'registro' ? 'on' : ''} onClick={() => ir({ vista: '' })}>Mantenimientos</button>
        <button className={vista === 'plan' ? 'on' : ''} onClick={() => ir({ vista: 'plan' })}>Plan preventivo{toca > 0 && <span className="pill p-bad" style={{ marginLeft: 6 }}>{toca} por hacer</span>}</button></div>
      <div className="toolbar">
        <select style={{ width: 'auto' }} value={eq} onChange={e => ir({ equipo: e.target.value })} aria-label="Equipo"><option value="">Todos los equipos</option>{d.equipos.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select>
        {vista === 'registro' && <><select style={{ width: 'auto' }} value={anio} onChange={e => setAnio(e.target.value)} aria-label="Año"><option value="">Todos los años</option>{anios.map(a => <option key={a}>{a}</option>)}</select>
          <select style={{ width: 'auto' }} value={tipo} onChange={e => setTipo(e.target.value)} aria-label="Tipo"><option value="">Preventivos y correctivos</option><option value="PREVENTIVO">Preventivos</option><option value="CORRECTIVO">Correctivos</option></select>
          <input className="grow" placeholder="Buscar por código, trabajo o taller" value={busca} onChange={e => setBusca(e.target.value)} aria-label="Buscar" /></>}
        {vista === 'plan' && <span className="grow" />}
        {vista === 'plan' ? <button className="btn pri" onClick={() => setPlan({})}>+ Tarea del plan</button> : <><button className="btn" onClick={() => setImportar(true)}>Importar Excel</button><button className="btn pri" onClick={() => setForm({})}>+ Registrar mantenimiento</button></>}
      </div>

      {vista === 'registro' && <>
        <div className="kpis">
          <div className="kpi"><span>Costo de mantenimiento</span><b>{money(k.tot)}</b><small>{k.V.length} {k.V.length === 1 ? 'trabajo' : 'trabajos'}</small></div>
          <div className="kpi"><span>Preventivos</span><b>{k.prev.length}</b><small>{money(suma(k.prev))}</small></div>
          <div className="kpi"><span>Correctivos</span><b>{k.corr.length}</b><small>{money(suma(k.corr))}</small></div>
          <div className="kpi"><span>Días con equipos parados</span><b>{k.dias}</b><small>Entre ingreso y salida</small></div>
          <div className="kpi"><span>En proceso</span><b>{k.V.filter(m => m.estado === 'EN PROCESO').length}</b><small>Sin terminar</small></div>
        </div>
        <div className="card"><h2>Registro</h2><div className="tw"><table className="mt-t"><thead><tr><th>N°</th><th>Fecha</th><th>Equipo</th><th>Trabajo</th><th>Dónde</th><th className="num">Lectura</th><th className="num">Costo</th></tr></thead><tbody>
          {lista.map(m => <tr key={m.id} className={`click ${m.estado === 'ANULADO' ? 'anul' : ''}`} onClick={() => setForm({ mant: m })}><td style={{ whiteSpace: 'nowrap' }}><button type="button" className="mt-lk">{m.codigo}</button></td><td>{fdate(m.fecha)}</td><td className="cli">{m.equipo}</td>
            <td><span className={`pill ${m.tipo === 'PREVENTIVO' ? 'p-info' : 'p-warn'}`}>{m.tipo === 'PREVENTIVO' ? 'Preventivo' : 'Correctivo'}</span>{m.estado !== 'TERMINADO' && <span className={`pill ${m.estado === 'ANULADO' ? 'p-mute' : 'p-bad'}`}>{m.estado === 'ANULADO' ? 'Anulado' : 'En proceso'}</span>}<div>{m.descripcion}</div>{m.causa && <div className="sub">{m.causa}</div>}</td>
            <td className="sub">{m.lugar === 'TALLER' ? m.taller : 'En casa'}</td><td className="num">{m.lectura == null ? '—' : `${cant(m.lectura)} ${uni(m.control)}`}</td><td className="num"><b>{money(n(m.costo_total))}</b></td></tr>)}
          {!lista.length && <tr><td colSpan={7} className="empty">{d.mants.length ? 'No hay mantenimientos con estos filtros.' : 'Todavía no hay mantenimientos. Usa Registrar mantenimiento.'}</td></tr>}</tbody></table></div></div>
        {k.porEq.length > 0 && <div className="card"><h2>Costo por equipo{anio ? ` · ${anio}` : ''}</h2><div className="tw"><table className="mt-t"><thead><tr><th>Equipo</th><th className="num">Preventivos</th><th className="num">Correctivos</th><th className="num">Días parado</th><th className="num">Repuestos</th><th className="num">Mano de obra</th><th className="num">Taller</th><th className="num">Peajes y viáticos</th><th className="num">Total</th></tr></thead><tbody>
          {k.porEq.map(x => <tr key={x.e.id}><td className="cli">{x.e.nombre}</td><td className="num">{x.prev}</td><td className="num">{x.corr}</td><td className="num">{x.dias}</td><td className="num">{money(x.rep)}</td><td className="num">{money(x.mo)}</td><td className="num">{money(x.ta)}</td><td className="num">{money(x.tr)}</td><td className="num"><b>{money(x.tot)}</b></td></tr>)}</tbody></table></div></div>}
        {k.talleres.length > 0 && <div className="card"><h2>Comparación de talleres</h2><div className="tw"><table className="mt-t"><thead><tr><th>Taller</th><th className="num">Trabajos</th><th className="num">Cobrado</th><th className="num">Promedio por trabajo</th><th className="num">Días promedio</th></tr></thead><tbody>
          {k.talleres.map(([t, x]) => <tr key={t}><td className="cli">{t}</td><td className="num">{x.q}</td><td className="num">{money(x.tot)}</td><td className="num">{money(x.tot / x.q)}</td><td className="num">{x.ter ? cant(Math.round((x.dias / x.ter) * 10) / 10) : '—'}</td></tr>)}</tbody></table></div></div>}
      </>}

      {vista === 'plan' && <div className="card"><h2>Plan preventivo</h2><p className="sub" style={{ marginTop: 0 }}>Avisa cuando falta el 10% del intervalo o 15 días. Al registrar el preventivo, la cuenta empieza de nuevo.</p>
        <div className="tw"><table className="mt-t"><thead><tr><th>Situación</th><th>Tarea</th><th>Se hace cada</th><th>Última vez</th><th>Próxima</th><th>Repuestos</th><th /></tr></thead><tbody>
          {tareas.map(t => { const u = uni(t.e.control), sin = t.reps.filter(r => n(d.reps.find(x => x.id === r.repuesto_id)?.stock) < n(r.cantidad)); return <tr key={t.p.id}>
            <td><span className={`pill ${PILL[t.nivel]}`}>{NOM[t.nivel]}</span><div className="sub">{t.txt}</div></td><td><div className="cli">{t.p.tarea}</div><div className="sub">{t.e.nombre}{t.e.horometro != null ? ` · ${cant(t.e.horometro)} ${u}` : ''}</div></td>
            <td>{[t.p.cada_uso && `${cant(t.p.cada_uso)} ${u}`, t.p.cada_meses && `${t.p.cada_meses} ${t.p.cada_meses === 1 ? 'mes' : 'meses'}`].filter(Boolean).join(' o ')}</td>
            <td>{t.ultLectura != null || t.ultFecha ? <>{t.ultLectura != null && `${cant(t.ultLectura)} ${u}`}<div className="sub">{t.ultFecha && fdate(t.ultFecha)}</div></> : <span className="sub">Sin dato</span>}</td>
            <td>{t.proxLectura != null && `${cant(t.proxLectura)} ${u}`}<div className="sub">{t.proxFecha && fdate(t.proxFecha)}</div></td>
            <td>{!t.reps.length ? <span className="sub">—</span> : sin.length ? <span className="pill p-bad" title={sin.map(r => d.reps.find(x => x.id === r.repuesto_id)?.nombre).join(', ')}>{sin.length === 1 ? 'Falta 1 repuesto' : `Faltan ${sin.length} repuestos`}</span> : <span className="pill p-ok">En almacén</span>}</td>
            <td style={{ whiteSpace: 'nowrap' }}><button className="btn sm" onClick={() => setForm({ planId: t.p.id })}>Registrar</button> <button className="btn sm" onClick={() => setPlan({ plan: t.p })}>Editar</button></td></tr> })}
          {!tareas.length && <tr><td colSpan={7} className="empty">Agrega las tareas de cada equipo, por ejemplo el cambio de aceite, y cada cuántas horas o km se hacen.</td></tr>}</tbody></table></div></div>}

      {form && <MantenimientoForm d={d} mant={form.mant} planId={form.planId} equipoId={eq || undefined} onCerrar={() => setForm(null)} onGuardado={() => { setForm(null); reload() }} recargar={reload} />}
      {importar && <ImportarMant d={d} onCerrar={() => setImportar(false)} onGuardado={reload} />}
      {plan && <PlanForm d={d} plan={plan.plan} equipoId={eq || undefined} onCerrar={() => setPlan(null)} onGuardado={() => { setPlan(null); reload() }} />}
    </>
  )
}
