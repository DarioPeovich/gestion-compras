import Ajv2020 from 'ajv/dist/2020.js'

import { VERSION_CONTRATO_PIE_V2 } from './contratoPieV2.js'
import { PieV2Error } from './erroresPieV2.js'
import { ESQUEMA_RESULTADO_APTO_PIE_V2 } from './esquemaResultadoPieV2.js'
import { jsonCanonico } from './observacionesPieV2.js'

// Persistencia PURA del pie v2 dentro de datos_json (clave `interpretacionPieV2`). Sin I/O, sin reloj y
// sin generar usuarios: fecha (ISO-8601 UTC con milisegundos) y usuario entran como parámetros.
//
// interpretacionPieV2: {
//   version: 1,
//   vigente: null | { estado: VIGENTE, confirmadaEn, confirmadaPorUsuarioId, versiones, resultado },
//   superados: [{ ...mismo contenido, estado: SUPERADO, superadoEn, superadoPorUsuarioId, motivo }]
// }
//
// `resultado` es EXACTAMENTE el resultado de verificarPieV2 (todas sus observaciones), y sólo puede
// persistirse si es apto, VERIFICADO, sin pendientes, incoherencias, contradicciones ni ambigüedades y
// con decisiones aceptadas por el operador (nunca origen IA: el servidor no puede comprobarlo). La
// compatibilidad v1 del resultado es sólo informativa: no se exige que esté materializada (la salida
// hacia la registración se lee del resultado v2, ver salidaPieV2.js). Una decisión aceptada puede conservar origen PERFIL_LOCAL: el servidor
// la proyectó desde el perfil del proveedor y la verificó con la evidencia de este documento. Nunca hay
// dos vigentes ni se trunca la historia.

export const VERSION_BLOQUE_PIE_V2 = 1
export const VERSIONES_PIE_V2 = Object.freeze({
  contrato: VERSION_CONTRATO_PIE_V2,
  resultado: 'PIE_V2_RESULTADO_1',
  adaptador: 'PIE_V2_ADAPTADOR_1',
})
export const MOTIVOS_SUPERACION_PIE_V2 = Object.freeze(['RECONFIRMACION_V2', 'DESCARTE_EXPLICITO'])

const PATRON_FECHA = '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$'
const PATRON_UUID = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'

const objeto = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties })
const fecha = { type: 'string', pattern: PATRON_FECHA }
const uuid = { type: 'string', pattern: PATRON_UUID }
const versiones = objeto({
  contrato: { const: VERSIONES_PIE_V2.contrato },
  resultado: { const: VERSIONES_PIE_V2.resultado },
  adaptador: { const: VERSIONES_PIE_V2.adaptador },
})
const confirmacion = {
  confirmadaEn: fecha,
  confirmadaPorUsuarioId: uuid,
  versiones,
  resultado: ESQUEMA_RESULTADO_APTO_PIE_V2,
}
const entradaVigente = objeto({ estado: { const: 'VIGENTE' }, ...confirmacion })
const entradaSuperada = objeto({
  estado: { const: 'SUPERADO' },
  ...confirmacion,
  superadoEn: fecha,
  superadoPorUsuarioId: uuid,
  motivo: { type: 'string', enum: [...MOTIVOS_SUPERACION_PIE_V2] },
})

export const ESQUEMA_INTERPRETACION_PIE_V2_PERSISTIDA = objeto({
  version: { const: VERSION_BLOQUE_PIE_V2 },
  vigente: { anyOf: [entradaVigente, { type: 'null' }] },
  superados: { type: 'array', items: entradaSuperada },
})

const ajv = new Ajv2020({ allErrors: true, strict: true })
const validadorBloque = ajv.compile(ESQUEMA_INTERPRETACION_PIE_V2_PERSISTIDA)
const validadorResultado = ajv.compile(ESQUEMA_RESULTADO_APTO_PIE_V2)
const erroresAjv = (validador) => (validador.errors ?? []).map((error) => `${error.instancePath || '/'} ${error.message}`)

const instante = (texto) => Date.parse(texto)
// Fecha ISO-8601 UTC real (sin depender de la normalización de Date.parse, que acepta 30 de febrero).
const fechaValida = (texto) => {
  if (typeof texto !== 'string' || !new RegExp(PATRON_FECHA).test(texto)) return false
  const [anio, mes, dia, hora, minuto, segundo] = texto.slice(0, 19).split(/[-T:]/).map(Number)
  const bisiesto = (anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0
  const diasDelMes = [31, bisiesto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mes - 1]
  return mes >= 1 && mes <= 12 && dia >= 1 && dia <= diasDelMes && hora <= 23 && minuto <= 59 && segundo <= 59
    && !Number.isNaN(instante(texto))
}
const usuarioValido = (texto) => typeof texto === 'string' && new RegExp(PATRON_UUID).test(texto)

// Reglas semánticas de un resultado confirmable (además de su forma).
const erroresResultadoConfirmable = (resultado) => {
  const errores = []
  const { verificacionV2 } = resultado
  if (verificacionV2.estado !== 'VERIFICADA') errores.push('el resultado no está VERIFICADO')
  for (const lista of ['pendientes', 'incoherencias', 'contradicciones']) {
    if (verificacionV2[lista].length > 0) errores.push(`el resultado tiene ${lista}`)
  }
  if (resultado.ambiguedades.length > 0) errores.push('el resultado tiene ambigüedades')
  for (const observacion of resultado.observaciones) {
    const origen = observacion.decision?.origen
    if (observacion.decision == null || observacion.decisionValida !== true) errores.push(`la observación ${observacion.id} no tiene una decisión válida`)
    else if (origen === 'IA') errores.push(`la observación ${observacion.id} conserva origen IA (no comprobable por el servidor)`)
    else if (origen === 'SES_ESTRUCTURAL' && observacion.material) errores.push(`la observación ${observacion.id} con importe tiene decisión estructural`)
    if (observacion.explicacion !== null) errores.push(`la observación ${observacion.id} conserva una explicación de IA`)
  }
  if (resultado.seleccionesTributarias.some(({ estado }) => estado !== 'APLICADA')) errores.push('hay selecciones tributarias no aplicadas')
  return errores
}

export const validarResultadoConfirmablePieV2 = (resultado) => {
  if (!validadorResultado(resultado)) return { valido: false, errores: erroresAjv(validadorResultado) }
  const errores = erroresResultadoConfirmable(resultado)
  return { valido: errores.length === 0, errores }
}

export const validarInterpretacionPieV2Persistida = (bloque) => {
  if (!validadorBloque(bloque)) return { valida: false, errores: erroresAjv(validadorBloque) }
  const errores = []
  if (bloque.vigente === null && bloque.superados.length === 0) errores.push('un bloque sin vigente debe conservar historia superada')
  const entradas = [...(bloque.vigente == null ? [] : [bloque.vigente]), ...bloque.superados]
  for (const entrada of entradas) {
    if (!fechaValida(entrada.confirmadaEn) || !usuarioValido(entrada.confirmadaPorUsuarioId)) errores.push('confirmación con fecha o usuario inválidos')
    errores.push(...erroresResultadoConfirmable(entrada.resultado))
  }
  for (const superado of bloque.superados) {
    if (!fechaValida(superado.superadoEn)) errores.push('superación con fecha inválida')
    else if (instante(superado.superadoEn) < instante(superado.confirmadaEn)) errores.push('una interpretación no puede superarse antes de confirmarse')
  }
  return { valida: errores.length === 0, errores }
}

const exigirFechaYUsuario = (fechaIso, usuarioId) => {
  if (!fechaValida(fechaIso) || !usuarioValido(usuarioId)) throw new PieV2Error('PIE_V2_PERSISTIDO_INVALIDO')
}

// Entrada vigente nueva a partir de un resultado real de verificarPieV2.
export const construirEntradaVigentePieV2 = ({ resultado, confirmadaEn, confirmadaPorUsuarioId }) => {
  exigirFechaYUsuario(confirmadaEn, confirmadaPorUsuarioId)
  if (!validarResultadoConfirmablePieV2(resultado).valido) throw new PieV2Error('PIE_V2_PERSISTIDO_INVALIDO')
  return {
    estado: 'VIGENTE',
    confirmadaEn,
    confirmadaPorUsuarioId,
    versiones: { ...VERSIONES_PIE_V2 },
    resultado: structuredClone(resultado),
  }
}

const bloqueValidoOError = (bloque) => {
  if (!validarInterpretacionPieV2Persistida(bloque).valida) throw new PieV2Error('PIE_V2_PERSISTIDO_INVALIDO')
  return bloque
}

// Mueve el vigente COMPLETO a la historia (sin truncar nada) y deja vigente null.
export const superarVigentePieV2 = ({ bloque, fecha: superadoEn, usuarioId, motivo }) => {
  bloqueValidoOError(bloque)
  if (bloque.vigente == null) throw new PieV2Error('PIE_V2_SIN_VIGENTE')
  exigirFechaYUsuario(superadoEn, usuarioId)
  if (!MOTIVOS_SUPERACION_PIE_V2.includes(motivo)) throw new PieV2Error('PIE_V2_PERSISTIDO_INVALIDO')
  const siguiente = {
    version: VERSION_BLOQUE_PIE_V2,
    vigente: null,
    superados: [
      ...structuredClone(bloque.superados),
      { ...structuredClone(bloque.vigente), estado: 'SUPERADO', superadoEn, superadoPorUsuarioId: usuarioId, motivo },
    ],
  }
  return bloqueValidoOError(siguiente)
}

// Confirmación v2 (para R2): un vigente previo pasa a la historia con RECONFIRMACION_V2.
export const confirmarVigentePieV2 = ({ bloque = null, resultado, fecha: confirmadaEn, usuarioId }) => {
  const nuevo = construirEntradaVigentePieV2({ resultado, confirmadaEn, confirmadaPorUsuarioId: usuarioId })
  const base = bloque == null
    ? { version: VERSION_BLOQUE_PIE_V2, vigente: null, superados: [] }
    : bloque.vigente == null ? structuredClone(bloqueValidoOError(bloque))
      : superarVigentePieV2({ bloque, fecha: confirmadaEn, usuarioId, motivo: 'RECONFIRMACION_V2' })
  return bloqueValidoOError({ ...base, vigente: nuevo })
}

// Decisiones del vigente para reabrir Review: las del operador y sus selecciones tributarias locales
// aplicadas. Las confirmadas con origen PERFIL_LOCAL no viajan al cliente como del operador: el servidor
// las reaplica como decisiones del documento (decisionesPerfilPersistidasPieV2).
export const reconstruirDecisionesPieV2 = (bloque) => {
  if (bloque == null || bloque.vigente == null) {
    return { huellaInsumos: null, decisionesOperador: [], resolucionesTributariasOperador: [] }
  }
  bloqueValidoOError(bloque)
  const { resultado } = bloque.vigente
  return {
    huellaInsumos: resultado.huellaInsumos,
    decisionesOperador: resultado.observaciones
      .filter(({ material, decision }) => material && decision?.origen === 'OPERADOR')
      .map(({ id, decision: { origen: _origen, ...decision } }) => ({ id, decision: structuredClone(decision) })),
    resolucionesTributariasOperador: resultado.seleccionesTributarias
      .filter(({ estado }) => estado === 'APLICADA')
      .map(({ id, tributoSesId, tributosRolesID }) => ({ id, tributoSesId, tributosRolesID })),
  }
}

// Decisiones confirmadas con origen PERFIL_LOCAL en el vigente (precedencia del documento sobre una
// nueva proyección del perfil). Vacías sin bloque o sin vigente.
export const decisionesPerfilPersistidasPieV2 = (bloque) => {
  if (bloque == null || bloque.vigente == null) return []
  bloqueValidoOError(bloque)
  return bloque.vigente.resultado.observaciones
    .filter(({ material, decision }) => material && decision?.origen === 'PERFIL_LOCAL')
    .map(({ id, decision: { origen: _origen, ...decision } }) => ({ id, decision: structuredClone(decision) }))
}

// ── Escritura desde el cliente por un camino que no es v2 (confirmación v1 o contingencia) ──
// El cliente nunca fabrica, reemplaza ni elimina el bloque v2 ni las naturalezas del neto confirmadas:
// puede omitirlos (cliente viejo) o reenviarlos idénticos; cualquier otra cosa se rechaza. Con un vigente
// la confirmación por otro camino se bloquea. Devuelve una función que restaura en los datos finales
// exactamente lo persistido.
const iguales = (a, b) => jsonCanonico(a) === jsonCanonico(b)

// Barrera común para TODO escritor que pueda modificar evidencia o resoluciones fuera del camino v2:
// sin bloque, nada que proteger; un bloque inválido o con un vigente impide escribir (el operador debe
// descartarlo explícitamente antes). Un bloque sólo con historia permite continuar. Devuelve el bloque
// persistido (o undefined) para que el escritor lo restaure exactamente.
export const exigirSinPieV2Vigente = (datos) => {
  if (!Object.hasOwn(datos ?? {}, 'interpretacionPieV2')) return undefined
  const bloque = datos.interpretacionPieV2
  if (!validarInterpretacionPieV2Persistida(bloque).valida) throw new PieV2Error('PIE_V2_PERSISTIDO_INVALIDO')
  if (bloque.vigente != null) throw new PieV2Error('PIE_V2_VIGENTE')
  return bloque
}

// Restaura en datos nuevos exactamente el bloque persistido (o lo quita si no existía).
export const restaurarPieV2Persistido = (datos, bloque) => {
  const restaurados = { ...datos }
  if (bloque === undefined) delete restaurados.interpretacionPieV2
  else restaurados.interpretacionPieV2 = structuredClone(bloque)
  return restaurados
}

// Naturalezas del neto confirmadas y persistidas: el cliente puede omitirlas o reenviarlas idénticas,
// nunca crearlas ni modificarlas. Devuelve la función que las restaura en los renglones finales.
const protegerNaturalezasPersistidas = ({ persistidos, confirmados }) => {
  const naturalezas = new Map((persistidos?.lineas ?? [])
    .filter((linea) => Object.hasOwn(linea, 'resolucionNaturalezaNeto'))
    .map((linea) => [linea.numeroLinea, linea.resolucionNaturalezaNeto]))
  for (const linea of confirmados?.lineas ?? []) {
    if (!Object.hasOwn(linea, 'resolucionNaturalezaNeto')) continue
    if (!naturalezas.has(linea.numeroLinea) || !iguales(linea.resolucionNaturalezaNeto, naturalezas.get(linea.numeroLinea))) {
      throw new PieV2Error('PIE_V2_BLOQUE_CLIENTE_NO_PERMITIDO')
    }
  }
  return (lineas) => (lineas ?? []).map((linea) => {
    const copia = { ...linea }
    if (naturalezas.has(linea.numeroLinea)) copia.resolucionNaturalezaNeto = structuredClone(naturalezas.get(linea.numeroLinea))
    else delete copia.resolucionNaturalezaNeto
    return copia
  })
}

export const protegerPieV2EnConfirmacionCliente = ({ persistidos, confirmados }) => {
  const bloque = exigirSinPieV2Vigente(persistidos)
  if (Object.hasOwn(confirmados ?? {}, 'interpretacionPieV2')
    && (bloque === undefined || !iguales(confirmados.interpretacionPieV2, bloque))) {
    throw new PieV2Error('PIE_V2_BLOQUE_CLIENTE_NO_PERMITIDO')
  }
  const restaurarNaturalezas = protegerNaturalezasPersistidas({ persistidos, confirmados })
  return (datosFinales) => {
    const restaurados = restaurarPieV2Persistido(datosFinales, bloque)
    restaurados.lineas = restaurarNaturalezas(datosFinales.lineas)
    return restaurados
  }
}

// ── Confirmación v2 (R2) ──
// El bloque lo construye exclusivamente el servidor: el cliente nunca puede enviarlo, ni siquiera
// idéntico al persistido. Un vigente persistido NO bloquea (se reconfirma y pasa a la historia). Las
// naturalezas del neto sólo provienen de lo persistido. Devuelve el bloque persistido (o null) para
// confirmarVigentePieV2 y la función que deja los datos finales sin bloque y con las naturalezas
// persistidas; el bloque nuevo se agrega recién después de verificar.
export const protegerPieV2EnConfirmacionV2 = ({ persistidos, confirmados }) => {
  let bloque = null
  if (Object.hasOwn(persistidos ?? {}, 'interpretacionPieV2')) {
    bloque = persistidos.interpretacionPieV2
    if (!validarInterpretacionPieV2Persistida(bloque).valida) throw new PieV2Error('PIE_V2_PERSISTIDO_INVALIDO')
  }
  if (Object.hasOwn(confirmados ?? {}, 'interpretacionPieV2')) throw new PieV2Error('PIE_V2_BLOQUE_CLIENTE_NO_PERMITIDO')
  const restaurarNaturalezas = protegerNaturalezasPersistidas({ persistidos, confirmados })
  return {
    bloque: bloque == null ? null : structuredClone(bloque),
    restaurar: (datosFinales) => {
      const restaurados = restaurarPieV2Persistido(datosFinales, undefined)
      restaurados.lineas = restaurarNaturalezas(datosFinales.lineas)
      return restaurados
    },
  }
}
