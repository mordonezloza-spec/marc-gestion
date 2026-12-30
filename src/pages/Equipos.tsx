import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePageHead, useUi } from '../components/Layout'
import { Dialogo } from '../components/Dialogo'
import { MantenimientoForm } from '../components/MantenimientoForm'
import { useAuth } from '../lib/auth'
import { fdate, hoyISO, money, n } from '../lib/format'
import { cant, estadoDoc, migracionFaltante, PILL, puedeMant, tareasDe, TIPOS_DOC, TIPOS_EQUIPO, traerMant, uni, type DocEquipo, type Equipo } from '../lib/mantenimiento'
import { supabase } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import '../mantenimiento.css'

type Abierto = { k: 'ficha' | 'lectura' | 'docs' | 'mant'; e?: Equipo } | null
const EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
export function Equipos() {
  usePageHead('Equipos y documentos', [{ label: 'Mantenimiento y activos' }])
  const nav = useNavigate(), { perfil } = useAuth(), puede = puedeMant(perfil?.rol)
  const { data, loading, error, reload } = useQuery(traerMant, []), [ab, setAb] = useState<Abierto>(null), [baja, setBaja] = useState(false)
  const tareas = useMemo(() => (data ? tareasDe(data) : []), [data])
  if (loading && !data) return <div className="loading">Cargando equipos…</div>
  if (error && !data) return <div className="err">{error}{migracionFaltante(error) && <> Falta ejecutar <b>supabase/migrations/{migracionFaltante(error)}</b> en Supabase.</>}</div>
  const d = data!, vis = d.equipos.filter(e => e.activo !== baja), act = new Set(d.equipos.filter(e => e.activo).map(e => e.id))
  const porVencer = d.docs.filter(x => act.has(x.equipo_id)).map(x => ({ x, s: estadoDoc(x) })).filter(a => a.s.nivel === 'VENCIDO' || a.s.nivel === 'PRONTO'), anio = hoyISO().slice(0, 4)
  const nombre = (id: string) => d.equipos.find(e => e.id === id)?.nombre, hecho = () => { setAb(null); reload() }
  return (
    <>
      <div className="toolbar"><select style={{ width: 'auto' }} value={baja ? 'b' : 'a'} onChange={e => setBaja(e.target.value === 'b')} aria-label="Mostrar"><option value="a">Equipos activos</option><option value="b">Dados de baja</option></select><span className="grow" />{puede && <button className="btn pri" onClick={() => setAb({ k: 'ficha' })}>+ Equipo</button>}</div>
      {porVencer.length > 0 && <div className="warnbox"><b>Documentos por renovar</b><ul className="mt-ul">{porVencer.map(({ x, s }) => <li key={x.id}>{x.tipo} de {nombre(x.equipo_id)}: {s.txt.toLowerCase()} ({fdate(x.vence)})</li>)}</ul></div>}
      <div className="mt-eqs">{vis.map(e => {
        const docs = d.docs.filter(x => x.equipo_id === e.id), prox = tareas.filter(t => t.e.id === e.id), costo = d.mants.filter(m => m.equipo_id === e.id && m.estado !== 'ANULADO' && m.fecha.startsWith(anio)).reduce((s, m) => s + n(m.costo_total), 0)
        return <div key={e.id} className="card mt-eq">
          <div className="mt-eq-h"><div><b>{e.nombre}</b><div className="sub">{[e.placa, e.marca, e.modelo, e.anio, e.operador].filter(Boolean).join(' · ') || e.codigo}</div></div>{puede && <button className="btn sm" onClick={() => setAb({ k: 'ficha', e })}>Editar</button>}</div>
          <div className="mt-lec"><div><span className="sub">{e.control === 'KM' ? 'Kilometraje' : 'Horómetro'}</span><b>{e.horometro == null ? 'Sin lectura' : `${cant(e.horometro)} ${uni(e.control)}`}</b>{e.lectura_fecha && <span className="sub">al {fdate(e.lectura_fecha)}</span>}</div>{puede && e.activo && <button className="btn sm" onClick={() => setAb({ k: 'lectura', e })}>Actualizar</button>}</div>
          {puede && <div className="mt-sec"><div className="mt-sec-h"><h3>Próximo preventivo</h3><button type="button" className="mt-lk" onClick={() => nav(`/mantenimientos?vista=plan&equipo=${e.id}`)}>Ver plan</button></div>
            {prox.slice(0, 2).map(t => <div key={t.p.id} className="mt-fila"><span>{t.p.tarea}</span><span className={`pill ${PILL[t.nivel]}`}>{t.txt}</span></div>)}{!prox.length && <span className="sub">Sin tareas en el plan.</span>}</div>}
          <div className="mt-sec"><div className="mt-sec-h"><h3>Documentos</h3><button type="button" className="mt-lk" onClick={() => setAb({ k: 'docs', e })}>{puede ? 'Administrar' : 'Ver'}</button></div>
            {docs.map(x => { const s = estadoDoc(x); return <div key={x.id} className="mt-fila"><span>{x.tipo}</span><span className={`pill ${PILL[s.nivel]}`}>{s.txt}</span></div> })}{!docs.length && <span className="sub">Ninguno registrado.</span>}</div>
          {puede && <div className="mt-pie"><button type="button" className="mt-lk" onClick={() => nav(`/mantenimientos?equipo=${e.id}`)}>Mantenimiento {anio}: {money(costo)}</button>{e.activo && <button className="btn sm" onClick={() => setAb({ k: 'mant', e })}>+ Mantenimiento</button>}</div>}
        </div> })}{!vis.length && <p className="empty">No hay equipos en esta lista.</p>}</div>
      {ab?.k === 'ficha' && <FichaEquipo e={ab.e} onCerrar={() => setAb(null)} onGuardado={hecho} />}
      {ab?.k === 'lectura' && <LecturaForm e={ab.e!} onCerrar={() => setAb(null)} onGuardado={hecho} />}
      {ab?.k === 'docs' && <Documentos e={ab.e!} docs={d.docs.filter(x => x.equipo_id === ab.e!.id)} puede={puede} onCerrar={() => setAb(null)} onCambio={reload} />}
      {ab?.k === 'mant' && <MantenimientoForm d={d} equipoId={ab.e!.id} onCerrar={() => setAb(null)} onGuardado={hecho} recargar={reload} />}
    </>
  )
}

function FichaEquipo({ e, onCerrar, onGuardado }: { e?: Equipo; onCerrar: () => void; onGuardado: () => void }) {
  const { toast } = useUi()
  const [f, setF] = useState({ codigo: e?.codigo ?? '', nombre: e?.nombre ?? '', tipo: e?.tipo ?? 'RETROEXCAVADORA', placa: e?.placa ?? '', operador: e?.operador ?? '', control: e?.control ?? 'HORAS', marca: e?.marca ?? '', modelo: e?.modelo ?? '', serie: e?.serie ?? '', anio: e?.anio ? String(e.anio) : '', activo: e?.activo ?? true })
  const [err, setErr] = useState<string | null>(null), [guardando, setGuardando] = useState(false)
  const guardar = async () => {
    if (!f.codigo.trim() || !f.nombre.trim()) { setErr('Completa el código y el nombre.'); return }
    const v = (s: string) => s.trim() || null, fila = { ...f, codigo: f.codigo.trim().toUpperCase(), nombre: f.nombre.trim(), placa: v(f.placa.toUpperCase()), operador: v(f.operador), marca: v(f.marca), modelo: v(f.modelo), serie: v(f.serie), anio: Number(f.anio) || null }
    setGuardando(true); setErr(null)
    const { error } = e ? await supabase.from('equipos').update(fila).eq('id', e.id) : await supabase.from('equipos').insert([fila]); setGuardando(false)
    if (error) { setErr(error.message.includes('equipos_codigo_key') ? 'Ya existe un equipo con ese código.' : error.message); return }
    toast(e ? 'Equipo actualizado' : 'Equipo registrado'); onGuardado()
  }
  const t = (k: 'codigo' | 'nombre' | 'placa' | 'operador' | 'marca' | 'modelo' | 'serie', l: string, ph = '') => <label>{l}<input value={f[k]} placeholder={ph} onChange={x => setF({ ...f, [k]: x.target.value })} /></label>
  return <Dialogo titulo={e ? 'Editar equipo' : 'Nuevo equipo'} onCerrar={onCerrar} onGuardar={guardar} guardando={guardando} err={err}>
    {t('nombre', 'Nombre')}
    <div className="mt-g2">{t('codigo', 'Código', 'Ej.: RETRO-04')}<label>Tipo<select value={f.tipo} onChange={x => setF({ ...f, tipo: x.target.value })}>{TIPOS_EQUIPO.map(o => <option key={o}>{o}</option>)}</select></label>{t('placa', 'Placa')}<label>Se controla por<select value={f.control} onChange={x => setF({ ...f, control: x.target.value as 'HORAS' | 'KM' })}><option value="HORAS">Horas (horómetro)</option><option value="KM">Kilómetros</option></select></label>
      {t('marca', 'Marca')}{t('modelo', 'Modelo')}{t('serie', 'N° de serie')}<label>Año<input inputMode="numeric" maxLength={4} value={f.anio} onChange={x => setF({ ...f, anio: x.target.value.replace(/\D/g, '') })} /></label>{t('operador', 'Operador habitual')}</div>
    {e && e.control !== f.control && e.horometro != null && <div className="warnbox">Este equipo ya tiene lecturas en {e.control === 'KM' ? 'kilómetros' : 'horas'}. Si cambias la unidad, revisa también su plan preventivo.</div>}
    {e && <label className="chk"><input type="checkbox" checked={f.activo} onChange={x => setF({ ...f, activo: x.target.checked })} />Equipo activo</label>}
  </Dialogo>
}

function LecturaForm({ e, onCerrar, onGuardado }: { e: Equipo; onCerrar: () => void; onGuardado: () => void }) {
  const { toast } = useUi(), [lec, setLec] = useState(''), [fecha, setFecha] = useState(hoyISO()), [reinicio, setReinicio] = useState(false), [err, setErr] = useState<string | null>(null), [guardando, setGuardando] = useState(false)
  const salto = lec && e.horometro != null ? Number(lec) - n(e.horometro) : 0, raro = salto > (e.control === 'KM' ? 5000 : 500)
  const guardar = async () => {
    if (!lec) { setErr('Escribe la lectura.'); return }
    setGuardando(true); setErr(null)
    const { error } = await supabase.rpc('registrar_lectura', { p: { equipo_id: e.id, fecha, lectura: lec, reinicio } }); setGuardando(false)
    if (error) { setErr(error.message); return }
    toast('Lectura actualizada'); onGuardado()
  }
  return <Dialogo titulo={`Lectura · ${e.nombre}`} onCerrar={onCerrar} onGuardar={guardar} guardando={guardando} err={err}>
    <div className="mt-g2"><label>{e.control === 'KM' ? 'Kilometraje' : 'Horómetro'}<input autoFocus inputMode="decimal" value={lec} placeholder={e.horometro != null ? `Última: ${cant(e.horometro)}` : ''} onChange={x => /^\d*\.?\d*$/.test(x.target.value) && setLec(x.target.value)} /></label><label>Fecha<input type="date" max={hoyISO()} value={fecha} onChange={x => setFecha(x.target.value)} /></label></div>
    {raro && <div className="warnbox">Son {cant(salto)} {uni(e.control)} más que la última lectura. Confirma que el número esté bien.</div>}
    <label className="chk"><input type="checkbox" checked={reinicio} onChange={x => setReinicio(x.target.checked)} />Se cambió el {e.control === 'KM' ? 'tablero' : 'horómetro'} y empezó de nuevo</label>
    {reinicio && <div className="sub">Después actualiza la "Última vez" de cada tarea en el plan preventivo.</div>}
  </Dialogo>
}

function Documentos({ e, docs, puede, onCerrar, onCambio }: { e: Equipo; docs: DocEquipo[]; puede: boolean; onCerrar: () => void; onCambio: () => void }) {
  const { toast } = useUi(), vacio = { id: '', tipo: 'SOAT', numero: '', vence: '' }
  const [f, setF] = useState(vacio), [archivo, setArchivo] = useState<File | null>(null), [err, setErr] = useState<string | null>(null), [ocupado, setOcupado] = useState(false), [quitar, setQuitar] = useState(''), [vez, setVez] = useState(0)
  const limpiar = () => { setF(vacio); setArchivo(null); setVez(v => v + 1); setErr(null) }
  const guardar = async () => {
    if (archivo && !EXT[archivo.type]) { setErr('El archivo debe ser PDF, JPG o PNG.'); return }
    if (archivo && archivo.size > 10485760) { setErr('El archivo supera los 10 MB.'); return }
    setOcupado(true); setErr(null)
    const previo = docs.find(x => x.id === f.id)?.archivo ?? null; let ruta = previo
    if (archivo) {
      ruta = `${e.id}/${crypto.randomUUID()}.${EXT[archivo.type]}`
      const { error } = await supabase.storage.from('equipos').upload(ruta, archivo, { contentType: archivo.type })
      if (error) { setOcupado(false); setErr('No se pudo subir el archivo: ' + error.message); return }
    }
    const fila = { equipo_id: e.id, tipo: f.tipo, numero: f.numero.trim() || null, vence: f.vence || null, archivo: ruta }
    const { error } = f.id ? await supabase.from('equipo_documentos').update(fila).eq('id', f.id) : await supabase.from('equipo_documentos').insert([fila])
    if (error) { if (archivo && ruta) await supabase.storage.from('equipos').remove([ruta]); setOcupado(false); setErr(error.message); return }
    if (archivo && previo) await supabase.storage.from('equipos').remove([previo])
    setOcupado(false); toast('Documento guardado'); limpiar(); onCambio()
  }
  const borrar = async (x: DocEquipo) => {
    if (quitar !== x.id) { setQuitar(x.id); return }
    setOcupado(true); const { error } = await supabase.from('equipo_documentos').delete().eq('id', x.id)
    if (!error && x.archivo) await supabase.storage.from('equipos').remove([x.archivo])
    setOcupado(false); setQuitar(''); if (error) { setErr(error.message); return } toast('Documento quitado'); if (f.id === x.id) limpiar(); onCambio()
  }
  const abrir = async (x: DocEquipo) => {
    const w = window.open('', '_blank') // se abre antes de esperar, para que el navegador no la bloquee
    const { data, error } = await supabase.storage.from('equipos').createSignedUrl(x.archivo!, 600)
    if (error || !data) { w?.close(); setErr('No se pudo abrir el archivo.'); return } if (w) w.location.href = data.signedUrl; else window.location.href = data.signedUrl
  }
  return <Dialogo ancho sigue titulo={`Documentos · ${e.nombre}`} onCerrar={onCerrar} onGuardar={puede ? guardar : undefined} guardando={ocupado} err={err} texto={f.id ? 'Guardar cambios' : 'Agregar documento'} extra={f.id ? <button type="button" className="btn ghost" onClick={limpiar}>Agregar otro</button> : undefined}>
    <div className="tw"><table className="mt-t"><thead><tr><th>Documento</th><th>N°</th><th>Vence</th><th>Archivo</th>{puede && <th />}</tr></thead><tbody>{docs.map(x => { const s = estadoDoc(x); return <tr key={x.id}><td className="cli">{x.tipo}</td><td>{x.numero || '—'}</td><td>{x.vence ? fdate(x.vence) : '—'} <span className={`pill ${PILL[s.nivel]}`}>{s.txt}</span></td><td>{x.archivo ? <button type="button" className="mt-lk" onClick={() => abrir(x)}>Abrir</button> : <span className="sub">Sin archivo</span>}</td>
      {puede && <td style={{ whiteSpace: 'nowrap' }}><button type="button" className="btn sm" onClick={() => { setF({ id: x.id, tipo: x.tipo, numero: x.numero ?? '', vence: x.vence ?? '' }); setArchivo(null); setVez(v => v + 1) }}>Renovar</button> <button type="button" className="btn sm ghost danger" disabled={ocupado} onClick={() => borrar(x)}>{quitar === x.id ? 'Confirmar' : 'Quitar'}</button></td>}</tr> })}{!docs.length && <tr><td colSpan={5} className="empty">Ninguno registrado.</td></tr>}</tbody></table></div>
    {puede && <div className="mt-g4"><label>Documento<select value={f.tipo} onChange={x => setF({ ...f, tipo: x.target.value })}>{[...new Set([...TIPOS_DOC, f.tipo])].map(o => <option key={o}>{o}</option>)}</select></label><label>N°<input value={f.numero} onChange={x => setF({ ...f, numero: x.target.value })} /></label><label>Vence<input type="date" value={f.vence} onChange={x => setF({ ...f, vence: x.target.value })} /></label>
      <label>Archivo (PDF o foto)<input key={vez} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={x => setArchivo(x.target.files?.[0] ?? null)} /></label></div>}
  </Dialogo>
}
