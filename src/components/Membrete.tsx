import type { ReactNode } from 'react'
import type { Empresa } from '../lib/types'

/** Membrete de MARC para documentos impresos: logo · datos de contacto · certificación. */
export function Membrete({ empresa }: { empresa: Empresa | null }) {
  return (
    <div className="dh">
      <img className="logo" src="/logo.png" alt="MARC" />
      <div className="dh-emp">
        <b>{empresa?.razon_social}</b>
        {empresa?.ruc && <span>RUC-{empresa.ruc}</span>}
        {empresa?.telefono && <span>Cel. {empresa.telefono}</span>}
        {empresa?.correo && <span>{empresa.correo}</span>}
      </div>
      {empresa?.certificacion_img ? <img className="cert" src={empresa.certificacion_img} alt="Certificación" /> : <span />}
    </div>
  )
}

/** Pie de página del documento: dirección, teléfono y correo. */
export function PieDoc({ empresa }: { empresa: Empresa | null }) {
  if (!empresa?.direccion && !empresa?.telefono && !empresa?.correo) return null
  return (
    <div className="doc-pie">
      {empresa?.direccion && <span>{empresa.direccion}{empresa?.telefono ? ` · Tel. ${empresa.telefono}` : ''}</span>}
      {empresa?.correo && <span>Correo electrónico: <b>{empresa.correo}</b></span>}
    </div>
  )
}

/** Firma de gerencia (imagen cargada en Ajustes). */
export function Firma({ empresa, children }: { empresa: Empresa | null; children?: ReactNode }) {
  return (
    <div className="firma">
      <span>{children ?? 'Atentamente,'}</span>
      {empresa?.firma_img ? <img src={empresa.firma_img} alt="Firma" /> : <div className="firma-linea" />}
      {empresa?.firma_nombre && <b>{empresa.firma_nombre}</b>}
      {empresa?.firma_cargo && <span>{empresa.firma_cargo}</span>}
    </div>
  )
}
