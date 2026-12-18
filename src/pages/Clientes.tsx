import { useMemo, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePageHead, useUi } from '../components/Layout'
import { supabase } from '../lib/supabase'
import { traerTodo } from '../lib/data'
import { useQuery } from '../lib/useQuery'
import { useAuth } from '../lib/auth'
import { COND_PAGO } from '../lib/catalogos'
import { correoValido, fdate, money, rucValido } from '../lib/format'
import type { ClienteResumen, Contacto, Direccion } from '../lib/types'

type FilaContacto = { id: string; nombre: string; cargo: string; telefono: string; correo: string }
type FilaDireccion = { id: string; tipo: 'FISCAL' | 'SEDE'; direccion: string }
const contactoVacio = (): FilaContacto => ({ id: '', nombre: '', cargo: '', telefono: '', correo: '' })
const vacio = { id: '', tipo_persona: 'JURIDICA' as 'JURIDICA' | 'NATURAL', razon_social: '', ruc: '', dni: '', rubro: '', condicion_pago: '', telefono: '', correo: '',
  contactos: [] as FilaContacto[], direcciones: [] as FilaDireccion[], quitar: [] as string[] }

export function Clientes() {
  usePageHead('Clientes', [{ label: 'Comercial y ventas' }])
  const nav = useNavigate()
  const { toast } = useUi()
  const { puedeEditar } = useAuth()
  const [q, setQ] = useState('')
  const [ed, setEd] = useState<typeof vacio | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const { data, loading, error, reload } = useQuery(async () => {
    const [clientes, contactos, direcciones] = await Promise.all([
      traerTodo<ClienteResumen>('v_clientes_resumen', '*'),
      traerTodo<Contacto>('cliente_contactos', '*', { col: 'ultimo_uso', asc: false }),
      traerTodo<Direccion>('cliente_direcciones', '*', { col: 'ultimo_uso', asc: false }),
    ])
    return { clientes, contactos, direcciones }
  }, [])

  const L = useMemo(() => {
    const ql = q.toLowerCase()
    const conContacto = new Set(ql ? (data?.contactos ?? []).filter(x => `${x.nombre} ${x.correo ?? ''} ${x.telefono ?? ''}`.toLowerCase().includes(ql)).map(x => x.cliente_id) : [])
    return (data?.clientes ?? []).filter(c => !ql || conContacto.has(c.id) || c.razon_social.toLowerCase().includes(ql) || (c.ruc || '').includes(ql) || (c.dni || '').includes(ql))
      .sort((a, b) => Number(b.venta_pen) - Number(a.venta_pen) || a.razon_social.localeCompare(b.razon_social))
  }, [data, q])
  const sinRuc = (data?.clientes ?? []).filter(c => !c.ruc && !c.dni).length

  const guardar = async (e: FormEvent) => {
    e.preventDefault(); if (!ed) return
    const nat = ed.tipo_persona === 'NATURAL', ruc = ed.ruc.trim(), dni = nat ? ed.dni.trim() : ''
    if (!ed.razon_social.trim()) { setErr(nat ? 'Indica los nombres y apellidos.' : 'Indica la razón social.'); return }
    if (ruc && !/^\d{11}$/.test(ruc)) { setErr('El RUC debe tener 11 dígitos.'); return }
    if (nat && ruc && !ruc.startsWith('10')) { setErr('El RUC de una persona natural empieza con 10.'); return }
    if (dni && !/^\d{8}$/.test(dni)) { setErr('El DNI debe tener 8 dígitos.'); return }
    if (ed.correo.trim() && !correoValido(ed.correo)) { setErr('Revisa el correo general.'); return }
    const cs = ed.contactos.filter(c => c.id || c.nombre.trim() || c.cargo.trim() || c.telefono.trim() || c.correo.trim())
    const ds = ed.direcciones.filter(d => d.id || d.direccion.trim())
    if (cs.some(c => !c.nombre.trim())) { setErr('Cada contacto necesita un nombre. Si ya no va, quítalo con ✕.'); return }
    const malo = cs.find(c => c.correo.trim() && !correoValido(c.correo))
    if (malo) { setErr(`Revisa el correo de ${malo.nombre}.`); return }
    if (ds.some(d => !d.direccion.trim())) { setErr('Hay una dirección o sede vacía. Complétala o quítala con ✕.'); return }
    const repetido = (l: string[]) => new Set(l.map(x => x.trim().toUpperCase())).size !== l.length
    if (repetido(cs.map(c => c.nombre))) { setErr('Hay dos contactos con el mismo nombre.'); return }
    if (repetido(ds.map(d => d.tipo + d.direccion.trim()))) { setErr('Hay una dirección o sede repetida.'); return }
    const p = { id: ed.id || null, tipo_persona: ed.tipo_persona, razon_social: ed.razon_social.trim().toUpperCase(), ruc: ruc || null, dni: dni || null,
      rubro: ed.rubro.trim() || null, condicion_pago: ed.condicion_pago || null,
      telefono: ed.telefono.trim() || null, correo: ed.correo.trim() || null, contactos: cs, direcciones: ds, quitar: ed.quitar }
    const { error } = await supabase.rpc('guardar_cliente', { p })
    if (error) { setErr(error.message.includes('cliente_contactos_uq') ? 'Ya existe un contacto con ese nombre en este cliente.' : error.message.includes('cliente_direcciones_uq') ? 'Esa dirección o sede ya está registrada.' : error.message.includes('duplicate') ? 'Ya existe un cliente con ese nombre, RUC o DNI.' : error.message); return }
    setEd(null); setErr(null); toast(ed.id ? 'Cliente actualizado' : 'Cliente registrado'); reload()
  }

  const abrir = (c: ClienteResumen) => {
    setErr(null)
    const ds = (data?.direcciones ?? []).filter(d => d.cliente_id === c.id).map(d => ({ id: d.id, tipo: d.tipo, direccion: d.direccion }))
      .sort((a, b) => Number(b.direccion === c.direccion) - Number(a.direccion === c.direccion)) // la principal primero
    setEd({ id: c.id, tipo_persona: c.tipo_persona || 'JURIDICA', razon_social: c.razon_social, ruc: c.ruc || '', dni: c.dni || '', rubro: c.rubro || '',
      condicion_pago: c.condicion_pago || '', telefono: c.telefono || '', correo: c.correo || '', direcciones: ds, quitar: [],
      contactos: (data?.contactos ?? []).filter(x => x.cliente_id === c.id).map(x => ({ id: x.id, nombre: x.nombre, cargo: x.cargo || '', telefono: x.telefono || '', correo: x.correo || '' })) })
  }
  const setContacto = (i: number, k: keyof FilaContacto, v: string) => ed && setEd({ ...ed, contactos: ed.contactos.map((x, j) => (j === i ? { ...x, [k]: v } : x)) })
  const quitados = (id: string) => (id ? [...ed!.quitar, id] : ed!.quitar)
  const listaDir = (tipo: 'FISCAL' | 'SEDE', titulo: string, agregar: string, ej: string) => ed && (
    <div className="ficha-l"><h3>{titulo}</h3>
      {ed.direcciones.map((d, i) => d.tipo === tipo && (
        <div key={d.id || `n${i}`} className="ficha-r">
          <input value={d.direccion} placeholder={ej} aria-label={titulo} onChange={e => setEd({ ...ed, direcciones: ed.direcciones.map((x, j) => (j === i ? { ...x, direccion: e.target.value } : x)) })} />
          <button type="button" className="btn sm ghost danger" aria-label={`Quitar ${d.direccion || 'fila'}`} onClick={() => setEd({ ...ed, direcciones: ed.direcciones.filter((_, j) => j !== i), quitar: quitados(d.id) })}>✕</button>
        </div>))}
      <div><button type="button" className="btn sm" onClick={() => setEd({ ...ed, direcciones: [...ed.direcciones, { id: '', tipo, direccion: '' }] })}>{agregar}</button></div>
    </div>)

  return (
    <>
      <div className="toolbar">
        <input className="grow" placeholder="Buscar cliente, RUC, DNI o contacto" value={q} onChange={e => setQ(e.target.value)} aria-label="Buscar cliente" />
        {puedeEditar && <button className="btn pri" onClick={() => { setEd({ ...vacio, contactos: [contactoVacio()], direcciones: [{ id: '', tipo: 'FISCAL', direccion: '' }] }); setErr(null) }}>+ Nuevo cliente</button>}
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
              {puedeEditar && <td><button className="btn sm" onClick={e => { e.stopPropagation(); abrir(c) }}>Editar</button></td>}
            </tr>))}
        </tbody>
      </table></div></div>
      {ed && (
        <div className="modal"><div className="card ancha"><h2>{ed.id ? 'Editar cliente' : 'Nuevo cliente'}</h2>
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
            {ed.ruc.length === 11 && !rucValido(ed.ruc) && <div className="warnbox">Revisa el RUC: el último dígito no corresponde, puede haber un número mal digitado.</div>}
            <div className="ficha-l"><h3>Contactos</h3>
              {ed.contactos.map((c, i) => (
                <div key={c.id || `n${i}`} className="ficha-r con">
                  <input value={c.nombre} placeholder="Nombre" aria-label="Nombre del contacto" onChange={e => setContacto(i, 'nombre', e.target.value)} />
                  <input value={c.cargo} placeholder="Cargo o área" aria-label="Cargo o área" onChange={e => setContacto(i, 'cargo', e.target.value)} />
                  <input value={c.telefono} placeholder="Teléfono" aria-label="Teléfono del contacto" inputMode="tel" onChange={e => setContacto(i, 'telefono', e.target.value)} />
                  <input value={c.correo} placeholder="Correo" aria-label="Correo del contacto" type="email" onChange={e => setContacto(i, 'correo', e.target.value)} />
                  <button type="button" className="btn sm ghost danger" aria-label={`Quitar ${c.nombre || 'fila'}`} onClick={() => setEd({ ...ed, contactos: ed.contactos.filter((_, j) => j !== i), quitar: quitados(c.id) })}>✕</button>
                </div>))}
              <div><button type="button" className="btn sm" onClick={() => setEd({ ...ed, contactos: [...ed.contactos, contactoVacio()] })}>+ Agregar contacto</button></div>
            </div>
            {listaDir('FISCAL', ed.tipo_persona === 'NATURAL' ? 'Direcciones' : 'Direcciones fiscales (la primera es la principal)', '+ Agregar dirección', 'Av., número, distrito, provincia')}
            {listaDir('SEDE', 'Sedes / lugares de servicio', '+ Agregar sede', 'Ej.: Supe Puerto')}
            <div className="form" style={{ gridTemplateColumns: '1fr 1.4fr', padding: 0 }}>
              <label>Teléfono general (opcional)<input value={ed.telefono} inputMode="tel" onChange={e => setEd({ ...ed, telefono: e.target.value })} /></label>
              <label>Correo general (opcional)<input type="email" value={ed.correo} onChange={e => setEd({ ...ed, correo: e.target.value })} /></label>
            </div>
            <label>Rubro<input value={ed.rubro} placeholder="Pesquera, agroexportadora, minera…" onChange={e => setEd({ ...ed, rubro: e.target.value })} /></label>
            <label>Condición de pago habitual<select value={ed.condicion_pago} onChange={e => setEd({ ...ed, condicion_pago: e.target.value })}><option value="">—</option>{COND_PAGO.map(x => <option key={x}>{x}</option>)}</select></label>
            {err && <div className="err">{err}</div>}
            <div className="toolbar" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn ghost" onClick={() => setEd(null)}>Cancelar</button><button className="btn pri" type="submit">Guardar</button></div>
          </form></div></div>)}
    </>
  )
}
