import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePageHead } from '../components/Layout'
import { FichaCliente, fichaDe, fichaNueva, type Ficha } from '../components/FichaCliente'
import { faltaEnFicha } from '../lib/clientes'
import { traerTodo } from '../lib/data'
import { useQuery } from '../lib/useQuery'
import { useAuth } from '../lib/auth'
import { fdate, money } from '../lib/format'
import type { ClienteResumen, Contacto, Direccion } from '../lib/types'

export function Clientes() {
  usePageHead('Clientes', [{ label: 'Comercial y ventas' }])
  const nav = useNavigate()
  const { puedeEditar } = useAuth()
  const [q, setQ] = useState('')
  const [ed, setEd] = useState<Ficha | null>(null)
  const [filtro, setFiltro] = useState<'todos' | 'listos' | 'faltan'>('todos')
  const { data, loading, error, reload } = useQuery(async () => {
    const [clientes, contactos, direcciones] = await Promise.all([
      traerTodo<ClienteResumen>('v_clientes_resumen', '*'),
      traerTodo<Contacto>('cliente_contactos', '*', { col: 'ultimo_uso', asc: false }),
      traerTodo<Direccion>('cliente_direcciones', '*', { col: 'ultimo_uso', asc: false }),
    ])
    return { clientes, contactos, direcciones }
  }, [])

  const falta = useMemo(() => new Map((data?.clientes ?? []).map(c => [c.id, faltaEnFicha(c, data!.contactos, data!.direcciones)])), [data])
  const L = useMemo(() => {
    const ql = q.toLowerCase()
    const conContacto = new Set(ql ? (data?.contactos ?? []).filter(x => `${x.nombre} ${x.correo ?? ''} ${x.telefono ?? ''}`.toLowerCase().includes(ql)).map(x => x.cliente_id) : [])
    return (data?.clientes ?? []).filter(c => !ql || conContacto.has(c.id) || c.razon_social.toLowerCase().includes(ql) || (c.ruc || '').includes(ql) || (c.dni || '').includes(ql))
      .filter(c => filtro === 'todos' || (filtro === 'listos') === !falta.get(c.id)?.length)
      .sort((a, b) => Number(b.venta_pen) - Number(a.venta_pen) || a.razon_social.localeCompare(b.razon_social))
  }, [data, q, filtro, falta])
  const porCompletar = [...falta.values()].filter(x => x.length).length

  const abrir = (c: ClienteResumen) => setEd(fichaDe(c, data?.contactos ?? [], data?.direcciones ?? []))

  return (
    <>
      <div className="toolbar">
        <input className="grow" placeholder="Buscar cliente, RUC, DNI o contacto" value={q} onChange={e => setQ(e.target.value)} aria-label="Buscar cliente" />
        <select style={{ width: 'auto' }} value={filtro} onChange={e => setFiltro(e.target.value as typeof filtro)} aria-label="Datos de la ficha"><option value="todos">Todos</option><option value="listos">Con datos completos</option><option value="faltan">Con datos por completar</option></select>
        {puedeEditar && <button className="btn pri" onClick={() => setEd(fichaNueva())}>+ Registrar cliente</button>}
      </div>
      {porCompletar > 0 && <div className="hint">A {porCompletar} clientes les faltan datos. Complétalos una vez: al cotizar bastará digitar su RUC o DNI.</div>}
      {error && <div className="err">{error}</div>}
      <div className="card" style={{ padding: 0 }}><div className="tw"><table>
        <thead><tr><th>Cliente</th><th>RUC / DNI</th><th>Ficha</th><th>Condición de pago</th><th className="num">Cotizaciones</th><th className="num">Aceptadas</th><th className="num">Venta (S/)</th><th>Última</th><th>Tarifas</th>{puedeEditar && <th />}</tr></thead>
        <tbody>
          {loading && <tr><td colSpan={10} className="empty">Cargando…</td></tr>}
          {L.map(c => (
            <tr key={c.id} className="click" onClick={() => nav(`/cotizaciones?q=${encodeURIComponent(c.razon_social)}&anio=`)}>
              <td className="cli">{c.razon_social}{c.tipo_persona === 'NATURAL' && <> <span className="pill p-info">Persona natural</span></>}</td>
              <td className="sub">{c.ruc ? c.ruc : c.dni ? `DNI ${c.dni}` : 'Falta RUC'}</td><td>{falta.get(c.id)?.length ? <span className="pill p-warn" title={`Falta: ${falta.get(c.id)!.join(', ')}`}>{falta.get(c.id)!.length === 1 ? `Falta ${falta.get(c.id)![0]}` : `Faltan ${falta.get(c.id)!.length} datos`}</span> : <span className="pill p-ok">Completa</span>}</td><td className="sub">{c.condicion_pago || '—'}</td>
              <td className="num">{c.cotizaciones}</td><td className="num">{c.aceptadas}</td><td className="num">{Number(c.venta_pen) ? money(Number(c.venta_pen)) : '—'}</td>
              <td>{fdate(c.ultima_cotizacion)}</td>
              <td>{(c.servicios_tarifa || []).map(s => <span key={s} className="pill p-mute" style={{ marginRight: 4 }}>{s === 'CAMION GRUA' ? 'GRÚA' : s === 'RETROEXCAVADORA' ? 'RETRO' : s}</span>)}</td>
              {puedeEditar && <td style={{ whiteSpace: 'nowrap' }}><button className="btn sm" onClick={e => { e.stopPropagation(); abrir(c) }}>Editar</button>{' '}<button className="btn sm" onClick={e => { e.stopPropagation(); nav(`/cotizaciones/nueva?cliente=${c.id}`) }}>Cotizar</button></td>}
            </tr>))}
        </tbody>
      </table></div></div>
      {ed && <FichaCliente key={ed.id || 'nueva'} inicial={ed} clientes={data?.clientes ?? []} conCotizar onCerrar={() => setEd(null)}
        onAbrirOtro={id => { const c = data?.clientes.find(x => x.id === id); if (c) abrir(c) }}
        onGuardado={(id, cotizar) => { setEd(null); if (cotizar) nav(`/cotizaciones/nueva?cliente=${id}`); else reload() }} />}
    </>
  )
}
