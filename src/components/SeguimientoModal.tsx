import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useUi } from './Layout'
import { supabase } from '../lib/supabase'
import { MOTIVOS_RECHAZO } from '../lib/catalogos'
import { fdate, hoyISO, money, n } from '../lib/format'
import { MEDIOS, proximoSugerido, waDe, type Pendiente } from '../lib/seguimiento'

/** Registra un contacto con el cliente y, si respondió, cierra la cotización. */
export function SeguimientoModal({ p, onCerrar, onGuardado }: { p: Pendiente; onCerrar: () => void; onGuardado: () => void }) {
  const { c, segs } = p, { toast } = useUi()
  const [f, setF] = useState({ medio: 'LLAMADA', resultado: 'PENDIENTE', nota: '', proximo: proximoSugerido(), motivo: '', fecha: hoyISO() })
  const [err, setErr] = useState<string | null>(null), [guardando, setGuardando] = useState(false)
  const wa = waDe(c.telefono)
  const guardar = async (e: FormEvent) => {
    e.preventDefault(); if (guardando) return
    if (f.resultado === 'RECHAZADO' && !f.motivo) { setErr('Elige el motivo del rechazo.'); return }
    if (f.resultado === 'PENDIENTE' && f.proximo && f.proximo < hoyISO()) { setErr('La fecha del próximo contacto ya pasó.'); return }
    if (!f.fecha || f.fecha > hoyISO() || f.fecha < c.fecha) { setErr(`La fecha debe estar entre el ${fdate(c.fecha)} y hoy.`); return }
    setGuardando(true); setErr(null)
    const { error } = await supabase.rpc('registrar_seguimiento', { p: { cotizacion_id: c.id, medio: f.medio, fecha: f.fecha, nota: f.nota, resultado: f.resultado, proximo: f.proximo || null, motivo_rechazo: f.motivo } })
    setGuardando(false)
    if (error) { setErr(error.message); return }
    toast(f.resultado === 'ACEPTADO' ? 'Cotización aceptada' : f.resultado === 'RECHAZADO' ? 'Cotización rechazada' : 'Seguimiento registrado'); onGuardado()
  }
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={`Seguimiento de ${c.numero}`}><div className="card ancha sg-modal">
      <div className="toolbar"><h2 className="grow" style={{ margin: 0 }}>Seguimiento · {c.numero}</h2><Link className="btn sm" to={`/cotizaciones/${c.id}`}>Ver cotización</Link></div>
      <p style={{ margin: '8px 0 0' }}><b>{c.cliente}</b> · {money(n(c.venta), c.moneda)}<br /><span className="sub">{c.descripcion}</span></p>
      <p className="sub" style={{ margin: '4px 0 12px' }}>{c.contacto || c.telefono || c.correo ? <>{[c.contacto, c.telefono, c.correo].filter(Boolean).join(' · ')}{wa && <> · <a href={wa} target="_blank" rel="noreferrer">Abrir WhatsApp</a></>}</> : 'La cotización no tiene contacto registrado.'}</p>
      <form className="form" style={{ gridTemplateColumns: '1fr 1fr' }} onSubmit={guardar} noValidate>
        <label>{f.resultado === 'PENDIENTE' ? 'Fecha del contacto' : 'Fecha en que respondió'}<input type="date" value={f.fecha} min={c.fecha} max={hoyISO()} onChange={e => setF({ ...f, fecha: e.target.value })} /></label>
        <label>Medio<select value={f.medio} onChange={e => setF({ ...f, medio: e.target.value })}>{MEDIOS.map(m => <option key={m}>{m}</option>)}</select></label>
        <label>Resultado<select value={f.resultado} onChange={e => setF({ ...f, resultado: e.target.value })}><option value="PENDIENTE">Sigue pendiente</option><option value="ACEPTADO">Aceptó la cotización</option><option value="RECHAZADO">La rechazó</option></select></label>
        {f.resultado === 'PENDIENTE' && <label>Volver a contactar el<input type="date" value={f.proximo} min={hoyISO()} onChange={e => setF({ ...f, proximo: e.target.value })} /></label>}
        {f.resultado === 'RECHAZADO' && <label>Motivo del rechazo<select value={f.motivo} onChange={e => setF({ ...f, motivo: e.target.value })}><option value="">Elige…</option>{MOTIVOS_RECHAZO.map(m => <option key={m}>{m}</option>)}</select></label>}
        <label style={{ gridColumn: '1/-1' }}>Qué se conversó (opcional)<textarea rows={3} value={f.nota} onChange={e => setF({ ...f, nota: e.target.value })} placeholder="Ej.: lo revisará con su jefe de planta" /></label>
        {f.resultado === 'ACEPTADO' && !n(c.venta) && <div className="warnbox" style={{ gridColumn: '1/-1' }}>Esta cotización está en S/ 0.00. Corrige el monto con Editar para que cuente en las ventas.</div>}
        {err && <div className="err" style={{ gridColumn: '1/-1' }}>{err}</div>}
        <div className="toolbar" style={{ gridColumn: '1/-1', justifyContent: 'flex-end' }}><button type="button" className="btn ghost" onClick={onCerrar}>Cancelar</button><button className="btn pri" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button></div>
      </form>
      {segs.length > 0 && <><h3>Contactos anteriores</h3><ul className="sg-hist">{segs.map(s => <li key={s.id}><b>{fdate(s.fecha)} · {s.medio.toLowerCase()}</b>{s.nota && <span>{s.nota}</span>}</li>)}</ul></>}
    </div></div>
  )
}
