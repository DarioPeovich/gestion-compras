// Datos extraídos del comprobante (lectura OCR) preparados para consulta. Sólo presentación: usa la evidencia documental del contexto tal como llegó, sin
// interpretación económica, sin correcciones del operador y sin calcular nada.
const texto = (valor) => (valor == null || String(valor).trim() === '' ? null : String(valor))

const CATEGORIAS = { FACTURA: 'Factura', NOTA_CREDITO: 'Nota de crédito', NOTA_DEBITO: 'Nota de débito', REMITO: 'Remito' }
const fechaVisible = (valor) => {
  const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(valor ?? ''))
  return partes == null ? texto(valor) : `${partes[3]}/${partes[2]}/${partes[1]}`
}
// Punto de venta y número se guardan como número: se muestran con el ancho habitual del comprobante.
const conCeros = (valor, ancho) => (texto(valor) == null ? null : String(valor).padStart(ancho, '0'))

export const construirEvidenciaVista = (documento, evidencia) => {
  const columnasLeidas = [...(evidencia?.columnas ?? [])].sort((a, b) => a.ordenColumna - b.ordenColumna)
  const renglones = evidencia?.renglones ?? []
  // Sin columnas o sin renglones no hay una tabla que mostrar: se consulta el documento original.
  if (columnasLeidas.length === 0 || renglones.length === 0) return null

  const filas = renglones.map((renglon) => {
    const celdas = new Map((renglon.celdas ?? []).map((celda) => [celda.ordenColumna, celda]))
    return {
      numeroLinea: renglon.numeroLinea,
      celdas: columnasLeidas.map((columna) => {
        const celda = celdas.get(columna.ordenColumna)
        return { orden: columna.ordenColumna, texto: texto(celda?.valorImpreso), numerica: celda?.valorNumerico != null }
      }),
    }
  })
  const columnas = columnasLeidas.map((columna, indice) => {
    const conTexto = filas.map((fila) => fila.celdas[indice]).filter((celda) => celda.texto != null)
    return {
      orden: columna.ordenColumna,
      titulo: texto(columna.encabezadoImpreso) ?? `Columna ${columna.ordenColumna}`,
      grupo: texto(columna.encabezadoGrupoImpreso),
      // Alineación: a la derecha si todo lo que trae la columna es numérico.
      numerica: conTexto.length > 0 && conTexto.every((celda) => celda.numerica),
      // Los textos largos (descripciones) pueden partirse en líneas; el resto no.
      extensa: conTexto.some((celda) => !celda.numerica && celda.texto.length > 14),
    }
  })

  const comprobante = documento?.comprobante ?? {}
  const proveedor = documento?.proveedor ?? {}
  const leido = evidencia.comprobante ?? {}
  const numero = [conCeros(comprobante.puntoVenta, 4), conCeros(comprobante.numero, 8)].filter(Boolean).join('-')
  const tipo = [CATEGORIAS[leido.categoria] ?? texto(leido.categoria), texto(leido.letra)].filter(Boolean).join(' ')
  const encabezado = [
    ['Proveedor', texto(proveedor.razonSocialImpresa), true],
    ['CUIT', texto(proveedor.cuitImpreso)],
    ['Comprobante', texto([tipo, numero].filter(Boolean).join(' '))],
    ['Fecha de emisión', fechaVisible(leido.fechaEmision)],
    ['Moneda', texto(leido.moneda)],
  ].map(([etiqueta, valor, ancho = false]) => ({ etiqueta, valor, ancho }))

  const pie = [...(evidencia.pie?.apariciones ?? [])]
    .sort((a, b) => a.orden - b.orden)
    .map((aparicion) => ({ orden: aparicion.orden, etiqueta: texto(aparicion.etiquetaImpresa), valor: texto(aparicion.valorImpreso) }))

  return { encabezado, columnas, filas, pie }
}
