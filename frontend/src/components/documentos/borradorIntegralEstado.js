import {
  ESTADO_INTEGRAL_APLICABLE,
  construirClaveInsumosIntegral,
  construirPayloadInterpretacionIntegral,
  descartarSugerenciaIntegral,
  registrarSugerenciaIntegralVigente,
} from './sugerenciaIntegralEstado.js'

// Borrador de una interpretación integral PARCIAL, en el estado de Review (sólo transitorio).
//
// Vive en `estado.borradorIntegral`, fuera de datosDraft, reglas, propuestas económicas y del
// payload de confirmación. Contiene el borrador que devolvió SES (decisiones de la IA intactas y
// referencias de lo corregible), las correcciones del operador y el último resultado de SES. Las
// correcciones sólo pueden recaer sobre lo que SES indicó como corregible. La reverificación es
// siempre una acción expresa del operador y nunca vuelve a consultar a la IA. Sólo un resultado
// APLICABLE_INTEGRAL pasa a ser una sugerencia aplicable; aplicarla sigue siendo otro clic.

export const ESTADO_INTEGRAL_PARCIAL = 'PARCIAL'
export const CLASIFICACIONES_CORRECCION_PIE = Object.freeze(['ESTRUCTURAL', 'TRIBUTO', 'INFORMACION_ADICIONAL'])
export const CONCEPTOS_ESTRUCTURALES_CORREGIBLES = Object.freeze(['NETO_GRAVADO', 'NETO_NO_GRAVADO', 'EXENTO', 'IVA_TOTAL'])

const sinPropiedades = (objeto, claves) => {
  const copia = { ...objeto }
  for (const clave of claves) delete copia[clave]
  return copia
}
const sinBorradorNiMetadatos = (respuesta) => sinPropiedades(respuesta, ['borrador', 'metadatos', 'ok'])
const CORRECCIONES_VACIAS = Object.freeze({ tributosLocales: [], pieConceptos: [], pieApariciones: [] })

// Referencias corregibles acumuladas: lo que SES indicó en algún borrador de esta propuesta. Una
// corrección ya hecha deja de aparecer como pendiente, pero sigue siendo editable o quitable.
const acumularReferencias = (previas, borrador) => {
  const tributos = new Map((previas?.tributos ?? []).map((item) => [item.tributoLogico, item]))
  const conceptos = new Map((previas?.conceptos ?? []).map((item) => [item.claveConcepto, item]))
  const apariciones = new Map((previas?.apariciones ?? []).map((item) => [item.orden, item]))
  for (const pendiente of borrador.pendientesCorregibles) {
    if (pendiente.tipo === 'TRIBUTO_LOCAL') tributos.set(pendiente.tributoLogico, structuredClone(pendiente))
    if (pendiente.tipo === 'PIE_CONCEPTO') conceptos.set(pendiente.claveConcepto, structuredClone(pendiente))
    if (pendiente.tipo === 'PIE_APARICION') apariciones.set(pendiente.orden, structuredClone(pendiente))
  }
  return { tributos: [...tributos.values()], conceptos: [...conceptos.values()], apariciones: [...apariciones.values()] }
}

export const borradorIntegralVigente = (estado, documentoId) => (
  estado?.borradorIntegral != null
  && estado.borradorIntegral.documentoId === documentoId
  && estado.borradorIntegral.claveInsumos === construirClaveInsumosIntegral(estado, documentoId)
)

// Sólo una respuesta PARCIAL con borrador, para este documento y con los insumos vigentes.
export const registrarBorradorIntegral = (estado, respuesta, claveInsumos, documentoId) => {
  if (respuesta?.estado !== ESTADO_INTEGRAL_PARCIAL || respuesta?.borrador == null
    || respuesta.borrador.documentoId !== documentoId
    || construirClaveInsumosIntegral(estado, documentoId) !== claveInsumos) return estado
  return {
    ...estado,
    borradorIntegral: {
      documentoId,
      claveInsumos,
      borrador: structuredClone(respuesta.borrador),
      referencias: acumularReferencias(null, respuesta.borrador),
      correcciones: structuredClone(respuesta.borrador.correccionesOperador ?? CORRECCIONES_VACIAS),
      resultado: sinBorradorNiMetadatos(structuredClone(respuesta)),
      error: null,
    },
  }
}

// Toda edición cambia sólo las correcciones, borra el resultado y el error anteriores y descarta una
// sugerencia aplicable que se hubiera obtenido con las correcciones previas.
const editarCorrecciones = (estado, editar) => {
  if (estado?.borradorIntegral == null) return estado
  const actual = estado.borradorIntegral
  return {
    ...descartarSugerenciaIntegral(estado),
    borradorIntegral: { ...actual, correcciones: editar(structuredClone(actual.correcciones)), resultado: null, error: null },
  }
}
const reemplazar = (lista, clave, valor, nuevo) => [
  ...lista.filter((item) => item[clave] !== valor),
  ...(nuevo == null ? [] : [nuevo]),
]

// Tributo y rol locales para un tributoLogico corregible; null en ambos quita la selección.
export const cambiarTributoLocalBorrador = (estado, tributoLogico, { tributoSesId = null, tributosRolesID = null } = {}) => {
  if (!estado?.borradorIntegral?.referencias.tributos.some((item) => item.tributoLogico === tributoLogico)) return estado
  const vacia = tributoSesId == null && tributosRolesID == null
  return editarCorrecciones(estado, (correcciones) => ({
    ...correcciones,
    tributosLocales: reemplazar(correcciones.tributosLocales, 'tributoLogico', tributoLogico,
      vacia ? null : { tributoLogico, tributoSesId, tributosRolesID }),
  }))
}

// Clasificación corregida de un concepto del pie corregible; null quita la corrección.
export const cambiarCorreccionConceptoBorrador = (estado, claveConcepto, correccion) => {
  if (!estado?.borradorIntegral?.referencias.conceptos.some((item) => item.claveConcepto === claveConcepto)) return estado
  return editarCorrecciones(estado, (correcciones) => ({
    ...correcciones,
    pieConceptos: reemplazar(correcciones.pieConceptos, 'claveConcepto', claveConcepto, correccion == null ? null : {
      claveConcepto,
      clasificacion: correccion.clasificacion,
      conceptoEstructural: correccion.clasificacion === 'ESTRUCTURAL' ? correccion.conceptoEstructural ?? null : null,
    }),
  }))
}

// Clasificación corregida de una aparición corregible; null quita la corrección. Una aparición
// corregida como TRIBUTO necesitaría elegir su concepto: no se ofrece (sólo ESTRUCTURAL o
// INFORMACION_ADICIONAL, sin vínculo).
export const cambiarCorreccionAparicionBorrador = (estado, orden, correccion) => {
  if (!estado?.borradorIntegral?.referencias.apariciones.some((item) => item.orden === orden)) return estado
  if (correccion != null && correccion.clasificacion === 'TRIBUTO') return estado
  return editarCorrecciones(estado, (correcciones) => ({
    ...correcciones,
    pieApariciones: reemplazar(correcciones.pieApariciones, 'orden', orden, correccion == null ? null : {
      orden,
      clasificacion: correccion.clasificacion,
      conceptoEstructural: correccion.clasificacion === 'ESTRUCTURAL' ? correccion.conceptoEstructural ?? null : null,
      claveConcepto: null,
    }),
  }))
}

// Correcciones completas, las únicas que viajan; las incompletas quedan sólo en pantalla.
const correccionesCompletas = (correcciones) => ({
  tributosLocales: correcciones.tributosLocales
    .filter((item) => Number.isSafeInteger(item.tributoSesId) && item.tributoSesId > 0
      && Number.isSafeInteger(item.tributosRolesID) && item.tributosRolesID > 0)
    .map(({ tributoLogico, tributoSesId, tributosRolesID }) => ({ tributoLogico, tributoSesId, tributosRolesID })),
  pieConceptos: correcciones.pieConceptos
    .filter((item) => CLASIFICACIONES_CORRECCION_PIE.includes(item.clasificacion)
      && (item.clasificacion !== 'ESTRUCTURAL' || CONCEPTOS_ESTRUCTURALES_CORREGIBLES.includes(item.conceptoEstructural))),
  pieApariciones: correcciones.pieApariciones
    .filter((item) => ['ESTRUCTURAL', 'INFORMACION_ADICIONAL'].includes(item.clasificacion)
      && (item.clasificacion !== 'ESTRUCTURAL' || CONCEPTOS_ESTRUCTURALES_CORREGIBLES.includes(item.conceptoEstructural))),
})

export const correccionesIncompletas = (estado) => {
  const correcciones = estado?.borradorIntegral?.correcciones ?? CORRECCIONES_VACIAS
  const completas = correccionesCompletas(correcciones)
  return completas.tributosLocales.length !== correcciones.tributosLocales.length
    || completas.pieConceptos.length !== correcciones.pieConceptos.length
    || completas.pieApariciones.length !== correcciones.pieApariciones.length
}

export const construirPayloadReverificacionIntegral = (estado) => {
  const { borrador, correcciones } = estado.borradorIntegral
  return {
    ...construirPayloadInterpretacionIntegral(estado),
    huellaInsumos: borrador.huellaInsumos,
    decisiones: structuredClone(borrador.decisiones),
    correccionesOperador: correccionesCompletas(correcciones),
  }
}

// Resultado de SES: APLICABLE pasa a sugerencia aplicable (sin aplicarla); PARCIAL con borrador lo
// actualiza conservando las correcciones; cualquier otro resultado sólo se muestra.
export const registrarResultadoReverificacion = (estado, respuesta, claveInsumos, documentoId) => {
  if (!borradorIntegralVigente(estado, documentoId) || estado.borradorIntegral.claveInsumos !== claveInsumos) return estado
  const actual = estado.borradorIntegral
  const resultado = sinBorradorNiMetadatos(structuredClone(respuesta))
  if (respuesta?.estado === ESTADO_INTEGRAL_APLICABLE) {
    const registrado = registrarSugerenciaIntegralVigente(estado, sinBorradorNiMetadatos(respuesta), claveInsumos, documentoId)
    return { ...registrado, borradorIntegral: { ...actual, resultado, error: null } }
  }
  const borrador = respuesta?.estado === ESTADO_INTEGRAL_PARCIAL && respuesta?.borrador?.documentoId === documentoId
    ? structuredClone(respuesta.borrador)
    : actual.borrador
  return {
    ...estado,
    borradorIntegral: {
      ...actual,
      borrador,
      referencias: borrador === actual.borrador ? actual.referencias : acumularReferencias(actual.referencias, borrador),
      resultado,
      error: null,
    },
  }
}

export const registrarErrorReverificacion = (estado, mensaje) => (
  estado?.borradorIntegral == null ? estado : { ...estado, borradorIntegral: { ...estado.borradorIntegral, error: mensaje } }
)

// Descartar borra el borrador, sus correcciones, su resultado y la sugerencia que hubiera producido.
// No toca nada más de Review.
export const descartarBorradorIntegral = (estado) => (
  estado?.borradorIntegral == null ? estado : sinPropiedades(descartarSugerenciaIntegral(estado), ['borradorIntegral'])
)

export const invalidarBorradorIntegralObsoleto = (estado, documentoId) => (
  estado?.borradorIntegral == null || borradorIntegralVigente(estado, documentoId)
    ? estado
    : descartarBorradorIntegral(estado)
)
