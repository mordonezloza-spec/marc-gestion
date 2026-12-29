import { strToU8, zipSync } from 'fflate'

/** Genera un .xlsx con varias hojas. En cada hoja la primera fila es el encabezado (negrita, fija y con filtro).
 *  Para porcentajes envía la proporción (0.84) con formato pct. */
export interface HojaXlsx { nombre: string; filas: (string | number)[][]; formatos?: ('texto' | 'entero' | 'monto' | 'pct')[]; total?: boolean }

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const col = (i: number): string => (i >= 26 ? col(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26))
const CAB = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

export function crearXlsx(hojas: HojaXlsx[]): Uint8Array {
  const estilo = { texto: 0, entero: 0, monto: 2, pct: 3 }
  const z: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`${CAB}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`),
    '_rels/.rels': strToU8(`${CAB}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`${CAB}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>${hojas.map((h, i) => `<sheet name="${esc(h.nombre)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`${CAB}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${hojas.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`),
    // 0 normal · 1 encabezado · 2 monto · 3 porcentaje · 4-6 lo mismo en negrita (fila de total)
    'xl/styles.xml': strToU8(`${CAB}<styleSheet xmlns="${NS}"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF004F9E"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="7"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="4" applyNumberFormat="1"/><xf numFmtId="9" applyNumberFormat="1"/><xf fontId="2" applyFont="1"/><xf fontId="2" numFmtId="4" applyFont="1" applyNumberFormat="1"/><xf fontId="2" numFmtId="9" applyFont="1" applyNumberFormat="1"/></cellXfs></styleSheet>`),
  }
  hojas.forEach((h, k) => {
    const nc = h.filas[0].length, ult = h.filas.length, datos = h.total ? ult - 1 : ult
    const ancho = (j: number) => Math.min(48, Math.max(11, ...(j === 0 ? h.filas.map(f => String(f[0]).length + 2) : [13])))
    const filas = h.filas.map((f, i) => `<row r="${i + 1}"${i ? '' : ' ht="32" customHeight="1"'}>${f.map((v, j) => {
      const e = estilo[h.formatos?.[j] ?? 'texto'], s = i === 0 ? 1 : h.total && i === ult - 1 ? (e ? e + 3 : 4) : e, r = `${col(j)}${i + 1}`
      return typeof v === 'number' ? `<c r="${r}" s="${s}"><v>${v}</v></c>` : `<c r="${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`
    }).join('')}</row>`).join('')
    z[`xl/worksheets/sheet${k + 1}.xml`] = strToU8(`${CAB}<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><cols>${Array.from({ length: nc }, (_, j) => `<col min="${j + 1}" max="${j + 1}" width="${ancho(j)}" customWidth="1"/>`).join('')}</cols><sheetData>${filas}</sheetData><autoFilter ref="A1:${col(nc - 1)}${datos}"/></worksheet>`)
  })
  return zipSync(z)
}

export function descargarXlsx(nombre: string, hojas: HojaXlsx[]) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([crearXlsx(hojas)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  a.download = nombre; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
