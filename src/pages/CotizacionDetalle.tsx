import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { usePageHead, useUi } from '../components/Layout'
import { PillEstado } from '../components/Pills'
import { Firma, Membrete, PieDoc } from '../components/Membrete'
import { supabase } from '../lib/supabase'
import { ok, useQuery } from '../lib/useQuery'
import { descargarPdf } from '../lib/pdf'
import { useAuth } from '../lib/auth'
import { COND_DEF, COND_PAGO, MOTIVOS_RECHAZO, PAGOS } from '../lib/catalogos'
import { addDays, condDias, fdate, money } from '../lib/format'
import { montoItem, notaItem } from '../lib/types'
import type { Costo, Cotizacion, Empresa, Item } from '../lib/types'

export function CotizacionDetalle() {
  const { id } = useParams()
  const nav = useNavigate()
  const { toast } = useUi()
  const { puedeEditar, perfil } = useAuth()
  const puedeEjec = !!perfil && ['gerencia', 'administracion', 'operaciones'].includes(perfil.rol)
  const q = useQuery(async () => {
    const [c, it, co, em] = await Promise.all([
      supabase.from('v_cotizaciones').select('*').eq('id', id!).single(),
      supabase.from('cotizacion_items').select('*').eq('cotizacion_id', id!).order('orden'),
      supabase.from('cotizacion_costos').select('*').eq('cotizacion_id', id!),
      supabase.from('empresa').select('*').eq('id', 1).maybeSingle(),
    ])
    const cot = ok(c) as Cotizacion
    const rel = await supabase.from('cotizaciones').select('id,numero').in('id', [cot.version_de, cot.reemplazada_por].filter(Boolean) as string[])
    return { cot, items: ok(it) as Item[], costos: ok(co) as Costo[], empresa: (em.data as Empresa) ?? null, rel: rel.data ?? [] }
  }, [id])
  usePageHead(q.data ? `Cotización ${q.data.cot.numero}` : 'Cotización', [{ label: 'Comercial y ventas' }, { label: 'Cotizaciones', to: '/cotizaciones' }])
  const [rechazo, setRechazo] = useState<string | null>(null)
  const [correo, setCorreo] = useState<{ para: string; asunto: string; mensaje: string } | null>(null)
  const [generando, setGenerando] = useState(false)
  const hoja = useRef<HTMLDivElement>(null)

  if (q.loading) return <div className="loading">Cargando…</div>
  if (q.error || !q.data) return <div className="err">{q.error || 'No se encontró la cotización.'}</div>
  const { cot: r, items, costos, empresa, rel } = q.data
  const num = (x: string | null) => rel.find(z => z.id === x)?.numero ?? ''

  const actualizar = async (cambios: Partial<Cotizacion>, aviso: string) => {
    const { error } = await supabase.from('cotizaciones').update(cambios).eq('id', r.id)
    if (error) { toast('No se pudo guardar: ' + error.message); return }
    toast(aviso); q.reload()
  }

  const fact = r.tipo_comprobante !== 'LIBRE'
  const serv = r.plantilla === 'SERVICIO'
  const unit = r.mostrar_precio_unit !== false
  const puntos = (t: string | null) => (t || '').split('\n').flatMap(x => (/^\s*-\s/.test(x) && / - /.test(x.trim().slice(2)) ? x.trim().slice(2).split(' - ') : [x]))
    .map(x => x.trim().replace(/^([-–•✓✔*➢>]\s*)+/, '')).filter(Boolean)
  const sub = Number(r.venta), igv = Number(r.igv)
  const lineas: Item[] = items.length ? items : [{ descripcion: r.descripcion || 'Servicio', unidad: 'SERVICIO', cantidad: 1, precio_unitario: sub }]
  const dias = lineas.some(it => it.dias != null)
  // Ítems generales sin monto y sin desglose visible (ej.: suministro vacío) no salen en la cotización
  const lineasServ = lineas.filter(it => montoItem(it) > 0 || (it.detalle ?? []).some(l => !l.oculto && l.tipo !== 'NOTA' && l.descripcion.trim()) || notaItem(it))
  const venc = r.fecha_comprobante && r.condicion_pago ? addDays(r.fecha_comprobante, condDias(r.condicion_pago)) : null
  const atraso = r.dias_atraso ?? 0
  const pasos: [string, boolean, string][] = [
    ['Cotización enviada', true, fdate(r.fecha)],
    ['Respuesta del cliente', r.estado === 'ACEPTADO' || r.estado === 'RECHAZADO', r.estado === 'RECHAZADO' ? `Rechazada${r.motivo_rechazo ? ' · ' + r.motivo_rechazo : ''}` : r.estado === 'ACEPTADO' ? 'Aceptada' : 'Pendiente'],
    ['Orden de servicio / compra', !!r.orden_servicio, r.orden_servicio || '—'],
    ['Guías de remisión', !!r.guias_remision, [r.guias_remision, r.transportista].filter(Boolean).join(' · ') || '—'],
    ['Ejecución · partes diarios', !!r.partes, r.partes || '—'],
    ['Conformidad / HES', !!r.hes, r.hes || '—'],
    ['Comprobante', !!r.comprobante || !fact, r.comprobante ? `${r.comprobante} · ${fdate(r.fecha_comprobante)}` : !fact ? 'Libre (sin comprobante)' : '—'],
    ['Detracción', !Number(r.detraccion_pct) || r.estado_detraccion === 'CANCELADO' || r.estado_detraccion === 'NO APLICA',
      Number(r.detraccion_pct) ? `${Math.round(Number(r.detraccion_pct) * 100)}% · ${money(Number(r.detraccion_monto))} · ${r.estado_detraccion || 'PENDIENTE'}` : 'No aplica'],
    ['Cobro', r.estado_pago === 'CANCELADO', r.estado_pago === 'CANCELADO' ? `${money(r.monto_pagado)} · depositado ${fdate(r.fecha_pago)}${atraso > 0 ? ` · ${atraso} días después del vencimiento` : ''}`
      : venc ? `Vence ${fdate(venc)}${atraso > 0 ? ` · ${atraso} días vencida` : ''}` : (r.estado_pago || '—')],
  ]
  const archivo = `Cotizacion ${r.numero} - ${r.cliente.replace(/[^\p{L}\p{N} _-]/gu, '').trim()}.pdf`
  const descargar = async () => {
    if (!hoja.current) return false
    setGenerando(true)
    try { await descargarPdf(hoja.current, archivo); return true }
    catch { toast('No se pudo generar el PDF. Usa Imprimir y elige Guardar como PDF.'); return false }
    finally { setGenerando(false) }
  }
  const prepararCorreo = () => setCorreo({
    para: r.correo ?? '', asunto: `Cotización N.º ${r.numero} - ${empresa?.razon_social ?? 'MARC'}`,
    mensaje: `Estimado(a) ${r.contacto || 'cliente'}:\n\nAdjuntamos la cotización N.º ${r.numero}${r.asunto || r.descripcion ? `, correspondiente a: ${r.asunto || r.descripcion}` : ''}.\n\nTotal: ${money(sub + igv, r.moneda)}${fact ? ' (incluye I.G.V.)' : ''}\nValidez de la oferta: ${r.validez_dias} días\n\nPara confirmar el servicio, por favor envíenos su orden indicando el número de esta cotización.\n\nAtentamente,\n${[r.asesor, empresa?.razon_social, empresa?.telefono && `Cel. ${empresa.telefono}`].filter(Boolean).join('\n')}`,
  })
  const abrirCorreo = (gmail: boolean) => {
    if (!correo) return
    const e = encodeURIComponent, cuerpo = e(correo.mensaje.replace(/\n/g, '\r\n'))
    if (gmail) window.open(`https://mail.google.com/mail/?view=cm&fs=1&to=${e(correo.para.trim())}&su=${e(correo.asunto)}&body=${cuerpo}`, '_blank', 'noopener')
    else window.location.href = `mailto:${e(correo.para.trim()).replace('%40', '@')}?subject=${e(correo.asunto)}&body=${cuerpo}`
  }
  // Datos del cliente (izquierda) y de la oferta (derecha); lo que no tiene dato no sale
  const izq = ([['Señores:', <b>{r.cliente}</b>], [(r.ruc || '').length === 8 ? 'DNI:' : 'R.U.C.:', r.ruc], ['Dirección fiscal:', r.direccion], ['Atención:', r.contacto],
    ['Teléfono:', r.telefono], ['Correo:', r.correo], ['Lugar:', r.sede]] as [string, ReactNode][]).filter(x => x[1])
  const der: [string, string][] = [['Fecha:', fdate(r.fecha)], ['Validez:', `${r.validez_dias} días`], ['Moneda:', r.moneda === 'USD' ? 'Dólares' : 'Soles']]
  const cur = pasos.findIndex(p => !p[1])
  // Los costos se guardan en soles: en cotizaciones en dólares el precio se pasa a soles para comparar
  const subPEN = r.moneda === 'USD' ? sub * (Number(r.tipo_cambio) || 1) : sub
  // En servicio la utilidad va por renglón: el estimado no suma gastos administrativos
  const cd = costos.reduce((s, x) => s + Number(x.monto), 0), ga = r.plantilla === 'SERVICIO' ? 0 : (cd * Number(r.gastos_adm_pct)) / 100, ut = subPEN - cd - ga
  const notas = (items ?? []).flatMap(it => (it.detalle ?? []).filter(l => l.nota?.trim()).map(l => ({ grupo: it.descripcion, linea: l.descripcion, nota: l.nota!.trim() })))
  const porRubro = costos.reduce<Record<string, number>>((a, x) => ((a[x.rubro] = (a[x.rubro] || 0) + Number(x.monto)), a), {})

  return (
    <>
      {r.reemplazada_por && <div className="hint no-print">Esta cotización fue reemplazada por la versión <Link to={`/cotizaciones/${r.reemplazada_por}`}>{num(r.reemplazada_por)}</Link>.</div>}
      {r.version_de && <div className="hint no-print">Nueva versión de la cotización <Link to={`/cotizaciones/${r.version_de}`}>{num(r.version_de)}</Link>.</div>}
      <div className="toolbar">
        <Link className="btn ghost" to="/cotizaciones">← Cotizaciones</Link><span className="grow" /><PillEstado e={r.estado} />
        {puedeEditar && r.estado !== 'ACEPTADO' && r.estado !== 'REEMPLAZADA' && <button className="btn sm" onClick={() => actualizar({ estado: 'ACEPTADO', estado_pago: r.estado_pago || 'PENDIENTE DE FACTURACIÓN' }, 'Marcada como aceptada')}>Marcar aceptada</button>}
        {puedeEditar && r.estado !== 'RECHAZADO' && r.estado !== 'REEMPLAZADA' && <button className="btn sm" onClick={() => setRechazo(MOTIVOS_RECHAZO[0])}>Marcar rechazada</button>}
        {puedeEditar && <button className="btn sm" onClick={() => nav(`/cotizaciones/${r.id}/editar`)}>Editar</button>}
        {puedeEditar && r.estado !== 'REEMPLAZADA' && <button className="btn sm" onClick={() => nav(`/cotizaciones/${r.id}/version`)}>Nueva versión</button>}
        {puedeEjec && r.estado === 'ACEPTADO' && <button className="btn sm" onClick={() => nav(`/cotizaciones/${r.id}/costos`)}>Costos reales</button>}
        {r.estado === 'ACEPTADO' && <button className="btn sm" onClick={() => nav(`/cotizaciones/${r.id}/informe`)}>Informe final</button>}
        <button className="btn sm" onClick={() => window.print()}>Imprimir</button>
        <button className="btn sm" disabled={generando} onClick={descargar}>{generando ? 'Generando…' : 'Descargar PDF'}</button>
        {puedeEditar && r.estado !== 'REEMPLAZADA' && <button className="btn sm pri" onClick={prepararCorreo}>Enviar por correo</button>}
      </div>
      <div className="grid2">
        <div className="doc" ref={hoja}>
          <Membrete empresa={empresa} />
          <h1 className="doc-tit">COTIZACIÓN N.º {r.numero}</h1>
          <div className="meta">
            {Array.from({ length: Math.max(izq.length, der.length) }, (_, i) => <Fragment key={i}>
              {izq[i] ? <><span>{izq[i][0]}</span><div>{izq[i][1]}</div></> : <><span /><span /></>}
              {der[i] ? <><span>{der[i][0]}</span><b>{der[i][1]}</b></> : <><span /><span /></>}</Fragment>)}
            {serv && r.asunto && <><span>Asunto:</span><b style={{ gridColumn: 'span 3' }}>{r.asunto}</b></>}
          </div>
          <p style={{ margin: '6px 0 10px' }}>En respuesta a su solicitud nos es grato saludarle y presentarle la siguiente propuesta {serv ? 'de trabajo' : 'económica'}:</p>
          {(r.bloques ?? []).filter(b => puntos(b.texto).length).map((b, i) => <div key={i} className="bloque"><b>{b.titulo}</b><ul>{puntos(b.texto).map((p, j) => <li key={j}>{p}</li>)}</ul></div>)}
          {serv && puntos(r.descripcion_trabajo).length > 0 && <div className="bloque"><b>Descripción del trabajo</b><ul>{puntos(r.descripcion_trabajo).map((p, i) => <li key={i}>{p}</li>)}</ul></div>}
          {serv && puntos(r.cliente_brinda).length > 0 && <div className="bloque"><b>{r.cliente} brindará lo siguiente</b><ul>{puntos(r.cliente_brinda).map((p, i) => <li key={i}>{p}</li>)}</ul></div>}
          {serv ? (
            <table className="tserv"><thead><tr><th style={{ width: 44 }}>Ítem</th><th style={{ width: 60 }} className="num">Cant.</th><th>Descripción</th><th className="num" style={{ width: 130 }}>Monto</th></tr></thead>
              <tbody>{lineasServ.map((it, i) => (
                <Fragment key={i}>
                  <tr className="gr"><td>{i + 1}</td><td colSpan={2}><b>{it.descripcion}</b></td><td className="num"><b>{montoItem(it) ? money(montoItem(it), r.moneda) : ''}</b></td></tr>
                  {r.mostrar_detalle && (it.detalle ?? []).filter(l => !l.oculto && l.tipo !== 'NOTA').map((l, j) => l.tipo === 'TEXTO'
                    ? <tr key={j} className="ln txt"><td /><td /><td>{l.descripcion.split('\n').map((x, k) => (k === 0 ? <b key={k}>{x}</b> : <span key={k}><br />{x}</span>))}</td><td /></tr>
                    : <tr key={j} className="ln"><td /><td className="num">{l.cant_cliente === 0 ? '' : Number(l.cant_cliente ?? l.cantidad)}</td><td>{l.descripcion}</td><td /></tr>)}
                  {notaItem(it) && <tr className="ln nota"><td /><td colSpan={3}><b>Nota:</b> {notaItem(it)}</td></tr>}
                </Fragment>))}
              </tbody></table>
          ) : <table><thead><tr><th>Ítem</th><th>Descripción</th><th className="num">Cant.</th>{unit && <th className="num">{dias ? 'P. unit.' : 'Costo unit.'}</th>}{dias && <th className="num">Días</th>}<th className="num">{unit ? (dias ? 'Importe' : 'Subtotal') : 'Monto'}</th></tr></thead><tbody>
            {!r.mostrar_detalle
              ? <tr><td>1</td><td>{r.descripcion || lineas[0].descripcion}</td><td className="num">1</td>{unit && <td className="num">{money(sub, r.moneda)}</td>}{dias && <td />}<td className="num">{money(sub, r.moneda)}</td></tr>
              : lineas.map((it, i) => <Fragment key={i}><tr><td>{i + 1}</td><td>{it.descripcion}</td><td className="num">{Number(it.cantidad)} {it.unidad === 'HORAS' ? 'h' : ''}</td>
                {unit && <td className="num">{money(Number(it.precio_unitario), r.moneda)}</td>}{dias && <td className="num">{it.dias == null ? '' : Number(it.dias)}</td>}<td className="num">{money(montoItem(it), r.moneda)}</td></tr>
                {notaItem(it) && <tr className="nota-al"><td /><td colSpan={unit ? (dias ? 5 : 4) : (dias ? 4 : 3)}><b>Nota:</b> {notaItem(it)}</td></tr>}</Fragment>)}
          </tbody></table>}
          <div className="totals" style={{ marginTop: 10 }}>
            <span>Sub total</span><b>{money(sub, r.moneda)}</b><span>I.G.V. 18%</span><b>{fact ? money(igv, r.moneda) : 'No aplica'}</b>
            <span className="big">Total</span><b className="big">{money(sub + igv, r.moneda)}</b>
          </div>
          <p style={{ whiteSpace: 'pre-line', marginTop: 14, fontSize: 12 }}><b>CONDICIONES COMERCIALES</b>{'\n'}{r.condiciones || COND_DEF}</p>
          {(empresa?.cuenta_soles || empresa?.cuenta_detraccion) && <p style={{ fontSize: 12 }}><b>DATOS BANCARIOS</b><br />{empresa?.cuenta_soles}<br />{empresa?.cuenta_detraccion}</p>}
          {r.con_firma && <Firma empresa={empresa} />}
          <PieDoc empresa={empresa} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="card"><h2>Seguimiento del servicio</h2><div className="steps">
            {pasos.map((p, i) => <div key={p[0]} className={`step ${p[1] ? 'done' : i === cur ? 'cur' : ''}`}><i>{p[1] ? '✓' : i + 1}</i><div><b>{p[0]}</b><div className="sub">{p[2]}</div></div></div>)}
          </div></div>
          <div className="card"><h2>Datos comerciales</h2><div className="sub" style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 12px' }}>
            <span>Asesora</span><b style={{ color: 'var(--ink)' }}>{r.asesor || '—'}</b>
            <span>Motivo</span><b style={{ color: 'var(--ink)' }}>{r.motivo_contacto || '—'}</b>
            <span>Servicio</span><b style={{ color: 'var(--ink)' }}>{r.servicio || '—'}</b>
            <span>Comprobante</span><b style={{ color: 'var(--ink)' }}>{r.tipo_comprobante}</b>
            {r.obs_comercial && <><span>Obs. comercial</span><b style={{ color: 'var(--ink)' }}>{r.obs_comercial}</b></>}
            <span>Origen</span><b style={{ color: 'var(--ink)' }}>{r.origen}</b>
          </div></div>
          {costos.length > 0 && <div className="card"><h2>Costeo estimado (interno)</h2><div className="sub" style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '4px 12px' }}>
            {Object.entries(porRubro).map(([k, m]) => <Fragment key={k}><span>{k}</span><b style={{ color: 'var(--ink)', textAlign: 'right' }}>{money(m)}</b></Fragment>)}
            {r.plantilla !== 'SERVICIO' && <><span>Gastos administrativos {Number(r.gastos_adm_pct)}%</span><b style={{ color: 'var(--ink)', textAlign: 'right' }}>{money(ga)}</b></>}
            <span>Precio (sub total{r.moneda === 'USD' ? ' en S/' : ''})</span><b style={{ color: 'var(--ink)', textAlign: 'right' }}>{money(subPEN)}</b>
            <span><b>Utilidad estimada</b></span><b style={{ textAlign: 'right', color: ut < 0 ? 'var(--bad)' : 'var(--ok)' }}>{money(ut)} · {subPEN ? Math.round((ut / subPEN) * 100) : 0}%</b>
          </div></div>}
          {notas.length > 0 && <div className="card"><h2>Notas de proveedores (interno)</h2>
            {notas.map((x, i) => <div key={i} className="nota-int"><b>{x.linea || x.grupo}</b><span className="sub">{x.grupo}</span><p>{x.nota}</p></div>)}
          </div>}
        </div>
      </div>
      {puedeEditar && <Seguimiento r={r} venc={venc} onSave={c => actualizar(c, 'Seguimiento guardado')} />}
      {correo && (
        <div className="modal"><div className="card" style={{ maxWidth: 560 }}><h2>Enviar por correo</h2>
          <div className="form" style={{ gridTemplateColumns: '1fr' }}>
            <label>Para<input type="email" value={correo.para} placeholder="correo@cliente.com.pe" onChange={e => setCorreo({ ...correo, para: e.target.value })} /></label>
            <label>Asunto<input value={correo.asunto} onChange={e => setCorreo({ ...correo, asunto: e.target.value })} /></label>
            <label>Mensaje<textarea rows={11} value={correo.mensaje} onChange={e => setCorreo({ ...correo, mensaje: e.target.value })} /></label>
            <div className="hint"><b>1.</b> Descarga el PDF. <b>2.</b> Abre el correo, que ya sale escrito. <b>3.</b> Adjunta el PDF y envíalo.</div>
          </div>
          <div className="toolbar" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
            <button className="btn ghost" onClick={() => setCorreo(null)}>Cerrar</button>
            <button className="btn" disabled={generando} onClick={descargar}>{generando ? 'Generando…' : '1. Descargar PDF'}</button>
            <button className="btn pri" disabled={!correo.para.trim()} onClick={() => abrirCorreo(true)}>2. Abrir Gmail</button>
            <button className="btn" disabled={!correo.para.trim()} onClick={() => abrirCorreo(false)}>Otro correo</button>
          </div></div></div>)}
      {rechazo !== null && (
        <div className="modal"><div className="card"><h2>Motivo del rechazo</h2>
          <label>Motivo<select value={rechazo} onChange={e => setRechazo(e.target.value)}>{MOTIVOS_RECHAZO.map(m => <option key={m}>{m}</option>)}</select></label>
          <div className="toolbar" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
            <button className="btn ghost" onClick={() => setRechazo(null)}>Cancelar</button>
            <button className="btn pri" onClick={async () => { await actualizar({ estado: 'RECHAZADO', motivo_rechazo: rechazo, estado_pago: 'RECHAZADO' }, 'Marcada como rechazada'); setRechazo(null) }}>Guardar</button>
          </div></div></div>)}
    </>
  )
}

function Seguimiento({ r, venc, onSave }: { r: Cotizacion; venc: string | null; onSave: (c: Partial<Cotizacion>) => void }) {
  const ini = () => ({
    orden_servicio: r.orden_servicio ?? '', partes: r.partes ?? '', hes: r.hes ?? '', condicion_pago: r.condicion_pago ?? '',
    comprobante: r.comprobante ?? '', fecha_comprobante: r.fecha_comprobante ?? '', estado_detraccion: r.estado_detraccion ?? '',
    estado_pago: r.estado_pago ?? '', fecha_pago: r.fecha_pago ?? '', monto_pagado: r.monto_pagado == null ? '' : String(r.monto_pagado),
    obs_cobro: r.obs_cobro ?? '', obs_comercial: r.obs_comercial ?? '',
    guias_remision: r.guias_remision ?? '', transportista: r.transportista ?? '',
  })
  const [s, setS] = useState(ini)
  useEffect(() => { setS(ini()) }, [r]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof ReturnType<typeof ini>, v: string) => setS(x => ({ ...x, [k]: v }))
  const enviar = (e: FormEvent) => {
    e.preventDefault()
    const nul = (v: string) => (v.trim() === '' ? null : v.trim())
    onSave({
      orden_servicio: nul(s.orden_servicio), partes: nul(s.partes), hes: nul(s.hes), condicion_pago: nul(s.condicion_pago),
      comprobante: nul(s.comprobante), fecha_comprobante: nul(s.fecha_comprobante),
      estado_detraccion: (nul(s.estado_detraccion) as Cotizacion['estado_detraccion']), estado_pago: (nul(s.estado_pago) as Cotizacion['estado_pago']),
      fecha_pago: nul(s.fecha_pago), monto_pagado: s.monto_pagado === '' ? null : Number(s.monto_pagado), obs_cobro: nul(s.obs_cobro), obs_comercial: nul(s.obs_comercial),
      guias_remision: nul(s.guias_remision), transportista: nul(s.transportista),
    })
  }
  return (
    <div className="card no-print"><h2>Actualizar seguimiento</h2>
      <form className="form" onSubmit={enviar} noValidate>
        <label>N° orden de servicio / compra<input value={s.orden_servicio} onChange={e => set('orden_servicio', e.target.value)} /></label>
        <label>N° partes diarios<input value={s.partes} onChange={e => set('partes', e.target.value)} placeholder="Ej.: 856, 858" /></label>
        <label>N° HES / conformidad<input value={s.hes} onChange={e => set('hes', e.target.value)} /></label>
        <label>N° guías de remisión<input value={s.guias_remision} onChange={e => set('guias_remision', e.target.value)} placeholder="Ej.: T001-245, T001-246" /></label>
        <label className="s2">Transportista<input value={s.transportista} onChange={e => set('transportista', e.target.value)} placeholder="Razón social / RUC · placa · conductor" /></label>
        <label>Condición de pago<select value={s.condicion_pago} onChange={e => set('condicion_pago', e.target.value)}><option value="">—</option>{COND_PAGO.map(x => <option key={x}>{x}</option>)}</select></label>
        <label>N° comprobante<input value={s.comprobante} onChange={e => set('comprobante', e.target.value)} placeholder="F001-1855" /></label>
        <label>Fecha de comprobante<input type="date" value={s.fecha_comprobante} onChange={e => set('fecha_comprobante', e.target.value)} /></label>
        <label>Estado de detracción<select value={s.estado_detraccion} onChange={e => set('estado_detraccion', e.target.value)}><option value="">—</option>{['PENDIENTE', 'CANCELADO', 'NO APLICA'].map(x => <option key={x}>{x}</option>)}</select></label>
        <label>Estado de pago<select value={s.estado_pago} onChange={e => set('estado_pago', e.target.value)}><option value="">—</option>{PAGOS.map(x => <option key={x}>{x}</option>)}</select></label>
        <label>Vencimiento (según condición)<input readOnly value={venc ? fdate(venc) : 'Se calcula con la fecha de comprobante y la condición'} /></label>
        <label>Fecha real de depósito<input type="date" value={s.fecha_pago} onChange={e => set('fecha_pago', e.target.value)} /></label>
        <label>Monto depositado<input type="number" step="0.01" value={s.monto_pagado} onChange={e => set('monto_pagado', e.target.value)} /></label>
        <span />
        <label className="s2">Observación de cobro (demoras, descuentos)<input value={s.obs_cobro} onChange={e => set('obs_cobro', e.target.value)} /></label>
        <label className="s2">Observación comercial (negociación, por qué no se cerró)<input value={s.obs_comercial} onChange={e => set('obs_comercial', e.target.value)} /></label>
        <div className="s4 toolbar" style={{ justifyContent: 'flex-end' }}><button className="btn pri" type="submit">Guardar seguimiento</button></div>
      </form>
    </div>
  )
}
