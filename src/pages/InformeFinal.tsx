import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { usePageHead, useUi } from '../components/Layout'
import { Firma, Membrete, PieDoc } from '../components/Membrete'
import { supabase } from '../lib/supabase'
import { ok, useQuery } from '../lib/useQuery'
import { useAuth } from '../lib/auth'
import { fdate, hoyISO, addDays } from '../lib/format'
import type { Cotizacion, Empresa, Informe, InformeDia, InformeFoto } from '../lib/types'

const BUCKET = 'informes'
const INTRO_DEF = (serv: string) =>
  `Al momento de iniciar con el ${serv}, el personal debe tener pleno conocimiento del procedimiento de trabajo, para que así pueda garantizar su seguridad en el trabajo a realizar.\n\n` +
  'El personal cuenta con los conocimientos técnicos y competencias necesarias para realizar la tarea; todos los trabajadores participan en el llenado de los documentos correspondientes, tales como IPERC, AST, PTS y charla de 5 minutos.'
const puntos = (t: string | null) => (t || '').split('\n').map(x => x.trim().replace(/^([-–•✓✔*➢>]\s*)+/, '')).filter(Boolean)
const dd = (i: number) => String(i + 1).padStart(2, '0')

/** Reduce la foto (máx. 1600 px, JPEG) antes de subirla, para que el informe cargue rápido. */
async function comprimir(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url })
    const k = Math.min(1, 1600 / Math.max(img.width, img.height))
    const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k)
    cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height)
    return await new Promise<Blob>((res, rej) => cv.toBlob(b => (b ? res(b) : rej(new Error('No se pudo leer la foto'))), 'image/jpeg', 0.82))
  } finally { URL.revokeObjectURL(url) }
}

export function InformeFinal() {
  const { id } = useParams()
  const { toast } = useUi()
  const { perfil } = useAuth()
  const puede = !!perfil && ['gerencia', 'administracion', 'operaciones'].includes(perfil.rol)
  const q = useQuery(async () => {
    const [c, inf, dias, fotos, em] = await Promise.all([
      supabase.from('v_cotizaciones').select('*').eq('id', id!).single(),
      supabase.from('informes').select('*').eq('cotizacion_id', id!).maybeSingle(),
      supabase.from('informe_dias').select('*').eq('cotizacion_id', id!).order('orden'),
      supabase.from('informe_fotos').select('*').eq('cotizacion_id', id!).order('orden'),
      supabase.from('empresa').select('*').eq('id', 1).maybeSingle(),
    ])
    const f = ok(fotos) as InformeFoto[]
    const urls: Record<string, string> = {}
    if (f.length) {
      const { data } = await supabase.storage.from(BUCKET).createSignedUrls(f.map(x => x.ruta), 60 * 60 * 6)
      ;(data ?? []).forEach(d => { if (d.path && d.signedUrl) urls[d.path] = d.signedUrl })
    }
    return { cot: ok(c) as Cotizacion, inf: (inf.data as Informe) ?? null, dias: ok(dias) as InformeDia[], fotos: f, urls, empresa: (em.data as Empresa) ?? null }
  }, [id])
  usePageHead(q.data ? `Informe final ${q.data.cot.numero}` : 'Informe final',
    [{ label: 'Comercial y ventas' }, { label: 'Cotizaciones', to: '/cotizaciones' }, ...(q.data ? [{ label: q.data.cot.numero, to: `/cotizaciones/${id}` }] : [])])

  const [edit, setEdit] = useState(false)
  const [inf, setInf] = useState({ titulo: '', introduccion: '', cierre: '' })
  const [dias, setDias] = useState<InformeDia[]>([])
  const [subiendo, setSubiendo] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  useEffect(() => {
    if (!q.data) return
    const { cot: c, inf: i } = q.data
    const serv = c.asunto || c.descripcion || 'servicio'
    setInf({
      titulo: i?.titulo ?? `INFORME N.º ${c.numero} – ${serv}`.toUpperCase(),
      introduccion: i?.introduccion ?? INTRO_DEF(serv.toLowerCase()),
      cierre: i?.cierre ?? 'Trabajo terminado.',
    })
    setDias(q.data.dias.map(d => ({ ...d })))
    if (puede && !i && q.data.dias.length === 0) setEdit(true)
  }, [q.data]) // eslint-disable-line react-hooks/exhaustive-deps

  if (q.loading && !q.data) return <div className="loading">Cargando…</div>
  if (q.error || !q.data) return <div className="err">{q.error || 'No se encontró la cotización.'}</div>
  const { cot: r, fotos, urls, empresa } = q.data

  const guardar = async (silencioso = false) => {
    setGuardando(true)
    const res = await Promise.all([
      supabase.from('informes').upsert({ cotizacion_id: r.id, ...inf, updated_at: new Date().toISOString() }),
      ...dias.map((d, i) => supabase.from('informe_dias').update({ fecha: d.fecha, descripcion: d.descripcion, orden: i }).eq('id', d.id)),
    ])
    setGuardando(false)
    const e = res.find(x => x.error)?.error
    if (e) { toast('No se pudo guardar: ' + e.message); return false }
    if (!silencioso) { toast('Informe guardado'); setEdit(false); q.reload() }
    return true
  }
  const agregarDia = async () => {
    if (!(await guardar(true))) return
    const ult = dias[dias.length - 1]?.fecha
    const { error } = await supabase.from('informe_dias').insert({ cotizacion_id: r.id, fecha: ult ? addDays(ult, 1) : hoyISO(), descripcion: '', orden: dias.length })
    if (error) { toast('No se pudo agregar el día: ' + error.message); return }
    q.reload()
  }
  const quitarDia = async (d: InformeDia) => {
    if (!confirmar(`¿Quitar el día ${fdate(d.fecha)} con sus fotos?`)) return
    const rutas = fotos.filter(f => f.dia_id === d.id).map(f => f.ruta)
    if (rutas.length) await supabase.storage.from(BUCKET).remove(rutas)
    const { error } = await supabase.from('informe_dias').delete().eq('id', d.id)
    if (error) { toast('No se pudo quitar: ' + error.message); return }
    q.reload()
  }
  const subirFotos = async (d: InformeDia, files: File[]) => {
    if (!files.length) return
    if (!(await guardar(true))) return
    setSubiendo(d.id)
    let orden = fotos.filter(f => f.dia_id === d.id).length, fallas = 0
    for (const file of files) {
      try {
        const blob = await comprimir(file)
        const ruta = `${r.id}/${d.id}/${crypto.randomUUID()}.jpg`
        const up = await supabase.storage.from(BUCKET).upload(ruta, blob, { contentType: 'image/jpeg' })
        if (up.error) throw up.error
        const ins = await supabase.from('informe_fotos').insert({ dia_id: d.id, cotizacion_id: r.id, ruta, orden: orden++ })
        if (ins.error) throw ins.error
      } catch { fallas++ }
    }
    setSubiendo(null)
    if (fallas) toast(`${fallas} foto(s) no se pudieron subir.`)
    q.reload()
  }
  const quitarFoto = async (f: InformeFoto) => {
    await supabase.storage.from(BUCKET).remove([f.ruta])
    await supabase.from('informe_fotos').delete().eq('id', f.id)
    q.reload()
  }
  const pieFoto = async (f: InformeFoto, pie: string) => { await supabase.from('informe_fotos').update({ pie: pie || null }).eq('id', f.id) }
  const setDia = (i: number, k: 'fecha' | 'descripcion', v: string) => setDias(ds => ds.map((d, j) => (j === i ? { ...d, [k]: v } : d)))

  return (
    <>
      <div className="toolbar">
        <Link className="btn ghost" to={`/cotizaciones/${r.id}`}>← Cotización {r.numero}</Link>
        <span className="grow" />
        {puede && (edit
          ? <><button className="btn ghost" onClick={() => { setEdit(false); q.reload() }}>Cancelar</button>
              <button className="btn pri" disabled={guardando} onClick={() => guardar()}>{guardando ? 'Guardando…' : 'Guardar'}</button></>
          : <button className="btn" onClick={() => setEdit(true)}>Editar informe</button>)}
        {!edit && <button className="btn sm" onClick={() => window.print()}>Imprimir / PDF</button>}
      </div>

      {edit && <div className="card no-print">
        <h2>Datos del informe</h2>
        <div className="form" style={{ gridTemplateColumns: '1fr' }}>
          <label>Título<input value={inf.titulo} onChange={e => setInf({ ...inf, titulo: e.target.value })} /></label>
          <label>Introducción<textarea rows={5} value={inf.introduccion} onChange={e => setInf({ ...inf, introduccion: e.target.value })} /></label>
        </div>
        <h2 style={{ marginTop: 18 }}>Descripción de los trabajos realizados, día por día</h2>
        <p className="sub" style={{ marginTop: 0 }}>Escribe un punto por línea. Las fotos se reducen automáticamente antes de subirse.</p>
        {dias.map((d, i) => {
          const fs = fotos.filter(f => f.dia_id === d.id)
          return (
            <div key={d.id} className="inf-dia">
              <div className="inf-dia-h">
                <b>Día {dd(i)}</b>
                <input type="date" value={d.fecha ?? ''} onChange={e => setDia(i, 'fecha', e.target.value)} aria-label={`Fecha del día ${i + 1}`} />
                <span className="grow" />
                <button className="btn sm ghost danger" onClick={() => quitarDia(d)}>Quitar día</button>
              </div>
              <textarea rows={3} value={d.descripcion ?? ''} onChange={e => setDia(i, 'descripcion', e.target.value)} aria-label={`Trabajos del día ${i + 1}`}
                placeholder="Ej.: Con el personal calificado se procedió a realizar el traslado de la tubería de HDPE 500 mm al área de trabajo." />
              <div className="inf-fotos-ed">
                {fs.map(f => (
                  <figure key={f.id}>
                    {urls[f.ruta] ? <img src={urls[f.ruta]} alt="" /> : <div className="inf-sin">Foto</div>}
                    <input defaultValue={f.pie ?? ''} placeholder="Pie de foto (opcional)" onBlur={e => pieFoto(f, e.target.value)} aria-label="Pie de foto" />
                    <button className="btn sm ghost danger" onClick={() => quitarFoto(f)} aria-label="Quitar foto">✕</button>
                  </figure>))}
                <label className="inf-add">
                  {subiendo === d.id ? 'Subiendo…' : '+ Agregar fotos'}
                  <input type="file" accept="image/*" multiple hidden disabled={!!subiendo} onChange={e => { const lista = Array.from(e.target.files ?? []); e.target.value = ''; subirFotos(d, lista) }} />
                </label>
              </div>
            </div>)
        })}
        <button className="btn sm" onClick={agregarDia}>+ Agregar día</button>
        <div className="form" style={{ gridTemplateColumns: '1fr', marginTop: 14 }}>
          <label>Cierre<textarea rows={2} value={inf.cierre} onChange={e => setInf({ ...inf, cierre: e.target.value })} /></label>
        </div>
      </div>}

      {!edit && <div className="doc inf-doc">
        <Membrete empresa={empresa} />
        <h1 className="doc-tit">{inf.titulo}</h1>
        {inf.introduccion.split(/\n\s*\n/).filter(p => p.trim()).map((p, i) => <p key={i} className="inf-p">{p.trim()}</p>)}
        <h3 className="inf-h">DESCRIPCIÓN DE LOS TRABAJOS REALIZADOS:</h3>
        {dias.length === 0 && <p className="sub">Aún no se registraron días de trabajo.</p>}
        {dias.map((d, i) => {
          const fs = fotos.filter(f => f.dia_id === d.id)
          return (
            <section key={d.id} className="inf-sec">
              <h4>{i + 1}. DÍA {dd(i)}: {fdate(d.fecha)}</h4>
              {puntos(d.descripcion).length > 0 && <ul className="inf-ul">{puntos(d.descripcion).map((p, j) => <li key={j}>{p}</li>)}</ul>}
              {fs.length > 0 && <div className={`inf-fotos n${Math.min(fs.length, 2)}`}>
                {fs.map(f => <figure key={f.id}>{urls[f.ruta] && <img src={urls[f.ruta]} alt={f.pie ?? ''} />}{f.pie && <figcaption>{f.pie}</figcaption>}</figure>)}
              </div>}
            </section>)
        })}
        {puntos(inf.cierre).length > 0 && <ul className="inf-ul inf-cierre">{puntos(inf.cierre).map((p, j) => <li key={j}>{p}</li>)}</ul>}
        <Firma empresa={empresa} />
        <PieDoc empresa={empresa} />
      </div>}
    </>
  )
}

function confirmar(msg: string) { return window.confirm(msg) }
