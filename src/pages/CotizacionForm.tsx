import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { usePageHead, useUi } from '../components/Layout'
import { FichaCliente, fichaDe, fichaNueva, contactoVacio, type Ficha } from '../components/FichaCliente'
import { mismoDocumento } from '../lib/clientes'
import { Combo } from '../components/Combo'
import { NumInput } from '../components/NumInput'
import { supabase } from '../lib/supabase'
import { traerTodo } from '../lib/data'
import { ok, useQuery } from '../lib/useQuery'
import { useAuth } from '../lib/auth'
import { ASESORES, COND_DEF, COSTO_CAT, DETR_DEF, DETR_TXT, GRUPOS_SERVICIO, MOTIVOS, SERVICIOS, UNIDADES, UTIL_DEF } from '../lib/catalogos'
import { correoValido, hoyISO, money, n, rucValido } from '../lib/format'
import { montoItem, notaItem } from '../lib/types'
import type { Bloque, Cliente, Contacto, Costo, Cotizacion, Direccion, Item, Linea, Plantilla, Tarifa } from '../lib/types'

type Modo = 'nueva' | 'editar' | 'version'
/** Ítem general de una cotización de servicio. auto = el precio sigue al sugerido (costo + utilidad). */
type Grupo = { descripcion: string; detalle: Linea[]; utilidad_pct: number; costo_en_soles: boolean; precio_unitario: number; auto: boolean; nota?: string }
const lineaVacia = (u = 0): Linea => ({ cantidad: 1, descripcion: '', veces: 1, costo_unitario: 0, utilidad_pct: u })
// Cantidad que ve el cliente: personal y máquinas suelen ir con 1 (los días son internos); suministros con su cantidad real
type CantCli = 'REAL' | 'UNO' | 'NINGUNA'
const CANT_DEF = (g: string): CantCli => (/PERSONAL|ALQUILER|MAQUIN/i.test(g) ? 'UNO' : 'REAL')
const cantVal = (m: CantCli) => (m === 'UNO' ? 1 : m === 'NINGUNA' ? 0 : null)
const modoCant = (g: Grupo): CantCli => { const v = g.detalle.find(l => l.tipo !== 'TEXTO')?.cant_cliente; return v === 1 ? 'UNO' : v === 0 ? 'NINGUNA' : 'REAL' }
const lineaEn = (l: Linea, m: CantCli): Linea => ({ ...l, cant_cliente: cantVal(m) })
const BLOQUE_MARC = 'LA EMPRESA MARC BRINDARÁ LO SIGUIENTE'
const textoLibre = (t = ''): Linea => ({ tipo: 'TEXTO', cantidad: 0, descripcion: t, veces: 0, costo_unitario: 0, utilidad_pct: 0, cant_cliente: 0 })
// Traslado: RECOJO y ENTREGA como texto libre + un renglón interno para el costo (no sale al cliente)
const grupoTraslado = (): Grupo => ({
  descripcion: 'TRASLADO', utilidad_pct: 0, costo_en_soles: true, precio_unitario: 0, auto: false,
  detalle: [textoLibre('RECOJO\n\nDirección: '), textoLibre('ENTREGA\n\nDirección: '),
    { cantidad: 1, descripcion: 'COSTO DEL RECORRIDO (interno)', veces: 1, costo_unitario: 0, utilidad_pct: 0, oculto: true, cant_cliente: 0 }],
})
const grupoNuevo = (g = ''): Grupo => ({ descripcion: g, detalle: [lineaEn(lineaVacia(UTIL_DEF(g)), CANT_DEF(g))], utilidad_pct: UTIL_DEF(g), costo_en_soles: true, precio_unitario: 0, auto: true })
const costoLinea = (l: Linea) => (l.tipo ? 0 : n(l.cantidad) * n(l.veces) * n(l.costo_unitario))
const lineaNota = (t: string): Linea => ({ tipo: 'NOTA', cantidad: 0, descripcion: t, veces: 0, costo_unitario: 0, utilidad_pct: 0 })
const costoGrupo = (g: Grupo) => g.detalle.reduce((s, l) => s + costoLinea(l), 0)

export function CotizacionForm({ modo }: { modo: Modo }) {
  const { id } = useParams()
  const nav = useNavigate()
  const { toast } = useUi()
  const { puedeEditar } = useAuth()

  const maestros = useQuery(async () => {
    const [clientes, tarifas, contactos, direcciones] = await Promise.all([
      traerTodo<Cliente>('clientes', 'id,razon_social,ruc,dni,tipo_persona,direccion,rubro,condicion_pago,contacto,telefono,correo', { col: 'razon_social' }),
      traerTodo<Tarifa>('tarifas', '*'),
      traerTodo<Contacto>('cliente_contactos', '*', { col: 'ultimo_uso', asc: false }),
      traerTodo<Direccion>('cliente_direcciones', '*', { col: 'ultimo_uso', asc: false }),
    ])
    return { clientes, tarifas, contactos, direcciones }
  }, [])
  const base = useQuery(async () => {
    if (modo === 'nueva' || !id) return null
    const [c, it, co] = await Promise.all([
      supabase.from('v_cotizaciones').select('*').eq('id', id).single(),
      supabase.from('cotizacion_items').select('*').eq('cotizacion_id', id).order('orden'),
      supabase.from('cotizacion_costos').select('*').eq('cotizacion_id', id),
    ])
    return { cot: ok(c) as Cotizacion, items: ok(it) as Item[], costos: ok(co) as Costo[] }
  }, [id, modo])

  const titulo = modo === 'nueva' ? 'Nueva cotización' : modo === 'editar' ? `Editar ${base.data?.cot.numero ?? ''}` : `Nueva versión de ${base.data?.cot.numero ?? ''}`
  usePageHead(titulo, [{ label: 'Comercial y ventas' }, { label: 'Cotizaciones', to: '/cotizaciones' }])

  if (!puedeEditar) return <div className="card">Tu usuario no tiene permiso para registrar cotizaciones.</div>
  // Al recargar los clientes tras editar una ficha no se desmonta el formulario
  if ((maestros.loading && !maestros.data) || base.loading) return <div className="loading">Cargando…</div>
  if ((maestros.error && !maestros.data) || base.error) return <div className="err">{maestros.error || base.error}</div>
  return <Formulario modo={modo} clientes={maestros.data!.clientes} tarifas={maestros.data!.tarifas} contactos={maestros.data!.contactos} direcciones={maestros.data!.direcciones} base={base.data} recargarClientes={maestros.reload}
    onSaved={(nid, num) => { toast(modo === 'editar' ? 'Cotización actualizada' : `Cotización ${num} registrada`); nav(`/cotizaciones/${nid}`) }} />
}

function Formulario({ modo, clientes, tarifas, contactos, direcciones, base, recargarClientes, onSaved }: {
  modo: Modo; clientes: Cliente[]; tarifas: Tarifa[]; contactos: Contacto[]; direcciones: Direccion[]
  base: { cot: Cotizacion; items: Item[]; costos: Costo[] } | null
  recargarClientes: () => Promise<void>
  onSaved: (id: string, numero: string) => void
}) {
  const c0 = base?.cot
  // Borrador automático: lo digitado se guarda en el navegador y se recupera al volver.
  const claveBorrador = `marc_borrador_${modo}_${c0?.id ?? 'nueva'}`
  const [borrador] = useState<{ f?: object; items?: (Item & { nota?: string })[]; grupos?: Grupo[]; costos?: Costo[]; dpManual?: number | null } | null>(() => { try { return JSON.parse(localStorage.getItem(claveBorrador) || 'null') } catch { return null } })
  const [f, setF] = useState(() => { const ini = {
    fecha: modo === 'editar' && c0 ? c0.fecha : hoyISO(),
    asesor: c0?.asesor || ASESORES[0], motivo_contacto: c0?.motivo_contacto || MOTIVOS[0],
    cliente: c0?.cliente || '', ruc: c0?.ruc || '', direccion: c0?.direccion || '', sede: c0?.sede || '', contacto: c0?.contacto || '', correo: c0?.correo || '', telefono: c0?.telefono || '',
    servicio: c0?.servicio || 'RETROEXCAVADORA', tipo_comprobante: c0?.tipo_comprobante || 'FACTURADO', moneda: c0?.moneda || 'PEN',
    tipo_cambio: c0?.tipo_cambio ?? 3.75, validez_dias: c0?.validez_dias ?? 7, descripcion: c0?.descripcion || '',
    mostrar_detalle: c0?.mostrar_detalle ?? true, condiciones: c0?.condiciones || COND_DEF, gastos_adm_pct: c0?.gastos_adm_pct ?? 10,
    plantilla: (c0?.plantilla || 'ALQUILER') as Plantilla, asunto: c0?.asunto || '', descripcion_trabajo: c0?.descripcion_trabajo || '',
    bloques: (c0?.bloques ?? []).map(b => ({ ...b })) as Bloque[],
    cliente_brinda: c0?.cliente_brinda || '', mostrar_precio_unit: c0?.mostrar_precio_unit ?? true, con_firma: c0?.con_firma ?? true,
  }; return { ...ini, ...((borrador?.f ?? {}) as Partial<typeof ini>) } })
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF(s => ({ ...s, [k]: v }))
  const esServ0 = c0?.plantilla === 'SERVICIO'
  const [grupos, setGrupos] = useState<Grupo[]>(() => borrador?.grupos ?? (esServ0 && base?.items.length
    ? base.items.map(x => ({ descripcion: x.descripcion, nota: notaItem(x), detalle: (x.detalle ?? []).filter(l => l.tipo !== 'NOTA').map(l => ({ ...l, utilidad_pct: n(l.utilidad_pct ?? x.utilidad_pct ?? 0) })),
        utilidad_pct: n(x.utilidad_pct ?? 0), costo_en_soles: x.costo_en_soles ?? true, precio_unitario: n(x.cantidad) * n(x.precio_unitario), auto: false }))
    : ['PERSONAL', 'SUMINISTRO DE ACCESORIOS', 'ALQUILER DE MAQUINARIA'].map(grupoNuevo)))
  const [items, setItems] = useState<(Item & { nota?: string })[]>(() => borrador?.items ?? (base?.items.length && !esServ0 ? base.items.map(x => ({ ...x, nota: notaItem(x) }))
    : c0 ? [{ descripcion: c0.descripcion || '', unidad: 'SERVICIO', cantidad: 1, precio_unitario: Number(c0.venta) }]
      : [{ descripcion: '', unidad: 'HORAS', cantidad: 1, precio_unitario: 0 }]))
  const [costos, setCostos] = useState<Costo[]>(() => (borrador?.costos ?? base?.costos ?? []).map(x => ({ ...x, cantidad: n(x.cantidad ?? 1), costo_unitario: n(x.costo_unitario ?? x.monto) })))
  const [dpManual, setDpManual] = useState<number | null>(() => borrador ? (borrador.dpManual ?? null) : modo === 'editar' && c0 ? Number(c0.detraccion_pct) : null)
  const [recuperado, setRecuperado] = useState(!!borrador)
  useEffect(() => {
    const digitado = f.cliente.trim() || f.descripcion.trim() || f.asunto.trim() || items.some(i => i.descripcion.trim() || n(i.precio_unitario))
      || grupos.some(g => g.detalle.some(l => l.descripcion.trim() || n(l.costo_unitario))) || costos.length
    try {
      if (digitado) localStorage.setItem(claveBorrador, JSON.stringify({ f, items, grupos, costos, dpManual }))
      else localStorage.removeItem(claveBorrador)
    } catch { /* sin espacio */ }
  }, [claveBorrador, f, items, grupos, costos, dpManual])
  const descartarBorrador = () => { localStorage.removeItem(claveBorrador); window.location.reload() }
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  const cli = useMemo(() => clientes.find(c => c.razon_social.toUpperCase() === f.cliente.trim().toUpperCase()), [clientes, f.cliente])
  // --- Ficha del cliente: contactos, direcciones fiscales y sedes ya registrados (el más reciente primero)
  const igual = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase()
  const misContactos = useMemo(() => contactos.filter(c => c.cliente_id === cli?.id), [contactos, cli])
  const misFiscales = useMemo(() => direcciones.filter(d => d.cliente_id === cli?.id && d.tipo === 'FISCAL'), [direcciones, cli])
  const misSedes = useMemo(() => direcciones.filter(d => d.cliente_id === cli?.id && d.tipo === 'SEDE'), [direcciones, cli])
  const contacto = misContactos.find(c => igual(c.nombre, f.contacto))
  const opClientes = useMemo(() => clientes.map(c => ({ id: c.id, texto: c.razon_social, sub: c.ruc ? `RUC ${c.ruc}` : c.dni ? `DNI ${c.dni}` : 'Sin RUC registrado' })), [clientes])
  const opRuc = useMemo(() => clientes.filter(c => c.ruc || c.dni).map(c => ({ id: c.id, texto: (c.ruc || c.dni)!, sub: c.razon_social })), [clientes])
  const opContactos = useMemo(() => misContactos.map(c => ({ id: c.id, texto: c.nombre, sub: [c.cargo, c.telefono, c.correo].filter(Boolean).join(' · ') || 'Sin teléfono ni correo' })), [misContactos])
  const opDe = (l: Direccion[]) => l.map(d => ({ id: d.id, texto: d.direccion }))
  const porDoc = (v: string) => (v.length === 11 || v.length === 8 ? clientes.find(c => c.ruc === v || c.dni === v) ?? clientes.find(c => mismoDocumento(c, v)) : undefined)
  const docNombre = f.ruc.trim().length === 8 ? 'DNI' : 'RUC'
  // El RUC digitado ya es de un cliente distinto al escrito
  const otroDueno = (() => { const d = porDoc(f.ruc.trim()); return d && f.cliente.trim() && d.id !== cli?.id ? d : undefined })()

  const SIN_FICHA = { direccion: '', sede: '', contacto: '', telefono: '', correo: '' }
  /** Trae la ficha. Contacto y sede solo se llenan solos si hay uno; con varios se eligen de la lista. */
  const elegirCliente = (c: Cliente) => {
    const cs = contactos.filter(x => x.cliente_id === c.id), ds = direcciones.filter(x => x.cliente_id === c.id)
    const sedes = ds.filter(x => x.tipo === 'SEDE'), uno = cs.length === 1 ? cs[0] : undefined
    const ficha = {
      ruc: c.ruc || c.dni || '', direccion: c.direccion || ds.find(x => x.tipo === 'FISCAL')?.direccion || '', sede: sedes.length === 1 ? sedes[0].direccion : '',
      contacto: uno?.nombre || '', telefono: (cs.length ? uno?.telefono : c.telefono) || '', correo: (cs.length ? uno?.correo : c.correo) || '',
    }
    const deOtro = !!cli && cli.id !== c.id // al cambiar de cliente no quedan datos del anterior
    setF(s => {
      const b = deOtro ? { ...s, ruc: '', ...SIN_FICHA } : s
      const propio = !b.contacto.trim() || igual(b.contacto, ficha.contacto)
      return { ...b, cliente: c.razon_social, ruc: ficha.ruc || b.ruc, direccion: b.direccion || ficha.direccion, sede: b.sede || ficha.sede,
        contacto: b.contacto || ficha.contacto, telefono: b.telefono || (propio ? ficha.telefono : ''), correo: b.correo || (propio ? ficha.correo : '') }
    })
  }
  const elegirPorId = (id: string) => { const c = clientes.find(x => x.id === id); if (c) elegirCliente(c) }
  const cambiarRuc = (t: string) => {
    const v = t.replace(/\D/g, ''), c = porDoc(v)
    if (c) { elegirCliente(c); if (v.length === 11 && !c.ruc) set('ruc', v); return } // tenía solo DNI: conserva el RUC 10 digitado
    // RUC completo que no es el del cliente elegido: se empieza un cliente nuevo
    const esOtro = v.length === 11 && cli && (cli.ruc ? cli.ruc !== v : cli.dni ? v.slice(2, 10) !== cli.dni : false)
    setF(s => (esOtro ? { ...s, ...SIN_FICHA, ruc: v, cliente: '' } : { ...s, ruc: v }))
  }
  const cambiarCliente = (t: string) => {
    const c = clientes.find(x => igual(x.razon_social, t))
    if (c && c.id !== cli?.id) elegirCliente(c); else set('cliente', t)
  }
  const cambiarContacto = (t: string) => {
    const c = misContactos.find(x => igual(x.nombre, t))
    setF(s => c ? { ...s, contacto: t, telefono: c.telefono || '', correo: c.correo || '' }
      // Si pasa de un contacto registrado a otro nombre, no hereda su teléfono ni su correo
      : { ...s, contacto: t, telefono: contacto && s.telefono === (contacto.telefono || '') ? '' : s.telefono, correo: contacto && s.correo === (contacto.correo || '') ? '' : s.correo })
  }
  // Qué se sumará a la ficha al guardar la cotización
  const novedades = cli ? [
    !cli.ruc && f.ruc.trim().length === 11 && !otroDueno && 'el RUC',
    f.direccion.trim() && !misFiscales.some(d => igual(d.direccion, f.direccion)) && 'la dirección fiscal',
    f.sede.trim() && !misSedes.some(d => igual(d.direccion, f.sede)) && 'la sede',
    f.contacto.trim() && !contacto && `el contacto ${f.contacto.trim()}`,
    contacto && f.telefono.trim() && f.telefono.trim() !== (contacto.telefono || '') && `el teléfono de ${contacto.nombre}`,
    contacto && f.correo.trim() && f.correo.trim() !== (contacto.correo || '') && `el correo de ${contacto.nombre}`,
  ].filter(Boolean) as string[] : []
  // --- Editar o registrar la ficha sin salir de la cotización
  const [ficha, setFicha] = useState<Ficha | null>(null)
  const pendiente = useRef<{ id: string; antes: Ficha | null } | null>(null)
  const abrirFicha = () => {
    if (cli) { setFicha(fichaDe(cli, contactos, direcciones)); return }
    const doc = f.ruc.trim(), nat = doc.length === 8 || doc.startsWith('10')
    setFicha(fichaNueva({ tipo_persona: nat ? 'NATURAL' : 'JURIDICA', razon_social: f.cliente.trim(), ruc: doc.length === 11 ? doc : '', dni: doc.length === 8 ? doc : nat && doc.length === 11 ? doc.slice(2, 10) : '',
      contactos: [{ ...contactoVacio(), nombre: f.contacto, telefono: f.telefono, correo: f.correo }],
      direcciones: [{ id: '', tipo: 'FISCAL', direccion: f.direccion }, ...(f.sede.trim() ? [{ id: '', tipo: 'SEDE' as const, direccion: f.sede }] : [])] }))
  }
  const fichaGuardada = async (id: string) => { pendiente.current = { id, antes: ficha?.id ? ficha : null }; setFicha(null); await recargarClientes() }
  // Con la lista ya actualizada, lleva los cambios de la ficha a esta cotización
  useEffect(() => {
    const p = pendiente.current, c = p && clientes.find(x => x.id === p.id); if (!p || !c) return
    pendiente.current = null
    const cs = contactos.filter(x => x.cliente_id === c.id), ds = direcciones.filter(x => x.cliente_id === c.id), sedes = ds.filter(x => x.tipo === 'SEDE')
    if (!p.antes) { // recién registrado: vale lo que quedó en la ficha
      setF(s => {
        const x = cs.find(k => igual(k.nombre, s.contacto)) ?? (cs.length === 1 ? cs[0] : undefined)
        return { ...s, cliente: c.razon_social, ruc: c.ruc || c.dni || '', direccion: c.direccion || '', sede: sedes.find(d => igual(d.direccion, s.sede))?.direccion ?? (sedes.length === 1 ? sedes[0].direccion : ''),
          contacto: x?.nombre || '', telefono: (cs.length ? x?.telefono : c.telefono) || '', correo: (cs.length ? x?.correo : c.correo) || '' }
      })
      return
    }
    const { contactos: ca, direcciones: da } = p.antes
    const dir = (t: 'FISCAL' | 'SEDE', v: string) => { const a = da.find(d => d.tipo === t && igual(d.direccion, v)); return a ? direcciones.find(d => d.id === a.id)?.direccion ?? '' : v }
    setF(s => {
      const viejo = ca.find(x => igual(x.nombre, s.contacto)), n = viejo ? cs.find(x => x.id === viejo.id) : !s.contacto.trim() && cs.length === 1 ? cs[0] : cs.find(x => igual(x.nombre, s.contacto))
      return { ...s, cliente: c.razon_social, ruc: c.ruc || c.dni || s.ruc, direccion: dir('FISCAL', s.direccion) || c.direccion || '', sede: dir('SEDE', s.sede) || (sedes.length === 1 ? sedes[0].direccion : ''),
        ...(n ? { contacto: n.nombre, telefono: n.telefono || '', correo: n.correo || '' } : viejo ? { contacto: '', telefono: '', correo: '' }
          : { telefono: s.telefono && s.telefono !== p.antes!.telefono ? s.telefono : c.telefono || '', correo: s.correo && s.correo !== p.antes!.correo ? s.correo : c.correo || '' }) }
    })
  }, [clientes, contactos, direcciones]) // eslint-disable-line react-hooks/exhaustive-deps
  // Viene de Clientes → Cotizar. Si hay un borrador de otro cliente no se mezcla: se pregunta.
  const [sp] = useSearchParams()
  const pedido = modo === 'nueva' ? clientes.find(c => c.id === sp.get('cliente')) : undefined
  const choque = !!pedido && !!borrador && !igual(((borrador.f ?? {}) as { cliente?: string }).cliente ?? '', pedido.razon_social)
  useEffect(() => { if (pedido && !choque) elegirCliente(pedido) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const cuenta = (k: number, uno: string, varios: string) => (k ? ` · ${k} ${k === 1 ? uno : varios}` : '')
  const tarifa = cli ? tarifas.find(t => t.cliente_id === cli.id && t.servicio === f.servicio && t.activo) : undefined

  const fact = f.tipo_comprobante === 'FACTURADO'
  const serv = f.plantilla === 'SERVICIO'
  // Costeo de servicio: cada ítem general indica si sus costos están en soles o en la moneda de la cotización.
  const usd = f.moneda === 'USD', tc = n(f.tipo_cambio) || 1
  const enSoles = (g: Grupo) => !usd || g.costo_en_soles
  const aMoneda = (g: Grupo, c: number) => (usd && g.costo_en_soles ? c / tc : c)
  const aSoles = (g: Grupo, c: number) => (usd && !g.costo_en_soles ? c * tc : c)
  const sugerido = (g: Grupo) => Math.round(g.detalle.reduce((s, l) => s + aMoneda(g, costoLinea(l)) * (1 + n(l.utilidad_pct) / 100), 0) * 100) / 100
  const precioG = (g: Grupo) => (g.auto ? sugerido(g) : n(g.precio_unitario))
  const costoMon = (g: Grupo) => g.detalle.reduce((s, l) => s + aMoneda(g, costoLinea(l)), 0)
  const [notasAbiertas, setNotasAbiertas] = useState<Set<string>>(new Set())
  const alternarNota = (k: string) => setNotasAbiertas(s => { const x = new Set(s); if (x.has(k)) x.delete(k); else x.add(k); return x })
  const conDias = !serv && items.some(it => it.dias != null)
  const sub = serv ? grupos.reduce((s, g) => s + precioG(g), 0) : items.reduce((s, it) => s + montoItem(it), 0)
  const costoServ = grupos.reduce((s, g) => s + aSoles(g, costoGrupo(g)), 0) // en S/
  const igv = fact ? sub * 0.18 : 0, tot = sub + igv
  const totPEN = f.moneda === 'USD' ? tot * n(f.tipo_cambio) : tot
  const dp = dpManual ?? (fact && totPEN > 700 ? DETR_DEF(f.servicio) : 0)
  const dm = Math.round(totPEN * dp)
  const horas = items.filter(i => i.unidad === 'HORAS').reduce((s, i) => s + n(i.cantidad), 0)
  const subPEN = usd ? sub * tc : sub
  // En servicio la utilidad ya va en cada renglón: no se suman gastos administrativos al estimado
  const cd = serv ? costoServ : costos.reduce((s, x) => s + n(x.monto), 0), ga = serv ? 0 : (cd * n(f.gastos_adm_pct)) / 100, ut = subPEN - cd - ga

  const aplicarTarifa = () => {
    if (!tarifa) return
    setItems(its => { const c = [...its]; const x = { ...c[0] }; x.unidad = 'HORAS'; x.precio_unitario = Number(tarifa.tarifa)
      if (tarifa.horas_minimas && n(x.cantidad) < Number(tarifa.horas_minimas)) x.cantidad = Number(tarifa.horas_minimas)
      if (!x.descripcion) x.descripcion = f.descripcion || `SERV. DE ALQUILER DE ${tarifa.servicio}`
      c[0] = x; return c })
  }
  const setItem = (i: number, k: keyof Item, v: string) =>
    setItems(its => its.map((x, j) => (j === i ? { ...x, [k]: k === 'cantidad' || k === 'precio_unitario' ? Number(v) || 0 : v } : x)))
  const setCosto = (i: number, k: keyof Costo, v: string) =>
    setCostos(cs => cs.map((x, j) => {
      if (j !== i) return x
      const y = { ...x, [k]: k === 'cantidad' || k === 'costo_unitario' ? n(v) : v }
      return { ...y, monto: Math.round(n(y.cantidad) * n(y.costo_unitario) * 100) / 100 }
    }))

  const setGrupo = (gi: number, cambios: Partial<Grupo>) => setGrupos(gs => gs.map((g, j) => (j === gi ? { ...g, ...cambios } : g)))
  const setLinea = (gi: number, li: number, k: keyof Linea, v: string) => setGrupos(gs => gs.map((g, j) => j !== gi ? g
    : { ...g, detalle: g.detalle.map((l, m) => (m === li ? { ...l, [k]: k === 'descripcion' || k === 'nota' ? v : Number(v) || 0 } : l)) }))

  const guardar = async (e: FormEvent) => {
    e.preventDefault(); setError(null)
    if (!f.cliente.trim()) { setError('Indica el cliente.'); return }
    if (otroDueno) { setError(`El ${docNombre} ${f.ruc} ya pertenece a ${otroDueno.razon_social}. Usa ese cliente o corrige el número.`); return }
    if (f.correo.trim() && !correoValido(f.correo)) { setError('Revisa el correo del cliente: está incompleto.'); return }
    if (serv ? !grupos.some(g => precioG(g) > 0) : !items.some(i => montoItem(i) > 0)) { setError('Agrega al menos un ítem con monto.'); return }
    if (serv && !f.asunto.trim()) { setError('Indica el asunto (título del proyecto).'); return }
    const itemsServ = grupos.filter(g => g.descripcion.trim() || precioG(g)).map(g => ({
      descripcion: g.descripcion.trim().toUpperCase() || 'ÍTEM', unidad: 'GLOBAL', cantidad: 1, precio_unitario: precioG(g), utilidad_pct: g.utilidad_pct, costo_en_soles: g.costo_en_soles,
      detalle: [...g.detalle.filter(l => l.descripcion.trim() || n(l.costo_unitario)).map(l => ({ ...l, descripcion: l.descripcion.trim() })),
        ...(g.nota?.trim() ? [lineaNota(g.nota.trim())] : [])],
    }))
    const costosServ = grupos.filter(g => costoGrupo(g) > 0).map(g => ({ rubro: g.descripcion.trim().toUpperCase() || 'OTROS', detalle: 'Desglose del ítem', monto: Math.round(aSoles(g, costoGrupo(g)) * 100) / 100 }))
    setGuardando(true)
    const p = {
      id: modo === 'editar' ? c0?.id : null, version_de: modo === 'version' ? c0?.id : null,
      cliente_id: cli?.id ?? null, cliente_nombre: f.cliente.trim(), fecha: f.fecha, ruc: f.ruc.trim() || null, direccion: f.direccion.trim() || null,
      sede: f.sede, contacto: f.contacto, correo: f.correo.trim() || null, telefono: f.telefono.trim() || null, asesor: f.asesor, motivo_contacto: f.motivo_contacto, servicio: f.servicio,
      tipo_comprobante: f.tipo_comprobante, moneda: f.moneda, tipo_cambio: f.moneda === 'USD' ? f.tipo_cambio : null, validez_dias: f.validez_dias,
      descripcion: f.descripcion.trim() || (serv ? f.asunto.trim() : items[0].descripcion), mostrar_detalle: f.mostrar_detalle, condiciones: f.condiciones,
      plantilla: f.plantilla, asunto: f.asunto.trim() || null, descripcion_trabajo: f.descripcion_trabajo.trim() || null, cliente_brinda: f.cliente_brinda.trim() || null,
      bloques: f.bloques.filter(b => b.titulo.trim() || b.texto.trim()).map(b => ({ titulo: b.titulo.trim().toUpperCase(), texto: b.texto.trim() })),
      mostrar_precio_unit: f.mostrar_precio_unit, con_firma: f.con_firma,
      subtotal: fact ? sub : 0, total_libre: fact ? 0 : sub, detraccion_pct: dp, detraccion_monto: dm, gastos_adm_pct: serv ? 0 : f.gastos_adm_pct,
      items: serv ? itemsServ : items.filter(i => i.descripcion || montoItem(i)).map(({ descripcion, unidad, cantidad, precio_unitario, dias, nota }) =>
        ({ descripcion, unidad, cantidad, precio_unitario, dias: conDias ? (dias ?? 1) : null, detalle: nota?.trim() ? [lineaNota(nota.trim())] : [] })),
      costos: serv ? costosServ : costos.filter(x => x.detalle || n(x.monto)).map(({ rubro, detalle, cantidad, costo_unitario, monto }) => ({ rubro, detalle, cantidad, costo_unitario, monto })),
    }
    const { data, error } = await supabase.rpc('guardar_cotizacion', { p })
    if (error) { setGuardando(false); setError(error.message); return }
    const { data: c } = await supabase.from('cotizaciones').select('numero').eq('id', data as string).single()
    setGuardando(false)
    localStorage.removeItem(claveBorrador)
    onSaved(data as string, c?.numero ?? '')
  }

  return (
    <>
    <form className="page" style={{ padding: 0 }} onSubmit={guardar} noValidate>
      {recuperado && <div className="hint" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        {choque ? <span>Tienes una cotización sin guardar{f.cliente.trim() ? <> de <b>{f.cliente}</b></> : ''}. ¿Sigues con ella o empiezas la de <b>{pedido!.razon_social}</b>?</span> : 'Se recuperó lo que habías digitado y no guardaste.'}
        <button type="button" className="btn" onClick={() => setRecuperado(false)}>{choque ? 'Seguir con la anterior' : 'Continuar'}</button>
        <button type="button" className="btn" onClick={descartarBorrador}>{choque ? 'Descartarla y cotizar a este cliente' : 'Empezar de cero'}</button>
      </div>}
      {modo === 'version' && <div className="hint">Nueva versión a pedido del cliente. La cotización {c0?.numero} quedará como <b>reemplazada</b> y enlazada a esta.</div>}
      <div className="card"><h2>1 · Datos generales</h2><div className="form">
        <label>N° de cotización<input value={modo === 'editar' ? c0?.numero : 'Se asigna al registrar'} readOnly /></label>
        <label>Fecha<input type="date" value={f.fecha} onChange={e => set('fecha', e.target.value)} /></label>
        <label>Asesora<select value={f.asesor} onChange={e => set('asesor', e.target.value)}>{ASESORES.map(a => <option key={a}>{a}</option>)}</select></label>
        <label>Motivo de contacto<select value={f.motivo_contacto} onChange={e => set('motivo_contacto', e.target.value)}>{MOTIVOS.map(a => <option key={a}>{a}</option>)}</select></label>
      </div></div>

      <div className="card"><div className="toolbar" style={{ marginBottom: 12 }}><h2 className="grow" style={{ margin: 0 }}>2 · Cliente</h2>
        {!otroDueno && <button type="button" className="btn sm" onClick={abrirFicha}>{cli ? 'Editar datos del cliente' : '+ Registrar cliente'}</button>}</div><div className="form">
        <Combo label={f.ruc.trim().length === 8 ? 'DNI' : 'RUC / DNI'} value={f.ruc} onChange={cambiarRuc} opciones={opRuc} onElegir={elegirPorId}
          inputMode="numeric" maxLength={11} placeholder="Digita el RUC o DNI" />
        <Combo className="s2" label="Razón social o nombres" value={f.cliente} onChange={cambiarCliente} opciones={opClientes} onElegir={elegirPorId}
          placeholder="Escribe para buscar o registrar uno nuevo" nuevo="Cliente nuevo: se registrará al guardar" max={300} />
        <Combo label="Sede / lugar del servicio" value={f.sede} onChange={v => set('sede', v)} opciones={opDe(misSedes)} onElegir={id => set('sede', misSedes.find(d => d.id === id)?.direccion ?? '')}
          placeholder="Supe Puerto, Barranca…" nuevo="Sede nueva: se registrará al guardar" />
        <Combo className="s2" label="Dirección fiscal" value={f.direccion} onChange={v => set('direccion', v)} opciones={opDe(misFiscales)} onElegir={id => set('direccion', misFiscales.find(d => d.id === id)?.direccion ?? '')}
          nuevo="Dirección nueva: se registrará al guardar" />
        <Combo label="Contacto" value={f.contacto} onChange={cambiarContacto} opciones={opContactos} onElegir={id => cambiarContacto(misContactos.find(c => c.id === id)?.nombre ?? '')}
          placeholder={misContactos.length > 1 ? 'Elige o escribe uno nuevo' : 'Nombre del contacto'} nuevo="Contacto nuevo: completa su teléfono y correo" />
        <label>Teléfono<input value={f.telefono} onChange={e => set('telefono', e.target.value)} inputMode="tel" placeholder="Ej.: 987 654 321" /></label>
        <label className="s2">Correo<input type="email" value={f.correo} onChange={e => set('correo', e.target.value)} placeholder="Ej.: compras@cliente.com.pe" /></label>
        {f.ruc.trim().length === 11 && !rucValido(f.ruc.trim()) && <div className="s4 warnbox">Revisa el RUC: el último dígito no corresponde, puede haber un número mal digitado.</div>}
        {otroDueno ? <div className="s4 warnbox">El {docNombre} {f.ruc} ya está registrado como <b>{otroDueno.razon_social}</b>.
            <button type="button" className="btn sm" style={{ marginLeft: 8 }} onClick={() => elegirCliente(otroDueno)}>Usar ese cliente</button></div>
          : f.cliente.trim() && <div className="s4">{cli
            ? novedades.length ? <div className="hint">Cliente registrado. Al guardar la cotización se agregará a su ficha: {novedades.join(', ')}.</div>
              : <span className="sub">Cliente registrado{cli.tipo_persona === 'NATURAL' ? ' · persona natural' : ''}{cuenta(misContactos.length, 'contacto', 'contactos')}{cuenta(misSedes.length, 'sede', 'sedes')}.</span>
            : <div className="hint">Cliente nuevo: se creará en el maestro de clientes con su contacto, dirección y sede al registrar la cotización{f.ruc.trim().length === 8 || f.ruc.trim().startsWith('10') ? ' como persona natural' : ''}.</div>}</div>}
      </div></div>

      <div className="card"><h2>3 · Servicio</h2>
        <div className="seg" role="group" aria-label="Plantilla de cotización">
          {([['ALQUILER', 'Alquiler', 'Ítems con cantidad × tarifa (horas, días, viajes)'], ['SERVICIO', 'Servicio / proyecto', 'Ítems generales con su desglose, descripción del trabajo y costeo']] as const).map(([k, t, d]) =>
            <button key={k} type="button" className={f.plantilla === k ? 'on' : ''} onClick={() => setF(s => ({ ...s, plantilla: k, gastos_adm_pct: k === 'SERVICIO' && s.gastos_adm_pct === 10 ? 0 : k === 'ALQUILER' && s.gastos_adm_pct === 0 ? 10 : s.gastos_adm_pct }))}><b>{t}</b><span>{d}</span></button>)}
        </div>
        <div className="form">
        {serv && <>
          <label className="s4">Asunto (título del proyecto)<input value={f.asunto} onChange={e => set('asunto', e.target.value)} placeholder="Ej.: LÍNEA DE AGUA DE MAR HACIA PLANTA DE AGUA DE COLA (PAC 1)" /></label>
          <label className="s2">Descripción del trabajo <span className="sub">(un punto por línea; si un renglón continúa la oración, se une solo)</span>
            <textarea rows={5} value={f.descripcion_trabajo} onChange={e => set('descripcion_trabajo', e.target.value)}
              placeholder={'Con apoyo de nuestro personal calificado, maniobra y tecles se realizará el montaje de…\nSeguidamente se dejará la línea habilitada con sus accesorios instalados.\nAl finalizar se realizará el orden y limpieza del lugar de trabajo.'} /></label>
          <label className="s2">El cliente brindará <span className="sub">(un punto por línea, opcional)</span>
            <textarea rows={5} value={f.cliente_brinda} onChange={e => set('cliente_brinda', e.target.value)} placeholder={'Tubería de HDPE 450 mm.\nDesmontaje de la tubería existente.'} /></label>
        </>}
        {f.bloques.map((b, bi) => (
          <div key={bi} className="s4 bloque-ed">
            <div className="bloque-ed-h">
              <input value={b.titulo} onChange={e => set('bloques', f.bloques.map((x, j) => (j === bi ? { ...x, titulo: e.target.value } : x)))} placeholder="Título del bloque" aria-label={`Título del bloque ${bi + 1}`} />
              <button type="button" className="btn sm ghost danger" onClick={() => set('bloques', f.bloques.filter((_, j) => j !== bi))} aria-label="Quitar bloque">✕</button>
            </div>
            <textarea rows={4} value={b.texto} onChange={e => set('bloques', f.bloques.map((x, j) => (j === bi ? { ...x, texto: e.target.value } : x)))}
              placeholder={'Un punto por línea. Ej.:\nAlquiler de camión grúa.\nPersonal calificado.\nAlimentación del personal.\nEquipo de protección personal (EMO y SCTR).'} aria-label={`Texto del bloque ${bi + 1}`} />
          </div>))}
        <div className="s4 toolbar" style={{ margin: 0 }}>
          {!f.bloques.some(b => b.titulo.toUpperCase().includes('MARC')) &&
            <button type="button" className="btn sm" onClick={() => set('bloques', [...f.bloques, { titulo: BLOQUE_MARC, texto: '' }])}>+ Lo que brinda MARC</button>}
          <button type="button" className="btn sm" onClick={() => set('bloques', [...f.bloques, { titulo: '', texto: '' }])}>+ Bloque de texto libre</button>
        </div>
        <label>Tipo de servicio<select value={f.servicio} onChange={e => set('servicio', e.target.value)}>{SERVICIOS.map(a => <option key={a}>{a}</option>)}</select></label>
        <label>Comprobante<select value={f.tipo_comprobante} onChange={e => set('tipo_comprobante', e.target.value as 'FACTURADO' | 'LIBRE')}><option>FACTURADO</option><option>LIBRE</option></select></label>
        <label>Moneda<select value={f.moneda} onChange={e => set('moneda', e.target.value as 'PEN' | 'USD')}><option value="PEN">Soles</option><option value="USD">Dólares</option></select></label>
        <label>Validez de la oferta (días)<input type="number" min={1} value={f.validez_dias} onChange={e => set('validez_dias', Number(e.target.value))} /></label>
        {!serv && <label className="s4">Descripción del servicio<input value={f.descripcion} onChange={e => set('descripcion', e.target.value)} placeholder="Ej.: Servicio de alquiler de camión grúa (operador + rigger) – izaje de planchas" /></label>}
        <div className="s4">
          {serv ? null : tarifa ? <div className="hint">Tarifa vigente de <b>{cli!.razon_social}</b> para {tarifa.servicio.toLowerCase()}: <b>{money(Number(tarifa.tarifa))}{tarifa.servicio === 'TRASLADO' ? '' : '/h'}</b>
            {tarifa.horas_minimas ? ` · mínimo ${tarifa.horas_minimas} h` : ''}{tarifa.cobra_recorrido ? ' · cobra recorrido' : ''}{tarifa.incluye_almuerzo ? ' · incluye almuerzo del operador' : ''}
            <button type="button" className="btn sm" style={{ marginLeft: 8 }} onClick={aplicarTarifa}>Aplicar tarifa</button></div>
            : cli ? <span className="sub">No hay tarifa registrada para este cliente y servicio.</span> : null}
          {tarifa?.horas_minimas && horas > 0 && horas < Number(tarifa.horas_minimas) &&
            <div className="warnbox" style={{ marginTop: 6 }}>Este cliente tiene un mínimo de {tarifa.horas_minimas} horas; la cotización suma {horas} h.</div>}
        </div>
      </div></div>

      <div className="card"><h2>4 · {serv ? 'Ítems generales, desglose y costeo' : 'Detalle y montos'}</h2>
        {serv ? <>
          <p className="sub" style={{ marginTop: 0 }}>Cada ítem general sale en la cotización con su desglose (cantidad y descripción) y un solo monto. Los costos unitarios y la utilidad son de uso interno: el cliente no los ve. Desmarca <b>¿Sale?</b> en los renglones que solo sirven para costear.</p>
          <datalist id="gruposList">{GRUPOS_SERVICIO.map(g => <option key={g} value={g} />)}</datalist>
          {grupos.map((g, gi) => {
            const c = costoGrupo(g), sg = sugerido(g), mc = enSoles(g) ? 'PEN' : 'USD'
            const cm = costoMon(g), pv = precioG(g), ug = pv - cm
            return (
              <div key={gi} className="grupo">
                <div className="grupo-h">
                  <span className="grupo-n">{gi + 1}</span>
                  <input list="gruposList" value={g.descripcion} onChange={e => setGrupo(gi, { descripcion: e.target.value })} placeholder="Ítem general (ej.: PERSONAL)" aria-label={`Ítem general ${gi + 1}`} />
                  <select style={{ width: 175 }} value={modoCant(g)} title="Cantidad que aparece en la cotización del cliente" aria-label="Cantidad que ve el cliente"
                    onChange={e => setGrupo(gi, { detalle: g.detalle.map(l => (l.tipo === 'TEXTO' ? l : lineaEn(l, e.target.value as CantCli))) })}>
                    <option value="REAL">Cliente: cant. real</option><option value="UNO">Cliente: cant. 1</option><option value="NINGUNA">Cliente: sin cant.</option></select>
                  {usd && <select style={{ width: 150 }} value={g.costo_en_soles ? 'PEN' : 'USD'} onChange={e => setGrupo(gi, { costo_en_soles: e.target.value === 'PEN' })} aria-label="Moneda de los costos">
                    <option value="PEN">Costos en S/</option><option value="USD">Costos en US$</option></select>}
                  <button type="button" className="btn sm ghost danger" onClick={() => setGrupos(gs => gs.filter((_, j) => j !== gi))} aria-label="Quitar ítem general">✕</button>
                </div>
                <div className="tw"><table>
                  <thead><tr><th className="num" style={{ width: 74 }}>Cant.</th><th>Descripción (sale en la cotización)</th><th className="num" style={{ width: 90 }} title="Días, viajes o veces que se repite">Días / veces</th>
                    <th className="num" style={{ width: 110 }}>Costo unit.</th><th className="num" style={{ width: 80 }}>Util. %</th><th className="num" style={{ width: 110 }}>Costo</th><th style={{ width: 60 }} title="Si se desmarca, el renglón solo cuenta para el costo y no sale en la cotización">¿Sale?</th><th style={{ width: 84 }} /></tr></thead>
                  <tbody>{g.detalle.map((l, li) => (
                    <Fragment key={li}>
                    {l.tipo === 'TEXTO' ? <tr className="txt-libre">
                      <td className="sub" style={{ textAlign: 'center', fontSize: 11 }}>Texto</td>
                      <td colSpan={5}><textarea rows={3} value={l.descripcion} onChange={e => setLinea(gi, li, 'descripcion', e.target.value)} aria-label="Texto libre"
                        placeholder={'Texto libre que sale tal cual en la cotización. Ej.:\nRECOJO\nBARRANCA\nDirección: Balanza de Barranca (Atarraya)'} /></td>
                      <td />
                      <td><button type="button" className="btn sm ghost danger" onClick={() => setGrupo(gi, { detalle: g.detalle.filter((_, m) => m !== li) })} aria-label="Quitar renglón">✕</button></td>
                    </tr> :
                    <tr className={l.oculto ? 'oculto' : ''}>
                      <td><input type="number" style={{ textAlign: 'right' }} value={l.cantidad} onChange={e => setLinea(gi, li, 'cantidad', e.target.value)} aria-label="Cantidad" /></td>
                      <td><input value={l.descripcion} onChange={e => setLinea(gi, li, 'descripcion', e.target.value)} placeholder="Ej.: SUPERVISOR SSOMA" aria-label="Descripción" /></td>
                      <td><input type="number" style={{ textAlign: 'right' }} value={l.veces} onChange={e => setLinea(gi, li, 'veces', e.target.value)} aria-label="Días o veces" /></td>
                      <td><input type="number" step="0.01" style={{ textAlign: 'right' }} value={l.costo_unitario} onChange={e => setLinea(gi, li, 'costo_unitario', e.target.value)} aria-label="Costo unitario" /></td>
                      <td><input type="number" style={{ textAlign: 'right' }} value={l.utilidad_pct} onChange={e => setLinea(gi, li, 'utilidad_pct', e.target.value)} aria-label="Utilidad %" /></td>
                      <td className="num">{money(costoLinea(l), mc)}</td>
                      <td style={{ textAlign: 'center' }}><input type="checkbox" style={{ width: 'auto' }} checked={!l.oculto} aria-label="Sale en la cotización"
                        onChange={e => setGrupo(gi, { detalle: g.detalle.map((x, m) => (m === li ? { ...x, oculto: !e.target.checked } : x)) })} /></td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button type="button" className={`btn sm ghost nota-btn${l.nota?.trim() ? ' con' : ''}`} onClick={() => alternarNota(`${gi}-${li}`)}
                          title={l.nota?.trim() ? l.nota : 'Nota interna (proveedores, cotizaciones recibidas…)'} aria-label="Nota interna">✎</button>
                        <button type="button" className="btn sm ghost danger" onClick={() => setGrupo(gi, { detalle: g.detalle.filter((_, m) => m !== li) })} aria-label="Quitar renglón">✕</button>
                      </td>
                    </tr>}
                    {notasAbiertas.has(`${gi}-${li}`) && <tr className="nota-row"><td /><td colSpan={7}>
                      <textarea rows={3} value={l.nota ?? ''} autoFocus onChange={e => setLinea(gi, li, 'nota', e.target.value)}
                        placeholder={'Nota interna, no sale en la cotización. Ej.:\nROGELIO: S/ 1,204.60 inc. IGV\nSOLUTIONS: S/ 928.00 inc. IGV'} aria-label="Nota interna del renglón" />
                    </td></tr>}
                    </Fragment>))}</tbody>
                </table></div>
                <div className="grupo-f">
                  <button type="button" className="btn sm" onClick={() => setGrupo(gi, { detalle: [...g.detalle, lineaEn(lineaVacia(g.utilidad_pct), modoCant(g))] })}>+ Renglón</button>
                  <button type="button" className="btn sm" onClick={() => setGrupo(gi, { detalle: [...g.detalle, textoLibre()] })}>+ Texto libre</button>
                  <label className="inl" title="Cambia la utilidad de todos los renglones de este ítem">Utilidad % del ítem<input type="number" style={{ width: '70px' }} value={g.utilidad_pct}
                    onChange={e => { const u = Number(e.target.value) || 0; setGrupo(gi, { utilidad_pct: u, detalle: g.detalle.map(l => ({ ...l, utilidad_pct: u })) }) }} /></label>
                </div>
                <label className="grupo-nota">Nota del ítem <span className="sub">(sale en la cotización, opcional)</span>
                  <textarea rows={2} value={g.nota ?? ''} onChange={e => setGrupo(gi, { nota: e.target.value })}
                    placeholder="Ej.: Los lastres de concreto serán entregados en nuestro almacén una vez aceptada la cotización." /></label>
                <div className="grupo-tot">
                  <span>Sub total (costo)</span><b>{money(c, mc)}{usd && g.costo_en_soles ? <span className="sub"> = {money(cm, 'USD')}</span> : null}</b>
                  <span>Utilidad{cm ? ` (${(Math.round((ug / cm) * 1000) / 10).toLocaleString('es-PE')}%)` : ''}</span><b style={{ color: ug < 0 ? 'var(--bad)' : 'var(--ok)' }}>{money(ug, f.moneda)}</b>
                  {!g.auto && <><span>Sugerido (costo + utilidad de los renglones)</span><b>{money(sg, f.moneda)}</b></>}
                </div>
                <div className="grupo-f">
                  <span className="grow" />
                  <label className="inl"><b>Costo total al cliente</b><NumInput value={g.auto ? sg : g.precio_unitario} aria-label="Costo total al cliente"
                    onValue={v => setGrupo(gi, { auto: false, precio_unitario: Number(v) || 0 })} /></label>
                  <button type="button" className="btn sm ghost" title="Sube el precio a la decena siguiente (ej.: 2,948.59 → 2,950.00)"
                    onClick={() => setGrupo(gi, { auto: false, precio_unitario: Math.ceil(precioG(g) / 10) * 10 })}>Redondear</button>
                  {!g.auto && <button type="button" className="btn sm ghost" onClick={() => setGrupo(gi, { auto: true })} title="Volver al precio sugerido">↺ sugerido</button>}
                </div>
              </div>)
          })}
          <div className="toolbar" style={{ marginTop: 8 }}>
            <button type="button" className="btn sm" onClick={() => setGrupos(gs => [...gs, grupoNuevo()])}>+ Agregar ítem general</button>
            <button type="button" className="btn sm" onClick={() => setGrupos(gs => [...gs, grupoTraslado()])}>+ Agregar traslado</button>
          </div>
        </> : <>
        <div className="tw"><table>
          <thead><tr><th style={{ minWidth: 240 }}>Descripción</th><th style={{ width: 130 }}>Unidad</th><th className="num" style={{ width: 110 }}>Cantidad</th><th className="num" style={{ width: 130 }}>P. unitario</th>{conDias && <th className="num" style={{ width: 90 }}>Días</th>}<th className="num">Subtotal</th><th /></tr></thead>
          <tbody>{items.map((it, i) => (
            <Fragment key={i}>
            <tr>
              <td><input value={it.descripcion} onChange={e => setItem(i, 'descripcion', e.target.value)} aria-label={`Descripción ítem ${i + 1}`} /></td>
              <td><select value={it.unidad} onChange={e => setItem(i, 'unidad', e.target.value)} aria-label="Unidad">{UNIDADES.map(u => <option key={u}>{u}</option>)}</select></td>
              <td><input type="number" step="0.5" style={{ textAlign: 'right' }} value={it.cantidad} onChange={e => setItem(i, 'cantidad', e.target.value)} aria-label="Cantidad" /></td>
              <td><input type="number" step="0.01" style={{ textAlign: 'right' }} value={it.precio_unitario} onChange={e => setItem(i, 'precio_unitario', e.target.value)} aria-label="Precio unitario" /></td>
              {conDias && <td><NumInput value={it.dias ?? 1} onValue={v => setItems(its => its.map((x, j) => (j === i ? { ...x, dias: Number(v) || 0 } : x)))} aria-label="Días de alquiler" /></td>}
              <td className="num">{money(montoItem(it), f.moneda)}</td>
              <td style={{ whiteSpace: 'nowrap' }}>
                <button type="button" className={`btn sm ghost nota-btn${it.nota?.trim() ? ' con' : ''}`} title="Nota del ítem (sale en la cotización)" aria-label="Nota del ítem"
                  onClick={() => setItems(its => its.map((x, j) => (j === i ? { ...x, nota: x.nota ?? '' } : x)))}>✎</button>
                {items.length > 1 && <button type="button" className="btn sm ghost danger" onClick={() => setItems(its => its.filter((_, j) => j !== i))} aria-label="Quitar ítem">✕</button>}
              </td>
            </tr>
            {it.nota !== undefined && <tr className="nota-vis"><td colSpan={conDias ? 7 : 6}>
              <textarea rows={2} value={it.nota} autoFocus={!it.nota} onChange={e => setItems(its => its.map((x, j) => (j === i ? { ...x, nota: e.target.value } : x)))} aria-label={`Nota del ítem ${i + 1}`}
                placeholder="Nota que sale en la cotización. Ej.: Se está considerando 4 horas mínimas; de realizarse horas adicionales se realizará un pago adicional según parte diario." />
            </td></tr>}
            </Fragment>))}</tbody>
        </table></div>
        <div className="toolbar" style={{ marginTop: 8 }}>
          <button type="button" className="btn sm" onClick={() => setItems(its => [...its, { descripcion: '', unidad: 'HORAS', cantidad: 1, precio_unitario: 0, ...(conDias ? { dias: 1 } : {}) }])}>+ Agregar ítem</button>
          <label className="chk" style={{ margin: '0 0 0 8px' }}><input type="checkbox" checked={conDias}
            onChange={e => setItems(its => its.map(x => ({ ...x, dias: e.target.checked ? (x.dias ?? 1) : null })))} />
            Multiplicar por días de alquiler (cantidad × precio × días)</label>
        </div>
        </>}
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', marginTop: 14 }}>
          <div className="form" style={{ gridTemplateColumns: 'repeat(2,minmax(0,170px))' }}>
            <label>% Detracción<select value={String(dp)} onChange={e => setDpManual(Number(e.target.value))}>{[0, 0.04, 0.1, 0.12].map(p => <option key={p} value={String(p)}>{p * 100}%</option>)}</select></label>
            {f.moneda === 'USD' && <label>Tipo de cambio<input type="number" step="0.001" value={f.tipo_cambio} onChange={e => set('tipo_cambio', Number(e.target.value))} /></label>}
          </div>
          <div className="totals">
            <span>Sub total</span><b>{money(sub, f.moneda)}</b>
            <span>I.G.V. 18%</span><b>{fact ? money(igv, f.moneda) : 'No aplica'}</b>
            <span className="big">Total</span><b className="big">{money(tot, f.moneda)}</b>
            <span>Detracción {dp * 100}%</span><b>{dp ? money(dm) : '—'}</b>
            <span>Neto a recibir</span><b>{money(totPEN - dm)}</b>
          </div>
        </div>
        <div className="sub" style={{ marginTop: 6 }}>{!fact ? 'Servicio libre: no aplica detracción.' : totPEN <= 700 ? 'Total hasta S/ 700: no aplica detracción.' : `Detracción sugerida por el tipo de servicio (${DETR_TXT(f.servicio)}). Se puede cambiar.`}</div>
        <div className="opts">
          <b>Qué ve el cliente</b>
          {serv
            ? <label className="chk"><input type="checkbox" checked={f.mostrar_detalle} onChange={e => set('mostrar_detalle', e.target.checked)} />
                Mostrar el desglose de cada ítem general (cantidad y descripción, sin costos)</label>
            : <>
              <label className="chk"><input type="checkbox" checked={f.mostrar_detalle} onChange={e => set('mostrar_detalle', e.target.checked)} />
                Mostrar el detalle de los ítems (si se desmarca, sale solo el servicio y el monto total)</label>
              <label className="chk"><input type="checkbox" checked={f.mostrar_precio_unit} disabled={!f.mostrar_detalle} onChange={e => set('mostrar_precio_unit', e.target.checked)} />
                Mostrar el costo unitario (si se desmarca, cada ítem sale solo con su monto)</label>
            </>}
        </div>
      </div>

      <div className="card"><h2>5 · Costeo estimado <span className="sub" style={{ fontWeight: 600 }}>(uso interno, no lo ve el cliente)</span></h2>
        {serv ? <p className="sub" style={{ marginTop: 0 }}>En servicios el costo sale del desglose de cada ítem general (sección 4).</p> : <>
        <div className="tw"><table>
          <thead><tr><th style={{ width: 240 }}>Rubro</th><th>Detalle / proveedor</th><th className="num" style={{ width: 90 }} title="Personas, días, viajes, unidades…">Cant.</th><th className="num" style={{ width: 130 }}>Costo unit. (S/)</th><th className="num" style={{ width: 120 }}>Monto (S/)</th><th style={{ width: 50 }} /></tr></thead>
          <tbody>
            {costos.map((x, i) => (
              <tr key={i}>
                <td><select value={x.rubro} onChange={e => setCosto(i, 'rubro', e.target.value)} aria-label="Rubro">{COSTO_CAT.map(c => <option key={c}>{c}</option>)}</select></td>
                <td><input value={x.detalle ?? ''} onChange={e => setCosto(i, 'detalle', e.target.value)} placeholder="Ej.: Almuerzo del operador y rigger" aria-label="Detalle" /></td>
                <td><NumInput value={x.cantidad} onValue={v => setCosto(i, 'cantidad', v)} aria-label="Cantidad del costo" /></td>
                <td><NumInput value={x.costo_unitario} onValue={v => setCosto(i, 'costo_unitario', v)} aria-label="Costo unitario" /></td>
                <td className="num" style={{ verticalAlign: 'middle' }}><b>{money(x.monto)}</b></td>
                <td><button type="button" className="btn sm ghost danger" onClick={() => setCostos(cs => cs.filter((_, j) => j !== i))} aria-label="Quitar costo">✕</button></td>
              </tr>))}
            {!costos.length && <tr><td colSpan={6} className="sub">Opcional. Agrega los costos para ver la utilidad estimada.</td></tr>}
          </tbody>
        </table></div>
        <div className="toolbar" style={{ marginTop: 8 }}>
          <button type="button" className="btn sm" onClick={() => setCostos(cs => [...cs, { rubro: 'PERSONAL', detalle: '', cantidad: 1, costo_unitario: 0, monto: 0 }])}>+ Agregar costo</button>
        </div></>}
        <div className="toolbar" style={{ marginTop: 8, display: serv ? 'none' : undefined }}>
          <span className="grow" />
          <label style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>Gastos administrativos %<input type="number" style={{ width: 80 }} value={f.gastos_adm_pct} onChange={e => set('gastos_adm_pct', Number(e.target.value))} /></label>
        </div>
        {cd > 0 && <div className="totals" style={{ marginTop: 10 }}>
          <span>Costo directo</span><b>{money(cd)}</b><span>Gastos administrativos</span><b>{money(ga)}</b>
          <span>Precio (sub total{usd ? ' en S/' : ''})</span><b>{money(subPEN)}</b>
          <span className="big">Utilidad estimada</span><b className="big" style={{ color: ut < 0 ? 'var(--bad)' : 'var(--ok)' }}>{money(ut)} · {subPEN ? Math.round((ut / subPEN) * 100) : 0}%</b>
        </div>}
      </div>

      <div className="card"><h2>6 · Condiciones comerciales y firma</h2><textarea rows={7} value={f.condiciones} onChange={e => set('condiciones', e.target.value)} aria-label="Condiciones comerciales" />
        <label className="chk" style={{ marginTop: 10 }}><input type="checkbox" checked={f.con_firma} onChange={e => set('con_firma', e.target.checked)} />
          Incluir la firma de gerencia al pie (la imagen de la firma se carga en Ajustes)</label>
      </div>
      {error && <div className="err">{error}</div>}
      <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
        <Link className="btn ghost" to={c0 ? `/cotizaciones/${c0.id}` : '/cotizaciones'}>Cancelar</Link>
        <button className="btn pri" type="submit" disabled={guardando}>{guardando ? 'Guardando…' : modo === 'editar' ? 'Guardar cambios' : modo === 'version' ? 'Registrar nueva versión' : 'Registrar cotización'}</button>
      </div>
    </form>
    {/* Fuera del <form> de la cotización: la ficha tiene el suyo */}
    {ficha && <FichaCliente inicial={ficha} clientes={clientes} onCerrar={() => setFicha(null)} onGuardado={fichaGuardada}
      onAbrirOtro={id => { setFicha(null); elegirPorId(id) }} />}
    </>
  )
}
