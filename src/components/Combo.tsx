import { useId, useMemo, useRef, useState } from 'react'

export interface Opcion { id: string; texto: string; sub?: string }

/** Campo de texto con lista: al entrar muestra todo lo registrado, al escribir filtra y siempre deja escribir algo nuevo. */
export function Combo({ label, value, onChange, opciones, onElegir, className = '', placeholder, inputMode, maxLength, nuevo, max = 60 }: {
  label: string; value: string; onChange: (v: string) => void; opciones: Opcion[]; onElegir: (id: string) => void
  className?: string; placeholder?: string; inputMode?: 'numeric'; maxLength?: number
  /** Texto que se muestra cuando lo escrito no está registrado */
  nuevo?: string
  max?: number
}) {
  const id = useId()
  const [abierto, setAbierto] = useState(false)
  const [filtra, setFiltra] = useState(false)
  const [act, setAct] = useState(-1)
  const lista = useRef<HTMLUListElement>(null)
  const vis = useMemo(() => {
    const q = filtra ? value.trim().toUpperCase() : ''
    return opciones.filter(o => !q || `${o.texto} ${o.sub ?? ''}`.toUpperCase().includes(q)).slice(0, max)
  }, [opciones, value, filtra, max])
  const registrado = opciones.some(o => o.texto.toUpperCase() === value.trim().toUpperCase())
  const avisaNuevo = !!nuevo && !!value.trim() && !registrado
  const ver = abierto && (vis.length > 0 || (avisaNuevo && opciones.length > 0))

  const abrir = () => { setAbierto(true); setFiltra(false); setAct(-1) }
  const elegir = (o: Opcion) => { onElegir(o.id); setAbierto(false); setAct(-1) }
  const mover = (d: 1 | -1) => {
    if (!abierto) { abrir(); return }
    if (!vis.length) return
    const i = act < 0 ? (d > 0 ? 0 : vis.length - 1) : (act + d + vis.length) % vis.length
    setAct(i); lista.current?.children[i]?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <div className={`combo ${className}`}>
      <label htmlFor={id}>{label}</label>
      <div className={`combo-c${opciones.length > 1 ? ' varios' : ''}`}>
        <input id={id} role="combobox" aria-expanded={ver} aria-controls={`${id}-l`} aria-autocomplete="list" aria-activedescendant={act >= 0 ? `${id}-${act}` : undefined}
          autoComplete="off" value={value} placeholder={placeholder} inputMode={inputMode} maxLength={maxLength}
          onFocus={abrir} onClick={() => { if (!abierto) abrir() }} onBlur={() => setAbierto(false)}
          onChange={e => { onChange(e.target.value); setAbierto(true); setFiltra(true); setAct(-1) }}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); mover(1) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); mover(-1) }
            else if (e.key === 'Escape') setAbierto(false)
            else if (e.key === 'Enter' && ver) { e.preventDefault(); if (act >= 0 && vis[act]) elegir(vis[act]); else setAbierto(false) }
          }} />
        {opciones.length > 1 && <span className="combo-n" aria-hidden="true">{opciones.length > 99 ? '' : opciones.length} ▾</span>}
        {ver && <ul className="combo-l" id={`${id}-l`} role="listbox" aria-label={label} ref={lista} onMouseDown={e => e.preventDefault()}>
          {vis.map((o, i) => <li key={o.id} id={`${id}-${i}`} role="option" aria-selected={i === act} className={i === act ? 'on' : ''} onClick={() => elegir(o)}>
            <b>{o.texto}</b>{o.sub && <span>{o.sub}</span>}</li>)}
          {avisaNuevo && <li className="nuevo" role="presentation">{nuevo}</li>}
        </ul>}
      </div>
    </div>
  )
}
