import Ajv2020 from 'ajv/dist/2020.js'

import { igualDecimal } from './decimalCompras.js'
import { comprasDocumentoV2Schema } from '../schemas/comprasDocumentoV2.schema.js'

const ajv = new Ajv2020({ allErrors: true, strict: true })
const validarSchema = ajv.compile(comprasDocumentoV2Schema)

const CAMPOS_POR_SEMANTICA = Object.freeze({
  PRECIO_UNITARIO_LISTA: 'precioUnitarioLista',
  DESCUENTO_PORCENTAJE: 'descuentoPorcentaje',
  DESCUENTO_IMPORTE: 'descuentoImporte',
  PRECIO_UNITARIO_FINAL: 'precioUnitarioFinal',
  NETO_LINEA: 'netoLinea',
  IMPORTE_TOTAL_LINEA: 'importeTotalLinea',
  IVA_ALICUOTA: 'ivaAlicuota',
  IVA_IMPORTE: 'ivaImporte',
})

export class ComprasDocumentoV2ValidationError extends Error {
  constructor() {
    super('La extracción no cumple el contrato compras_documento_v2')
    this.name = 'ComprasDocumentoV2ValidationError'
    this.code = 'INVALID_STRUCTURED_OUTPUT'
    this.status = 502
  }
}

const invalido = () => { throw new ComprasDocumentoV2ValidationError() }

const validarColumnas = (columnas) => {
  const ordenes = new Set()
  const semanticasEscalares = new Set()

  for (const columna of columnas) {
    if (ordenes.has(columna.ordenColumna)) invalido()
    ordenes.add(columna.ordenColumna)

    const esAmbigua = columna.clasificacionSemantica === 'AMBIGUA'
    if (esAmbigua !== (columna.semantica === null)) invalido()

    if (columna.semantica && columna.semantica !== 'TRIBUTO_LINEA') {
      if (semanticasEscalares.has(columna.semantica)) invalido()
      semanticasEscalares.add(columna.semantica)
    }
  }
  return ordenes
}

const validarLinea = ({ linea, columnas, columnasPorOrden }) => {
  const valores = linea.extraido.valoresEconomicosObservados
  if (valores.length !== columnasPorOrden.size) invalido()

  const ordenesLinea = new Set()
  for (const valor of valores) {
    if (!columnasPorOrden.has(valor.ordenColumna) || ordenesLinea.has(valor.ordenColumna)) invalido()
    ordenesLinea.add(valor.ordenColumna)

    const columna = columnas.get(valor.ordenColumna)
    const campoDirecto = CAMPOS_POR_SEMANTICA[columna.semantica]
    const valorDirecto = campoDirecto ? linea.extraido[campoDirecto] : null
    if (
      campoDirecto
      && valor.valorDecimal !== null
      && valorDirecto !== null
      && !igualDecimal(valor.valorDecimal, valorDirecto)
    ) invalido()
  }
}

const validarEvidenciaDetalle = (datos) => {
  if (!Array.isArray(datos.estructuraColumnasDetalle)) return
  // La ausencia completa identifica un documento histórico. No se inventan celdas para él.
  const lineasConEvidencia = datos.lineas.filter((linea) => Array.isArray(
    linea?.extraido?.valoresColumnasDetalleObservados,
  ))
  if (lineasConEvidencia.length === 0) return
  if (lineasConEvidencia.length !== datos.lineas.length) invalido()
  const columnas = new Set(datos.estructuraColumnasDetalle.map((columna) => columna.ordenColumna))
  for (const linea of datos.lineas) {
    const valores = linea.extraido.valoresColumnasDetalleObservados
    if (!Array.isArray(valores)) continue
    if (valores.length !== columnas.size) invalido()
    const vistos = new Set()
    for (const valor of valores) {
      if (!columnas.has(valor.ordenColumna) || vistos.has(valor.ordenColumna)) invalido()
      vistos.add(valor.ordenColumna)
    }
  }
}

const validarIntegridad = (datos) => {
  const columnasPorOrden = validarColumnas(datos.estructuraColumnasEconomicas)
  const columnas = new Map(
    datos.estructuraColumnasEconomicas.map((columna) => [columna.ordenColumna, columna]),
  )
  for (const linea of datos.lineas) validarLinea({ linea, columnas, columnasPorOrden })
  validarEvidenciaDetalle(datos)
}

// Compatibilidad con documentos v2 persistidos antes de campos nuevos requeridos por el schema:
// Structured Outputs de OpenAI no admite propiedades opcionales (sólo required+nullable), por lo
// que cada campo nuevo se agrega a required con tipo nullable. Un documento histórico legítimo que
// no tenga el campo se valida con el default compatible inyectado; el original devuelto no cambia.
const conCamposCompatibles = (datos) => {
  if (datos == null) return datos
  const copia = { ...datos }
  if (!Array.isArray(copia.estructuraColumnasDetalle)) copia.estructuraColumnasDetalle = []
  if (!Object.hasOwn(copia, 'conceptosPieObservados')) copia.conceptosPieObservados = null
  if (copia.proveedorExtraido != null
    && !Object.hasOwn(copia.proveedorExtraido, 'cuitObservado')) {
    copia.proveedorExtraido = { ...copia.proveedorExtraido, cuitObservado: null }
  }
  if (Array.isArray(copia.lineas)) {
    copia.lineas = copia.lineas.map((linea) => (
      linea?.extraido != null
      && !Object.hasOwn(linea.extraido, 'valoresColumnasDetalleObservados')
        ? {
            ...linea,
            extraido: { ...linea.extraido, valoresColumnasDetalleObservados: [] },
          }
        : linea
    ))
  }
  return copia
}

export const validarComprasDocumentoV2 = (datos) => {
  if (!validarSchema(conCamposCompatibles(datos))) invalido()
  validarIntegridad(datos)
  return datos
}
