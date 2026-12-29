import { useState, type FormEvent } from 'react'
import { useUi } from './Layout'
import { supabase } from '../lib/supabase'
import { COND_PAGO } from '../lib/catalogos'
import { correoValido, rucValido } from '../lib/format'
import { mismoDocumento } from '../lib/clientes'
import type { Cliente, Contacto, Direccion } from '../lib/types'

type FilaContacto = { id: string; nombre: string; cargo: string; telefono: string; correo: string }
type FilaDireccion = { id: string; tipo: 'FISCAL' | 'SEDE'; direccion: string }
export const contactoVacio = (): FilaContacto => ({ id: '', nombre: '', cargo: '', telefono: '', correo: '' })
const vacio = { id: '', tipo_persona: 'JURIDICA' as 'JURIDICA' | 'NATURAL', razon_social: '', ruc: '', dni: '', rubro: '', condicion_pago: '', telefono: '', correo: '',
  contactos: [] as FilaContacto[], direcciones: [] as FilaDireccion[], quitar: [] as string[] }

export type Ficha = typeof vacio
export const fichaNueva = (d: Partial<Ficha> = {}): Ficha => ({ ...vacio, contactos: [contactoVacio()], direcciones: [{ id: '', tipo: 'FISCAL', direccion: '' }], ...d })
export function fichaDe(c: Cliente, contactos: Contacto[], direcciones: Direccion[]): Ficha {
  const ds = direcciones.filter(d => d.cliente_id === c.id).map(d => ({ id: d.id, tipo: d.tipo, direccion: d.direccion }))
    .sort((a, b) => Number(b.direccion === c.direccion) - Number(a.direccion === c.direccion)) // la principal primero
  return { id: c.id, tipo_persona: c.tipo_persona || 'JURIDICA', razon_social: c.razon_social, ruc: c.ruc || '', dni: c.dni || '', rubro: c.rubro || '',
    condicion_pago: c.condicion_pago || '', telefono: c.telefono || '', correo: c.correo || '', direcciones: ds, quitar: [],
    contactos: contactos.filter(x => x.cliente_id === c.id).map(x => ({ id: x.id, nombre: x.nombre, cargo: x.cargo || '', telefono: x.telefono || '', correo: x.correo || '' })) }
}

/** Ficha del cliente: se usa en Clientes (pre-registro) y dentro de la cotización. */
export function FichaCliente({ inicial, clientes, conCotizar, onCerrar, onGuardado, onAbrirOtro }: {
  inicial: Ficha; clientes: Cliente[]; conCotizar?: boolean; onCerrar: () => void
  onGuardado: (id: string, cotizar: boolean) => void; onAbrirOtro?: (id: string) => void
}) {
  const { toast } = useUi()
  const [ed, setEd] = useState<Ficha>(inicial)
  const [err, setErr] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const dueno = clientes.find(c => c.id !== ed.id && (mismoDocumento(c, ed.ruc) || (ed.tipo_persona === 'NATURAL' && mismoDocumento(c, ed.dni))))

  const guardar = async (e: FormEvent) => {
    e.preventDefault(); if (guardando) return
    const cotizar = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'cotizar'
    const nat = ed.tipo_persona === 'NATURAL', ruc = ed.ruc.trim(), dni = nat ? ed.dni.trim() : ''
    if (!ed.razon_social.trim()) { setErr(nat ? 'Indica los nombres y apellidos.' : 'Indica la razón social.'); return }
    if (ruc && !/^\d{11}$/.test(ruc)) { setErr('El RUC debe tener 11 dígitos.'); return }
    if (nat && ruc && !ruc.startsWith('10')) { setErr('El RUC de una persona natural empieza con 10.'); return }
    if (dni && !/^\d{8}$/.test(dni)) { setErr('El DNI debe tener 8 dígitos.'); return }
    if (ed.correo.trim() && !correoValido(ed.correo)) { setErr('Revisa el correo general.'); return }
    if (dueno) { setErr(`Ese documento ya es de ${dueno.razon_social}. Usa su ficha para no duplicarlo.`); return }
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
    setGuardando(true)
    const { data, error } = await supabase.rpc('guardar_cliente', { p })
    setGuardando(false)
    if (error) { setErr(error.message.includes('cliente_contactos_uq') ? 'Ya existe un contacto con ese nombre en este cliente.' : error.message.includes('cliente_direcciones_uq') ? 'Esa dirección o sede ya está registrada.' : error.message.includes('duplicate') ? 'Ya existe un cliente con ese nombre, RUC o DNI.' : error.message); return }
    toast(ed.id ? 'Datos del cliente actualizados' : 'Cliente registrado'); onGuardado(data as string, cotizar)
  }

  const setContacto = (i: number, k: keyof FilaContacto, v: string) => setEd({ ...ed, contactos: ed.contactos.map((x, j) => (j === i ? { ...x, [k]: v } : x)) })
  const quitados = (id: string) => (id ? [...ed.quitar, id] : ed.quitar)
  const listaDir = (tipo: 'FISCAL' | 'SEDE', titulo: string, agregar: string, ej: string) => (
    <div className="ficha-l"><h3>{titulo}</h3>
      {ed.direcciones.map((d, i) => d.tipo === tipo && (
        <div key={d.id || `n${i}`} className="ficha-r">
          <input value={d.direccion} placeholder={ej} aria-label={titulo} onChange={e => setEd({ ...ed, direcciones: ed.direcciones.map((x, j) => (j === i ? { ...x, direccion: e.target.value } : x)) })} />
          <button type="button" className="btn sm ghost danger" aria-label={`Quitar ${d.direccion || 'fila'}`} onClick={() => setEd({ ...ed, direcciones: ed.direcciones.filter((_, j) => j !== i), quitar: quitados(d.id) })}>✕</button>
        </div>))}
      <div><button type="button" className="btn sm" onClick={() => setEd({ ...ed, direcciones: [...ed.direcciones, { id: '', tipo, direccion: '' }] })}>{agregar}</button></div>
    </div>)

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={ed.id ? 'Editar cliente' : 'Nuevo cliente'}><div className="card ancha"><h2>{ed.id ? 'Editar cliente' : 'Nuevo cliente'}</h2>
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
            {dueno && <div className="warnbox">Ese documento ya está registrado como <b>{dueno.razon_social}</b>.{onAbrirOtro && <button type="button" className="btn sm" style={{ marginLeft: 8 }} onClick={() => onAbrirOtro(dueno.id)}>Usar ese cliente</button>}</div>}
            {!ed.id && !ed.ruc && !ed.dni && <div className="sub">Con el RUC o DNI podrás traer todos sus datos al cotizar.</div>}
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
            <div className="toolbar" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn ghost" onClick={onCerrar}>Cancelar</button>{/* "Guardar" va primero: es el que se activa con Enter */}
              <button className={`btn ${conCotizar ? '' : 'pri'}`} type="submit" value="guardar" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
              {conCotizar && <button className="btn pri" type="submit" value="cotizar" disabled={guardando}>Guardar y cotizar</button>}</div>
          </form></div></div>
  )
}
