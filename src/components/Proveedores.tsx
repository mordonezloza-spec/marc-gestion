import { useEffect, useMemo, useState } from 'react'
import { useUi } from './Layout'
import { Combo } from './Combo'
import { Dialogo } from './Dialogo'
import { supabase } from '../lib/supabase'
import { correoValido, rucValido } from '../lib/format'
import { waDe } from '../lib/seguimiento'
import type { Proveedor } from '../lib/mantenimiento'

/** Alta y edición de un proveedor: RUC, empresa y a quién llamar. */
export function ProveedorForm({ prov, nombre = '', provs, onCerrar, onGuardado }: { prov?: Proveedor; nombre?: string; provs: Proveedor[]; onCerrar: () => void; onGuardado: (id: string) => void }) {
  const { toast } = useUi(), esRuc = /^\d{11}$/.test(nombre.trim())
  const [f, setF] = useState({ razon_social: prov?.razon_social ?? (esRuc ? '' : nombre), ruc: prov?.ruc ?? (esRuc ? nombre.trim() : ''), rubro: prov?.rubro ?? '', contacto: prov?.contacto ?? '', telefono: prov?.telefono ?? '', correo: prov?.correo ?? '', direccion: prov?.direccion ?? '', nota: prov?.nota ?? '', activo: prov?.activo ?? true })
  const [err, setErr] = useState<string | null>(null), [guardando, setGuardando] = useState(false)
  const igual = provs.find(p => p.id !== prov?.id && ((f.ruc.length === 11 && p.ruc === f.ruc) || p.razon_social.toUpperCase() === f.razon_social.trim().toUpperCase()))
  const guardar = async () => {
    if (!f.razon_social.trim()) { setErr('Escribe el nombre de la empresa.'); return }
    if (f.ruc && f.ruc.length !== 11) { setErr('El RUC debe tener 11 dígitos.'); return }
    if (f.correo.trim() && !correoValido(f.correo)) { setErr('Revisa el correo.'); return }
    if (igual) { setErr(`Ya está registrado como ${igual.razon_social}.`); return }
    const v = (s: string) => s.trim() || null
    const fila = { razon_social: f.razon_social.trim().replace(/\s+/g, ' ').toUpperCase(), ruc: v(f.ruc), rubro: v(f.rubro), contacto: v(f.contacto), telefono: v(f.telefono), correo: v(f.correo), direccion: v(f.direccion), nota: v(f.nota), activo: f.activo }
    setGuardando(true); setErr(null)
    const { data, error } = prov ? await supabase.from('proveedores').update(fila).eq('id', prov.id).select('id').single() : await supabase.from('proveedores').insert(fila).select('id').single()
    setGuardando(false)
    if (error) { setErr(/proveedores_(ruc|nombre)_uq/.test(error.message) ? 'Ya existe un proveedor con ese RUC o nombre.' : error.message); return }
    toast(prov ? 'Proveedor actualizado' : 'Proveedor registrado'); onGuardado((data as { id: string }).id)
  }
  const t = (k: 'razon_social' | 'rubro' | 'contacto' | 'telefono' | 'correo' | 'direccion' | 'nota', l: string, ph = '') => <label>{l}<input value={f[k]} placeholder={ph} onChange={e => setF({ ...f, [k]: e.target.value })} /></label>
  return (
    <Dialogo titulo={prov ? 'Editar proveedor' : 'Nuevo proveedor'} onCerrar={onCerrar} onGuardar={guardar} guardando={guardando} err={err}>
      <div className="mt-g2"><label>RUC<input value={f.ruc} maxLength={11} inputMode="numeric" onChange={e => setF({ ...f, ruc: e.target.value.replace(/\D/g, '') })} /></label>{t('rubro', 'Qué vende o repara', 'Ej.: repuestos de grúa')}</div>
      {t('razon_social', 'Empresa')}
      {f.ruc.length === 11 && !rucValido(f.ruc) && <div className="warnbox">Revisa el RUC: el último dígito no corresponde.</div>}
      {igual && <div className="warnbox">Ya está registrado como <b>{igual.razon_social}</b>.</div>}
      <div className="mt-g2">{t('contacto', 'Persona de contacto')}{t('telefono', 'Teléfono', 'Ej.: 987 654 321')}{t('correo', 'Correo')}{t('direccion', 'Dirección')}</div>
      {t('nota', 'Nota', 'Ej.: entrega en 3 días, da crédito')}
      {!f.contacto && !f.telefono && <span className="sub">Con un contacto y teléfono podrás ubicarlo cuando falte un repuesto.</span>}
      {prov && <label className="chk"><input type="checkbox" checked={f.activo} onChange={e => setF({ ...f, activo: e.target.checked })} />Se le sigue comprando</label>}
    </Dialogo>
  )
}

export interface ValorProv { id: string; texto: string }
export const provDe = (provs: Proveedor[], id?: string | null, texto = ''): ValorProv => ({ id: id ?? '', texto: provs.find(p => p.id === id)?.razon_social ?? texto })
/** Texto escrito que no corresponde a un proveedor registrado */
export const provPendiente = (v: ValorProv) => !!v.texto.trim() && !v.id
/** Busca por empresa o RUC y permite registrar uno nuevo sin cerrar el formulario. */
export function CampoProveedor({ label = 'Proveedor', valor, provs, onCambio, recargar, className, verContacto }: { label?: string; valor: ValorProv; provs: Proveedor[]; onCambio: (v: ValorProv) => void; recargar: () => Promise<void>; className?: string; verContacto?: boolean }) {
  const [nuevo, setNuevo] = useState(false), [creado, setCreado] = useState('')
  const ops = useMemo(() => provs.filter(p => p.activo || p.id === valor.id).map(p => ({ id: p.id, texto: p.razon_social, sub: [p.ruc && `RUC ${p.ruc}`, p.contacto].filter(Boolean).join(' · ') || 'Sin RUC' })), [provs, valor.id])
  const p = provs.find(x => x.id === valor.id)
  useEffect(() => { const x = creado && provs.find(y => y.id === creado); if (x) { setCreado(''); onCambio({ id: x.id, texto: x.razon_social }) } }, [creado, provs]) // eslint-disable-line react-hooks/exhaustive-deps
  const escribir = (t: string) => { const q = t.trim().toUpperCase(), x = provs.find(y => y.razon_social.toUpperCase() === q || y.ruc === q); onCambio(x ? { id: x.id, texto: x.razon_social } : { id: '', texto: t }) }
  return (
    <div className={`pv-campo ${className ?? ''}`}>
      <Combo label={label} value={valor.texto} opciones={ops} placeholder="Empresa o RUC" onChange={escribir} onElegir={id => onCambio(provDe(provs, id))} nuevo="No está registrado" max={200} />
      {provPendiente(valor) ? <button type="button" className="btn sm" onClick={() => setNuevo(true)}>+ Registrar proveedor</button> : verContacto && p && <span className="sub"><DatosContacto p={p} /></span>}
      {nuevo && <ProveedorForm nombre={valor.texto} provs={provs} onCerrar={() => setNuevo(false)} onGuardado={async id => { setNuevo(false); setCreado(id); await recargar() }} />}
    </div>
  )
}

export function DatosContacto({ p }: { p: Proveedor }) {
  const wa = waDe(p.telefono)
  if (!p.contacto && !p.telefono && !p.correo) return <span>Falta el contacto</span>
  return <>{p.contacto}{p.contacto && p.telefono ? ' · ' : ''}{p.telefono && (wa ? <a href={wa} target="_blank" rel="noreferrer" title="Abrir WhatsApp">{p.telefono}</a> : <a href={`tel:${p.telefono.replace(/[^\d+]/g, '')}`}>{p.telefono}</a>)}{p.correo && <>{(p.contacto || p.telefono) && ' · '}<a href={`mailto:${p.correo}`}>{p.correo}</a></>}</>
}
