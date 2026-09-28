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

const validarIntegridad = (datos) => {
  const columnasPorOrden = validarColumnas(datos.estructuraColumnasEconomicas)
  const columnas = new Map(
    datos.estructuraColumnasEconomicas.map((columna) => [columna.ordenColumna, columna]),
  )
  for (const linea of datos.lineas) validarLinea({ linea, columnas, columnasPorOrden })
}

// Compatibilidad con documentos v2 persistidos antes de estructuraColumnasDetalle: el schema la
// exige (Structured Outputs de OpenAI no admite propiedades opcionales, sólo required+nullable),
// pero un documento histórico legítimo no la tiene. Se valida una copia con el default mínimo
// inyectado; el documento original devuelto no se altera. No requiere migración de datos.
const conEstructuraColumnasDetalleCompatible = (datos) => (
  Array.isArray(datos?.estructuraColumnasDetalle) ? datos : { ...datos, estructuraColumnasDetalle: [] }
)

export const validarComprasDocumentoV2 = (datos) => {
  if (!validarSchema(conEstructuraColumnasDetalleCompatible(datos))) invalido()
  validarIntegridad(datos)
  return datos
}
