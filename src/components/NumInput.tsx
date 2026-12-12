import { useEffect, useState, type InputHTMLAttributes } from 'react'

/** Campo numérico que deja borrar y reescribir sin que aparezca un 0 delante; acepta coma o punto decimal. */
export function NumInput({ value, onValue, ...rest }: { value: number; onValue: (v: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [t, setT] = useState(String(value ?? ''))
  useEffect(() => { if (Number(t || 0) !== Number(value || 0)) setT(String(value ?? '')) }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  return <input inputMode="decimal" style={{ textAlign: 'right' }} {...rest} value={t}
    onChange={e => { const s = e.target.value.replace(',', '.'); if (!/^\d*\.?\d*$/.test(s)) return; setT(s); onValue(s) }} />
}
