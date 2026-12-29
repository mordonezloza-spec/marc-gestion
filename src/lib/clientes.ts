import type { Cliente, Contacto, Direccion } from './types'

/** Compara un RUC o DNI completo con el del cliente. El RUC 10 lleva dentro el DNI: 10 + DNI + dígito. */
export function mismoDocumento(c: Pick<Cliente, 'ruc' | 'dni'>, doc: string) {
  const d = doc.trim()
  if (d.length === 11) return c.ruc === d || (!c.ruc && !!c.dni && d.startsWith('10') && d.slice(2, 10) === c.dni)
  if (d.length === 8) return c.dni === d || (!!c.ruc && c.ruc.startsWith('10') && c.ruc.slice(2, 10) === d)
  return false
}

/** Datos que faltan para que la cotización se llene sola */
export function faltaEnFicha(c: Cliente, contactos: Contacto[], direcciones: Direccion[]) {
  const cs = contactos.filter(x => x.cliente_id === c.id)
  return [
    !c.ruc && !c.dni && (c.tipo_persona === 'NATURAL' ? 'DNI' : 'RUC'),
    !c.direccion && !direcciones.some(d => d.cliente_id === c.id && d.tipo === 'FISCAL') && 'dirección',
    !cs.length && 'contacto',
    !cs.some(x => x.telefono || x.correo) && !c.telefono && !c.correo && 'teléfono o correo',
  ].filter(Boolean) as string[]
}
