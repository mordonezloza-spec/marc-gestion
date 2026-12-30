import type { FormEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** Ventana con formulario, mensaje de error y botones. sigue: guarda sin cerrarse, así que el botón dice Cerrar. */
export function Dialogo({ titulo, ancho, onCerrar, onGuardar, guardando, err, texto = 'Guardar', sigue, extra, children }: {
  titulo: string; ancho?: boolean; onCerrar: () => void; onGuardar?: () => void; guardando?: boolean; err?: string | null; texto?: string; sigue?: boolean; extra?: ReactNode; children: ReactNode
}) {
  // En portal: así una ventana puede abrirse desde el formulario de otra
  return createPortal(
    <div className="modal" role="dialog" aria-modal="true" aria-label={titulo}><div className={`card ${ancho ? 'ancha' : 'mt-dlg'}`}>
      <h2>{titulo}</h2>
      <form className="mt-form" noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); e.stopPropagation(); if (!guardando) onGuardar?.() }}>
        {children}
        {err && <div className="err">{err}</div>}
        <div className="toolbar" style={{ justifyContent: 'flex-end' }}>{extra}<span className="grow" style={{ flexBasis: 0 }} />
          <button type="button" className="btn ghost" onClick={onCerrar}>{onGuardar && !sigue ? 'Cancelar' : 'Cerrar'}</button>
          {onGuardar && <button className="btn pri" disabled={guardando}>{guardando ? 'Guardando…' : texto}</button>}</div>
      </form></div></div>, document.body)
}
