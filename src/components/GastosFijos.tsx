import { useState } from 'react'
import { useUi } from './Layout'
import { NumInput } from './NumInput'
import { supabase } from '../lib/supabase'
import { hoyISO, money } from '../lib/format'
import type { Compromiso } from '../lib/types'

const TIPOS: Compromiso['tipo'][] = ['PLANILLA', 'PRÉSTAMO', 'IMPUESTOS Y SEGUROS', 'SERVICIOS', 'OTROS']
const finMes = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10)

/** Gastos que la empresa paga cada mes aunque no haya servicios (tabla compromisos). */
export function GastosFijos({ filas, onCerrar, onCambio }: { filas: Compromiso[]; onCerrar: () => void; onCambio: () => void }) {
  const { toast } = useUi()
  const nuevo = { concepto: '', tipo: 'PLANILLA' as Compromiso['tipo'], monto: 0, desde: hoyISO().slice(0, 4) + '-01', hasta: '' }
  const [f, setF] = useState(nuevo), [ocupado, setOcupado] = useState(false), [quitar, setQuitar] = useState<string | null>(null)
  const listo = f.concepto.trim() && f.monto > 0 && /^\d{4}-\d{2}$/.test(f.desde) && (!f.hasta || f.hasta >= f.desde)
  const fin = (error: { message: string } | null, ok: string) => { setOcupado(false); if (error) { toast('No se pudo guardar: ' + error.message); return false } toast(ok); onCambio(); return true }
  const agregar = async () => {
    setOcupado(true)
    const { error } = await supabase.from('compromisos').insert([{ concepto: f.concepto.trim().toUpperCase(), tipo: f.tipo, monto: f.monto, desde: f.desde + '-01', hasta: f.hasta ? finMes(f.hasta) : null }])
    if (fin(error, 'Gasto fijo agregado')) setF({ ...nuevo, tipo: f.tipo, desde: f.desde })
  }
  const borrar = async (id: string) => {
    if (quitar !== id) { setQuitar(id); return }
    setOcupado(true); setQuitar(null)
    const { error } = await supabase.from('compromisos').delete().eq('id', id)
    fin(error, 'Gasto fijo quitado')
  }
  const cerrar = async (id: string, h: string) => {
    setOcupado(true)
    const { error } = await supabase.from('compromisos').update({ hasta: h ? finMes(h) : null }).eq('id', id)
    fin(error, h ? 'Fecha final guardada' : 'El gasto sigue vigente')
  }
  const mes = (d: string | null, vacio: string) => (d ? `${d.slice(5, 7)}/${d.slice(0, 4)}` : vacio)
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Gastos fijos de la empresa">
      <div className="card ut-modal">
        <div className="toolbar"><h2 className="grow" style={{ margin: 0 }}>Gastos fijos de la empresa</h2><button className="btn sm" onClick={onCerrar}>Cerrar</button></div>
        <p className="sub">Monto por mes. Si un gasto cambia de monto, ponle fecha final y agrega otro con el monto nuevo.</p>
        <div className="warnbox">No repitas costos ya cargados a los proyectos: de la planilla, registra solo la parte que no está en sus costos de personal.</div>
        <div className="ut-gf">
          <label>Concepto<input value={f.concepto} onChange={e => setF({ ...f, concepto: e.target.value })} placeholder="Ej.: PLANILLA ADMINISTRATIVA" /></label>
          <label>Tipo<select value={f.tipo} onChange={e => setF({ ...f, tipo: e.target.value as Compromiso['tipo'] })}>{TIPOS.map(t => <option key={t}>{t}</option>)}</select></label>
          <label>S/ por mes<NumInput value={f.monto} onValue={v => setF({ ...f, monto: Number(v) || 0 })} /></label>
          <label>Desde<input type="month" value={f.desde} onChange={e => setF({ ...f, desde: e.target.value })} /></label>
          <label>Hasta (opcional)<input type="month" value={f.hasta} onChange={e => setF({ ...f, hasta: e.target.value })} /></label>
          <button className="btn pri" disabled={!listo || ocupado} onClick={agregar}>Agregar</button>
        </div>
        <div className="tw"><table><thead><tr><th>Concepto</th><th>Tipo</th><th className="num">S/ por mes</th><th>Desde</th><th>Hasta</th><th /></tr></thead><tbody>
          {filas.map(x => <tr key={x.id}><td><b>{x.concepto}</b></td><td>{x.tipo}</td><td className="num">{money(x.monto)}</td><td>{mes(x.desde, 'Siempre')}</td><td><input type="month" min={x.desde?.slice(0, 7)} value={x.hasta?.slice(0, 7) ?? ''} disabled={ocupado} aria-label={`Hasta de ${x.concepto}`} onChange={e => cerrar(x.id, e.target.value)} /></td>
            <td className="num"><button className="btn sm ghost danger" disabled={ocupado} onClick={() => borrar(x.id)}>{quitar === x.id ? 'Confirmar' : 'Quitar'}</button></td></tr>)}
          {!filas.length && <tr><td colSpan={6} className="empty">Todavía no hay gastos fijos registrados.</td></tr>}
        </tbody></table></div>
      </div>
    </div>
  )
}
