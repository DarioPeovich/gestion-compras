import { createHash } from 'node:crypto'

// Clasificación confirmada de renglones (contrato general, no exclusivo de la IA ni de un proveedor).
//
// `lineas[].tipoLinea` es SIEMPRE la clasificación efectiva: la que consumen el evaluador, la
// conciliación, el adaptador hacia NuevoComprobante y el registro. Cuando el operador confirma una
// clasificación distinta de la que informó el documento, la decisión queda registrada en
//
//   datos.clasificacionRenglonesConfirmada = {
//     version: 1,
//     renglones: [{ numeroLinea, tipoLinea, tipoLineaDocumental, huellaEvidencia, origen: 'OPERADOR' }],
//   }
//
// con una entrada por renglón reclasificado (sólo esos). `tipoLineaDocumental` conserva, para
// auditoría, el tipo que informó el documento; la evidencia (`extraido`) nunca se modifica.
// `huellaEvidencia` es la huella de la evidencia documental del renglón sobre la que se decidió: si
// la Verificación Documental la cambia, la decisión deja de ser vigente y no puede confirmarse.
// Una propuesta transitoria puede venir de la IA, pero lo que se persiste es la decisión del
// operador que la aplicó y confirmó.

export const VERSION_CLASIFICACION_RENGLONES = 1
export const TIPOS_LINEA_CLASIFICABLES = Object.freeze(['ARTICULO', 'CONCEPTO'])
const CLAVES_RENGLON = ['huellaEvidencia', 'numeroLinea', 'origen', 'tipoLinea', 'tipoLineaDocumental']

const objetoPlano = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
const clavesExactas = (valor, claves) => objetoPlano(valor)
  && Object.keys(valor).sort().join(',') === [...claves].sort().join(',')
const enteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0
const celdas = (lista) => (Array.isArray(lista) ? lista : [])
  .map((celda) => [celda?.ordenColumna ?? null, celda?.valorObservado ?? null, celda?.valorDecimal ?? null])
  .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0))

// Huella de los campos del renglón que la Verificación Documental puede corregir (código,
// descripción, unidad, cantidad y celdas observadas). No incluye campos que Review deriva de la
// interpretación de columnas (por ejemplo, el neto de línea).
export const huellaEvidenciaRenglon = (linea) => createHash('sha256').update(JSON.stringify([
  linea?.numeroLinea ?? null,
  linea?.extraido?.codigoProveedor ?? null,
  linea?.extraido?.descripcion ?? null,
  linea?.extraido?.unidad ?? null,
  linea?.extraido?.cantidad ?? null,
  celdas(linea?.extraido?.valoresEconomicosObservados),
  celdas(linea?.extraido?.valoresColumnasDetalleObservados),
])).digest('hex')

// Huellas de la evidencia PERSISTIDA de cada renglón, emitidas por el backend para que Review declare
// una reclasificación sin calcular criptografía en el navegador. Se recalculan en cada carga de la
// revisión y en cada confirmación de la Verificación Documental (la evidencia puede cambiar ahí).
export const huellasEvidenciaRenglones = (datos) => Object.fromEntries(
  (Array.isArray(datos?.lineas) ? datos.lineas : [])
    .filter((linea) => Number.isSafeInteger(linea?.numeroLinea))
    .map((linea) => [linea.numeroLinea, huellaEvidenciaRenglon(linea)]),
)

export const clasificacionRenglonesEstructuraValida = (contrato) => clavesExactas(contrato, ['renglones', 'version'])
  && contrato.version === VERSION_CLASIFICACION_RENGLONES
  && Array.isArray(contrato.renglones)
  && contrato.renglones.every((renglon) => clavesExactas(renglon, CLAVES_RENGLON)
    && enteroPositivo(renglon.numeroLinea)
    && TIPOS_LINEA_CLASIFICABLES.includes(renglon.tipoLinea)
    && TIPOS_LINEA_CLASIFICABLES.includes(renglon.tipoLineaDocumental)
    && renglon.tipoLinea !== renglon.tipoLineaDocumental
    && typeof renglon.huellaEvidencia === 'string' && /^[0-9a-f]{64}$/.test(renglon.huellaEvidencia)
    && renglon.origen === 'OPERADOR')
  && new Set(contrato.renglones.map((renglon) => renglon.numeroLinea)).size === contrato.renglones.length

// Coherencia interna de un documento: cada entrada corresponde a un renglón existente cuya
// clasificación efectiva es la confirmada. No mira la huella (eso exige el documento persistido).
export const clasificacionRenglonesCoherente = (datos) => {
  const contrato = datos?.clasificacionRenglonesConfirmada
  if (contrato === undefined) return true
  if (!clasificacionRenglonesEstructuraValida(contrato)) return false
  const porNumero = new Map((Array.isArray(datos?.lineas) ? datos.lineas : []).map((linea) => [linea?.numeroLinea, linea]))
  return contrato.renglones.every((renglon) => porNumero.get(renglon.numeroLinea)?.tipoLinea === renglon.tipoLinea)
}

const renglonesPorNumero = (datos) => new Map((datos?.clasificacionRenglonesConfirmada?.renglones ?? [])
  .map((renglon) => [renglon.numeroLinea, renglon]))

// Tipo documental (OCR) de cada renglón de un documento persistido: el registrado en su contrato si
// fue reclasificado; si no, su tipo actual.
export const tiposLineaDocumentales = (datosPersistidos) => {
  const confirmados = renglonesPorNumero(datosPersistidos)
  return new Map((datosPersistidos?.lineas ?? []).map((linea) => [
    linea.numeroLinea, confirmados.get(linea.numeroLinea)?.tipoLineaDocumental ?? linea.tipoLinea,
  ]))
}

// Validación autoritativa al confirmar: compara la clasificación enviada con el documento
// PERSISTIDO. Devuelve null si es válida o un motivo cerrado si no lo es.
//  - mismos renglones, en el mismo orden;
//  - un renglón sin entrada conserva su tipo documental;
//  - una entrada declara el tipo documental real, una clasificación distinta y la huella vigente
//    de la evidencia persistida (y la evidencia enviada no puede diferir de la persistida).
export const motivoClasificacionRenglonesInvalida = ({ datosPersistidos, datosConfirmados }) => {
  const contrato = datosConfirmados?.clasificacionRenglonesConfirmada
  if (contrato !== undefined && !clasificacionRenglonesEstructuraValida(contrato)) return 'ESTRUCTURA_INVALIDA'
  const persistidas = Array.isArray(datosPersistidos?.lineas) ? datosPersistidos.lineas : []
  const confirmadas = Array.isArray(datosConfirmados?.lineas) ? datosConfirmados.lineas : []
  if (persistidas.length !== confirmadas.length) return 'RENGLONES_NO_COINCIDEN'
  const documentales = tiposLineaDocumentales(datosPersistidos)
  const entradas = renglonesPorNumero(datosConfirmados)
  for (let indice = 0; indice < persistidas.length; indice += 1) {
    const persistida = persistidas[indice]
    const confirmada = confirmadas[indice]
    if (persistida.numeroLinea !== confirmada.numeroLinea) return 'RENGLONES_NO_COINCIDEN'
    const documental = documentales.get(persistida.numeroLinea)
    const entrada = entradas.get(persistida.numeroLinea)
    if (entrada === undefined) {
      if (confirmada.tipoLinea !== documental) return 'CLASIFICACION_SIN_DECISION'
      continue
    }
    if (entrada.tipoLineaDocumental !== documental) return 'TIPO_DOCUMENTAL_NO_COINCIDE'
    if (confirmada.tipoLinea !== entrada.tipoLinea) return 'CLASIFICACION_NO_COINCIDE'
    const huellaPersistida = huellaEvidenciaRenglon(persistida)
    if (entrada.huellaEvidencia !== huellaPersistida || huellaEvidenciaRenglon(confirmada) !== huellaPersistida) {
      return 'HUELLA_OBSOLETA'
    }
  }
  if ([...entradas.keys()].some((numero) => !documentales.has(numero))) return 'RENGLON_INEXISTENTE'
  return null
}
