import { useState } from 'react'
import { useUi } from './Layout'
import { Dialogo } from './Dialogo'
import { pideProveedor } from './GastosMant'
import { supabase } from '../lib/supabase'
import { fdate, money, n } from '../lib/format'
import { agrupar, leerMantenimiento, type FilaMant } from '../lib/excelMant'
import type { DatosMant } from '../lib/mantenimiento'

interface Grupo { archivo: string; equipo: string; filas: FilaMant[]; descripcion: string; incluir: boolean; repetido: boolean; hecho?: boolean; error?: string }
const lim = (s: string) => s.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
/** Trae los gastos de mantenimiento de los Excel mensuales por equipo. */
export function ImportarMant({ d, onCerrar, onGuardado }: { d: DatosMant; onCerrar: () => void; onGuardado: () => Promise<void> }) {
  const { toast } = useUi(), [g, setG] = useState<Grupo[]>([]), [err, setErr] = useState<string | null>(null), [ocupado, setOcupado] = useState(false)
  const equipoDe = (t: string) => { const x = lim(t), num = /0?(\d)\s*$/.exec(x.trim())?.[1]; const c = d.equipos.filter(e => e.activo && (/GRUA/.test(x) ? e.tipo === 'CAMION GRUA' : /RETRO/.test(x) ? e.tipo === 'RETROEXCAVADORA' && (!num || e.codigo.endsWith(num)) : /CAMIONETA/.test(x) ? e.tipo === 'CAMIONETA' : /MOTO/.test(x) && e.tipo === 'MOTO')); return c.length === 1 ? c[0].id : '' }
  // Ya cargado: mismo equipo, misma fecha, misma descripción y mismo monto
  const yaEsta = (eq: string, f: FilaMant) => d.compras.some(c => { const m = d.mants.find(x => x.id === c.mantenimiento_id); return m && m.estado !== 'ANULADO' && m.equipo_id === eq && (c.fecha ?? m.fecha) === f.fecha && c.descripcion === f.descripcion.toUpperCase() && Math.abs(n(c.cantidad) * n(c.costo_unitario) - f.total) < 0.02 })
  const leer = async (fs: FileList | null) => {
    const nuevos: Grupo[] = [], mal: string[] = []
    for (const a of Array.from(fs ?? [])) {
      try {
        const h = leerMantenimiento(new Uint8Array(await a.arrayBuffer())), eq = equipoDe(h.titulo) || equipoDe(a.name.replace(/\.xlsx$/i, ''))
        if (!h.filas.length) mal.push(`${a.name}: no tiene gastos de mantenimiento.`)
        if (h.omitidas) mal.push(`${a.name}: ${h.omitidas} filas sin fecha, descripción o precio no se leyeron.`)
        agrupar(h.filas).forEach(filas => {
          const p = filas.filter(f => pideProveedor(f.clase)), rep = filas.some(f => yaEsta(eq, f))
          nuevos.push({ archivo: a.name, equipo: eq, filas, repetido: rep, incluir: !rep, descripcion: [...new Set((p.length ? p : filas).map(f => f.descripcion))].join('; ').slice(0, 300) })
        })
      } catch (e) { mal.push(`${a.name}: ${e instanceof Error ? e.message : 'no se pudo leer'}`) }
    }
    setG(x => [...x, ...nuevos]); setErr(mal.length ? mal.join(' ') : null)
  }
  const set = (i: number, x: Partial<Grupo>) => setG(l => l.map((y, j) => (j === i ? { ...y, ...x } : y)))
  const listos = g.filter(x => x.incluir && !x.hecho && x.equipo && x.descripcion.trim())
  const guardar = async () => {
    if (!listos.length) { setErr(g.length ? 'Marca al menos un trabajo y elige su equipo.' : 'Elige un archivo.'); return }
    setOcupado(true); setErr(null)
    // Repuestos y talleres quedan en el maestro de proveedores; peajes y comidas solo con su nombre
    const ids = new Map(d.provs.map(p => [p.razon_social.toUpperCase(), p.id])), faltan = [...new Set(listos.flatMap(x => x.filas.filter(f => pideProveedor(f.clase) && f.proveedor && f.tipo_doc !== 'LIBRE').map(f => f.proveedor)))].filter(x => !ids.has(x))
    if (faltan.length) {
      const { data, error } = await supabase.from('proveedores').insert(faltan.map(razon_social => ({ razon_social }))).select('id,razon_social')
      if (error) { setOcupado(false); setErr(error.message); return }
      ;(data as { id: string; razon_social: string }[]).forEach(p => ids.set(p.razon_social, p.id))
    }
    let ok = 0
    for (const x of listos) {
      const i = g.indexOf(x), t = x.filas.find(f => f.clase === 'SERVICIO DE TALLER' && ids.get(f.proveedor)), fechas = x.filas.map(f => f.fecha).sort()
      const { error } = await supabase.rpc('guardar_mantenimiento', { p: { id: null, equipo_id: x.equipo, tipo: x.filas[0].correctivo ? 'CORRECTIVO' : 'PREVENTIVO', estado: 'TERMINADO', fecha: fechas[0], fecha_fin: fechas[fechas.length - 1], lugar: t ? 'TALLER' : 'INTERNO', taller_id: t ? ids.get(t.proveedor) : null, descripcion: x.descripcion, costo_mano_obra: 0, costo_taller: 0, planes: [], repuestos: [],
        compras: x.filas.map(f => ({ clase: f.clase, descripcion: f.descripcion, fecha: f.fecha, proveedor_id: pideProveedor(f.clase) ? ids.get(f.proveedor) ?? null : null, proveedor: f.proveedor, tipo_doc: f.tipo_doc, comprobante: '', moneda: f.moneda, cantidad: f.cantidad, precio: f.precio, tipo_cambio: f.tc || null })) } })
      if (!error) ok++
      set(i, error ? { error: error.message } : { hecho: true, error: undefined })
    }
    await onGuardado(); setOcupado(false); if (ok) toast(ok === 1 ? '1 mantenimiento importado' : `${ok} mantenimientos importados`)
  }
  return (
    <Dialogo ancho sigue titulo="Importar gastos de mantenimiento" onCerrar={onCerrar} onGuardar={guardar} guardando={ocupado} err={err} texto={`Guardar ${listos.length === 1 ? '1 trabajo' : `${listos.length} trabajos`}`}>
      <p className="sub mt-nota">Usa el Excel <b>ANÁLISIS DE UTILIDAD</b> de cada equipo. Las filas del mismo tipo con fechas seguidas se juntan en un solo trabajo.</p>
      <input type="file" accept=".xlsx" multiple aria-label="Archivos de Excel" onChange={e => { leer(e.target.files); e.target.value = '' }} />
      {g.map((x, i) => <div key={i} className="gm-l">
        <div className="gm-h">{x.hecho ? <span className="pill p-ok">Guardado</span> : <label className="chk"><input type="checkbox" checked={x.incluir} onChange={e => set(i, { incluir: e.target.checked })} />Importar</label>}<span className={`pill ${x.filas[0].correctivo ? 'p-warn' : 'p-info'}`}>{x.filas[0].correctivo ? 'Correctivo' : 'Preventivo'}</span><span className="grow" /><b>{money(x.filas.reduce((s, f) => s + f.total, 0))}</b></div>
        <div className="sub">{x.archivo}</div>
        {x.repetido && !x.hecho && <div className="warnbox">Parece que estos gastos ya están registrados. Revísalo antes de marcarlo.</div>}
        <div className="mt-g4"><label>Equipo<select value={x.equipo} disabled={x.hecho} onChange={e => set(i, { equipo: e.target.value, repetido: x.filas.some(f => yaEsta(e.target.value, f)) })}><option value="">Elige…</option>{d.equipos.filter(e => e.activo).map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></label>
          <label className="gm-3">Trabajo<input value={x.descripcion} disabled={x.hecho} onChange={e => set(i, { descripcion: e.target.value })} /></label></div>
        <div className="tw"><table className="mt-t"><thead><tr><th>Fecha</th><th>Clase</th><th>Descripción</th><th>Empresa</th><th>Documento</th><th className="num">Precio</th><th className="num">Total S/</th></tr></thead><tbody>{x.filas.map(f => <tr key={f.fila}><td>{fdate(f.fecha)}</td><td className="sub">{f.clase}</td><td>{f.descripcion}</td><td>{f.proveedor || '—'}</td><td className="sub">{f.tipo_doc || 'Por definir'}</td><td className="num">{money(f.precio, f.moneda)}{f.tc > 0 && <div className="sub">T.C. {f.tc}</div>}</td><td className="num"><b>{money(f.total)}</b></td></tr>)}</tbody></table></div>
        {x.error && <div className="err">{x.error}</div>}
      </div>)}
      {g.length > 0 && <span className="sub">El Excel no trae RUC, contacto ni N° de comprobante: complétalos después en Proveedores y en cada mantenimiento.</span>}
    </Dialogo>
  )
}
