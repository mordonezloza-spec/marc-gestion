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

const VINETA = /^([-–•✓✔*➢>]\s*)+/
const CONECTOR = /(^|\s)(a|al|con|de|del|e|el|en|la|las|lo|los|mi|nuestra|nuestras|nuestro|nuestros|o|para|por|que|se|sin|sobre|su|sus|u|un|una|y)$/i
/** Convierte un texto en puntos (viñetas). Un renglón que solo continúa la oración anterior se une a ella:
 *  pasa al pegar texto de Word o PDF, que trae un salto de línea al final de cada renglón.
 *  Una línea en blanco o una viñeta escrita (-, •, ✓) siempre empieza un punto nuevo. */
export const puntos = (t: string | null | undefined): string[] => {
  const res: string[] = []
  let nuevo = true
  for (const linea of (t || '').split(/\r?\n/)) {
    const x = linea.trim()
    if (!x) { nuevo = true; continue }
    // "- uno - dos - tres" pegado en un solo renglón
    if (/^-\s/.test(x) && / - /.test(x.slice(2))) { res.push(...x.slice(2).split(' - ').map(y => y.trim()).filter(Boolean)); nuevo = false; continue }
    const limpio = x.replace(VINETA, '')
    if (!limpio) { nuevo = true; continue }
    const ant = res[res.length - 1] ?? ''
    const sigue = !nuevo && !VINETA.test(x) && !/[.;:!?]$/.test(ant)
      && (CONECTOR.test(ant) || (ant.length >= 45 && /^[\p{Ll}(]/u.test(limpio)))
    if (sigue) res[res.length - 1] = `${ant} ${limpio}`
    else res.push(limpio)
    nuevo = false
  }
  return res
}
