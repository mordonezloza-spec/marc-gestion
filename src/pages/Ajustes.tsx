import { useEffect, useState, type FormEvent } from 'react'
import { usePageHead, useUi } from '../components/Layout'
import { supabase } from '../lib/supabase'
import { ok, useQuery } from '../lib/useQuery'
import { useAuth } from '../lib/auth'
import { useTema } from '../lib/theme'
import type { Empresa, Perfil } from '../lib/types'

const ROL: Record<string, [string, string]> = {
  gerencia: ['Gerencia general', 'Todo, incluidos indicadores, finanzas y usuarios'],
  administracion: ['Administración y RR. HH.', 'Comercial, RR. HH., finanzas y costos'],
  comercial: ['Comercial y ventas', 'Clientes, cotizaciones y tarifario'],
  operaciones: ['Operaciones', 'Lectura comercial; partes diarios y equipos (siguiente fase)'],
}

export function Ajustes() {
  usePageHead('Ajustes del sistema', [{ label: 'Ajustes' }])
  const { perfil } = useAuth()
  const { toast } = useUi()
  const { tema, setTema } = useTema()
  const puedeEmpresa = perfil?.rol === 'gerencia' || perfil?.rol === 'administracion'
  const emp = useQuery(async () => ok(await supabase.from('empresa').select('*').eq('id', 1).single()) as Empresa, [])
  const usuarios = useQuery(async () => (perfil?.rol === 'gerencia' ? (ok(await supabase.from('perfiles').select('*').order('nombre')) as Perfil[]) : []), [perfil?.rol])
  const [e, setE] = useState<Empresa | null>(null)
  useEffect(() => { if (emp.data) setE(emp.data) }, [emp.data])

  const guardar = async (ev: FormEvent) => {
    ev.preventDefault(); if (!e) return
    const { error } = await supabase.from('empresa').update({ razon_social: e.razon_social, ruc: e.ruc, direccion: e.direccion, telefono: e.telefono, correo: e.correo,
      cuenta_soles: e.cuenta_soles, cuenta_detraccion: e.cuenta_detraccion,
      firma_img: e.firma_img, firma_nombre: e.firma_nombre, firma_cargo: e.firma_cargo, certificacion_img: e.certificacion_img }).eq('id', 1)
    toast(error ? 'No se pudo guardar: ' + error.message : 'Datos de la empresa guardados')
  }
  const campo = (k: keyof Empresa, label: string, ph = '') => (
    <label>{label}<input value={(e?.[k] as string) ?? ''} placeholder={ph} readOnly={!puedeEmpresa} onChange={x => setE({ ...e!, [k]: x.target.value })} /></label>)

  return (
    <>
      <div className="spec">
        <div className="card"><h2>Datos de la empresa</h2>
          {e && <form className="form" style={{ gridTemplateColumns: '1fr' }} onSubmit={guardar}>
            {campo('razon_social', 'Razón social')}{campo('ruc', 'RUC')}{campo('direccion', 'Dirección')}
            {campo('telefono', 'Teléfono')}{campo('correo', 'Correo')}
            {campo('cuenta_soles', 'Cuenta corriente en soles', 'Ej.: Cuenta corriente BCP soles N° …')}
            {campo('cuenta_detraccion', 'Cuenta de detracciones', 'Ej.: Banco de la Nación N° …')}
            <h3 style={{ margin: '10px 0 0' }}>Firma y certificación en las cotizaciones</h3>
            <Imagen label="Firma de gerencia (imagen PNG o JPG, de preferencia con fondo blanco o transparente)" valor={e.firma_img} editable={puedeEmpresa}
              onChange={v => setE({ ...e, firma_img: v })} alto={90} />
            {campo('firma_nombre', 'Nombre bajo la firma', 'Ej.: MARÍA DEL CARMEN ORDOÑEZ LOZA')}
            {campo('firma_cargo', 'Cargo', 'Ej.: GERENTE GENERAL')}
            <Imagen label="Logo de certificación (opcional, ej. SGS). Sale arriba a la derecha de los documentos: no cargues aquí la firma" valor={e.certificacion_img} editable={puedeEmpresa}
              onChange={v => setE({ ...e, certificacion_img: v })} alto={60} />
            {puedeEmpresa && <div className="toolbar" style={{ justifyContent: 'flex-end' }}><button className="btn pri" type="submit">Guardar</button></div>}
          </form>}
          <p className="sub">Se usan en las cotizaciones e informes. Las cuentas bancarias aparecen al pie de cada cotización.</p>
        </div>
        <div className="card"><h2>Apariencia</h2>
          <p className="sub" style={{ marginTop: 0 }}>Tema de la pantalla en este navegador.</p>
          <div className="toolbar">{(['system', 'light', 'dark'] as const).map(t =>
            <button key={t} className={`btn sm ${tema === t ? 'pri' : ''}`} onClick={() => setTema(t)}>{t === 'system' ? 'Sistema' : t === 'light' ? 'Claro' : 'Oscuro'}</button>)}</div>
          <p className="sub">El menú lateral se pliega a íconos con el botón redondo de su borde. Ctrl K abre el buscador del menú.</p>
        </div>
      </div>
      <div className="card"><h2>Usuarios y permisos</h2>
        <p className="sub" style={{ marginTop: 0 }}>Los permisos se aplican en la base de datos (RLS) según el rol de cada usuario.</p>
        <div className="tw"><table><thead><tr><th>Rol</th><th>Puede</th></tr></thead><tbody>
          {Object.entries(ROL).map(([k, [n, d]]) => <tr key={k}><td><b>{n}</b>{perfil?.rol === k && <> <span className="pill p-info">Tu rol</span></>}</td><td className="sub">{d}</td></tr>)}
        </tbody></table></div>
        {perfil?.rol === 'gerencia' && <>
          <h3 style={{ marginTop: 16 }}>Usuarios registrados</h3>
          <div className="tw"><table><thead><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Estado</th></tr></thead><tbody>
            {(usuarios.data ?? []).map(u => <tr key={u.id}><td><b>{u.usuario}</b></td><td>{u.nombre}</td><td>{ROL[u.rol]?.[0]}</td><td>{u.activo ? <span className="pill p-ok">Activo</span> : <span className="pill p-mute">Inactivo</span>}</td></tr>)}
          </tbody></table></div>
          <p className="sub">Para crear un usuario: Supabase → Authentication → Add user (correo usuario@dominio) y luego insertar su fila en la tabla perfiles (ver README).</p>
        </>}
      </div>
    </>
  )
}

/** Carga una imagen, la reduce (máx. 700 px) y la guarda como texto en la base de datos. */
function Imagen({ label, valor, editable, onChange, alto }: { label: string; valor: string | null; editable: boolean; onChange: (v: string | null) => void; alto: number }) {
  const cargar = (file?: File) => {
    if (!file) return
    const img = new Image()
    img.onload = () => {
      const k = Math.min(1, 700 / Math.max(img.width, img.height))
      const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k)
      cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height)
      onChange(cv.toDataURL('image/png')); URL.revokeObjectURL(img.src)
    }
    img.src = URL.createObjectURL(file)
  }
  return (
    <div>
      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{label}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        {valor ? <img src={valor} alt="" style={{ height: alto, maxWidth: 260, objectFit: 'contain', background: '#fff', border: '1px solid var(--line)', borderRadius: 8, padding: 4 }} />
          : <span className="sub">Sin imagen</span>}
        {editable && <>
          <label className="btn sm" style={{ cursor: 'pointer' }}>Elegir imagen<input type="file" accept="image/png,image/jpeg" hidden onChange={ev => cargar(ev.target.files?.[0])} /></label>
          {valor && <button type="button" className="btn sm ghost danger" onClick={() => onChange(null)}>Quitar</button>}
        </>}
      </div>
    </div>
  )
}
