import { useMemo, useState } from 'react'
import { usePageHead, useUi } from '../components/Layout'
import { Dialogo } from '../components/Dialogo'
import { CampoProveedor, DatosContacto, provDe, provPendiente } from '../components/Proveedores'
import { NumInput } from '../components/NumInput'
import { useAuth } from '../lib/auth'
import { descargarXlsx } from '../lib/excel'
import { fdate, hoyISO, money, n } from '../lib/format'
import { bajoMinimo, cant, CATEGORIAS, DOCS, migracionFaltante, puedeMant, traerMant, unid, UNIDADES_REP, type DatosMant, type Repuesto } from '../lib/mantenimiento'
import { supabase } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import '../mantenimiento.css'

const MOV = { INICIAL: 'Stock inicial', COMPRA: 'Compra', SALIDA: 'Salida a equipo', DEVOLUCION: 'Devolución', CONTEO: 'Conteo' }
type Abierto = { k: 'ficha'; r?: Repuesto } | { k: 'compra'; r?: Repuesto } | { k: 'kardex'; r: Repuesto } | null
export function Repuestos() {
  usePageHead('Almacén de repuestos', [{ label: 'Mantenimiento y activos' }])
  const { perfil } = useAuth(), puede = puedeMant(perfil?.rol)
  const { data, loading, error, reload } = useQuery(async () => (puede ? traerMant() : null), [puede])
  const [busca, setBusca] = useState(''), [cat, setCat] = useState(''), [ver, setVer] = useState('activos'), [ab, setAb] = useState<Abierto>(null)
  const provs = data?.provs ?? [], prov = (r: Repuesto) => provs.find(p => p.id === r.proveedor_id)
  const todos = useMemo(() => data?.reps ?? [], [data]), q = busca.trim().toLowerCase()
  const lista = todos.filter(r => (ver === 'retirados' ? !r.activo : r.activo && (ver !== 'bajos' || bajoMinimo(r))) && (!cat || r.categoria === cat) && (!q || `${r.codigo} ${r.nombre} ${r.numero_parte ?? ''} ${r.compatible ?? ''} ${prov(r)?.razon_social ?? ''} ${prov(r)?.ruc ?? ''}`.toLowerCase().includes(q)))
  if (!puede) return <div className="err">Solo gerencia, administración y operaciones pueden ver el almacén.</div>
  if (loading && !data) return <div className="loading">Cargando almacén…</div>
  if (error && !data) return <div className="err">{error}{migracionFaltante(error) && <> Falta ejecutar <b>supabase/migrations/{migracionFaltante(error)}</b> en Supabase.</>}</div>
  const act = todos.filter(r => r.activo), bajos = act.filter(bajoMinimo), valor = act.reduce((s, r) => s + n(r.stock) * n(r.costo_promedio), 0), mes = hoyISO().slice(0, 7), delMes = (data?.movs ?? []).filter(m => m.fecha.startsWith(mes))
  const comprado = delMes.filter(m => m.tipo === 'COMPRA').reduce((s, m) => s + n(m.cantidad) * n(m.costo_unitario), 0), usado = delMes.filter(m => m.mantenimiento_id).reduce((s, m) => s - n(m.cantidad) * n(m.costo_unitario), 0)
  const hecho = () => { setAb(null); reload() }
  const excel = () => descargarXlsx(`Almacen de repuestos ${hoyISO()}.xlsx`, [{ nombre: 'Stock', formatos: ['texto', 'texto', 'texto', 'texto', 'texto', 'texto', 'entero', 'entero', 'monto', 'monto', 'texto', 'texto', 'texto', 'texto'],
    filas: [['CÓDIGO', 'REPUESTO', 'CATEGORÍA', 'N° DE PARTE', 'UBICACIÓN', 'UNIDAD', 'STOCK', 'MÍNIMO', 'COSTO PROMEDIO S/', 'VALOR S/', 'EMPRESA', 'RUC', 'CONTACTO', 'TELÉFONO'], ...lista.map(r => [r.codigo, r.nombre, r.categoria, r.numero_parte ?? '', r.ubicacion ?? '', r.unidad, n(r.stock), n(r.stock_minimo), n(r.costo_promedio), Math.round(n(r.stock) * n(r.costo_promedio) * 100) / 100, prov(r)?.razon_social ?? '', prov(r)?.ruc ?? '', prov(r)?.contacto ?? '', prov(r)?.telefono ?? ''])] }])
  return (
    <>
      <div className="toolbar">
        <input className="grow" placeholder="Buscar por nombre, código, N° de parte o proveedor" value={busca} onChange={e => setBusca(e.target.value)} aria-label="Buscar repuesto" />
        <select style={{ width: 'auto' }} value={cat} onChange={e => setCat(e.target.value)} aria-label="Categoría"><option value="">Todas las categorías</option>{CATEGORIAS.map(c => <option key={c}>{c}</option>)}</select>
        <select style={{ width: 'auto' }} value={ver} onChange={e => setVer(e.target.value)} aria-label="Mostrar"><option value="activos">Todo el almacén</option><option value="bajos">Por comprar</option><option value="retirados">Retirados</option></select>
        <button className="btn" onClick={excel} disabled={!lista.length}>Descargar Excel</button><button className="btn" onClick={() => setAb({ k: 'ficha' })}>+ Repuesto</button><button className="btn pri" onClick={() => setAb({ k: 'compra' })} disabled={!act.length}>Registrar compra</button>
      </div>
      <div className="kpis">
        <div className="kpi"><span>Valor del almacén</span><b>{money(valor)}</b><small>{act.length} {act.length === 1 ? 'repuesto' : 'repuestos'}</small></div>
        <div className="kpi"><span>Por comprar</span><b className={bajos.length ? 'neg' : ''}>{bajos.length}</b><small>En el mínimo o agotados</small></div>
        <div className="kpi"><span>Comprado este mes</span><b>{money(comprado)}</b></div>
        <div className="kpi"><span>Usado en equipos este mes</span><b>{money(usado)}</b></div>
      </div>
      <div className="card"><div className="tw"><table className="mt-t"><thead><tr><th>Repuesto</th><th>Proveedor</th><th>Ubicación</th><th className="num">Stock</th><th className="num">Mínimo</th><th className="num">Costo promedio</th><th className="num">Valor</th><th /></tr></thead><tbody>
        {lista.map(r => <tr key={r.id}><td><div className="cli">{r.nombre}</div><div className="sub">{[r.codigo, r.numero_parte && `Parte ${r.numero_parte}`, r.compatible].filter(Boolean).join(' · ')}</div>{r.descontinuado && <span className="pill p-warn">Ya no se fabrica</span>}</td>
          <td>{prov(r) ? <>{prov(r)!.razon_social}<div className="sub">{prov(r)!.ruc && `RUC ${prov(r)!.ruc} · `}<DatosContacto p={prov(r)!} /></div>{r.dias_reposicion != null && <div className="sub">Llega en {r.dias_reposicion} {r.dias_reposicion === 1 ? 'día' : 'días'}</div>}</> : <span className="sub">Sin proveedor</span>}</td><td className="sub">{r.ubicacion || '—'}</td>
          <td className="num"><b className={bajoMinimo(r) ? 'neg' : ''}>{cant(r.stock)}</b> <span className="sub">{unid(r.unidad, r.stock)}</span>{bajoMinimo(r) && <div><span className="pill p-bad">{n(r.stock) ? 'Por comprar' : 'Agotado'}</span></div>}</td><td className="num">{cant(r.stock_minimo)}</td><td className="num">{money(n(r.costo_promedio))}</td><td className="num">{money(n(r.stock) * n(r.costo_promedio))}</td>
          <td style={{ whiteSpace: 'nowrap' }}><button className="btn sm" onClick={() => setAb({ k: 'kardex', r })}>Movimientos</button> <button className="btn sm" onClick={() => setAb({ k: 'ficha', r })}>Editar</button></td></tr>)}
        {!lista.length && <tr><td colSpan={8} className="empty">{todos.length ? 'No hay repuestos con estos filtros.' : 'El almacén está vacío. Empieza con + Repuesto e indica cuántos hay hoy.'}</td></tr>}</tbody></table></div></div>
      {ab?.k === 'ficha' && <FichaRepuesto d={data!} recargar={reload} r={ab.r} onCerrar={() => setAb(null)} onGuardado={hecho} />}
      {ab?.k === 'compra' && <Compra recargar={reload} d={data!} r={ab.r} onCerrar={() => setAb(null)} onGuardado={hecho} />}
      {ab?.k === 'kardex' && <Kardex d={data!} r={todos.find(x => x.id === ab.r.id)!} onCerrar={() => setAb(null)} onComprar={() => setAb({ k: 'compra', r: ab.r })} onGuardado={reload} />}
    </>
  )
}

function FichaRepuesto({ d, r, recargar, onCerrar, onGuardado }: { d: DatosMant; recargar: () => Promise<void>; r?: Repuesto; onCerrar: () => void; onGuardado: () => void }) {
  const { toast } = useUi()
  const [f, setF] = useState({ codigo: r?.codigo ?? '', nombre: r?.nombre ?? '', categoria: r?.categoria ?? 'FILTROS', unidad: r?.unidad ?? 'UNIDAD', numero_parte: r?.numero_parte ?? '', compatible: r?.compatible ?? '', ubicacion: r?.ubicacion ?? '', stock_minimo: n(r?.stock_minimo), stock_inicial: 0, costo_inicial: 0, activo: r?.activo ?? true, dias_reposicion: r?.dias_reposicion == null ? '' : String(r.dias_reposicion), descontinuado: r?.descontinuado ?? false }), [prov, setProv] = useState(() => provDe(d.provs, r?.proveedor_id))
  const [err, setErr] = useState<string | null>(null), [guardando, setGuardando] = useState(false)
  const guardar = async () => {
    if (!f.nombre.trim()) { setErr('Escribe el nombre del repuesto.'); return }
    if (provPendiente(prov)) { setErr(`Registra a ${prov.texto.trim()} como proveedor o elígelo de la lista.`); return }
    if (!f.activo && n(r?.stock) > 0) { setErr('Aún tiene stock. Úsalo o regístralo con un conteo antes de retirarlo.'); return }
    setGuardando(true); setErr(null)
    const { error } = await supabase.rpc('guardar_repuesto', { p: { id: r?.id ?? null, ...f, proveedor_id: prov.id || null } }); setGuardando(false)
    if (error) { setErr(error.message.includes('repuestos_codigo_key') ? 'Ya existe un repuesto con ese código.' : error.message); return }
    toast(r ? 'Repuesto actualizado' : 'Repuesto registrado'); onGuardado()
  }
  const t = (k: 'codigo' | 'nombre' | 'numero_parte' | 'compatible' | 'ubicacion', l: string, ph = '') => <label>{l}<input value={f[k]} placeholder={ph} onChange={e => setF({ ...f, [k]: e.target.value })} /></label>
  return (
    <Dialogo titulo={r ? 'Editar repuesto' : 'Nuevo repuesto'} onCerrar={onCerrar} onGuardar={guardar} guardando={guardando} err={err}>
      {t('nombre', 'Nombre', 'Ej.: filtro de aceite de motor')}
      <div className="mt-g2"><label>Categoría<select value={f.categoria} onChange={e => setF({ ...f, categoria: e.target.value })}>{CATEGORIAS.map(c => <option key={c}>{c}</option>)}</select></label><label>Unidad<select value={f.unidad} onChange={e => setF({ ...f, unidad: e.target.value })}>{UNIDADES_REP.map(c => <option key={c}>{c}</option>)}</select></label>
        {t('codigo', 'Código', 'Automático')}{t('numero_parte', 'N° de parte')}{t('compatible', 'Sirve para', 'Ej.: Retro 02 y 03')}{t('ubicacion', 'Ubicación', 'Ej.: estante A')}
        <label>Stock mínimo<NumInput value={f.stock_minimo} onValue={v => setF({ ...f, stock_minimo: Number(v) || 0 })} /></label></div>
      <CampoProveedor label="Proveedor habitual" valor={prov} provs={d.provs} onCambio={setProv} recargar={recargar} verContacto />
      <div className="mt-g2"><label>Días que demora en llegar<input inputMode="numeric" value={f.dias_reposicion} onChange={e => setF({ ...f, dias_reposicion: e.target.value.replace(/\D/g, '') })} /></label><label className="chk" style={{ alignSelf: 'end' }}><input type="checkbox" checked={f.descontinuado} onChange={e => setF({ ...f, descontinuado: e.target.checked })} />Ya no se fabrica</label></div>
      {!r && <div className="mt-g2"><label>Cantidad que hay hoy<NumInput value={f.stock_inicial} onValue={v => setF({ ...f, stock_inicial: Number(v) || 0 })} /></label><label>Costo por unidad S/<NumInput value={f.costo_inicial} onValue={v => setF({ ...f, costo_inicial: Number(v) || 0 })} /></label></div>}
      {!r && f.stock_inicial > 0 && !f.costo_inicial && <div className="warnbox">Sin el costo, los mantenimientos que usen este stock saldrán más baratos de lo real.</div>}
      {r && <label className="chk"><input type="checkbox" checked={f.activo} onChange={e => setF({ ...f, activo: e.target.checked })} />Se sigue usando</label>}
    </Dialogo>
  )
}

function Compra({ d, r, recargar, onCerrar, onGuardado }: { recargar: () => Promise<void>; d: DatosMant; r?: Repuesto; onCerrar: () => void; onGuardado: () => void }) {
  const { toast } = useUi()
  const [f, setF] = useState({ fecha: hoyISO(), tipo_doc: 'FACTURA', comprobante: '', moneda: 'PEN' as 'PEN' | 'USD', tipo_cambio: 0 }), [prov, setProv] = useState(() => provDe(d.provs, r?.proveedor_id)), [l, setL] = useState([{ repuesto_id: r?.id ?? '', cantidad: 1, costo: 0 }])
  const [err, setErr] = useState<string | null>(null), [guardando, setGuardando] = useState(false)
  const limpio = (s: string | null) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const repetida = !!f.comprobante.trim() && d.movs.some(m => m.tipo === 'COMPRA' && limpio(m.comprobante) === limpio(f.comprobante) && (!prov.id || !m.proveedor_id || m.proveedor_id === prov.id))
  const guardar = async () => {
    const x = l.filter(a => a.repuesto_id)
    if (!x.length) { setErr('Elige al menos un repuesto.'); return }
    if (x.some(a => a.cantidad <= 0 || a.costo <= 0)) { setErr('Indica cantidad y costo de cada repuesto.'); return }
    if (!prov.id) { setErr(provPendiente(prov) ? `Registra a ${prov.texto.trim()} como proveedor o elígelo de la lista.` : 'Indica a quién se le compró.'); return }
    if (f.moneda === 'USD' && f.tipo_cambio <= 0) { setErr('Indica el tipo de cambio.'); return }
    if (!f.fecha || f.fecha > hoyISO()) { setErr('Revisa la fecha: no puede ser futura.'); return }
    setGuardando(true); setErr(null)
    const { error } = await supabase.rpc('ingresar_compra', { p: { ...f, proveedor_id: prov.id, comprobante: f.comprobante.trim().toUpperCase(), lineas: x } }); setGuardando(false)
    if (error) { setErr(error.message); return }
    toast('Compra ingresada al almacén'); onGuardado()
  }
  const set = (i: number, x: Partial<(typeof l)[0]>) => setL(a => a.map((y, j) => (j === i ? { ...y, ...x } : y)))
  return (
    <Dialogo ancho titulo="Registrar compra" onCerrar={onCerrar} onGuardar={guardar} guardando={guardando} err={err} texto="Ingresar al almacén">
      <CampoProveedor valor={prov} provs={d.provs} onCambio={setProv} recargar={recargar} verContacto />
      <div className="mt-g4"><label>Fecha<input type="date" value={f.fecha} max={hoyISO()} onChange={e => setF({ ...f, fecha: e.target.value })} /></label><label>Documento<select value={f.tipo_doc} onChange={e => setF({ ...f, tipo_doc: e.target.value })}>{DOCS.map(x => <option key={x}>{x}</option>)}</select></label>
        <label className="s2">N° de documento<input value={f.comprobante} placeholder="F001-…" onChange={e => setF({ ...f, comprobante: e.target.value })} /></label>
        <label>Moneda<select value={f.moneda} onChange={e => setF({ ...f, moneda: e.target.value as 'PEN' | 'USD' })}><option value="PEN">Soles</option><option value="USD">Dólares</option></select></label>{f.moneda === 'USD' && <label>Tipo de cambio<NumInput value={f.tipo_cambio} onValue={v => setF({ ...f, tipo_cambio: Number(v) || 0 })} /></label>}</div>
      {repetida && <div className="warnbox">Ese comprobante ya tiene una compra registrada. Verifica que no sea la misma.</div>}
      <div className="mt-lineas"><div className="mt-linea com cab"><span>Repuesto</span><span className="num">Cantidad</span><span className="num">Costo unit. {f.moneda === 'USD' ? 'US$' : 'S/'}</span><span className="num">Subtotal</span><span /></div>
        {l.map((x, i) => <div key={i} className="mt-linea com"><select value={x.repuesto_id} onChange={e => set(i, { repuesto_id: e.target.value })} aria-label="Repuesto comprado"><option value="">Elige…</option>{d.reps.filter(a => a.activo && (a.id === x.repuesto_id || !l.some(b => b.repuesto_id === a.id))).map(a => <option key={a.id} value={a.id}>{a.nombre} ({unid(a.unidad, 2)})</option>)}</select>
          <NumInput value={x.cantidad} aria-label="Cantidad" onValue={v => set(i, { cantidad: Number(v) || 0 })} /><NumInput value={x.costo} aria-label="Costo unitario" onValue={v => set(i, { costo: Number(v) || 0 })} /><span className="num">{money(x.cantidad * x.costo, f.moneda)}</span><button type="button" className="btn sm ghost danger" aria-label="Quitar línea" onClick={() => setL(a => a.filter((_, j) => j !== i))}>✕</button></div>)}
        <div><button type="button" className="btn sm" onClick={() => setL(a => [...a, { repuesto_id: '', cantidad: 1, costo: 0 }])}>+ Otra línea</button></div></div>
      <div className="mt-tot"><span className="sub">Registra siempre los costos con el mismo criterio, sin IGV.</span><span className="grow" /><div><span className="sub">Total en soles</span><b>{money(l.reduce((s, x) => s + x.cantidad * x.costo, 0) * (f.moneda === 'USD' ? f.tipo_cambio : 1))}</b></div></div>
    </Dialogo>
  )
}

function Kardex({ d, r, onCerrar, onComprar, onGuardado }: { d: DatosMant; r: Repuesto; onCerrar: () => void; onComprar: () => void; onGuardado: () => void }) {
  const { toast } = useUi(), movs = d.movs.filter(m => m.repuesto_id === r.id)
  const [conteo, setConteo] = useState(false), [real, setReal] = useState(''), [nota, setNota] = useState(''), [err, setErr] = useState<string | null>(null), [guardando, setGuardando] = useState(false)
  const dif = real === '' ? null : Number(real) - n(r.stock)
  const guardar = async () => {
    if (real === '') { setErr('Escribe la cantidad contada.'); return }
    if (!dif) { setErr('Coincide con el sistema: no hay nada que corregir.'); return }
    if (!nota.trim()) { setErr('Explica el motivo de la diferencia.'); return }
    setGuardando(true); setErr(null)
    const { error } = await supabase.rpc('registrar_conteo', { p: { repuesto_id: r.id, cantidad: real, nota } }); setGuardando(false)
    if (error) { setErr(error.message); return }
    toast('Stock corregido'); setConteo(false); setReal(''); setNota(''); onGuardado()
  }
  return (
    <Dialogo ancho sigue titulo={r.nombre} onCerrar={onCerrar} onGuardar={conteo ? guardar : undefined} guardando={guardando} err={err} texto="Corregir stock"
      extra={!conteo && r.activo && <><button type="button" className="btn" onClick={() => setConteo(true)}>Corregir por conteo</button><button type="button" className="btn" onClick={onComprar}>Registrar compra</button></>}>
      <p style={{ margin: 0 }}>Hay <b>{cant(r.stock)} {unid(r.unidad, r.stock)}</b> a un costo promedio de <b>{money(n(r.costo_promedio))}</b>.</p>
      {conteo && <div className="mt-g2"><label>Cantidad contada<input inputMode="decimal" autoFocus value={real} onChange={e => /^\d*\.?\d*$/.test(e.target.value) && setReal(e.target.value)} />{dif != null && dif !== 0 && <small className={dif < 0 ? 'neg' : 'pos'}>{dif > 0 ? 'Sobran' : 'Faltan'} {cant(Math.abs(dif))}</small>}</label><label>Motivo<input value={nota} onChange={e => setNota(e.target.value)} placeholder="Ej.: conteo de fin de mes" /></label></div>}
      <div className="tw mt-alto"><table className="mt-t"><thead><tr><th>Fecha</th><th>Movimiento</th><th>Detalle</th><th className="num">Cantidad</th><th className="num">Costo unit.</th><th className="num">Saldo</th></tr></thead><tbody>
        {movs.map(m => { const o = d.mants.find(x => x.id === m.mantenimiento_id); return <tr key={m.id}><td>{fdate(m.fecha)}</td><td>{MOV[m.tipo]}</td><td className="sub">{o ? `${o.codigo} · ${o.equipo}` : [m.proveedor, m.tipo_doc, m.comprobante].filter(Boolean).join(' · ')}{m.nota ? ` ${o || m.proveedor ? '· ' : ''}${m.nota}` : ''}</td><td className="num"><b className={n(m.cantidad) < 0 ? 'neg' : 'pos'}>{n(m.cantidad) > 0 ? '+' : ''}{cant(m.cantidad)}</b></td><td className="num">{money(n(m.costo_unitario))}</td><td className="num">{cant(m.saldo)}</td></tr> })}
        {!movs.length && <tr><td colSpan={6} className="empty">Sin movimientos.</td></tr>}</tbody></table></div>
    </Dialogo>
  )
}
