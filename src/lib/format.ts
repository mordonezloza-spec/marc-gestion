export const money = (v: number | null | undefined, cur: 'PEN' | 'USD' = 'PEN') =>
  v == null || isNaN(Number(v)) ? '—'
    : new Intl.NumberFormat('es-PE', { style: 'currency', currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v))

export const kmoney = (v: number) =>
  'S/ ' + (v >= 1000 ? (v / 1000).toLocaleString('es-PE', { maximumFractionDigits: 1 }) + ' mil' : Math.round(v).toLocaleString('es-PE'))

export const fdate = (s: string | null | undefined) => (s ? s.slice(0, 10).split('-').reverse().join('/') : '—')
export const monthOf = (s: string | null | undefined) => (s ? Number(s.slice(5, 7)) - 1 : -1)
/** Fecha de hoy en Perú (no en UTC: después de las 7 p. m. saldría la de mañana) */
export const hoyISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
export const condDias = (c: string | null | undefined) => { const m = /(\d+)/.exec(c || ''); return m ? Number(m[1]) : 0 }
export const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
export const n = (v: unknown) => Number(v) || 0

export const correoValido = (s: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.trim())
/** Valida el dígito verificador del RUC (módulo 11 de SUNAT): detecta un número mal digitado. */
export const rucValido = (s: string) => {
  if (!/^\d{11}$/.test(s)) return false
  const suma = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2].reduce((t, p, i) => t + p * Number(s[i]), 0)
  return (11 - (suma % 11)) % 10 === Number(s[10])
}
