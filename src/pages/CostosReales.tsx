import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { usePageHead, useUi } from '../components/Layout'
import { NumInput } from '../components/NumInput'
import { supabase } from '../lib/supabase'
import { ok, useQuery } from '../lib/useQuery'
import { useAuth } from '../lib/auth'
import { addDays, fdate, hoyISO, money } from '../lib/format'
import type { CostoReal, Costo, Cotizacion, RubroReal } from '../lib/types'

const n = (v: unknown) => Number(v) || 0
const r2 = (v: number) => Math.round(v * 100) / 100
const COMPROBANTES = ['FACTURA', 'BOLETA', 'RECIBO POR HONORARIOS', 'NOTA DE VENTA', 'TICKET', 'SIN COMPROBANTE']
const SECCIONES: { rubro: RubroReal; titulo: string; ayuda: string }[] = [
  { rubro: 'PERSONAL', titulo: 'Costos de personal', ayuda: 'Una fila por persona y día. Las horas extra se valorizan a costo hora × 1.25 (se puede corregir el monto).' },
  { rubro: 'MATERIALES', titulo: 'Materiales e insumos (consumibles)', ayuda: 'Compras con su comprobante: accesorios, alimentación, viáticos, envíos.' },
  { rubro: 'MAQUINARIA', titulo: 'Alquiler de maquinaria, máquinas y equipos', ayuda: 'Equipos propios (proveedor MARC) o alquilados a terceros: días u horas × costo.' },
  { rubro: 'OTROS', titulo: 'Otros costos', ayuda: 'Certificados, exámenes, trámites u otros gastos del servicio.' },
]
const vacia = (rubro: RubroReal, fecha: string | null): CostoReal => ({
  rubro, fecha, descripcion: '', cargo: null, ruc: null, comprobante: rubro === 'PERSONAL' ? null : 'FACTURA', numero: null,
  proveedor: rubro === 'MAQUINARIA' ? 'MARC' : null, cantidad: 1, costo_unitario: 0, horas_extra: 0, costo_he: 0,
})
const montoDe = (x: CostoReal) => r2(n(x.cantidad) * n(x.costo_unitario) + n(x.costo_he))

export function CostosReales() {
  const { id } = useParams()
  const { toast } = useUi()
  const { perfil } = useAuth()
  const puede = !!perfil && ['gerencia', 'administracion', 'operaciones'].includes(perfil.rol)
  const q = useQuery(async () => {
    const [c, filas, est, cab] = await Promise.all([
      supabase.from('v_cotizaciones').select('*').eq('id', id!).single(),
      supabase.from('ejecucion_costos').select('*').eq('cotizacion_id', id!).order('rubro').order('fecha').order('orden'),
      supabase.from('cotizacion_costos').select('*').eq('cotizacion_id', id!),
      supabase.from('cotizaciones').select('ingreso_real,costos_cerrados').eq('id', id!).single(),
    ])
    return { cot: ok(c) as Cotizacion, filas: ok(filas) as CostoReal[], estimado: ok(est) as Costo[], cab: ok(cab) as { ingreso_real: number | null; costos_cerrados: boolean } }
  }, [id])
  usePageHead(q.data ? `Costos reales ${q.data.cot.numero}` : 'Costos reales',
    [{ label: 'Comercial y ventas' }, { label: 'Cotizaciones', to: '/cotizaciones' }, ...(q.data ? [{ label: q.data.cot.numero, to: `/cotizaciones/${id}` }] : [])])

  const [filas, setFilas] = useState<CostoReal[]>([])
  const [borrar, setBorrar] = useState<string[]>([])
  const [gaPct, setGaPct] = useState(10)
  const [ingresoReal, setIngresoReal] = useState<number | null>(null)
  const [cerrado, setCerrado] = useState(false)
  const puedeCab = !!perfil && ['gerencia', 'administracion'].includes(perfil.rol)
  const [guardando, setGuardando] = useState(false)
  const [cambios, setCambios] = useState(false)
  useEffect(() => {
    if (!q.data) return
    setFilas(q.data.filas.map(x => ({ ...x }))); setBorrar([]); setCambios(false)
    setGaPct(n(q.data.cot.gastos_adm_real_pct ?? 10))
    setIngresoReal(q.data.cab.ingreso_real == null ? null : n(q.data.cab.ingreso_real)); setCerrado(q.data.cab.costos_cerrados)
  }, [q.data])

  const tot = useMemo(() => {
    const t: Record<RubroReal, number> = { PERSONAL: 0, MATERIALES: 0, MAQUINARIA: 0, OTROS: 0 }
    filas.forEach(x => { t[x.rubro] += montoDe(x) })
    return t
  }, [filas])

  if (q.loading && !q.data) return <div className="loading">Cargando…</div>
  if (q.error || !q.data) return <div className="err">{q.error || 'No se encontró la cotización.'}</div>
  if (!puede) return <div className="err">Solo gerencia, administración y operaciones pueden ver los costos reales.</div>
  const { cot: r, estimado } = q.data

  const usd = r.moneda === 'USD', tc = n(r.tipo_cambio) || 1
  const cotizado = r2(n(r.venta) * (usd ? tc : 1))        // sub total sin IGV, en S/
  const presupuesto = ingresoReal ?? cotizado             // monto final, si fue distinto al cotizado
  const totalCostos = r2(Object.values(tot).reduce((a, b) => a + b, 0))
  const ga = r2(totalCostos * gaPct / 100), costoFinal = r2(totalCostos + ga), utilidad = r2(presupuesto - costoFinal)
  const estimadoTotal = r2(estimado.reduce((a, x) => a + n(x.monto), 0) * (1 + n(r.gastos_adm_pct) / 100))

  const cambiar = (i: number, k: keyof CostoReal, v: string) => {
    setCambios(true)
    setFilas(fs => fs.map((x, j) => {
      if (j !== i) return x
      const num = ['cantidad', 'costo_unitario', 'horas_extra', 'costo_he'].includes(k)
      const y = { ...x, [k]: num ? (v === '' ? 0 : Number(v)) : v || null } as CostoReal
      if (k === 'descripcion') y.descripcion = v
      // Horas extra de personal: costo hora (día / 8) × 1.25
      if (x.rubro === 'PERSONAL' && (k === 'horas_extra' || k === 'costo_unitario')) y.costo_he = r2(n(y.horas_extra) * n(y.costo_unitario) / 8 * 1.25)
      return y
    }))
  }
  const agregar = (rubro: RubroReal) => {
    setCambios(true)
    const ult = [...filas].reverse().find(x => x.rubro === rubro)
    setFilas(fs => [...fs, vacia(rubro, ult?.fecha ?? r.fecha_comprobante ?? hoyISO())])
  }
  // Repite el equipo de trabajo del último día registrado con la fecha siguiente
  const copiarDia = () => {
    const per = filas.filter(x => x.rubro === 'PERSONAL' && x.fecha)
    if (!per.length) { agregar('PERSONAL'); return }
    const fechas = per.map(x => x.fecha!).sort(); const ultima = fechas[fechas.length - 1]
    const sig = addDays(ultima, 1)
    setCambios(true)
    setFilas(fs => [...fs, ...per.filter(x => x.fecha === ultima).map(x => ({ ...x, id: undefined, fecha: sig, horas_extra: 0, costo_he: 0 }))])
  }
  const quitar = (i: number) => {
    setCambios(true)
    const x = filas[i]; if (x.id) setBorrar(b => [...b, x.id!])
    setFilas(fs => fs.filter((_, j) => j !== i))
  }

  const guardar = async () => {
    const vacias = filas.filter(x => !x.descripcion.trim() && !montoDe(x))
    const validas = filas.filter(x => !vacias.includes(x))
    if (validas.some(x => !x.descripcion.trim())) { toast('Completa la descripción (o el nombre) en todas las filas con monto.'); return }
    setGuardando(true)
    if (borrar.length) {
      const { error } = await supabase.from('ejecucion_costos').delete().in('id', borrar)
      if (error) { setGuardando(false); toast('No se pudo guardar: ' + error.message); return }
    }
    const filasBD = validas.map((x, i) => {
      const { monto: _m, ...resto } = x
      void _m
      return { ...resto, cotizacion_id: r.id, orden: i, descripcion: x.descripcion.trim().toUpperCase(), cargo: x.cargo?.trim().toUpperCase() || null }
    })
    const nuevas = filasBD.filter(x => !x.id).map(({ id: _i, ...x }) => { void _i; return x })
    const existentes = filasBD.filter(x => x.id)
    const res = await Promise.all([
      nuevas.length ? supabase.from('ejecucion_costos').insert(nuevas) : Promise.resolve({ error: null }),
      existentes.length ? supabase.from('ejecucion_costos').upsert(existentes) : Promise.resolve({ error: null }),
      // El %, el monto final y el cierre los define gerencia o administración
      puedeCab ? supabase.from('cotizaciones').update({ gastos_adm_real_pct: gaPct, ingreso_real: ingresoReal, costos_cerrados: cerrado }).eq('id', r.id) : Promise.resolve({ error: null }),
    ])
    setGuardando(false)
    const e = res.find(x => x.error)?.error
    if (e) { toast('No se pudo guardar: ' + e.message); return }
    toast('Costos reales guardados'); q.reload()
  }

  const nombres = [...new Set(filas.filter(x => x.rubro === 'PERSONAL').map(x => x.descripcion).filter(Boolean))]
  const cargos = [...new Set(['SUPERVISOR', 'PREVENCIONISTA', 'OPERADOR', 'TERMOFUSIONISTA', 'OFICIAL', 'MANIOBRISTA', 'SOLDADOR', 'RIGGER', ...filas.map(x => x.cargo || '').filter(Boolean)])]
  const proveedores = [...new Set(['MARC', ...filas.map(x => x.proveedor || '').filter(Boolean)])]

  return (
    <>
      <div className="toolbar">
        <Link className="btn ghost" to={`/cotizaciones/${r.id}`}>← Cotización {r.numero}</Link>
        <span className="grow" />
        {cambios && <span className="sub">Hay cambios sin guardar</span>}
        <button className="btn sm" onClick={() => window.print()}>Imprimir</button>
        <button className="btn pri" disabled={guardando || !cambios} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      </div>

      <h1 className="only-print cr-tit">Cuadro de utilidad · {r.numero}</h1>
      <div className="card cr-cab">
        <div><span className="sub">Cliente</span><b>{r.cliente}</b></div>
        <div><span className="sub">Servicio</span><b>{r.asunto || r.descripcion}</b></div>
        <div><span className="sub">Presupuesto (sin IGV)</span><b>{money(n(r.venta), r.moneda)}{usd ? ` × T.C. ${tc}` : ''}</b></div>
      </div>

      <datalist id="crNombres">{nombres.map(x => <option key={x} value={x} />)}</datalist>
      <datalist id="crCargos">{cargos.map(x => <option key={x} value={x} />)}</datalist>
      <datalist id="crProv">{proveedores.map(x => <option key={x} value={x} />)}</datalist>

      {SECCIONES.map(({ rubro, titulo, ayuda }) => {
        const idx = filas.map((x, i) => [x, i] as const).filter(([x]) => x.rubro === rubro)
        const per = rubro === 'PERSONAL', maq = rubro === 'MAQUINARIA'
        return (
          <div key={rubro} className="card cr-sec">
            <h2>{titulo}</h2>
            <p className="sub" style={{ marginTop: 0 }}>{ayuda}</p>
            <div className="tw"><table className="cr-t">
              <thead><tr>
                <th style={{ width: 128 }}>Fecha</th>
                {per ? <><th>Nombre y apellido</th><th style={{ width: 170 }}>Cargo</th><th className="num" style={{ width: 100 }}>Costo por día</th>
                  <th className="num" style={{ width: 80 }}>H. extra</th><th className="num" style={{ width: 100 }}>Costo H.E.</th></>
                  : maq ? <><th>Máquina / equipo</th><th style={{ width: 170 }}>Proveedor</th><th className="num" style={{ width: 90 }}>Días / horas</th><th className="num" style={{ width: 100 }}>Costo unit. S/</th></>
                  : <><th style={{ width: 112 }}>RUC</th><th style={{ width: 130 }}>Comprobante</th><th style={{ width: 120 }}>N°</th><th style={{ width: 170 }}>Proveedor</th><th>Descripción</th>
                    <th className="num" style={{ width: 70 }}>Cant.</th><th className="num" style={{ width: 100 }}>C. unit. S/</th></>}
                <th className="num" style={{ width: 110 }}>Costo</th>{puede && <th className="no-print" style={{ width: 40 }} />}
              </tr></thead>
              <tbody>
                {idx.length === 0 && <tr><td colSpan={per ? 8 : maq ? 7 : 10} className="empty">Sin registros.</td></tr>}
                {idx.map(([x, i]) => (
                  <tr key={x.id ?? `n${i}`}>
                    <td><input className="no-print" type="date" value={x.fecha ?? ''} onChange={e => cambiar(i, 'fecha', e.target.value)} aria-label="Fecha" /><P t={fdate(x.fecha)} /></td>
                    {per ? <>
                      <td><input className="no-print" list="crNombres" value={x.descripcion} onChange={e => cambiar(i, 'descripcion', e.target.value)} aria-label="Nombre y apellido" /><P t={x.descripcion} /></td>
                      <td><input className="no-print" list="crCargos" value={x.cargo ?? ''} onChange={e => cambiar(i, 'cargo', e.target.value)} aria-label="Cargo" /><P t={x.cargo} /></td>
                      <td><Num v={x.costo_unitario} on={v => cambiar(i, 'costo_unitario', v)} l="Costo por día" /></td>
                      <td><Num v={x.horas_extra} on={v => cambiar(i, 'horas_extra', v)} l="Horas extra" /></td>
                      <td><Num v={x.costo_he} on={v => cambiar(i, 'costo_he', v)} l="Costo horas extra" /></td>
                    </> : maq ? <>
                      <td><input className="no-print" value={x.descripcion} onChange={e => cambiar(i, 'descripcion', e.target.value)} placeholder="Ej.: MÁQUINA DE TERMOFUSIÓN 500MM" aria-label="Máquina o equipo" /><P t={x.descripcion} /></td>
                      <td><input className="no-print" list="crProv" value={x.proveedor ?? ''} onChange={e => cambiar(i, 'proveedor', e.target.value)} aria-label="Proveedor" /><P t={x.proveedor} /></td>
                      <td><Num v={x.cantidad} on={v => cambiar(i, 'cantidad', v)} l="Días u horas" /></td>
                      <td><Num v={x.costo_unitario} on={v => cambiar(i, 'costo_unitario', v)} l="Costo unitario" /></td>
                    </> : <>
                      <td><input className="no-print" value={x.ruc ?? ''} maxLength={11} inputMode="numeric" onChange={e => cambiar(i, 'ruc', e.target.value.replace(/\D/g, ''))} aria-label="RUC" /><P t={x.ruc} /></td>
                      <td><select className="no-print" value={x.comprobante ?? ''} onChange={e => cambiar(i, 'comprobante', e.target.value)} aria-label="Comprobante"><option value="">—</option>{COMPROBANTES.map(c => <option key={c}>{c}</option>)}</select><P t={x.comprobante} /></td>
                      <td><input className="no-print" value={x.numero ?? ''} onChange={e => cambiar(i, 'numero', e.target.value)} placeholder="F001-…" aria-label="Número de comprobante" /><P t={x.numero} /></td>
                      <td><input className="no-print" list="crProv" value={x.proveedor ?? ''} onChange={e => cambiar(i, 'proveedor', e.target.value)} aria-label="Proveedor" /><P t={x.proveedor} /></td>
                      <td><input className="no-print" value={x.descripcion} onChange={e => cambiar(i, 'descripcion', e.target.value)} aria-label="Descripción" /><P t={x.descripcion} /></td>
                      <td><Num v={x.cantidad} on={v => cambiar(i, 'cantidad', v)} l="Cantidad" /></td>
                      <td><Num v={x.costo_unitario} on={v => cambiar(i, 'costo_unitario', v)} l="Costo unitario" /></td>
                    </>}
                    <td className="num"><b>{money(montoDe(x))}</b></td>
                    {puede && <td className="no-print"><button className="btn sm ghost danger" onClick={() => quitar(i)} aria-label="Quitar fila">✕</button></td>}
                  </tr>))}
              </tbody>
              <tfoot><tr><td colSpan={per ? 6 : maq ? 5 : 8} className="num"><b>TOTAL S/</b></td><td className="num"><b>{money(tot[rubro])}</b></td>{puede && <td className="no-print" />}</tr></tfoot>
            </table></div>
            {puede && <div className="toolbar no-print" style={{ marginTop: 8 }}>
              <button className="btn sm" onClick={() => agregar(rubro)}>+ Agregar fila</button>
              {per && <button className="btn sm" onClick={copiarDia} title="Copia las personas del último día con la fecha siguiente">Repetir equipo del día siguiente</button>}
            </div>}
          </div>)
      })}

      <div className="card cr-res">
        <h2>Utilidad real del servicio</h2>
        <div className="cr-grid">
          {SECCIONES.map(s => <Fragment key={s.rubro}><span>{s.titulo}</span><b>{money(tot[s.rubro])}</b></Fragment>)}
          <span className="sep">Total de costos</span><b className="sep">{money(totalCostos)}</b>
          <span>Gastos administrativos <input className="no-print" type="number" value={gaPct} disabled={!puedeCab} aria-label="Gastos administrativos %"
            onChange={e => { setGaPct(Number(e.target.value) || 0); setCambios(true) }} /><span className="only-print">{gaPct}</span> %</span><b>{money(ga)}</b>
          <span><b>Total de costos con gastos administrativos</b></span><b>{money(costoFinal)}</b>
          <span>Presupuesto del proyecto (sin IGV){usd ? ` · ${money(n(r.venta), 'USD')} × T.C. ${tc}` : ''}</span><b>{money(cotizado)}</b>
          <span>Monto final sin IGV, si fue distinto <input className="no-print" style={{ width: 120 }} type="number" min={0} step="0.01" value={ingresoReal ?? ''} disabled={!puedeCab} aria-label="Monto final del proyecto en soles sin IGV"
            onChange={e => { setIngresoReal(e.target.value === '' ? null : Number(e.target.value)); setCambios(true) }} /></span><b>{ingresoReal == null ? '—' : money(ingresoReal)}</b>
          <span className="big">Utilidad</span><b className="big" style={{ color: utilidad < 0 ? 'var(--bad)' : 'var(--ok)' }}>{money(utilidad)} · {presupuesto ? Math.round(utilidad / presupuesto * 100) : 0}%</b>
        </div>
        <label className="chk no-print" style={{ justifyContent: 'flex-end' }}><input type="checkbox" checked={cerrado} disabled={!puedeCab} onChange={e => { setCerrado(e.target.checked); setCambios(true) }} />El proyecto terminó y sus costos están completos</label>
        {estimadoTotal > 0 && <p className="sub" style={{ marginBottom: 0 }}>
          En la cotización se estimó un costo de <b>{money(estimadoTotal)}</b>{n(r.gastos_adm_pct) ? ` (con ${n(r.gastos_adm_pct)}% de gastos adm.)` : ''}.
          {' '}Diferencia con el real: <b style={{ color: costoFinal > estimadoTotal ? 'var(--bad)' : 'var(--ok)' }}>{costoFinal > estimadoTotal ? '+' : ''}{money(costoFinal - estimadoTotal)}</b>.
        </p>}
        <p className="sub" style={{ marginBottom: 0 }}>Fechas registradas: {[...new Set(filas.map(x => x.fecha).filter(Boolean))].sort().map(fdate).join(', ') || '—'}</p>
      </div>
    </>
  )
}

const Num = ({ v, on, l }: { v: number; on: (v: string) => void; l: string }) =>
  <><NumInput className="no-print" value={v} onValue={on} aria-label={l} /><span className="only-print">{n(v) ? n(v).toLocaleString('es-PE') : '—'}</span></>
/** Texto que se ve al imprimir en lugar del campo editable */
const P = ({ t }: { t: string | null | undefined }) => <span className="only-print">{t || '—'}</span>
