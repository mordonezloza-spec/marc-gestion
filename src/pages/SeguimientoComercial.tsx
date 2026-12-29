import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { usePageHead, useUi } from '../components/Layout'
import { MetasComerciales } from '../components/MetasComerciales'
import { SeguimientoModal } from '../components/SeguimientoModal'
import { useAuth } from '../lib/auth'
import { MESES, MOTIVOS_RECHAZO } from '../lib/catalogos'
import { fdate, hoyISO, money, monthOf, n } from '../lib/format'
import { DIAS_ALERTA, nuevosPorMes, pendientesDe, resumir, traerSeguimiento, type CotCom, type Pendiente } from '../lib/seguimiento'
import { supabase } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import '../reporte.css'
import '../seguimiento.css'

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—')
const monto = (pen: number, usd: number) => [pen || !usd ? money(pen) : '', usd ? money(usd, 'USD') : ''].filter(Boolean).join(' + ')
const sumaDe = (l: CotCom[]) => monto(l.reduce((a, c) => a + (c.moneda === 'USD' ? 0 : n(c.venta)), 0), l.reduce((a, c) => a + (c.moneda === 'USD' ? n(c.venta) : 0), 0))
const DIM = { servicio: 'Servicio', motivo: 'Motivo de contacto', cliente: 'Cliente' } as const
type Vista = 'resumen' | 'pendientes' | 'metas'

export function SeguimientoComercial() {
  usePageHead('Seguimiento comercial', [{ label: 'Comercial y ventas' }])
  const nav = useNavigate(), { toast } = useUi(), { perfil, puedeEditar } = useAuth()
  const { data, loading, error, reload } = useQuery(traerSeguimiento, [])
  const [sp, setSp] = useSearchParams(), vista = (['pendientes', 'metas'].includes(sp.get('vista') || '') ? sp.get('vista') : 'resumen') as Vista
  const [anioSel, setAnio] = useState<string | null>(null), [mes, setMes] = useState(''), [ase, setAse] = useState(''), [serv, setServ] = useState('')
  const [dim, setDim] = useState<keyof typeof DIM>('servicio'), [abierto, setAbierto] = useState<Pendiente | null>(null)

  const todas = useMemo(() => data?.cots ?? [], [data]), hoy = hoyISO()
  const anios = useMemo(() => [...new Set([...todas.map(c => c.fecha.slice(0, 4)), hoy.slice(0, 4)])].sort().reverse(), [todas, hoy])
  const anio = anioSel ?? anios.find(a => todas.some(c => c.fecha.startsWith(a))) ?? hoy.slice(0, 4)
  const asesoras = useMemo(() => [...new Set(todas.map(c => c.asesor!))].sort(), [todas]), servicios = useMemo(() => [...new Set(todas.map(c => c.servicio).filter(Boolean) as string[])].sort(), [todas])
  const deFiltro = (c: CotCom) => (!ase || c.asesor === ase) && (!serv || c.servicio === serv)

  const k = useMemo(() => {
    const C = todas.filter(c => c.fecha.startsWith(anio) && (!mes || monthOf(c.fecha) === Number(mes)) && deFiltro(c))
    const acep = C.filter(c => c.estado === 'ACEPTADO'), rech = C.filter(c => c.estado === 'RECHAZADO')
    // Meta comparable: el mes elegido, o los meses transcurridos si es el año en curso
    const hasta = anio === hoy.slice(0, 4) ? Number(hoy.slice(5, 7)) : 12
    const metas = (data?.metas ?? []).filter(m => String(m.anio) === anio && (!ase || m.asesor === ase) && (mes ? m.mes === Number(mes) + 1 : m.mes <= hasta))
    const metaDe = (a: string) => metas.filter(m => m.asesor === a).reduce((s, m) => s + m.monto, 0)
    const porAse = resumir(C, data?.items ?? [], c => c.asesor!)
    metas.forEach(m => { if (m.monto && !porAse.some(x => x.id === m.asesor)) porAse.push({ id: m.asesor, q: 0, acep: 0, rech: 0, pend: 0, pen: 0, usd: 0, nPen: 0, horas: 0, montoHoras: 0 }) })
    const tot = resumir(C, data?.items ?? [], () => 'T')[0]
    const motivos = Object.entries(rech.reduce<Record<string, number>>((a, c) => { const m = c.motivo_rechazo || 'Sin motivo registrado'; a[m] = (a[m] || 0) + 1; return a }, {})).sort((a, b) => b[1] - a[1])
    const conFecha = C.filter(c => c.respuesta && c.respuesta >= c.fecha), prom = conFecha.length ? Math.round(conFecha.reduce((s, c) => s + (Date.parse(c.respuesta!) - Date.parse(c.fecha)) / 86400000, 0) / conFecha.length) : null
    const nm = nuevosPorMes(todas.filter(deFiltro), anio).filter(x => (x.nuevos || x.rec) && (!mes || x.i === Number(mes)))
    return { C, acep, rech, tot, meta: metas.reduce((s, m) => s + m.monto, 0), metaDe, porAse: porAse.sort((a, b) => b.pen - a.pen || b.q - a.q), motivos, prom, nConFecha: conFecha.length, nm, cobradas: acep.filter(c => c.estado_pago === 'CANCELADO') }
  }, [data, todas, anio, mes, ase, serv, hoy]) // eslint-disable-line react-hooks/exhaustive-deps

  const porDim = useMemo(() => resumir(k.C, data?.items ?? [], c => (dim === 'servicio' ? c.servicio || 'SIN SERVICIO' : dim === 'motivo' ? c.motivo_contacto || 'SIN MOTIVO' : c.cliente)).sort((a, b) => b.q - a.q), [k, data, dim])
  // Los pendientes no dependen del año: una cotización sin respuesta sigue pendiente
  const pend = useMemo(() => pendientesDe(todas.filter(deFiltro), data?.segs ?? []), [todas, data, ase, serv]) // eslint-disable-line react-hooks/exhaustive-deps
  const vencidas = pend.filter(p => p.situacion === 'VENCIDA')
  const sinMotivo = useMemo(() => todas.filter(c => deFiltro(c) && c.estado === 'RECHAZADO' && !c.motivo_rechazo).sort((a, b) => n(b.venta) - n(a.venta)), [todas, ase, serv]) // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !data) return <div className="loading">Preparando el seguimiento…</div>
  if (error && !data) return <div className="err">{error}{/seguimientos|metas_comerciales|fecha_respuesta/.test(error) && <> Falta ejecutar <b>supabase/migrations/0013_seguimiento_comercial.sql</b> en Supabase.</>}</div>

  const ir = (v: Vista) => setSp(v === 'resumen' ? {} : { vista: v }, { replace: true })
  const ponerMotivo = async (c: CotCom, motivo: string) => {
    const { error } = await supabase.from('cotizaciones').update({ motivo_rechazo: motivo }).eq('id', c.id)
    if (error) { toast('No se pudo guardar: ' + error.message); return }
    toast(`Motivo guardado en ${c.numero}`); reload()
  }
  const embudo: [string, CotCom[]][] = [['Cotizadas', k.C], ['Con respuesta', [...k.acep, ...k.rech]], ['Aceptadas', k.acep], ['Cobradas', k.cobradas]]
  const pen = k.tot?.pen ?? 0, maxNm = Math.max(1, ...k.nm.map(x => x.nuevos + x.rec)), resp = k.acep.length + k.rech.length

  return (
    <>
      <div className="tabs no-print">
        <button className={vista === 'resumen' ? 'on' : ''} onClick={() => ir('resumen')}>Resumen</button>
        <button className={vista === 'pendientes' ? 'on' : ''} onClick={() => ir('pendientes')}>Sin respuesta ({pend.length}){vencidas.length > 0 && <span className="pill p-bad" style={{ marginLeft: 6 }}>{vencidas.length} por atender</span>}</button>
        <button className={vista === 'metas' ? 'on' : ''} onClick={() => ir('metas')}>Metas</button>
      </div>
      <div className="toolbar">
        {vista !== 'pendientes' && <select style={{ width: 'auto' }} value={anio} onChange={e => { setAnio(e.target.value); setMes('') }} aria-label="Año">{[...new Set([...anios, ...(vista === 'metas' ? [String(Number(hoy.slice(0, 4)) + 1)] : []), anio])].sort().reverse().map(a => <option key={a}>{a}</option>)}</select>}
        {vista === 'resumen' && <select style={{ width: 'auto' }} value={mes} onChange={e => setMes(e.target.value)} aria-label="Mes"><option value="">Todos los meses</option>{MESES.map((m, i) => <option key={m} value={i}>{m}</option>)}</select>}
        {vista !== 'metas' && <><select style={{ width: 'auto' }} value={ase} onChange={e => setAse(e.target.value)} aria-label="Asesora"><option value="">Todas las asesoras</option>{asesoras.map(a => <option key={a}>{a}</option>)}</select>
          <select style={{ width: 'auto' }} value={serv} onChange={e => setServ(e.target.value)} aria-label="Servicio"><option value="">Todos los servicios</option>{servicios.map(a => <option key={a}>{a}</option>)}</select></>}
        <span className="grow" />{vista !== 'metas' && <button className="btn" onClick={() => window.print()}>Imprimir</button>}
      </div>

      {vista === 'metas' && <MetasComerciales key={anio + JSON.stringify(data?.metas)} metas={data?.metas ?? []} anio={Number(anio)} puede={!!perfil && ['gerencia', 'administracion'].includes(perfil.rol)} onGuardado={reload} />}

      {vista === 'resumen' && <>
        <div className="kpis">
          <div className="kpi"><span>Ventas aceptadas sin IGV</span><b>{money(pen)}</b><small>{k.tot?.usd ? `más ${money(k.tot.usd, 'USD')}` : `${k.acep.length} cotizaciones`}</small></div>
          <div className="kpi"><span>Avance de la meta</span><b>{k.meta ? pct(pen, k.meta) : '—'}</b><small>{k.meta ? `de ${money(k.meta)}${serv ? ' (todos los servicios)' : ''}` : <button type="button" className="sg-lk" onClick={() => ir('metas')}>Falta definir metas</button>}</small></div>
          <div className="kpi"><span>Conversión</span><b>{pct(k.acep.length, resp)}</b><small>{k.acep.length} aceptadas de {resp} respondidas</small></div>
          <div className="kpi"><span>Venta promedio</span><b>{k.tot?.nPen ? money(pen / k.tot.nPen) : '—'}</b><small>por cotización aceptada</small></div>
          <div className="kpi"><span>Tiempo de respuesta</span><b>{k.prom == null ? '—' : k.prom === 1 ? '1 día' : `${k.prom} días`}</b><small>{k.prom == null ? 'Se medirá desde ahora' : `promedio de ${k.nConFecha}`}</small></div>
        </div>
        {vencidas.length > 0 && <div className="warnbox">{vencidas.length === 1 ? 'Hay 1 cotización sin respuesta que pide' : `Hay ${vencidas.length} cotizaciones sin respuesta que piden`} atención, por {sumaDe(vencidas.map(p => p.c))}. <button type="button" className="sg-lk no-print" onClick={() => ir('pendientes')}>Atender</button></div>}

        <div className="sg-2">
          <div className="card"><h2>Embudo de cotizaciones</h2>
            {embudo.map(([t, l]) => <div key={t} className="sg-emb"><span>{t}</span><span className="sg-pista"><i style={{ width: `${k.C.length ? (l.length / k.C.length) * 100 : 0}%` }} /></span><b>{l.length}</b><span className="sub">{pct(l.length, k.C.length)}</span><span className="sub sg-m">{sumaDe(l)}</span></div>)}
          </div>
          <div className="card"><h2>Motivos de rechazo</h2>
            {k.motivos.map(([m, q]) => <div key={m} className="sg-emb rech"><span>{m}</span><span className="sg-pista"><i className={m.startsWith('Sin') ? 'sin' : 'mal'} style={{ width: `${(q / k.motivos[0][1]) * 100}%` }} /></span><b>{q}</b><span className="sub">{pct(q, k.rech.length)}</span></div>)}
            {!k.motivos.length && <p className="empty">No hay rechazadas en este periodo.</p>}
            {k.rech.some(c => !c.motivo_rechazo) && <button type="button" className="btn sm no-print" style={{ marginTop: 8 }} onClick={() => ir('pendientes')}>Completar motivos</button>}
          </div>
        </div>

        <div className="card"><h2>Ventas por asesora</h2><div className="tw"><table className="rp-t">
          <thead><tr><th>Asesora</th><th className="num">Cotizadas</th><th className="num">Aceptadas</th><th className="num">Rechazadas</th><th className="num">Sin respuesta</th><th className="num">Conversión</th><th className="num">Ventas sin IGV</th><th className="num">Meta</th><th style={{ width: '18%' }}>Avance</th></tr></thead>
          <tbody>{k.porAse.map(x => { const m = k.metaDe(x.id), a = m ? x.pen / m : 0; return <tr key={x.id}><td className="cli">{x.id}</td><td className="num">{x.q}</td><td className="num">{x.acep}</td><td className="num">{x.rech}</td><td className="num">{x.pend}</td><td className="num">{pct(x.acep, x.acep + x.rech)}</td><td className="num"><b>{monto(x.pen, x.usd)}</b></td><td className="num">{m ? money(m) : '—'}</td>
            <td>{m ? <span className="sg-av"><span className="sg-pista"><i className={a >= 1 ? 'ok' : ''} style={{ width: `${Math.min(100, a * 100)}%` }} /></span><b>{Math.round(a * 100)}%</b></span> : <span className="sub">Sin meta</span>}</td></tr> })}
            {!k.porAse.length && <tr><td colSpan={9} className="empty">No hay cotizaciones con estos filtros.</td></tr>}</tbody></table></div>
          {serv && k.meta > 0 && <p className="sub" style={{ marginBottom: 0 }}>La meta es de todos los servicios; con este filtro el avance es solo de {serv.toLowerCase()}.</p>}</div>

        <div className="card"><div className="toolbar" style={{ marginBottom: 8 }}><h2 className="grow" style={{ margin: 0 }}>Resultado por {DIM[dim].toLowerCase()}</h2><select style={{ width: 'auto' }} value={dim} onChange={e => setDim(e.target.value as keyof typeof DIM)} aria-label="Agrupar por">{Object.entries(DIM).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></div>
          <div className="tw"><table className="rp-t"><thead><tr><th>{DIM[dim]}</th><th className="num">Cotizadas</th><th className="num">Aceptadas</th><th className="num">Rechazadas</th><th className="num">Sin respuesta</th><th className="num">Conversión</th><th className="num">Ventas sin IGV</th><th className="num">Venta promedio</th><th className="num">Tarifa media por hora</th></tr></thead>
            <tbody>{porDim.slice(0, 30).map(x => <tr key={x.id}><td className="cli">{x.id}</td><td className="num">{x.q}</td><td className="num">{x.acep}</td><td className="num">{x.rech}</td><td className="num">{x.pend}</td><td className="num">{pct(x.acep, x.acep + x.rech)}</td><td className="num">{monto(x.pen, x.usd)}</td><td className="num">{x.nPen ? money(x.pen / x.nPen) : '—'}</td><td className="num">{x.horas ? money(x.montoHoras / x.horas) : '—'}</td></tr>)}</tbody></table></div>
          <p className="sub" style={{ marginBottom: 0 }}>{porDim.length > 30 && 'Se muestran los 30 con más cotizaciones. '}La tarifa por hora sale de las cotizaciones aceptadas en soles que tienen ítems en horas; las importadas del Excel no traen ese detalle.</p></div>

        <div className="card"><h2>Clientes nuevos y recurrentes · {anio}</h2>
          <div className="rp-ley sub"><span><i className="a" />Nuevos</span><span><i className="sg-c" />Recurrentes</span></div>
          <div className="tw"><table className="rp-t"><thead><tr><th style={{ width: 130 }}>Mes</th><th>Clientes que cotizaron</th><th className="num">Nuevos</th><th className="num">Recurrentes</th></tr></thead>
            <tbody>{k.nm.map(x => <tr key={x.i}><td>{MESES[x.i]}</td><td><span className="rp-pista" style={{ width: `${((x.nuevos + x.rec) / maxNm) * 100}%` }}>{x.nuevos > 0 && <i className="a" style={{ flexGrow: x.nuevos }} />}{x.rec > 0 && <i className="sg-c" style={{ flexGrow: x.rec }} />}</span></td><td className="num">{x.nuevos}</td><td className="num">{x.rec}</td></tr>)}</tbody></table></div>
          <p className="sub" style={{ marginBottom: 0 }}>Nuevo es quien tuvo ese mes su primera cotización en el sistema{serv || ase ? ', dentro del filtro elegido' : ''}. {anio === anios[anios.length - 1] && `Como ${anio} es el primer año cargado, muchos clientes antiguos salen como nuevos, sobre todo en los primeros meses.`}</p></div>
      </>}

      {vista === 'pendientes' && <>
        <div className="card"><h2>Cotizaciones sin respuesta</h2>
          <p className="sub" style={{ marginTop: 0 }}>Piden atención las que llegaron a la fecha acordada o llevan más de {DIAS_ALERTA} días sin contacto. Incluye todos los años.</p>
          <div className="tw"><table className="rp-t"><thead><tr><th>Situación</th><th>Cotización</th><th>Contacto</th><th>Asesora</th><th className="num">Monto</th><th>Último contacto</th>{puedeEditar && <th className="no-print" />}</tr></thead>
            <tbody>{pend.map(p => <tr key={p.c.id}>
              <td><span className={`pill ${p.situacion === 'VENCIDA' ? 'p-bad' : p.situacion === 'PROGRAMADA' ? 'p-info' : 'p-ok'}`}>{p.situacion === 'VENCIDA' ? 'Por atender' : p.situacion === 'PROGRAMADA' ? `Contactar ${fdate(p.segs[0].proximo).slice(0, 5)}` : 'Al día'}</span><div className="sub">{p.edad === 1 ? 'Hace 1 día' : `Hace ${p.edad} días`}</div></td>
              <td><button type="button" className="sg-lk" onClick={() => nav(`/cotizaciones/${p.c.id}`)}>{p.c.numero}</button><div className="cli">{p.c.cliente}</div><div className="sub">{p.c.descripcion}</div></td>
              <td>{p.c.contacto || p.c.telefono ? <>{p.c.contacto}<div className="sub">{p.c.telefono}</div></> : <span className="sub">Sin contacto</span>}</td><td className="sub">{p.c.asesor}</td>
              <td className="num">{n(p.c.venta) ? money(n(p.c.venta), p.c.moneda) : <span className="pill p-warn">Sin monto</span>}</td>
              <td>{p.segs[0] ? <>{fdate(p.segs[0].fecha)} · {p.segs[0].medio.toLowerCase()}<div className="sub">{p.segs[0].nota}</div></> : <span className="sub">Ninguno registrado</span>}</td>
              {puedeEditar && <td className="no-print"><button className="btn sm" onClick={() => setAbierto(p)}>Registrar</button></td>}</tr>)}
              {!pend.length && <tr><td colSpan={7} className="empty">Todas las cotizaciones tienen respuesta.</td></tr>}</tbody></table></div></div>
        {sinMotivo.length > 0 && <div className="card"><h2>Rechazadas sin motivo ({sinMotivo.length})</h2>
          <p className="sub" style={{ marginTop: 0 }}>Al elegir el motivo se guarda al instante. Empieza por las de mayor monto.</p>
          <div className="tw sg-alto"><table className="rp-t"><thead><tr><th>Cotización</th><th>Cliente</th><th>Servicio</th><th className="num">Monto</th><th style={{ width: 250 }}>Motivo</th></tr></thead>
            <tbody>{sinMotivo.map(c => <tr key={c.id}><td><button type="button" className="sg-lk" onClick={() => nav(`/cotizaciones/${c.id}`)}>{c.numero}</button><div className="sub">{fdate(c.fecha)}</div></td><td><div className="cli">{c.cliente}</div><div className="sub">{c.descripcion}</div></td><td className="sub">{c.servicio}</td><td className="num">{money(n(c.venta), c.moneda)}</td>
              <td>{puedeEditar ? <select value="" onChange={e => e.target.value && ponerMotivo(c, e.target.value)} aria-label={`Motivo de ${c.numero}`}><option value="">Elige…</option>{MOTIVOS_RECHAZO.map(m => <option key={m}>{m}</option>)}</select> : '—'}</td></tr>)}</tbody></table></div></div>}
      </>}
      {abierto && <SeguimientoModal p={abierto} onCerrar={() => setAbierto(null)} onGuardado={() => { setAbierto(null); reload() }} />}
    </>
  )
}
