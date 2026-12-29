export type Rol = 'gerencia' | 'administracion' | 'comercial' | 'operaciones'

export interface Perfil { id: string; usuario: string; nombre: string; rol: Rol; activo: boolean }

export interface Empresa {
  razon_social: string; ruc: string; direccion: string | null; telefono: string | null; correo: string | null
  cuenta_soles: string | null; cuenta_detraccion: string | null; prefijo_base_anio: number
  firma_img: string | null; firma_nombre: string | null; firma_cargo: string | null; certificacion_img: string | null
}

export interface Cliente {
  id: string; razon_social: string; ruc: string | null; direccion: string | null; rubro: string | null; condicion_pago: string | null
  tipo_persona?: 'JURIDICA' | 'NATURAL'; dni?: string | null; contacto?: string | null; telefono?: string | null; correo?: string | null
}
export interface Contacto { id: string; cliente_id: string; nombre: string; cargo: string | null; telefono: string | null; correo: string | null; ultimo_uso: string }
export interface Direccion { id: string; cliente_id: string; tipo: 'FISCAL' | 'SEDE'; direccion: string; ultimo_uso: string }
export interface ClienteResumen extends Cliente {
  cotizaciones: number; aceptadas: number; venta_pen: number; ultima_cotizacion: string | null; servicios_tarifa: string[] | null
}

export interface Tarifa {
  id: string; cliente_id: string; servicio: string; horas_minimas: number | null; tarifa: number
  cobra_recorrido: boolean; incluye_almuerzo: boolean; incluye_igv: boolean
  horas_jornada: number | null; tarifa_jornada: number | null
  descripcion: string | null; origen: string | null; destino: string | null; activo: boolean
  clientes?: { razon_social: string }
}

export type EstadoCot = 'ENVIADO' | 'EN PROCESO' | 'ACEPTADO' | 'RECHAZADO' | 'REEMPLAZADA'
export type EstadoPago = 'PENDIENTE DE FACTURACIÓN' | 'PENDIENTE DE PAGO' | 'CANCELADO' | 'NEGOCIADA' | 'RECHAZADO'

export interface Cotizacion {
  id: string; numero: string; fecha: string; cliente_id: string; cliente: string
  ruc: string | null; direccion: string | null; sede: string | null; contacto: string | null; correo: string | null; telefono: string | null
  asesor: string | null; motivo_contacto: string | null; servicio: string | null
  tipo_comprobante: 'FACTURADO' | 'LIBRE'; moneda: 'PEN' | 'USD'; tipo_cambio: number | null; validez_dias: number
  descripcion: string | null; mostrar_detalle: boolean
  plantilla: Plantilla; asunto: string | null; descripcion_trabajo: string | null; cliente_brinda: string | null
  mostrar_precio_unit: boolean; con_firma: boolean; bloques?: Bloque[]; guias_remision?: string | null; transportista?: string | null
  subtotal: number; total_libre: number; detraccion_pct: number; detraccion_monto: number
  condiciones: string | null; gastos_adm_pct: number; gastos_adm_real_pct?: number
  estado: EstadoCot; motivo_rechazo: string | null; obs_comercial: string | null
  version_de: string | null; reemplazada_por: string | null
  orden_servicio: string | null; partes: string | null; hes: string | null; condicion_pago: string | null
  comprobante: string | null; fecha_comprobante: string | null
  estado_detraccion: 'PENDIENTE' | 'CANCELADO' | 'NO APLICA' | null; estado_pago: EstadoPago | null
  fecha_pago: string | null; monto_pagado: number | null; obs_cobro: string | null; origen: string
  venta: number; igv: number; total: number; fecha_vencimiento: string | null; dias_atraso: number | null
}

export type Plantilla = 'ALQUILER' | 'SERVICIO'
/** Renglón del desglose de un ítem general. Costo = cantidad × veces × costo_unitario; precio = costo × (1 + utilidad). oculto = solo para el costeo, no sale en la cotización. nota = comentario interno (proveedores).
 *  cant_cliente = cantidad que ve el cliente (sin valor: la real; 1; 0 = no se muestra).
 *  tipo TEXTO = renglón de texto libre de varias líneas (ej.: RECOJO / ENTREGA), sin costo.
 *  tipo NOTA = nota del ítem que sale en la cotización ("Nota: …"). */
export interface Bloque { titulo: string; texto: string }
export interface Linea { cantidad: number; descripcion: string; veces: number; costo_unitario: number; utilidad_pct: number; oculto?: boolean; nota?: string; cant_cliente?: number | null; tipo?: 'TEXTO' | 'NOTA' }
export interface Item {
  id?: string; descripcion: string; unidad: string; cantidad: number; precio_unitario: number
  detalle?: Linea[]; utilidad_pct?: number | null; costo_en_soles?: boolean; dias?: number | null
}
/** Monto de un ítem: cantidad × precio unitario × días (si se alquila por días). */
export const montoItem = (it: Pick<Item, 'cantidad' | 'precio_unitario' | 'dias'>) =>
  (Number(it.cantidad) || 0) * (Number(it.precio_unitario) || 0) * (it.dias == null ? 1 : Number(it.dias) || 0)
/** Nota visible de un ítem (guardada como renglón NOTA en el detalle) */
export const notaItem = (it: Pick<Item, 'detalle'>) => (it.detalle ?? []).find(l => l.tipo === 'NOTA')?.descripcion?.trim() || ''
/** Costo estimado: monto = cantidad × costo_unitario */
export interface Costo { id?: string; rubro: string; detalle: string | null; cantidad: number; costo_unitario: number; monto: number }

/** Costo real del servicio (cuadro de utilidad). monto = cantidad × costo_unitario + costo_he (lo calcula la base). */
export type RubroReal = 'PERSONAL' | 'MATERIALES' | 'MAQUINARIA' | 'OTROS'
export interface CostoReal {
  id?: string; cotizacion_id?: string; rubro: RubroReal; fecha: string | null; descripcion: string; cargo: string | null
  ruc: string | null; comprobante: string | null; numero: string | null; proveedor: string | null
  cantidad: number; costo_unitario: number; horas_extra: number; costo_he: number; monto?: number; orden?: number
}
/** Gasto fijo mensual de la empresa (tabla compromisos) */
export interface Compromiso {
  id: string; concepto: string; tipo: 'PRÉSTAMO' | 'PLANILLA' | 'IMPUESTOS Y SEGUROS' | 'SERVICIOS' | 'OTROS'
  monto: number; desde: string | null; hasta: string | null; activo: boolean
}
/** Fila de v_utilidad_proyecto. Los costos y la utilidad vienen vacíos si el proyecto aún no tiene costos. */
export interface UtilidadProyecto {
  id: string; numero: string; fecha: string; cliente_id: string; cliente: string; sede: string | null; servicio: string | null; proyecto: string | null
  estado_pago: EstadoPago | null; moneda: 'PEN' | 'USD'; costos_cerrados: boolean; ingreso_ajustado: boolean
  venta: number; ingreso_sistema: number | null; ingreso: number | null; registros: number
  personal: number | null; materiales: number | null; maquinaria: number | null; otros: number | null; equipo_propio: number | null
  costo_directo: number | null; gastos_adm: number | null; costo_total: number | null; utilidad: number | null
}
export interface Informe { cotizacion_id: string; titulo: string | null; introduccion: string | null; cierre: string | null }
export interface InformeDia { id: string; cotizacion_id: string; fecha: string | null; descripcion: string | null; orden: number }
export interface InformeFoto { id: string; dia_id: string; cotizacion_id: string; ruta: string; pie: string | null; orden: number }
