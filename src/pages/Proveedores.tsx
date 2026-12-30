import { useMemo, useState } from 'react'
import { usePageHead } from '../components/Layout'
import { DatosContacto, ProveedorForm } from '../components/Proveedores'
import { useAuth } from '../lib/auth'
import { fdate, money, n } from '../lib/format'
import { migracionFaltante, puedeMant, traerMant, type Proveedor } from '../lib/mantenimiento'
import { useQuery } from '../lib/useQuery'
import '../mantenimiento.css'

export function Proveedores() {
  usePageHead('Proveedores', [{ label: 'Mantenimiento y activos' }])
  const { perfil } = useAuth(), puede = puedeMant(perfil?.rol)
  const { data, loading, error, reload } = useQuery(async () => (puede ? traerMant() : null), [puede])
  const [busca, setBusca] = useState(''), [ver, setVer] = useState('activos'), [ab, setAb] = useState<{ p?: Proveedor } | null>(null)
  const filas = useMemo(() => {
    if (!data) return []
    const vivos = new Set(data.mants.filter(m => m.estado !== 'ANULADO').map(m => m.id))
    return data.provs.map(p => {
      const c = data.movs.filter(m => m.tipo === 'COMPRA' && m.proveedor_id === p.id), g = data.compras.filter(x => x.proveedor_id === p.id && vivos.has(x.mantenimiento_id)), t = data.mants.filter(m => m.taller_id === p.id && m.estado !== 'ANULADO')
      const fechas = [...c.map(m => m.fecha), ...g.map(x => x.fecha ?? ''), ...t.map(m => m.fecha)].filter(Boolean).sort()
      return { p, reps: data.reps.filter(r => r.proveedor_id === p.id && r.activo), monto: c.reduce((s, m) => s + n(m.cantidad) * n(m.costo_unitario), 0) + g.reduce((s, x) => s + n(x.cantidad) * n(x.costo_unitario), 0) + t.reduce((s, m) => s + n(m.costo_taller), 0), ult: fechas[fechas.length - 1] }
    }).sort((a, b) => b.monto - a.monto || a.p.razon_social.localeCompare(b.p.razon_social))
  }, [data])
  if (!puede) return <div className="err">Solo gerencia, administración y operaciones pueden ver los proveedores.</div>
  if (loading && !data) return <div className="loading">Cargando proveedores…</div>
  if (error && !data) return <div className="err">{error}{migracionFaltante(error) && <> Falta ejecutar <b>supabase/migrations/{migracionFaltante(error)}</b> en Supabase.</>}</div>
  const falta = (p: Proveedor) => !p.ruc || (!p.telefono && !p.correo), q = busca.trim().toLowerCase(), inc = filas.filter(f => f.p.activo && falta(f.p)).length
  const lista = filas.filter(({ p, reps }) => (ver === 'baja' ? !p.activo : p.activo && (ver !== 'faltan' || falta(p))) && (!q || `${p.razon_social} ${p.ruc ?? ''} ${p.contacto ?? ''} ${p.rubro ?? ''} ${reps.map(r => r.nombre).join(' ')}`.toLowerCase().includes(q)))
  return (
    <>
      <div className="toolbar"><input className="grow" placeholder="Buscar por empresa, RUC, contacto o repuesto que vende" value={busca} onChange={e => setBusca(e.target.value)} aria-label="Buscar proveedor" />
        <select style={{ width: 'auto' }} value={ver} onChange={e => setVer(e.target.value)} aria-label="Mostrar"><option value="activos">Todos</option><option value="faltan">Con datos por completar</option><option value="baja">Ya no se usan</option></select>
        <button className="btn pri" onClick={() => setAb({})}>+ Proveedor</button></div>
      {inc > 0 && <div className="hint">A {inc} {inc === 1 ? 'proveedor le falta' : 'proveedores les falta'} el RUC o un medio de contacto.</div>}
      <div className="card"><div className="tw"><table className="mt-t"><thead><tr><th>Empresa</th><th>Contacto</th><th>Qué le compramos</th><th className="num">Comprado</th><th>Última vez</th><th /></tr></thead><tbody>
        {lista.map(({ p, reps, monto, ult }) => <tr key={p.id}><td><div className="cli">{p.razon_social}</div><div className="sub">{p.ruc ? `RUC ${p.ruc}` : <span className="pill p-warn">Falta RUC</span>}</div></td><td><DatosContacto p={p} />{p.direccion && <div className="sub">{p.direccion}</div>}</td>
          <td>{p.rubro}<div className="sub">{reps.slice(0, 4).map(r => r.nombre).join(', ')}{reps.length > 4 && ` y ${reps.length - 4} más`}</div>{p.nota && <div className="sub">{p.nota}</div>}</td><td className="num">{money(monto)}</td><td>{ult ? fdate(ult) : '—'}</td><td className="num"><button className="btn sm" onClick={() => setAb({ p })}>Editar</button></td></tr>)}
        {!lista.length && <tr><td colSpan={6} className="empty">{filas.length ? 'No hay proveedores con estos filtros.' : 'Todavía no hay proveedores registrados.'}</td></tr>}</tbody></table></div></div>
      {ab && <ProveedorForm prov={ab.p} provs={data!.provs} onCerrar={() => setAb(null)} onGuardado={() => { setAb(null); reload() }} />}
    </>
  )
}
