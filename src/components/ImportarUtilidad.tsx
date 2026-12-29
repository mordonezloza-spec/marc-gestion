import { useRef, useState } from 'react'
import { useUi } from './Layout'
import { supabase } from '../lib/supabase'
import { fdate, money } from '../lib/format'
import { interpretar, montoFila, type CuadroExcel } from '../lib/excelUtilidad'
import type { UtilidadProyecto } from '../lib/types'

interface Carga extends CuadroExcel { destino: string; usarExcel: boolean; cerrado: boolean; reemplazar: boolean; estado: 'listo' | 'guardado'; error?: string }
const sin = (s: string) => s.trim().toUpperCase()

/** Sube uno o varios Excel "UTILIDAD - <RQ>", los revisa en pantalla y los guarda como costos reales. */
export function ImportarUtilidad({ proyectos, onCerrar, onGuardado }: { proyectos: UtilidadProyecto[]; onCerrar: () => void; onGuardado: () => void }) {
  const { toast } = useUi()
  const [cargas, setCargas] = useState<Carga[]>([])
  const [fallas, setFallas] = useState<string[]>([])
  const [guardando, setGuardando] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const buscar = (nro: string) => proyectos.find(p => sin(p.numero) === sin(nro))

  const leer = async (fs: FileList | null) => {
    const ok: Carga[] = [], mal: string[] = []
    for (const f of Array.from(fs ?? [])) {
      try {
        const c = interpretar(f.name, new Uint8Array(await f.arrayBuffer()))
        ok.push({ ...c, destino: c.numero ?? '', usarExcel: c.presupuesto != null && c.presupuesto > 0, cerrado: true, reemplazar: false, estado: 'listo' })
      } catch (e) { mal.push(`${f.name}: ${e instanceof Error ? e.message : 'no se pudo leer'}`) }
    }
    setCargas(cs => [...cs, ...ok]); setFallas(mal)
    if (input.current) input.current.value = ''
  }
  const cambiar = (i: number, d: Partial<Carga>) => setCargas(cs => cs.map((c, j) => (j === i ? { ...c, ...d } : c)))
  const destinos = cargas.filter(c => c.estado === 'listo').map(c => sin(c.destino))
  const falta = (c: Carga) => {
    const p = buscar(c.destino)
    if (!p) return 'Elige una cotización aceptada.'
    if (destinos.filter(d => d === sin(c.destino)).length > 1) return 'Hay dos archivos para esta cotización.'
    if (p.registros > 0 && !c.reemplazar) return 'Confirma el reemplazo de los costos ya registrados.'
    if (!c.filas.some(f => f.incluir)) return 'No hay filas marcadas.'
    return null
  }
  const listas = cargas.filter(c => c.estado === 'listo' && !falta(c))

  const guardar = async () => {
    setGuardando(true)
    let n = 0
    for (const c of listas) {
      const p = buscar(c.destino)!, i = cargas.indexOf(c)
      const { error } = await supabase.rpc('importar_costos_reales', { p: {
        cotizacion_id: p.id, reemplazar: c.reemplazar, cerrado: c.cerrado, gastos_adm_pct: c.gastosAdmPct,
        ingreso_real: c.usarExcel ? c.presupuesto : null,
        filas: c.filas.filter(f => f.incluir).map(({ fila: _f, incluir: _i, aviso: _a, ...f }) => { void _f; void _i; void _a; return { ...f, descripcion: f.descripcion.toUpperCase() } }),
      } })
      if (!error) n++
      cambiar(i, error ? { error: error.message } : { estado: 'guardado', error: undefined })
    }
    setGuardando(false)
    if (n) { toast(n === 1 ? '1 proyecto importado' : `${n} proyectos importados`); onGuardado() }
  }

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Importar cuadros de utilidad">
      <div className="card ut-modal">
        <div className="toolbar"><h2 className="grow" style={{ margin: 0 }}>Importar cuadros de utilidad</h2>
          <button className="btn sm" onClick={onCerrar} disabled={guardando}>Cerrar</button></div>
        <p className="sub">Elige uno o varios Excel <b>UTILIDAD - N° de RQ</b>. Nada se guarda hasta que revises y confirmes.</p>
        <input ref={input} type="file" accept=".xlsx" multiple onChange={e => leer(e.target.files)} aria-label="Archivos de utilidad" />
        {fallas.map(x => <div key={x} className="err" style={{ marginTop: 8 }}>{x}</div>)}
        <datalist id="utRq">{proyectos.map(p => <option key={p.id} value={p.numero}>{p.cliente}</option>)}</datalist>

        {cargas.map((c, i) => {
          const p = buscar(c.destino), costo = c.filas.filter(f => f.incluir).reduce((a, f) => a + montoFila(f), 0)
          const ga = Math.round(costo * c.gastosAdmPct) / 100, ingreso = c.usarExcel ? c.presupuesto : p?.ingreso_sistema ?? null
          const difiere = p && c.presupuesto != null && p.ingreso_sistema != null && Math.abs(c.presupuesto - p.ingreso_sistema) >= 1
          const obs = c.filas.filter(f => f.aviso), ut = ingreso == null ? null : ingreso - costo - ga
          return (
            <section key={i} className="ut-carga">
              <div className="toolbar"><b className="grow">{c.titulo || c.archivo}</b>
                {c.estado === 'guardado' ? <span className="pill p-ok">Guardado</span>
                  : <button className="btn sm ghost danger" onClick={() => setCargas(cs => cs.filter((_, j) => j !== i))}>Quitar</button>}</div>
              <div className="sub">{c.archivo}</div>
              {c.estado === 'listo' && <>
                <div className="ut-campos">
                  <label>Cotización<input list="utRq" value={c.destino} onChange={e => cambiar(i, { destino: e.target.value, reemplazar: false })} /></label>
                  <label>Ingreso sin IGV
                    <select value={c.usarExcel ? 'x' : 's'} onChange={e => cambiar(i, { usarExcel: e.target.value === 'x' })}>
                      {c.presupuesto != null && c.presupuesto > 0 && <option value="x">{money(c.presupuesto)} · Excel</option>}
                      <option value="s">{money(p?.ingreso_sistema)} · cotización</option></select></label>
                  <label>Gastos administrativos %<input type="number" min={0} max={100} value={c.gastosAdmPct} onChange={e => cambiar(i, { gastosAdmPct: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} /></label>
                </div>
                {p && <div className="sub">{p.cliente} · {p.proyecto}</div>}
                {difiere && <div className="warnbox">El Excel tiene {money(c.presupuesto)} y la cotización {money(p.ingreso_sistema)} (diferencia {money(Math.abs(c.presupuesto! - p.ingreso_sistema!))}). Confirma con la factura cuál corresponde.</div>}
                {c.avisos.map(a => <div key={a} className="warnbox">{a}</div>)}
                {obs.length > 0 && <div className="warnbox"><b>{obs.length === 1 ? '1 fila por revisar' : `${obs.length} filas por revisar`}</b>
                  <ul>{obs.map(f => <li key={f.fila}>Fila {f.fila}, {money(montoFila(f))}: {f.aviso}</li>)}</ul></div>}
                <div className="ut-res"><span>Costo directo <b>{money(costo)}</b></span><span>Gastos adm. <b>{money(ga)}</b></span>
                  <span>Utilidad <b className={ut != null && ut < 0 ? 'neg' : 'pos'}>{money(ut)}</b></span>{c.utilidadExcel != null && <span className="sub">En el Excel: {money(c.utilidadExcel)}</span>}</div>
                <details><summary>Ver y elegir las {c.filas.length} filas</summary>
                  <div className="tw ut-filas"><table><thead><tr><th>Incluir</th><th>Fila</th><th>Fecha</th><th>Rubro</th><th>Descripción</th><th>Proveedor</th><th className="num">Costo</th></tr></thead><tbody>
                    {c.filas.map((f, j) => <tr key={f.fila} className={f.aviso ? 'obs' : ''}>
                      <td><input type="checkbox" checked={f.incluir} aria-label={`Incluir fila ${f.fila}`} onChange={e => cambiar(i, { filas: c.filas.map((x, k) => (k === j ? { ...x, incluir: e.target.checked } : x)) })} /></td>
                      <td>{f.fila}</td><td>{fdate(f.fecha)}</td><td>{f.rubro}</td><td>{f.descripcion}</td><td>{f.proveedor || '—'}</td><td className="num">{money(montoFila(f))}</td></tr>)}
                  </tbody></table></div></details>
                <label className="chk"><input type="checkbox" checked={c.cerrado} onChange={e => cambiar(i, { cerrado: e.target.checked })} />El proyecto terminó y sus costos están completos</label>
                {p && p.registros > 0 && <label className="chk"><input type="checkbox" checked={c.reemplazar} onChange={e => cambiar(i, { reemplazar: e.target.checked })} />Borrar los {p.registros} costos que ya tiene este proyecto y dejar los del Excel</label>}
                {falta(c) && <div className="sub ut-falta">{falta(c)}</div>}
                {c.error && <div className="err">{c.error}</div>}
              </>}
            </section>)
        })}
        {cargas.some(c => c.estado === 'listo') && <div className="toolbar" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
          <button className="btn pri" disabled={guardando || !listas.length} onClick={guardar}>{guardando ? 'Guardando…' : `Guardar ${listas.length === 1 ? '1 proyecto' : listas.length + ' proyectos'}`}</button></div>}
      </div>
    </div>
  )
}
