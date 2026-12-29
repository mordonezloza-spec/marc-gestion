import { useMemo, useState } from 'react'
import { useUi } from './Layout'
import { NumInput } from './NumInput'
import { supabase } from '../lib/supabase'
import { ASESORES, MESES } from '../lib/catalogos'
import { money } from '../lib/format'
import type { Meta } from '../lib/seguimiento'

/** Metas de venta por asesora y mes, en soles sin IGV. */
export function MetasComerciales({ metas, anio, puede, onGuardado }: { metas: Meta[]; anio: number; puede: boolean; onGuardado: () => void }) {
  const { toast } = useUi()
  const nombres = useMemo(() => [...new Set([...ASESORES, ...metas.filter(m => m.anio === anio).map(m => m.asesor)])], [metas, anio])
  const inicial = useMemo(() => Object.fromEntries(nombres.map(a => [a, MESES.map((_, i) => metas.find(m => m.asesor === a && m.anio === anio && m.mes === i + 1)?.monto ?? 0)])) as Record<string, number[]>, [nombres, metas, anio])
  const [v, setV] = useState(inicial), [guardando, setGuardando] = useState(false)
  const cambios = nombres.flatMap(a => MESES.map((_, i) => ({ asesor: a, anio, mes: i + 1, monto: v[a][i] })).filter((m, i) => m.monto !== inicial[a][i]))
  const suma = (l: number[]) => l.reduce((a, b) => a + b, 0)
  const guardar = async () => {
    setGuardando(true)
    const { error } = await supabase.from('metas_comerciales').upsert(cambios, { onConflict: 'asesor,anio,mes' })
    setGuardando(false)
    if (error) { toast('No se pudo guardar: ' + error.message); return }
    toast('Metas guardadas'); onGuardado()
  }
  return (
    <div className="card">
      <div className="toolbar" style={{ marginBottom: 8 }}><h2 className="grow" style={{ margin: 0 }}>Metas de venta {anio}</h2>
        {puede && <button className="btn pri" disabled={!cambios.length || guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar metas'}</button>}</div>
      <p className="sub" style={{ marginTop: 0 }}>Monto mensual en soles, sin IGV. {puede ? 'Escribe enero y usa "Repetir" para llevar ese monto a los demás meses.' : 'Las define gerencia o administración.'}</p>
      <div className="tw"><table className="sg-metas"><thead><tr><th>Asesora</th>{MESES.map(m => <th key={m} className="num" title={m}>{m.slice(0, 3)}</th>)}<th className="num">Año</th>{puede && <th />}</tr></thead>
        <tbody>{nombres.map(a => <tr key={a}><td className="cli">{a}</td>
          {MESES.map((m, i) => <td key={m} className="num">{puede ? <NumInput value={v[a][i]} aria-label={`Meta de ${a} en ${m}`} onValue={t => setV(s => ({ ...s, [a]: s[a].map((x, j) => (j === i ? Number(t) || 0 : x)) }))} /> : v[a][i] ? v[a][i].toLocaleString('es-PE') : '—'}</td>)}
          <td className="num"><b>{money(suma(v[a]))}</b></td>
          {puede && <td><button className="btn sm" disabled={!v[a][0]} onClick={() => setV(s => ({ ...s, [a]: MESES.map(() => s[a][0]) }))}>Repetir</button></td>}</tr>)}</tbody>
        <tfoot><tr><td><b>EQUIPO</b></td>{MESES.map((m, i) => <td key={m} className="num"><b>{suma(nombres.map(a => v[a][i])).toLocaleString('es-PE')}</b></td>)}<td className="num"><b>{money(suma(nombres.map(a => suma(v[a]))))}</b></td>{puede && <td />}</tr></tfoot></table></div>
    </div>
  )
}
