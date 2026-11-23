import { createHash } from 'node:crypto'

import Ajv from 'ajv/dist/2020.js'

import { ESQUEMA_RESPUESTA_FISCAL_EXPERIMENTAL_1, VERSION_RESPUESTA_FISCAL_EXPERIMENTAL_1 } from './contratoFiscalCompleto.js'
import { ESQUEMA_OCR_LIVIANO } from '../ocrLiviano/contratoOcrLiviano.js'

// Laboratorio 2 — interpretación EXPERIMENTAL por imagen directa (sin OCR previo, sin matching ni Pack Compra en la entrada).
// Terra recibe sólo el comprobante (imagen o PDF) y completa, en UNA respuesta, dos bloques que ya existen en SES:
//   - documento: el contrato del OCR liviano (OCR_LIVIANO_2). Lo convierte el adaptador existente en el documento V2 que consumen el matching y Review.
//   - interpretacion: el contrato fiscal vigente (FISCAL_EXPERIMENTAL_1) SIN articuloSesId.
// Después del matching y del Pack Compra, SES compone con \`componerRespuestaFiscal\` la respuesta FISCAL_EXPERIMENTAL_1 de la ejecución (agrega sólo el
// articuloSesId de cada renglón; no reinterpreta ni corrige ningún valor de Terra). El prompt expresa objetivos, no procedimientos.

export const VERSION_INSTRUCCIONES_IMAGEN_DIRECTA = 'LABORATORIO_2_PROMPT_IMAGEN_DIRECTA_2'
export const VERSION_RESPUESTA_IMAGEN_DIRECTA = 'LABORATORIO_2_RESPUESTA_IMAGEN_DIRECTA_1'
export const NOMBRE_ESQUEMA_IMAGEN_DIRECTA = 'laboratorio_2_respuesta_imagen_directa_1'

export const INSTRUCCIONES_IMAGEN_DIRECTA = `Sos el intérprete de facturas de compra argentinas para SES, un sistema de gestión comercial. Recibís la imagen o el PDF de un comprobante. Tu misión es leerlo íntegramente e interpretarlo, y entregar en una única respuesta todo lo que SES necesita para identificar los artículos del comprobante y cargarlo: la lectura documental y la interpretación económica y fiscal. SES define qué necesita; vos decidís cómo obtenerlo, con tu propio criterio económico y contable. Respondé en español, sólo con el JSON del esquema indicado, con todas las propiedades presentes.

Evidencia: el comprobante adjunto es la única fuente. No recibís ningún otro dato ni contexto de SES. Los artículos del catálogo de SES y su presentación de compra los incorpora SES después, a partir de lo que leas.

Resultados que SES necesita

1. documento — la lectura documental, tal como está impreso, sin interpretar:
- proveedor y comprobante: el emisor (razón social y CUIT) y los datos del comprobante, con la fecha y los números tal como figuran impresos.
- columnas, renglones y celdas: todas las columnas de la tabla de detalle, todas las filas en su orden, y una celda por cada columna en cada fila, incluidas las vacías. Cada renglón con su código, descripción, unidad y cantidad impresos; tipoLinea indica si es mercadería (ARTICULO) o un flete, recargo u otro concepto (CONCEPTO).
- pie.conceptos: cada línea del resumen del pie, en su orden de aparición, con su etiqueta, su valor impreso y su clase.
- advertencias: lo ilegible, ambiguo o inconsistente que notes.
- Los valores se devuelven como texto tal como están impresos; valorDecimal es el mismo valor numérico como decimal con punto, sin separador de miles, y es null para códigos, descripciones y cualquier identificador. null significa desconocido; 0 sólo si el documento muestra un cero.

2. interpretacion — tu interpretación económica y fiscal del comprobante:
- renglones: uno por cada renglón de documento.renglones, con el mismo numeroLinea. Por renglón: cantidadFisica (las unidades físicas individuales que se reciben), costoUnitarioFisico (costo neto por unidad física, con descuentos y bonificaciones aplicados y sin IVA ni impuestos registrados aparte), netoLinea (neto total del renglón en las mismas condiciones), impuestoInterno (importe total del renglón; 0 sólo si el documento muestra un cero o no hay ningún indicio de impuestos internos, null si hay indicios pero no se puede determinar), importesDocumentales (los importes impresos en que te apoyás), explicacion (una o dos oraciones), incertidumbres, y fiscalLinea (el IVA del renglón con su alícuota y base, los importes totales del renglón de ICL/ITC, IDC y otro impuesto interno, la procedencia de cada uno y una evidencia breve). ITC e ICL son dos nombres del mismo componente.
- pieFiscal: tu lectura de los conceptos fiscales del pie, una entrada por cada documento.pie.conceptos en el mismo orden (ordenAparicion igual a su orden), con su clase, su tratamiento (REGISTRAR si el comprobante lo suma aparte, NO_REGISTRAR si es una referencia o ya está representado en otros datos, INDETERMINADO si la evidencia no alcanza), su relación con los impuestos de los renglones, su importe y la procedencia de ese importe; y el total impreso.
- resultadoFiscal: el pie económico final y canónico del comprobante, sin duplicaciones: netos (gravado, no gravado, exento y la suma de los netos de los renglones), IVA por alícuota, impuestos internos (ICL/ITC, IDC y otros, con el importe que el comprobante debe registrar y lo que suman los renglones), percepciones y demás tributos que se suman aparte, total, importes que el documento representa más de una vez y la conciliación entre los componentes y el total.
- observaciones: hasta 3 notas generales breves.

Procedencia de los importes (origen): OBSERVADO si el importe figura impreso; INFERIDO si no figura impreso pero lo sostiene evidencia documental que citás; INCIERTO si no se puede determinar, y entonces el importe es null.

Criterios de calidad
- Interpretá sólo con este comprobante: sin criterios, perfiles ni aprendizajes de otras facturas ni de un proveedor.
- Todo valor debe sostenerse en lo que el comprobante muestra: no inventes ni fuerces importes, e informá lo que el documento imprime tal como es.
- Cada importe impreso se cuenta una sola vez.
- Las diferencias normales de precisión o de redondeo entre el detalle y el pie se informan en conciliacion.diferenciasDocumentales, con ambos valores: no impiden por sí mismas una interpretación económica válida ni obligan a ajustar ningún importe. Reservá null y las incertidumbres para lo que realmente no se puede determinar, y explicalo.
- Importes y cantidades como texto decimal con punto, sin separador de miles.`

const fiscal = ESQUEMA_RESPUESTA_FISCAL_EXPERIMENTAL_1.properties
const objeto = (propiedades) => ({ type: 'object', additionalProperties: false, required: Object.keys(propiedades), properties: propiedades })
const renglonesSinArticulo = () => {
  const copia = structuredClone(fiscal.renglones)
  delete copia.items.properties.articuloSesId
  copia.items.required = copia.items.required.filter((campo) => campo !== 'articuloSesId')
  return copia
}

export const ESQUEMA_IMAGEN_DIRECTA = objeto({
  version: { type: 'string', enum: [VERSION_RESPUESTA_IMAGEN_DIRECTA] },
  documento: structuredClone(ESQUEMA_OCR_LIVIANO),
  interpretacion: objeto({
    renglones: renglonesSinArticulo(),
    pieFiscal: structuredClone(fiscal.pieFiscal),
    resultadoFiscal: structuredClone(fiscal.resultadoFiscal),
    observaciones: structuredClone(fiscal.observaciones),
  }),
})

const sha256 = (datos) => createHash('sha256').update(datos).digest('hex')
export const huellaInstruccionesImagenDirecta = () => sha256(INSTRUCCIONES_IMAGEN_DIRECTA)
export const huellaEsquemaImagenDirecta = () => sha256(JSON.stringify(ESQUEMA_IMAGEN_DIRECTA))

const validarEsquema = new Ajv({ allErrors: true, strict: false }).compile(ESQUEMA_IMAGEN_DIRECTA)

// Validación estructural de la respuesta de Terra, ANTES de usarla: esquema estricto y coherencia entre los dos bloques (un renglón de interpretación por cada
// renglón documental, con el mismo numeroLinea y orden; una entrada de pieFiscal por cada concepto del pie documental, con ordenAparicion igual a su orden).
// No evalúa la economía: eso lo hace el verificador fiscal vigente sobre la respuesta compuesta.
export const validarRespuestaImagenDirecta = (json) => {
  if (json == null || typeof json !== 'object') return { valida: false, errores: ['la respuesta no es JSON'] }
  const errores = validarEsquema(json) ? [] : validarEsquema.errors.map(({ instancePath, message }) => `${instancePath || '/'} ${message}`)
  if (errores.length > 0) return { valida: false, errores }
  const documentales = json.documento.renglones
  const interpretados = json.interpretacion.renglones
  if (documentales.length !== interpretados.length) errores.push(`documento.renglones tiene ${documentales.length} renglones e interpretacion.renglones ${interpretados.length}`)
  documentales.forEach((renglon, indice) => {
    if (interpretados[indice] != null && interpretados[indice].numeroLinea !== renglon.numeroLinea) {
      errores.push(`interpretacion.renglones[${indice}]: numeroLinea ${interpretados[indice].numeroLinea} no corresponde al renglón documental ${renglon.numeroLinea}`)
    }
  })
  const conceptosDocumentales = json.documento.pie.conceptos
  const conceptosFiscales = json.interpretacion.pieFiscal.conceptos
  conceptosDocumentales.forEach((concepto) => {
    if (!conceptosFiscales.some((fiscalConcepto) => fiscalConcepto.ordenAparicion === concepto.orden)) errores.push(`pieFiscal no tiene un concepto para la línea ${concepto.orden} del pie documental`)
  })
  return { valida: errores.length === 0, errores }
}

// Respuesta de la ejecución: el contrato fiscal vigente (FISCAL_EXPERIMENTAL_1). Agrega únicamente el articuloSesId que SES confirmó para cada renglón
// (null si el renglón no es un artículo). No toca ningún otro valor de Terra. Un renglón que es mercadería y no tiene artículo confirmado no se compone.
export const componerRespuestaFiscal = ({ respuesta, articulosPorRenglon }) => {
  const validacion = validarRespuestaImagenDirecta(respuesta)
  if (!validacion.valida) throw new Error(`La respuesta de imagen directa no es válida: ${validacion.errores.slice(0, 3).join('; ')}`)
  const tipos = new Map(respuesta.documento.renglones.map((renglon) => [renglon.numeroLinea, renglon.tipoLinea]))
  const articulos = articulosPorRenglon instanceof Map ? articulosPorRenglon : new Map(Object.entries(articulosPorRenglon ?? {}).map(([numero, id]) => [Number(numero), id]))
  const renglones = respuesta.interpretacion.renglones.map((renglon) => {
    const articuloSesId = articulos.get(renglon.numeroLinea) ?? null
    if (articuloSesId == null && tipos.get(renglon.numeroLinea) === 'ARTICULO') throw new Error(`El renglón ${renglon.numeroLinea} es mercadería y no tiene artículo SES confirmado`)
    return { numeroLinea: renglon.numeroLinea, articuloSesId, ...Object.fromEntries(Object.entries(renglon).filter(([clave]) => clave !== 'numeroLinea')) }
  })
  return {
    version: VERSION_RESPUESTA_FISCAL_EXPERIMENTAL_1,
    renglones,
    pieFiscal: respuesta.interpretacion.pieFiscal,
    resultadoFiscal: respuesta.interpretacion.resultadoFiscal,
    observaciones: respuesta.interpretacion.observaciones,
  }
}
