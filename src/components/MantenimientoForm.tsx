import { useMemo, useState } from 'react'
import { useUi } from './Layout'
import { Dialogo } from './Dialogo'
import { LineasRepuesto, type LineaRep } from './LineasRepuesto'
import { NumInput } from './NumInput'
import { supabase } from '../lib/supabase'
import { hoyISO, money, n } from '../lib/format'
import { CAUSAS, cant, PILL, tareasDe, type DatosMant, type Mant } from '../lib/mantenimiento'

/** Registro de un preventivo o correctivo. Los repuestos elegidos salen del almacén al guardar. */
export function MantenimientoForm({ d, mant, equipoId, planId, onCerrar, onGuardado }: { d: DatosMant; mant?: Mant; equipoId?: string; planId?: string; onCerrar: () => void; onGuardado: () => void }) {
  const { toast } = useUi(), tareas = useMemo(() => tareasDe(d), [d])
  // Lo que ya salió del almacén para este mantenimiento vuelve a estar disponible al editarlo
  const yaUsado = useMemo(() => { const g: Record<string, number> = {}; if (mant) d.movs.filter(m => m.mantenimiento_id === mant.id).forEach(m => { g[m.repuesto_id] = (g[m.repuesto_id] || 0) - n(m.cantidad) }); return g }, [d, mant])
  const kit = (ids: string[]) => { const g: Record<string, number> = {}; d.planReps.filter(r => ids.includes(r.plan_id)).forEach(r => { g[r.repuesto_id] = (g[r.repuesto_id] || 0) + n(r.cantidad) }); return Object.entries(g).map(([repuesto_id, cantidad]) => ({ repuesto_id, cantidad })) }
  const [f, setF] = useState(() => {
    const p = tareas.find(t => t.p.id === planId), eq = mant?.equipo_id ?? equipoId ?? p?.e.id ?? ''
    return { equipo_id: eq, tipo: mant?.tipo ?? (planId ? 'PREVENTIVO' : 'CORRECTIVO'), estado: mant?.estado ?? 'TERMINADO', fecha: mant?.fecha ?? hoyISO(), fecha_fin: mant?.fecha_fin ?? '', lectura: mant?.lectura == null ? '' : String(n(mant.lectura)),
      lugar: mant?.lugar ?? 'INTERNO', taller: mant?.taller ?? '', taller_ruc: mant?.taller_ruc ?? '', comprobante: mant?.comprobante ?? '', responsable: mant?.responsable ?? '', descripcion: mant?.descripcion ?? p?.p.tarea ?? '', causa: mant?.causa ?? '',
      mo: n(mant?.costo_mano_obra), ct: n(mant?.costo_taller) }
  })
  const [planes, setPlanes] = useState<string[]>(() => mant ? d.mantPlanes.filter(x => x.mantenimiento_id === mant.id).map(x => x.plan_id) : planId ? [planId] : [])
  const [reps, setReps] = useState<LineaRep[]>(() => mant ? Object.entries(yaUsado).filter(([, q]) => q > 0).map(([repuesto_id, cantidad]) => ({ repuesto_id, cantidad })) : planId ? kit([planId]) : [])
  const [compras, setCompras] = useState(() => (mant ? d.compras.filter(c => c.mantenimiento_id === mant.id).map(c => ({ descripcion: c.descripcion, cantidad: n(c.cantidad), costo_unitario: n(c.costo_unitario) })) : []))
  const [err, setErr] = useState<string | null>(null), [guardando, setGuardando] = useState(false), [anular, setAnular] = useState(false)
  const eq = d.equipos.find(e => e.id === f.equipo_id), suyas = tareas.filter(t => t.e.id === f.equipo_id), talleres = [...new Set(d.mants.map(m => m.taller).filter(Boolean) as string[])].sort()
  const bloqueado = mant?.estado === 'ANULADO', set = (x: Partial<typeof f>) => setF(s => ({ ...s, ...x }))
  const cRep = reps.reduce((s, l) => s + l.cantidad * n(d.reps.find(r => r.id === l.repuesto_id)?.costo_promedio), 0), cCom = compras.reduce((s, c) => s + c.cantidad * c.costo_unitario, 0), total = cRep + cCom + f.mo + (f.lugar === 'TALLER' ? f.ct : 0)

  const marcar = (id: string, si: boolean) => {
    setPlanes(p => (si ? [...p, id] : p.filter(x => x !== id)))
    if (!si) return
    set({ tipo: 'PREVENTIVO', descripcion: f.descripcion.trim() || tareas.find(t => t.p.id === id)!.p.tarea })
    // Trae los repuestos habituales de la tarea que aún no estén en la lista
    setReps(l => [...l, ...kit([id]).filter(k => !l.some(x => x.repuesto_id === k.repuesto_id))])
  }
  const guardar = async (estado = f.estado) => {
    if (!f.equipo_id) { setErr('Elige el equipo.'); return }
    if (!f.descripcion.trim()) { setErr('Describe el trabajo realizado.'); return }
    if (!f.fecha || f.fecha > hoyISO()) { setErr('Revisa la fecha: no puede ser futura.'); return }
    if (f.fecha_fin && f.fecha_fin < f.fecha) { setErr('La fecha de salida es anterior a la de ingreso.'); return }
    if (f.lugar === 'TALLER' && !f.taller.trim()) { setErr('Indica el nombre del taller.'); return }
    if (f.taller_ruc && !/^\d{11}$/.test(f.taller_ruc)) { setErr('El RUC del taller debe tener 11 dígitos.'); return }
    const usa = suyas.filter(t => planes.includes(t.p.id) && t.p.cada_uso)
    if (estado === 'TERMINADO' && usa.length && !f.lectura) { setErr(`Indica la lectura en ${eq?.control === 'KM' ? 'kilómetros' : 'horas'}: con ella se calcula el próximo preventivo.`); return }
    const rs = reps.filter(r => r.repuesto_id), cs = compras.filter(c => c.descripcion.trim() || c.costo_unitario)
    if (rs.some(r => r.cantidad <= 0)) { setErr('Indica la cantidad de cada repuesto.'); return }
    if (cs.some(c => !c.descripcion.trim() || c.cantidad <= 0)) { setErr('Completa la descripción y cantidad de cada compra.'); return }
    setGuardando(true); setErr(null)
    const { error } = await supabase.rpc('guardar_mantenimiento', { p: { id: mant?.id ?? null, equipo_id: f.equipo_id, tipo: f.tipo, estado, fecha: f.fecha, fecha_fin: f.fecha_fin || null, lectura: f.lectura || null, lugar: f.lugar, taller: f.lugar === 'TALLER' ? f.taller : null,
      taller_ruc: f.lugar === 'TALLER' ? f.taller_ruc : null, comprobante: f.comprobante, responsable: f.responsable, descripcion: f.descripcion, causa: f.tipo === 'CORRECTIVO' ? f.causa : null, costo_mano_obra: f.mo, costo_taller: f.lugar === 'TALLER' ? f.ct : 0, planes, repuestos: rs, compras: cs } })
    setGuardando(false)
    if (error) { setErr(error.message); setAnular(false); return }
    toast(estado === 'ANULADO' ? 'Mantenimiento anulado; los repuestos volvieron al almacén' : mant ? 'Mantenimiento actualizado' : 'Mantenimiento registrado'); onGuardado()
  }

  return (
    <Dialogo ancho titulo={mant ? `Mantenimiento ${mant.codigo}` : 'Registrar mantenimiento'} onCerrar={onCerrar} onGuardar={bloqueado ? undefined : () => guardar()} guardando={guardando} err={err}
      extra={mant && !bloqueado && <button type="button" className="btn ghost danger" disabled={guardando} onClick={() => (anular ? guardar('ANULADO') : setAnular(true))}>{anular ? 'Confirmar anulación' : 'Anular'}</button>}>
      {bloqueado && <div className="warnbox">Está anulado: no suma costos y sus repuestos volvieron al almacén.</div>}
      <fieldset disabled={bloqueado} className="mt-fs">
        <div className="mt-g4">
          <label className="s2">Equipo<select value={f.equipo_id} disabled={!!mant} onChange={e => { set({ equipo_id: e.target.value }); setPlanes([]) }}><option value="">Elige…</option>{d.equipos.filter(e => e.activo || e.id === f.equipo_id).map(e => <option key={e.id} value={e.id}>{e.nombre}{e.placa ? ` · ${e.placa}` : ''}</option>)}</select></label>
          <label>Tipo<select value={f.tipo} onChange={e => set({ tipo: e.target.value as Mant['tipo'] })}><option>PREVENTIVO</option><option>CORRECTIVO</option></select></label>
          <label>Estado<select value={f.estado} onChange={e => set({ estado: e.target.value as Mant['estado'] })}>{bloqueado && <option>ANULADO</option>}<option>TERMINADO</option><option>EN PROCESO</option></select></label>
          <label>Fecha de ingreso<input type="date" value={f.fecha} max={hoyISO()} onChange={e => set({ fecha: e.target.value })} /></label>
          <label>Fecha de salida<input type="date" value={f.fecha_fin} min={f.fecha} onChange={e => set({ fecha_fin: e.target.value })} /></label>
          <label>Lectura {eq ? (eq.control === 'KM' ? '(km)' : '(horas)') : ''}<input inputMode="decimal" value={f.lectura} placeholder={eq?.horometro != null ? `Última: ${cant(eq.horometro)}` : 'Horómetro o km'} onChange={e => /^\d*\.?\d*$/.test(e.target.value) && set({ lectura: e.target.value })} /></label>
          <label>Responsable<input value={f.responsable} onChange={e => set({ responsable: e.target.value })} placeholder="Quién lo hizo" /></label>
        </div>
        {suyas.length > 0 && <div><h3>Tareas del plan que se hicieron</h3><div className="mt-tareas">{suyas.map(t => <label key={t.p.id} className="chk"><input type="checkbox" checked={planes.includes(t.p.id)} onChange={e => marcar(t.p.id, e.target.checked)} />{t.p.tarea}<span className={`pill ${PILL[t.nivel]}`}>{t.txt}</span></label>)}</div></div>}
        <label>Trabajo realizado<textarea rows={2} value={f.descripcion} onChange={e => set({ descripcion: e.target.value })} placeholder={f.tipo === 'CORRECTIVO' ? 'Falla encontrada y qué se hizo' : 'Ej.: cambio de aceite y filtros'} /></label>
        <div className="mt-g4">
          <label>Dónde<select value={f.lugar} onChange={e => set({ lugar: e.target.value as Mant['lugar'] })}><option value="INTERNO">En casa</option><option value="TALLER">Taller externo</option></select></label>
          {f.lugar === 'TALLER' && <><label className="s2">Taller<input list="mtTalleres" value={f.taller} onChange={e => { const v = e.target.value, x = d.mants.find(m => m.taller === v.trim().toUpperCase() && m.taller_ruc); set({ taller: v, taller_ruc: x?.taller_ruc ?? f.taller_ruc }) }} /><datalist id="mtTalleres">{talleres.map(t => <option key={t} value={t} />)}</datalist></label>
            <label>RUC del taller<input value={f.taller_ruc} maxLength={11} inputMode="numeric" onChange={e => set({ taller_ruc: e.target.value.replace(/\D/g, '') })} /></label></>}
          {f.tipo === 'CORRECTIVO' && <label className={f.lugar === 'TALLER' ? '' : 's2'}>Causa<select value={f.causa} onChange={e => set({ causa: e.target.value })}><option value="">Por definir</option>{CAUSAS.map(c => <option key={c}>{c}</option>)}</select></label>}
          <label>N° de comprobante<input value={f.comprobante} placeholder="F001-…" onChange={e => set({ comprobante: e.target.value })} /></label>
        </div>
        <div><h3>Repuestos del almacén</h3><LineasRepuesto lineas={reps} reps={d.reps} onCambio={setReps} costo disponible={id => n(d.reps.find(r => r.id === id)?.stock) + (yaUsado[id] ?? 0)} /></div>
        <div><h3>Compras directas para este trabajo</h3><div className="mt-lineas">
          {compras.map((c, i) => <div key={i} className="mt-linea com"><input value={c.descripcion} placeholder="Ej.: retén de rueda" aria-label="Compra" onChange={e => setCompras(l => l.map((x, j) => (j === i ? { ...x, descripcion: e.target.value } : x)))} />
            <NumInput value={c.cantidad} aria-label="Cantidad comprada" onValue={v => setCompras(l => l.map((x, j) => (j === i ? { ...x, cantidad: Number(v) || 0 } : x)))} /><NumInput value={c.costo_unitario} aria-label="Costo unitario" onValue={v => setCompras(l => l.map((x, j) => (j === i ? { ...x, costo_unitario: Number(v) || 0 } : x)))} />
            <span className="num">{money(c.cantidad * c.costo_unitario)}</span><button type="button" className="btn sm ghost danger" aria-label="Quitar compra" onClick={() => setCompras(l => l.filter((_, j) => j !== i))}>✕</button></div>)}
          <div><button type="button" className="btn sm" onClick={() => setCompras(l => [...l, { descripcion: '', cantidad: 1, costo_unitario: 0 }])}>+ Compra directa</button> <span className="sub">No pasa por el almacén.</span></div></div></div>
        <div className="mt-tot"><label>Mano de obra propia S/<NumInput value={f.mo} onValue={v => set({ mo: Number(v) || 0 })} /></label>{f.lugar === 'TALLER' && <label>Cobro del taller S/<NumInput value={f.ct} onValue={v => set({ ct: Number(v) || 0 })} /></label>}
          <span className="grow" /><div><span className="sub">Costo total</span><b>{money(total)}</b></div></div>
      </fieldset>
    </Dialogo>
  )
}
