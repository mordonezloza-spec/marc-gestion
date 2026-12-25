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
    let ancho = 760
    // Dónde empieza cada página. El recuadro de condiciones y firma (.cierre) pasa entero a la siguiente si no entra
    const paginar = () => {
      const altoPag = (ancho * ALTO) / ANCHO
      const top = copia.getBoundingClientRect().top, total = copia.offsetHeight
      const bloques = [...copia.querySelectorAll('.dh,.doc-tit,.meta,tr,li,p,.bloque>b,.totals,.cierre,.firma,.doc-pie')].map(e => {
        const r = e.getBoundingClientRect(); return { a: r.top - top, b: r.bottom - top }
      })
      const cortes = [0]
      while (total - cortes[cortes.length - 1] > altoPag + 1) {
        const ini = cortes[cortes.length - 1], fin = ini + altoPag
        const posibles = bloques.map(x => x.a).filter(y => y > ini + 40 && y <= fin && !bloques.some(x => x.a < y - 0.5 && x.b > y + 0.5))
        cortes.push(posibles.length ? Math.max(...posibles) : fin)
      }
      return { cortes, total }
    }
    let { cortes, total } = paginar()
    // Si ajustando los espacios (y, si falta poco, reduciendo hasta 8% el tamaño) se ahorra una página, se usa esa forma
    if (copia.querySelector('.cierre') && cortes.length > 1) {
      const paginas = cortes.length
      copia.classList.add('compacto')
      for (const a of [760, 790, 820]) {
        ancho = a; caja.style.width = copia.style.width = `${a}px`
        ;({ cortes, total } = paginar())
        if (cortes.length < paginas) break
      }
      if (cortes.length >= paginas) {
        copia.classList.remove('compacto'); ancho = 760; caja.style.width = copia.style.width = '760px'
        ;({ cortes, total } = paginar())
      }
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
      pdf.addImage(hoja.toDataURL('image/jpeg', 0.92), 'JPEG', M, M, ANCHO, (h * ANCHO) / ancho)
      if (cortes.length > 1) { pdf.setFontSize(8); pdf.setTextColor(91, 102, 120); pdf.text(`Página ${i + 1} de ${cortes.length}`, 210 - M, 297 - 5, { align: 'right' }) }
    })
    pdf.save(archivo)
  } finally { caja.remove() }
}
