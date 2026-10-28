import { createHash } from 'node:crypto'

import { COMPONENTES_DERIVABLES, VERSION_RESPUESTA_LABORATORIO_IA } from '../../src/domain/laboratorioIa/contratoInterpretacionIntegral.js'

// Laboratorio IA — preparación de INTEGRAL_3 para condiciones ejecutables. AISLADO, puro y en memoria: no lee archivos,
// no usa base de datos ni red y no consulta a OpenAI.
//
// Extrae las derivaciones de una respuesta INTEGRAL_3 (renglones y pie) a un catálogo con identificadores estables y
// una huella de integridad. Las fórmulas y los operandos se conservan tal como los entregó la IA: el catálogo no los
// interpreta, no los normaliza ni los corrige. Las condiciones y la reutilización en lenguaje natural se conservan
// como información, pero no forman parte de la huella: son lo que una consulta posterior reemplazará por condiciones
// ejecutables.

export const VERSION_CATALOGO_DERIVACIONES = 'LABORATORIO_IA_CATALOGO_DERIVACIONES_1'

const ordenCanonico = (valor) => {
  if (Array.isArray(valor)) return valor.map(ordenCanonico)
  if (valor != null && typeof valor === 'object') {
    return Object.fromEntries(Object.keys(valor).sort().map((clave) => [clave, ordenCanonico(valor[clave])]))
  }
  return valor
}
export const jsonCanonico = (valor) => JSON.stringify(ordenCanonico(valor))
export const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')

const congelar = (valor) => {
  if (valor != null && typeof valor === 'object' && !Object.isFrozen(valor)) {
    Object.freeze(valor)
    for (const hijo of Object.values(valor)) congelar(hijo)
  }
  return valor
}

// Identificador estable: sólo depende del renglón y del componente (no del orden en la respuesta).
//   R10.netoLinea · R3.descuento.1 · PIE.tributosGlobalesExtraidos:0
export const idDerivacion = (objetivo) => {
  if (objetivo.claveConcepto != null) return `PIE.${objetivo.claveConcepto}`
  return objetivo.componente === 'descuento'
    ? `R${objetivo.numeroLinea}.descuento.${objetivo.ordenDescuento}`
    : `R${objetivo.numeroLinea}.${objetivo.componente}`
}
// Destino económico: lo que varias derivaciones (de distintos renglones) obtienen. Una alternativa por derivación.
export const destinoDe = (objetivo) => {
  if (objetivo.claveConcepto != null) return `PIE.${objetivo.claveConcepto}`
  return objetivo.componente === 'descuento' ? `descuento.${objetivo.ordenDescuento}` : objetivo.componente
}

// Lo que la huella protege: qué se calcula, con qué fórmula y con qué operandos (todo el objeto, incluidos valor y unidad).
const nucleo = (derivacion, objetivo) => ({
  objetivo,
  tipo: derivacion.tipo,
  formula: derivacion.formula ?? null,
  operandos: derivacion.operandos ?? [],
})
export const huellaDerivacion = (derivacion, objetivo) => sha256(jsonCanonico(nucleo(derivacion, objetivo)))
const huellaConjunto = (entradas) => sha256(jsonCanonico(entradas.map(({ id, huella }) => [id, huella]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))))

export const extraerCatalogoDerivaciones = (respuesta) => {
  const errores = []
  if (respuesta?.version !== VERSION_RESPUESTA_LABORATORIO_IA) {
    return { valido: false, errores: [`la respuesta debe ser ${VERSION_RESPUESTA_LABORATORIO_IA} (es ${respuesta?.version ?? 'desconocida'})`], catalogo: null }
  }
  const entradas = []
  const ids = new Set()
  const agregar = (derivacion, objetivo) => {
    const id = idDerivacion(objetivo)
    if (ids.has(id)) {
      errores.push(`${id}: la respuesta declara más de una derivación para el mismo valor`)
      return
    }
    ids.add(id)
    entradas.push({ id, destino: destinoDe(objetivo), objetivo, derivacion: structuredClone(derivacion), huella: huellaDerivacion(derivacion, objetivo) })
  }
  for (const renglon of respuesta.renglones ?? []) {
    for (const derivacion of renglon.derivaciones ?? []) {
      if (!COMPONENTES_DERIVABLES.includes(derivacion.componente)) {
        errores.push(`renglón ${renglon.numeroLinea}: componente desconocido «${derivacion.componente}»`)
      } else if (derivacion.componente === 'descuento' && !Number.isInteger(derivacion.ordenDescuento)) {
        errores.push(`renglón ${renglon.numeroLinea}: un descuento necesita su ordenDescuento`)
      } else {
        agregar(derivacion, { numeroLinea: renglon.numeroLinea, componente: derivacion.componente, ordenDescuento: derivacion.componente === 'descuento' ? derivacion.ordenDescuento : null })
      }
    }
  }
  for (const derivacion of respuesta.pie?.derivaciones ?? []) {
    if (typeof derivacion.claveConcepto !== 'string' || derivacion.claveConcepto === '') errores.push('pie: una derivación no indica su claveConcepto')
    else agregar(derivacion, { claveConcepto: derivacion.claveConcepto })
  }
  if (errores.length > 0) return { valido: false, errores, catalogo: null }
  const catalogo = {
    version: VERSION_CATALOGO_DERIVACIONES,
    versionRespuesta: respuesta.version,
    total: entradas.length,
    derivaciones: entradas,
    huella: huellaConjunto(entradas),
  }
  return { valido: true, errores: [], catalogo: congelar(catalogo) }
}

// Comprueba que el catálogo no cambió: recalcula la huella de cada derivación y la del conjunto. `huellaEsperada` es la
// huella que se registró al extraerlo (fuera del propio catálogo).
export const verificarCatalogo = (catalogo, { huellaEsperada = null } = {}) => {
  const modificadas = []
  const repetidas = []
  const vistos = new Set()
  for (const entrada of catalogo?.derivaciones ?? []) {
    if (vistos.has(entrada.id)) repetidas.push(entrada.id)
    vistos.add(entrada.id)
    if (entrada.id !== idDerivacion(entrada.objetivo) || entrada.destino !== destinoDe(entrada.objetivo)) modificadas.push(entrada.id)
    else if (entrada.huella !== huellaDerivacion(entrada.derivacion, entrada.objetivo)) modificadas.push(entrada.id)
  }
  const huellaActual = huellaConjunto(catalogo?.derivaciones ?? [])
  const errores = [
    ...modificadas.map((id) => `${id}: la derivación no coincide con su huella`),
    ...repetidas.map((id) => `${id}: identificador repetido`),
    ...(huellaActual !== catalogo?.huella ? ['la huella del conjunto no coincide: se agregó, quitó o cambió una derivación'] : []),
    ...(huellaEsperada != null && catalogo?.huella !== huellaEsperada ? ['la huella del catálogo no es la registrada al extraerlo'] : []),
  ]
  return { integro: errores.length === 0, modificadas, errores, huellaActual }
}

// Compara el catálogo con la respuesta de la que debería provenir.
export const verificarCatalogoContraRespuesta = (catalogo, respuesta) => {
  const extraido = extraerCatalogoDerivaciones(respuesta)
  if (!extraido.valido) return { integro: false, errores: extraido.errores }
  const propio = verificarCatalogo(catalogo)
  const errores = [...propio.errores, ...(extraido.catalogo.huella !== catalogo?.huella ? ['el catálogo no coincide con las derivaciones de la respuesta'] : [])]
  return { integro: errores.length === 0, errores }
}
