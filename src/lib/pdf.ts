/** Genera y descarga un PDF A4 a partir de un documento en pantalla (.doc), sin cortar filas ni párrafos entre páginas. */
export async function descargarPdf(origen: HTMLElement, archivo: string) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')])
  await document.fonts?.ready
  const M = 12, ANCHO = 210 - 2 * M, ALTO = 297 - 2 * M // mm
  // Copia con ancho fijo: el PDF sale igual en cualquier pantalla
  const caja = document.createElement('div')
  caja.style.cssText = 'position:fixed;left:-10000px;top:0;width:760px;background:#fff'
  const copia = origen.cloneNode(true) as HTMLElement
  copia.style.cssText = 'border:0;box-shadow:none;border-radius:0;padding:0;width:760px'
  caja.appendChild(copia); document.body.appendChild(caja)
  try {
    await Promise.all([...copia.querySelectorAll('img')].map(i => i.decode().catch(() => undefined)))
    const top = copia.getBoundingClientRect().top, altoPag = (760 * ALTO) / ANCHO, total = copia.offsetHeight
    const bloques = [...copia.querySelectorAll('.dh,.doc-tit,.meta,tr,li,p,.bloque>b,.totals,.firma,.doc-pie')].map(e => {
      const r = e.getBoundingClientRect(); return { a: r.top - top, b: r.bottom - top }
    })
    const cortes = [0]
    while (total - cortes[cortes.length - 1] > altoPag + 1) {
      const ini = cortes[cortes.length - 1], fin = ini + altoPag
      const posibles = bloques.map(x => x.a).filter(y => y > ini + 40 && y <= fin && !bloques.some(x => x.a < y - 0.5 && x.b > y + 0.5))
      cortes.push(posibles.length ? Math.max(...posibles) : fin)
    }
    const ESC = 2.5
    const lienzo = await html2canvas(copia, { scale: ESC, backgroundColor: '#ffffff', logging: false, windowWidth: 1280 })
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
    cortes.forEach((y, i) => {
      const h = (cortes[i + 1] ?? total) - y
      const hoja = document.createElement('canvas')
      hoja.width = lienzo.width; hoja.height = Math.max(1, Math.round(h * ESC))
      const g = hoja.getContext('2d')!
      g.fillStyle = '#fff'; g.fillRect(0, 0, hoja.width, hoja.height)
      g.drawImage(lienzo, 0, Math.round(y * ESC), hoja.width, hoja.height, 0, 0, hoja.width, hoja.height)
      if (i) pdf.addPage()
      pdf.addImage(hoja.toDataURL('image/jpeg', 0.92), 'JPEG', M, M, ANCHO, (h * ANCHO) / 760)
      if (cortes.length > 1) { pdf.setFontSize(8); pdf.setTextColor(91, 102, 120); pdf.text(`Página ${i + 1} de ${cortes.length}`, 210 - M, 297 - 5, { align: 'right' }) }
    })
    pdf.save(archivo)
  } finally { caja.remove() }
}
