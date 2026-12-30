import { useState } from 'react'
import { useUi } from './Layout'
import { Dialogo } from './Dialogo'
import { LineasRepuesto, type LineaRep } from './LineasRepuesto'
import { supabase } from '../lib/supabase'
import { hoyISO, n } from '../lib/format'
import type { DatosMant, Plan } from '../lib/mantenimiento'

const TAREAS = ['CAMBIO DE ACEITE Y FILTRO DE MOTOR', 'CAMBIO DE FILTRO DE COMBUSTIBLE', 'CAMBIO DE FILTRO DE AIRE', 'CAMBIO DE ACEITE HIDRÁULICO', 'CAMBIO DE ACEITE DE TRANSMISIÓN', 'ENGRASE GENERAL', 'REVISIÓN DE FRENOS', 'CAMBIO DE LLANTAS', 'CAMBIO DE BATERÍA', 'CAMBIO DE REFRIGERANTE']
/** Tarea del plan preventivo: cada cuánto se hace y qué repuestos usa. */
export function PlanForm({ d, plan, equipoId, onCerrar, onGuardado }: { d: DatosMant; plan?: Plan; equipoId?: string; onCerrar: () => void; onGuardado: () => void }) {
  const { toast } = useUi(), s = (v: number | null | undefined) => (v == null ? '' : String(n(v)))
  const [f, setF] = useState({ equipo_id: plan?.equipo_id ?? equipoId ?? '', tarea: plan?.tarea ?? '', cada_uso: s(plan?.cada_uso), cada_meses: s(plan?.cada_meses), base_lectura: s(plan?.base_lectura), base_fecha: plan?.base_fecha ?? '' })
  const [reps, setReps] = useState<LineaRep[]>(() => (plan ? d.planReps.filter(r => r.plan_id === plan.id).map(r => ({ repuesto_id: r.repuesto_id, cantidad: n(r.cantidad) })) : []))
  const [err, setErr] = useState<string | null>(null), [guardando, setGuardando] = useState(false), [quitar, setQuitar] = useState(false)
  const eq = d.equipos.find(e => e.id === f.equipo_id), u = eq?.control === 'KM' ? 'km' : 'horas', num = (k: keyof typeof f, dec = true) => (v: string) => (dec ? /^\d*\.?\d*$/ : /^\d*$/).test(v) && setF({ ...f, [k]: v })
  const guardar = async (activo = true) => {
    if (!f.equipo_id || !f.tarea.trim()) { setErr('Elige el equipo y escribe la tarea.'); return }
    if (!Number(f.cada_uso) && !Number(f.cada_meses)) { setErr(`Indica cada cuántas ${u === 'km' ? 'km' : 'horas'} o cada cuántos meses se hace.`); return }
    const rs = reps.filter(r => r.repuesto_id); if (rs.some(r => r.cantidad <= 0)) { setErr('Indica la cantidad de cada repuesto.'); return }
    setGuardando(true); setErr(null)
    const { error } = await supabase.rpc('guardar_plan', { p: { id: plan?.id ?? null, ...f, cada_uso: Number(f.cada_uso) || null, cada_meses: Number(f.cada_meses) || null, base_lectura: f.base_lectura || null, base_fecha: f.base_fecha || null, activo, repuestos: rs } })
    setGuardando(false); if (error) { setErr(error.message); return }
    toast(activo ? 'Plan guardado' : 'Tarea retirada del plan'); onGuardado()
  }
  return (
    <Dialogo titulo={plan ? 'Editar tarea del plan' : 'Nueva tarea del plan'} onCerrar={onCerrar} onGuardar={() => guardar()} guardando={guardando} err={err}
      extra={plan && <button type="button" className="btn ghost danger" onClick={() => (quitar ? guardar(false) : setQuitar(true))}>{quitar ? 'Confirmar retiro' : 'Retirar del plan'}</button>}>
      <label>Equipo<select value={f.equipo_id} disabled={!!plan} onChange={e => setF({ ...f, equipo_id: e.target.value })}><option value="">Elige…</option>{d.equipos.filter(e => e.activo).map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></label>
      <label>Tarea<input list="mtTareas" value={f.tarea} onChange={e => setF({ ...f, tarea: e.target.value })} /><datalist id="mtTareas">{TAREAS.map(t => <option key={t} value={t} />)}</datalist></label>
      <div className="mt-g2"><label>Cada cuántas {u}<input inputMode="decimal" value={f.cada_uso} onChange={e => num('cada_uso')(e.target.value)} /></label><label>Cada cuántos meses<input inputMode="numeric" value={f.cada_meses} onChange={e => num('cada_meses', false)(e.target.value)} /></label></div>
      <p className="sub mt-nota">Si llenas los dos, avisa con el que llegue primero. Usa los intervalos del manual del equipo.</p>
      <div className="mt-g2"><label>Última vez: lectura en {u}<input inputMode="decimal" value={f.base_lectura} onChange={e => num('base_lectura')(e.target.value)} /></label><label>Última vez: fecha<input type="date" max={hoyISO()} value={f.base_fecha} onChange={e => setF({ ...f, base_fecha: e.target.value })} /></label></div>
      <div><h3>Repuestos que suele usar</h3><LineasRepuesto lineas={reps} reps={d.reps} onCambio={setReps} /></div>
    </Dialogo>
  )
}
