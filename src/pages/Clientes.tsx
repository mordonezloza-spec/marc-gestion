import { useMemo, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePageHead, useUi } from '../components/Layout'
import { supabase } from '../lib/supabase'
import { traerTodo } from '../lib/data'
import { useQuery } from '../lib/useQuery'
import { useAuth } from '../lib/auth'
import { COND_PAGO } from '../lib/catalogos'
import { fdate, money } from '../lib/format'
import type { ClienteResumen } from '../lib/types'

const vacio = { id: '', tipo_persona: 'JURIDICA' as 'JURIDICA' | 'NATURAL', razon_social: '', ruc: '', dni: '', direccion: '', rubro: '', condicion_pago: '', contacto: '', telefono: '', correo: '' }

export function Clientes() {
  usePageHead('Clientes', [{ label: 'Comercial y ventas' }])
  const nav = useNavigate()
  const { toast } = useUi()
  const { puedeEditar } = useAuth()
  const [q, setQ] = useState('')
  const [ed, setEd] = useState<typeof vacio | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const { data, loading, error, reload } = useQuery(() => traerTodo<ClienteResumen>('v_clientes_resumen', '*'), [])

  const L = useMemo(() => {
    const ql = q.toLowerCase()
    return (data ?? []).filter(c => !ql || c.razon_social.toLowerCase().includes(ql) || (c.ruc || '').includes(ql) || (c.dni || '').includes(ql))
      .sort((a, b) => Number(b.venta_pen) - Number(a.venta_pen) || a.razon_social.localeCompare(b.razon_social))
  }, [data, q])
  const sinRuc = (data ?? []).filter(c => !c.ruc && !c.dni).length

  const guardar = async (e: FormEvent) => {
    e.preventDefault(); if (!ed) return
    const nat = ed.tipo_persona === 'NATURAL', ruc = ed.ruc.trim(), dni = nat ? ed.dni.trim() : ''
    if (!ed.razon_social.trim()) { setErr(nat ? 'Indica los nombres y apellidos.' : 'Indica la razón social.'); return }
    if (ruc && !/^\d{11}$/.test(ruc)) { setErr('El RUC debe tener 11 dígitos.'); return }
    if (nat && ruc && !ruc.startsWith('10')) { setErr('El RUC de una persona natural empieza con 10.'); return }
    if (dni && !/^\d{8}$/.test(dni)) { setErr('El DNI debe tener 8 dígitos.'); return }
    if (ed.correo.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ed.correo.trim())) { setErr('Revisa el correo.'); return }
    const fila = { tipo_persona: ed.tipo_persona, razon_social: ed.razon_social.trim().toUpperCase(), ruc: ruc || null, dni: dni || null,
      direccion: ed.direccion.trim() || null, rubro: ed.rubro.trim() || null, condicion_pago: ed.condicion_pago || null,
      contacto: ed.contacto.trim() || null, telefono: ed.telefono.trim() || null, correo: ed.correo.trim() || null }
    const { error } = ed.id ? await supabase.from('clientes').update(fila).eq('id', ed.id) : await supabase.from('clientes').insert(fila)
    if (error) { setErr(error.message.includes('duplicate') ? 'Ya existe un cliente con ese nombre, RUC o DNI.' : error.message); return }
    setEd(null); setErr(null); toast(ed.id ? 'Cliente actualizado' : 'Cliente registrado'); reload()
  }

  return (
    <>
      <div className="toolbar">
        <input className="grow" placeholder="Buscar cliente, RUC o DNI" value={q} onChange={e => setQ(e.target.value)} aria-label="Buscar cliente" />
        {puedeEditar && <button className="btn pri" onClick={() => { setEd({ ...vacio }); setErr(null) }}>+ Nuevo cliente</button>}
      </div>
      {sinRuc > 0 && <div className="hint">{sinRuc} clientes aún no tienen RUC. Completarlo evita duplicados y permite leer las facturas automáticamente.</div>}
      {error && <div className="err">{error}</div>}
      <div className="card" style={{ padding: 0 }}><div className="tw"><table>
        <thead><tr><th>Cliente</th><th>RUC / DNI</th><th>Condición de pago</th><th className="num">Cotizaciones</th><th className="num">Aceptadas</th><th className="num">Venta (S/)</th><th>Última</th><th>Tarifas</th>{puedeEditar && <th />}</tr></thead>
        <tbody>
          {loading && <tr><td colSpan={9} className="empty">Cargando…</td></tr>}
          {L.map(c => (
            <tr key={c.id} className="click" onClick={() => nav(`/cotizaciones?q=${encodeURIComponent(c.razon_social)}&anio=`)}>
              <td className="cli">{c.razon_social}{c.tipo_persona === 'NATURAL' && <> <span className="pill p-info">Persona natural</span></>}</td>
              <td className="sub">{c.ruc ? c.ruc : c.dni ? `DNI ${c.dni}` : 'Falta RUC'}</td><td className="sub">{c.condicion_pago || '—'}</td>
              <td className="num">{c.cotizaciones}</td><td className="num">{c.aceptadas}</td><td className="num">{Number(c.venta_pen) ? money(Number(c.venta_pen)) : '—'}</td>
              <td>{fdate(c.ultima_cotizacion)}</td>
              <td>{(c.servicios_tarifa || []).map(s => <span key={s} className="pill p-mute" style={{ marginRight: 4 }}>{s === 'CAMION GRUA' ? 'GRÚA' : s === 'RETROEXCAVADORA' ? 'RETRO' : s}</span>)}</td>
              {puedeEditar && <td><button className="btn sm" onClick={e => { e.stopPropagation(); setErr(null); setEd({ id: c.id, tipo_persona: c.tipo_persona || 'JURIDICA', razon_social: c.razon_social, ruc: c.ruc || '', dni: c.dni || '', direccion: c.direccion || '', rubro: c.rubro || '',
                condicion_pago: c.condicion_pago || '', contacto: c.contacto || '', telefono: c.telefono || '', correo: c.correo || '' }) }}>Editar</button></td>}
            </tr>))}
        </tbody>
      </table></div></div>
      {ed && (
        <div className="modal"><div className="card"><h2>{ed.id ? 'Editar cliente' : 'Nuevo cliente'}</h2>
          <form className="form" style={{ gridTemplateColumns: '1fr' }} onSubmit={guardar} noValidate>
            <div className="seg sm" role="group" aria-label="Tipo de cliente">
              {([['JURIDICA', 'Empresa', 'Persona jurídica con RUC 20'], ['NATURAL', 'Persona natural', 'Con DNI y/o RUC 10']] as const).map(([k, t, d]) =>
                <button key={k} type="button" className={ed.tipo_persona === k ? 'on' : ''} onClick={() => setEd({ ...ed, tipo_persona: k })}><b>{t}</b><span>{d}</span></button>)}
            </div>
            <label>{ed.tipo_persona === 'NATURAL' ? 'Nombres y apellidos' : 'Razón social'}<input value={ed.razon_social} onChange={e => setEd({ ...ed, razon_social: e.target.value })} autoFocus /></label>
            {ed.tipo_persona === 'NATURAL'
              ? <div className="form" style={{ gridTemplateColumns: '1fr 1fr', padding: 0 }}>
                  <label>DNI<input value={ed.dni} maxLength={8} inputMode="numeric" onChange={e => setEd({ ...ed, dni: e.target.value.replace(/\D/g, '') })} /></label>
                  <label>RUC (opcional)<input value={ed.ruc} maxLength={11} inputMode="numeric" placeholder="10…" onChange={e => setEd({ ...ed, ruc: e.target.value.replace(/\D/g, '') })} /></label>
                </div>
              : <label>RUC<input value={ed.ruc} maxLength={11} inputMode="numeric" placeholder="20…" onChange={e => setEd({ ...ed, ruc: e.target.value.replace(/\D/g, '') })} /></label>}
            <label>{ed.tipo_persona === 'NATURAL' ? 'Dirección' : 'Dirección fiscal'}<input value={ed.direccion} onChange={e => setEd({ ...ed, direccion: e.target.value })} /></label>
            {ed.tipo_persona === 'JURIDICA' && <label>Persona de contacto<input value={ed.contacto} placeholder="Ej.: Ing. Brayand Odar Chero" onChange={e => setEd({ ...ed, contacto: e.target.value })} /></label>}
            <div className="form" style={{ gridTemplateColumns: '1fr 1.4fr', padding: 0 }}>
              <label>Teléfono<input value={ed.telefono} inputMode="tel" onChange={e => setEd({ ...ed, telefono: e.target.value })} /></label>
              <label>Correo<input type="email" value={ed.correo} onChange={e => setEd({ ...ed, correo: e.target.value })} /></label>
            </div>
            <label>Rubro<input value={ed.rubro} placeholder="Pesquera, agroexportadora, minera…" onChange={e => setEd({ ...ed, rubro: e.target.value })} /></label>
            <label>Condición de pago habitual<select value={ed.condicion_pago} onChange={e => setEd({ ...ed, condicion_pago: e.target.value })}><option value="">—</option>{COND_PAGO.map(x => <option key={x}>{x}</option>)}</select></label>
            {err && <div className="err">{err}</div>}
            <div className="toolbar" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn ghost" onClick={() => setEd(null)}>Cancelar</button><button className="btn pri" type="submit">Guardar</button></div>
          </form></div></div>)}
    </>
  )
}
