import { articuloEfectivo } from './laboratorioIaEstado.js'

// Laboratorio IA — Etapa 2: estado LOCAL de la interpretación integral. El matching que se envía y las
// decisiones del operador (aceptar o corregir cada valor) viven sólo en la pantalla: nada se persiste.

// Matching efectivo (documento + correcciones locales) que se envía a la IA.
export const matchingParaConsulta = (matching, correcciones) => matching.map((renglon) => ({
  numeroLinea: renglon.numeroLinea,
  articuloId: articuloEfectivo(renglon, correcciones)?.articuloId ?? null,
}))
export const firmaMatching = (lista) => JSON.stringify(lista)

// Valores por renglón que el operador acepta o corrige.
export const CAMPOS_DECISION = Object.freeze([
  ['cantidadSes', 'Cantidad SES'],
  ['precioCostoUnitarioSes', 'Costo unitario SES'],
  ['netoLinea', 'Neto'],
  ['ivaAlicuota', 'IVA %'],
  ['ivaImporte', 'IVA'],
  ['impuestoInterno', 'Imp. interno'],
  ['icl', 'ICL'],
  ['idc', 'IDC'],
])
export const ETIQUETAS_ESTADO_COMPONENTE = Object.freeze({ NO_APLICA: 'No aplica', NO_DETERMINABLE: 'No determinable' })

const PATRON_DECIMAL = /^-?\d+(\.\d+)?$/
export const normalizarDecimalOperador = (texto) => {
  const limpio = String(texto ?? '').trim().replace(',', '.')
  return PATRON_DECIMAL.test(limpio) ? limpio : null
}

const conDecision = (decisiones, numeroLinea, campo, decision) => ({
  ...decisiones,
  [numeroLinea]: { ...(decisiones[numeroLinea] ?? {}), [campo]: decision },
})

// Aceptar conserva el valor (o el estado) propuesto por la IA.
export const aceptarValor = (decisiones, renglon, campo) => conDecision(decisiones, renglon.numeroLinea, campo, {
  estado: 'ACEPTADO', valor: renglon[campo]?.valor ?? null, estadoComponente: renglon[campo]?.estado ?? null,
})

// Corregir reemplaza el valor por uno del operador (texto decimal). Un valor inválido no se registra.
export const corregirValor = (decisiones, numeroLinea, campo, texto) => {
  const valor = normalizarDecimalOperador(texto)
  return valor == null ? decisiones : conDecision(decisiones, numeroLinea, campo, { estado: 'CORREGIDO', valor, estadoComponente: 'DETERMINADO' })
}

export const descartarDecision = (decisiones, numeroLinea, campo) => ({
  ...decisiones,
  [numeroLinea]: Object.fromEntries(Object.entries(decisiones[numeroLinea] ?? {}).filter(([clave]) => clave !== campo)),
})

// Acepta los valores del renglón que el operador todavía no decidió (no pisa correcciones).
export const aceptarRenglon = (decisiones, renglon) => CAMPOS_DECISION.reduce(
  (actual, [campo]) => (actual[renglon.numeroLinea]?.[campo] != null ? actual : aceptarValor(actual, renglon, campo)),
  decisiones,
)

export const decisionDe = (decisiones, numeroLinea, campo) => decisiones?.[numeroLinea]?.[campo] ?? null

export const resumenDecisiones = (respuesta, decisiones) => {
  const resumen = { aceptados: 0, corregidos: 0, pendientes: 0 }
  for (const renglon of respuesta?.renglones ?? []) {
    for (const [campo] of CAMPOS_DECISION) {
      const decision = decisionDe(decisiones, renglon.numeroLinea, campo)
      if (decision?.estado === 'ACEPTADO') resumen.aceptados += 1
      else if (decision?.estado === 'CORREGIDO') resumen.corregidos += 1
      else resumen.pendientes += 1
    }
  }
  return resumen
}

// Resultado más grave de un conjunto de comprobaciones del verificador SES.
const GRAVEDAD = ['DISCREPANCIA', 'ADVERTENCIA', 'NO_VERIFICABLE', 'REDONDEO', 'OK']
export const peorResultado = (comprobaciones = []) => GRAVEDAD.find((resultado) => comprobaciones.some((item) => item.resultado === resultado)) ?? null
export const ETIQUETAS_RESULTADO = Object.freeze({
  OK: ['Correcto', 'success'],
  REDONDEO: ['Redondeo', 'info'],
  ADVERTENCIA: ['Advertencia', 'warning'],
  NO_VERIFICABLE: ['No verificable', 'default'],
  DISCREPANCIA: ['Discrepancia', 'danger'],
})

// Matching con el que se ejecutó una interpretación guardada (tal como figura en su entrada).
export const matchingDeEntrada = (entrada) => (entrada?.conocidoPorSes?.articulosPorRenglon ?? [])
  .map(({ numeroLinea, articuloSesId }) => ({ numeroLinea, articuloId: articuloSesId ?? null }))

// ── Pie fiscal (sección D) ──
// Tres capas por línea —evidencia documental (OCR), interpretación de la IA y resultado de la verificación
// SES— unidas sólo por identidad (claveConcepto, orden o vínculo declarado), nunca por posición numérica.
// Con la verificación vigente la lectura la entrega SES (verificacion.lecturaPie). Sin ella, una respuesta
// del contrato vigente se une por sus propias claves; una del contrato anterior no se puede unir sin
// ambigüedad, así que sólo se muestra lo que la IA declaró y se pide reverificar.
export const ETIQUETAS_TRATAMIENTO = Object.freeze({
  CARGO_INDEPENDIENTE: 'cargo independiente',
  DISTRIBUIDO_EN_RENGLONES: 'distribuido en renglones',
  RESUMEN_DE_CONCEPTOS: 'resumen de conceptos',
  INFORMATIVO: 'informativo',
  REPRESENTA_CONCEPTO: 'representa un concepto',
})
export const ETIQUETAS_VINCULO = Object.freeze({
  APARICION: 'Aparición',
  CONCEPTO: 'Concepto',
  INFORMACION_ADICIONAL: 'Información adicional (sólo PDF)',
  SIN_VINCULO: 'Sin vínculo demostrable',
})
export const MODOS_PIE = Object.freeze({
  VERIFICADA: 'VERIFICADA',
  IDENTIDAD_DECLARADA: 'IDENTIDAD_DECLARADA',
  ANTERIOR_SIN_LECTURA: 'ANTERIOR_SIN_LECTURA',
})

const resultadoDe = (verificacion, referencia) => peorResultado((verificacion?.global ?? []).filter((item) => item.referencias?.includes(referencia)))
const evidenciaConcepto = (entrada, clave) => {
  const concepto = (entrada?.observadoEnDocumento?.pie?.conceptos ?? []).find((item) => item.claveConcepto === clave)
  return concepto == null ? null : { etiquetaImpresa: concepto.descripcionImpresa ?? concepto.codigoImpreso ?? clave, importe: concepto.importe ?? null }
}
const evidenciaAparicion = (entrada, orden) => {
  const aparicion = (entrada?.observadoEnDocumento?.pie?.apariciones ?? []).find((item) => item.orden === orden)
  return aparicion == null ? null : { etiquetaImpresa: aparicion.etiquetaImpresa ?? null, importe: aparicion.valorNumerico ?? null }
}
const representadoPor = (apariciones) => (clave) => apariciones.filter((item) => item.claveConcepto === clave).map(({ orden }) => orden)

export const lecturaDePie = ({ respuesta, verificacion, entrada }) => {
  const lectura = verificacion?.lecturaPie ?? null
  if (lectura != null) {
    const representantes = representadoPor(lectura.apariciones)
    return {
      modo: MODOS_PIE.VERIFICADA,
      contrato: lectura.contrato,
      compatibilidad: lectura.compatibilidad,
      apariciones: lectura.apariciones.map((item) => ({ ...item, resultado: resultadoDe(verificacion, `aparicion:${item.orden}`) })),
      conceptos: lectura.conceptos.map((item) => ({
        ...item, representadoPor: representantes(item.claveConcepto), resultado: resultadoDe(verificacion, `concepto:${item.claveConcepto}`),
      })),
      informacionAdicional: lectura.informacionAdicional,
      observaciones: lectura.observaciones ?? [],
      vinculos: lectura.vinculos,
      noResueltos: lectura.noResueltos,
      items: [],
    }
  }
  const pie = respuesta?.pie
  if (pie?.apariciones != null) {
    const representantes = representadoPor(pie.apariciones)
    return {
      modo: MODOS_PIE.IDENTIDAD_DECLARADA,
      contrato: respuesta.version,
      compatibilidad: null,
      apariciones: pie.apariciones.map((item) => ({ ...item, evidencia: evidenciaAparicion(entrada, item.orden), resultado: null })),
      conceptos: pie.conceptos.map((item) => ({ ...item, evidencia: evidenciaConcepto(entrada, item.claveConcepto), representadoPor: representantes(item.claveConcepto), resultado: null })),
      informacionAdicional: pie.informacionAdicional ?? [],
      observaciones: [],
      vinculos: [],
      noResueltos: [],
      items: [],
    }
  }
  return {
    modo: MODOS_PIE.ANTERIOR_SIN_LECTURA,
    contrato: respuesta?.version ?? null,
    compatibilidad: null,
    apariciones: [],
    conceptos: [],
    informacionAdicional: [],
    observaciones: [],
    vinculos: [],
    noResueltos: [],
    // Lo que declaró la IA, con sus propias etiquetas e importes: ninguno se toma del OCR por su número.
    items: (pie?.conceptos ?? []).map((item) => ({
      ordenRespuesta: item.orden, etiquetaImpresa: item.etiquetaImpresa, importe: item.importe, clasificacion: item.clasificacion, distribuidoEnRenglones: item.distribuidoEnRenglones,
    })),
  }
}

// Una diferencia entre el importe interpretado y el documental se resalta; ninguno reemplaza al otro.
export const importesDifieren = (ia, evidencia) => ia != null && evidencia != null && Number(ia) !== Number(evidencia)

// ── Derivaciones (contrato INTEGRAL_3) ──
// Cómo dice la IA que obtuvo cada valor, con el análisis estructural de SES (resultado.derivaciones). SES no
// ejecuta las fórmulas: «estructura completa» no es una validación, y la reutilización es una hipótesis de la IA.
export const ETIQUETAS_ESTADO_DERIVACION = Object.freeze({
  COMPLETA: ['Estructura completa (no ejecutada)', 'info'],
  CON_OBSERVACIONES: ['Con observaciones', 'warning'],
  NO_DETERMINADA: ['No determinada por la IA', 'default'],
})
export const ETIQUETAS_REUTILIZACION = Object.freeze({
  POTENCIALMENTE_REUTILIZABLE: 'Reutilizable según la IA (hipótesis)',
  SOLO_DOCUMENTO_ACTUAL: 'Sólo este documento, según la IA',
  NO_DETERMINADA: 'Reutilización no determinada',
})
export const ETIQUETAS_CONDICION = Object.freeze({ ESTRUCTURAL: 'Estructural', SEMANTICA: 'Semántica', SUPUESTO: 'Supuesto' })
const ETIQUETAS_OBJETIVO = Object.freeze({
  ...Object.fromEntries(CAMPOS_DECISION),
  cantidadDocumental: 'Cantidad documental',
  unidadesPorBulto: 'Unidades por bulto',
  precioDocumental: 'Precio documental',
})
export const etiquetaObjetivo = ({ componente, ordenDescuento, claveConcepto }) => {
  if (claveConcepto != null) return claveConcepto
  if (componente === 'descuento') return `Descuento ${ordenDescuento ?? '?'}`
  return ETIQUETAS_OBJETIVO[componente] ?? componente
}

// Dónde está el dato de un operando, en palabras (sólo lo que declaró la IA).
export const referenciaOperando = ({ origen, referencia }) => {
  const r = referencia ?? {}
  const renglon = r.numeroLinea == null ? '' : `renglón ${r.numeroLinea} · `
  switch (origen) {
    case 'COLUMNA_DOCUMENTAL': return `${renglon}columna ${r.ordenColumna ?? '?'}`
    case 'DESCRIPCION_DOCUMENTAL': return `${renglon}texto «${r.textoImpreso ?? '?'}»`
    case 'CONCEPTO_PIE': return `concepto del pie ${r.claveConcepto ?? '?'}`
    case 'APARICION_PIE': return `aparición ${r.ordenAparicion ?? '?'} del pie`
    case 'DATO_MAESTRO_SES': return `${renglon}maestro SES: ${r.campoMaestro ?? '?'}`
    case 'VALOR_DERIVADO': return r.componente == null
      ? `concepto interpretado ${r.claveConcepto ?? '?'}`
      : `${renglon}${etiquetaObjetivo({ componente: r.componente, ordenDescuento: r.ordenDescuento })} interpretado`
    case 'CONSTANTE': return 'constante'
    default: return 'otra fuente'
  }
}

// Derivaciones de un renglón: null si la ejecución no las tiene (contratos anteriores).
export const derivacionesDeRenglon = (analisis, numeroLinea) => {
  if (analisis == null) return null
  return analisis.renglones.find((renglon) => renglon.numeroLinea === numeroLinea) ?? { numeroLinea, derivaciones: [], sinDerivacion: [] }
}
export const resumenDerivaciones = (derivaciones = []) => ({
  total: derivaciones.length,
  completas: derivaciones.filter(({ analisis }) => analisis.estado === 'COMPLETA').length,
  conObservaciones: derivaciones.filter(({ analisis }) => analisis.estado === 'CON_OBSERVACIONES').length,
  noDeterminadas: derivaciones.filter(({ analisis }) => analisis.estado === 'NO_DETERMINADA').length,
  requierenInterpretacion: derivaciones.filter(({ analisis }) => analisis.requiereInterpretacionHumana).length,
})
// Claves de valores sin derivación del análisis SES ('netoLinea', 'descuento:1').
export const etiquetaSinDerivacion = (clave) => (clave.startsWith('descuento:')
  ? etiquetaObjetivo({ componente: 'descuento', ordenDescuento: clave.split(':')[1] })
  : etiquetaObjetivo({ componente: clave }))

// Etapa 2.2: contrato (versión de la respuesta) de una ejecución guardada, informado por el servidor. Sin `contrato` (servidor
// anterior) se asume el circuito actual, para no ocultar ejecuciones históricas.
export const etiquetaContrato = (contrato) => {
  if (contrato == null || contrato.version == null) return 'Sin versión'
  const estado = { ACTIVO: 'vigente', HISTORICO: 'histórico', EXPERIMENTAL: 'experimental', NO_ADMITIDO: 'no admitido' }[contrato.estado]
  return `${contrato.nombre ?? contrato.version}${estado ? ` (${estado})` : ''}`
}
export const contratoSoporta = (contrato, capacidad) => contrato == null || contrato.soporte?.[capacidad] !== false
