import { decimalDesde } from '../../utils/decimalCompras.js'
import { clavesExactas, normalizarEncabezado, objetoPlano } from '../interpretacionFactura/normalizacion.js'
import {
  CLASES_TRIBUTO_PORTABLE,
  CONCEPTOS_PIE_V2,
  DESTINOS_TRIBUTO_LINEA_PIE_V2,
  IMPUESTOS_PERCEPCION_PORTABLE,
  JURISDICCIONES_PORTABLES,
  OPERACIONES_CONTROL_PIE_V2,
  ROLES_PIE_V2,
} from './contratoPieV2.js'
import { prepararObservacionesPieV2 } from './observacionesPieV2.js'
import { clasificarDiagnosticoPieV2 } from './propuestaIAPieV2.js'
import { verificarPieV2 } from './verificadorPieV2.js'

// Pie v2 APRENDIDO en el perfil del proveedor (dominio puro: sin I/O, IA, entorno ni reloj; no muta sus
// argumentos). El perfil guarda REGLAS PORTABLES del pie; los importes y los cálculos se reconstruyen
// siempre con la evidencia de la factura actual y los verifica P1 (verificarPieV2), que sigue siendo la
// autoridad final: el perfil propone decisiones, nunca evita controles.
//
// Sección portable `pieV2` del PerfilInterpretacionFactura:
// {
//   version: 1,
//   observaciones: [{
//     etiqueta,                 // etiqueta impresa NORMALIZADA (mayúsculas, sin tildes, espacios colapsados)
//     signo,                    // POSITIVO | NEGATIVO: señal estructural del importe (nunca el importe)
//     decision: {               // los seis campos del contrato v2, con referencias portables:
//       rol, concepto, incluye, alicuotaIva, identidadTributaria,
//       operacion: null | { tipo, objetivo: <etiqueta> | null, sumandos: [<etiqueta>], columnas: [<encabezado normalizado>] },
//     },
//   }],
// }
// Nunca contiene importes, ids de observación (derivan del importe), números de línea, órdenes de
// columna, hashes del documento, IDs tributarios locales (tributo/rol de la empresa), resultados
// calculados ni respuestas de la IA. La identidad tributaria es la PORTABLE: la resolución a los IDs
// locales de cada empresa vuelve a hacerse con su configuración vigente.
//
// Correspondencia con otra factura: una regla se aplica a la ÚNICA observación con importe cuya
// etiqueta normalizada coincide y con el mismo signo. Sin observación, con dos o más candidatas, con otro
// signo o con una referencia (operando, objetivo o columna) que no se resuelve inequívocamente en este
// documento, la regla no se aplica (nunca se copia por posición ni se inventa): esa observación queda
// en el residuo. Lo demás se conserva.

export const VERSION_PIE_V2_PERFIL = 1
export const SIGNOS_PIE_V2_PERFIL = Object.freeze(['POSITIVO', 'NEGATIVO'])
export const MOTIVOS_NO_APLICACION_PIE_V2_PERFIL = Object.freeze([
  'OBSERVACION_AUSENTE', 'OBSERVACION_AMBIGUA', 'SIGNO_DISTINTO', 'REFERENCIA_NO_RESUELTA', 'NO_VERIFICA',
])

const ROLES_APRENDIBLES = Object.freeze(ROLES_PIE_V2.filter((rol) => rol !== 'PENDIENTE'))
const ORIGENES_APRENDIBLES = new Set(['OPERADOR', 'PERFIL_LOCAL'])
const PATRON_ALICUOTA = /^\d{1,3}\.\d{6}$/

const etiquetaDe = (observacion) => normalizarEncabezado(observacion?.etiquetaImpresa ?? '')
const signoDe = (valorNumerico) => (decimalDesde(valorNumerico).isNegative() ? 'NEGATIVO' : 'POSITIVO')
const porEtiqueta = (a, b) => (a.etiqueta < b.etiqueta ? -1 : a.etiqueta > b.etiqueta ? 1 : 0)
const porId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

// Encabezado normalizado → ordenColumna, sólo si es único en la lista recibida.
const columnasUnivocas = (columnas) => {
  const conteo = new Map()
  for (const { encabezado } of columnas) {
    const clave = normalizarEncabezado(encabezado ?? '')
    if (clave !== '') conteo.set(clave, (conteo.get(clave) ?? 0) + 1)
  }
  return new Map(columnas
    .map(({ ordenColumna, encabezado }) => [normalizarEncabezado(encabezado ?? ''), ordenColumna])
    .filter(([clave]) => clave !== '' && conteo.get(clave) === 1))
}

// Decisión del contrato → decisión portable (null si alguna referencia no es portable).
const decisionPortable = (decision, etiquetaPorId, encabezadoPorOrden) => {
  let operacion = null
  if (decision.operacion != null) {
    const objetivo = decision.operacion.objetivo == null ? null : etiquetaPorId.get(decision.operacion.objetivo)
    const sumandos = (decision.operacion.sumandos ?? []).map((id) => etiquetaPorId.get(id))
    const columnas = (decision.operacion.columnas ?? []).map((orden) => encabezadoPorOrden.get(orden))
    if (objetivo === undefined || sumandos.includes(undefined) || columnas.includes(undefined)) return null
    operacion = { tipo: decision.operacion.tipo, objetivo, sumandos, columnas }
  }
  return {
    rol: decision.rol,
    concepto: decision.concepto ?? null,
    incluye: [...(decision.incluye ?? [])].sort(),
    alicuotaIva: decision.alicuotaIva ?? null,
    identidadTributaria: decision.identidadTributaria == null ? null : {
      clase: decision.identidadTributaria.clase,
      impuesto: decision.identidadTributaria.impuesto ?? null,
      jurisdiccion: decision.identidadTributaria.jurisdiccion ?? null,
    },
    operacion,
  }
}

// ── Aprendizaje ──
// Desde un resultado de verificarPieV2 CONFIRMADO (el vigente persistido): cada observación con importe,
// etiqueta legible y única en el documento y una decisión válida aceptada por el operador (OPERADOR o
// PERFIL_LOCAL confirmada). `columnas`: estructuraColumnasDetalle del documento (para traducir las
// columnas de un control a su encabezado). Lo no portable no se aprende y se informa como motivo.
export const aprenderPieV2DesdeResultado = ({ resultado, columnas = [] }) => {
  const motivos = []
  const materiales = (resultado?.observaciones ?? []).filter(({ material }) => material === true)
  const conteo = new Map()
  for (const observacion of materiales) {
    const etiqueta = etiquetaDe(observacion)
    if (etiqueta !== '') conteo.set(etiqueta, (conteo.get(etiqueta) ?? 0) + 1)
  }
  const elegibles = new Map()
  for (const observacion of materiales) {
    const etiqueta = etiquetaDe(observacion)
    if (etiqueta === '') motivos.push({ codigo: 'PIE_V2_SIN_ETIQUETA', detalle: null })
    else if (conteo.get(etiqueta) > 1) motivos.push({ codigo: 'PIE_V2_ETIQUETA_REPETIDA', detalle: etiqueta })
    else if (observacion.decisionValida !== true || !ORIGENES_APRENDIBLES.has(observacion.decision?.origen) || observacion.decision.rol === 'PENDIENTE') {
      motivos.push({ codigo: 'PIE_V2_SIN_DECISION_CONFIRMADA', detalle: etiqueta })
    } else elegibles.set(observacion.id, { etiqueta, observacion })
  }
  const encabezadoPorOrden = new Map([...columnasUnivocas((columnas ?? []).map(({ ordenColumna, encabezadoObservado }) => ({
    ordenColumna, encabezado: encabezadoObservado,
  })))].map(([encabezado, orden]) => [orden, encabezado]))
  // Punto fijo: una regla que referencia una observación no aprendida tampoco se aprende.
  let aprendidas
  for (;;) {
    const etiquetaPorId = new Map([...elegibles].map(([id, { etiqueta }]) => [id, etiqueta]))
    aprendidas = []
    const caidas = []
    for (const [id, { etiqueta, observacion }] of elegibles) {
      const decision = decisionPortable(observacion.decision, etiquetaPorId, encabezadoPorOrden)
      if (decision === null) caidas.push(id)
      else aprendidas.push({ etiqueta, signo: signoDe(observacion.valorNumerico), decision })
    }
    if (caidas.length === 0) break
    for (const id of caidas) {
      motivos.push({ codigo: 'PIE_V2_REFERENCIA_NO_PORTABLE', detalle: elegibles.get(id).etiqueta })
      elegibles.delete(id)
    }
  }
  return {
    pieV2: aprendidas.length === 0 ? null : { version: VERSION_PIE_V2_PERFIL, observaciones: aprendidas.sort(porEtiqueta) },
    motivos,
  }
}

// ── Validación y normalización de la sección (forma exacta, enumerados cerrados, referencias internas) ──
export class PieV2PerfilInvalidoError extends Error {
  constructor(motivos) {
    super('La sección pieV2 del perfil no es válida')
    this.name = 'PieV2PerfilInvalidoError'
    this.motivos = motivos
  }
}
const invalida = (ruta) => { throw new PieV2PerfilInvalidoError([ruta]) }
const textoONulo = (valor) => valor === null || typeof valor === 'string'

const normalizarDecisionPortable = (decision, ruta) => {
  if (!clavesExactas(decision, ['alicuotaIva', 'concepto', 'identidadTributaria', 'incluye', 'operacion', 'rol'])) invalida(ruta)
  const { rol, concepto, incluye, alicuotaIva, identidadTributaria, operacion } = decision
  if (!ROLES_APRENDIBLES.includes(rol) || !(concepto === null || CONCEPTOS_PIE_V2.includes(concepto))) invalida(ruta)
  if (!Array.isArray(incluye) || !incluye.every((destino) => DESTINOS_TRIBUTO_LINEA_PIE_V2.includes(destino))
    || new Set(incluye).size !== incluye.length) invalida(`${ruta}.incluye`)
  if (!(alicuotaIva === null || (typeof alicuotaIva === 'string' && PATRON_ALICUOTA.test(alicuotaIva)))) invalida(`${ruta}.alicuotaIva`)
  if (identidadTributaria !== null && (!clavesExactas(identidadTributaria, ['clase', 'impuesto', 'jurisdiccion'])
    || !CLASES_TRIBUTO_PORTABLE.includes(identidadTributaria.clase)
    || !(identidadTributaria.impuesto === null || IMPUESTOS_PERCEPCION_PORTABLE.includes(identidadTributaria.impuesto))
    || !(identidadTributaria.jurisdiccion === null || JURISDICCIONES_PORTABLES.includes(identidadTributaria.jurisdiccion)))) {
    invalida(`${ruta}.identidadTributaria`)
  }
  let operacionNormalizada = null
  if (operacion !== null) {
    if (!clavesExactas(operacion, ['columnas', 'objetivo', 'sumandos', 'tipo']) || !OPERACIONES_CONTROL_PIE_V2.includes(operacion.tipo)
      || !textoONulo(operacion.objetivo) || !Array.isArray(operacion.sumandos) || !Array.isArray(operacion.columnas)
      || ![...operacion.sumandos, ...operacion.columnas].every((valor) => typeof valor === 'string')) invalida(`${ruta}.operacion`)
    const columnas = operacion.columnas.map((encabezado) => normalizarEncabezado(encabezado))
    if (columnas.includes('')) invalida(`${ruta}.operacion.columnas`)
    operacionNormalizada = {
      tipo: operacion.tipo,
      objetivo: operacion.objetivo === null ? null : normalizarEncabezado(operacion.objetivo),
      sumandos: operacion.sumandos.map((etiqueta) => normalizarEncabezado(etiqueta)),
      columnas,
    }
  }
  return {
    rol,
    concepto,
    incluye: [...incluye].sort(),
    alicuotaIva,
    identidadTributaria: identidadTributaria === null ? null : { ...identidadTributaria },
    operacion: operacionNormalizada,
  }
}

export const normalizarSeccionPieV2Perfil = (seccion) => {
  if (!clavesExactas(seccion, ['observaciones', 'version']) || seccion.version !== VERSION_PIE_V2_PERFIL
    || !Array.isArray(seccion.observaciones) || seccion.observaciones.length === 0) invalida('pieV2')
  const etiquetas = new Set()
  const observaciones = seccion.observaciones.map((observacion, indice) => {
    const ruta = `pieV2.observaciones[${indice}]`
    if (!objetoPlano(observacion) || !clavesExactas(observacion, ['decision', 'etiqueta', 'signo'])) invalida(ruta)
    const etiqueta = normalizarEncabezado(observacion.etiqueta ?? '')
    if (etiqueta === '' || etiquetas.has(etiqueta) || !SIGNOS_PIE_V2_PERFIL.includes(observacion.signo)) invalida(ruta)
    etiquetas.add(etiqueta)
    return { etiqueta, signo: observacion.signo, decision: normalizarDecisionPortable(observacion.decision, `${ruta}.decision`) }
  })
  // Un control sólo puede referenciar observaciones declaradas en la misma sección.
  for (const { etiqueta, decision } of observaciones) {
    const referencias = decision.operacion == null ? [] : [decision.operacion.objetivo, ...decision.operacion.sumandos].filter((ref) => ref !== null)
    if (referencias.some((referencia) => !etiquetas.has(referencia))) invalida(`pieV2.${etiqueta}.operacion`)
  }
  return { version: VERSION_PIE_V2_PERFIL, observaciones: observaciones.sort(porEtiqueta) }
}

// ── Proyección sobre la evidencia actual ──
// `observaciones`: las de prepararObservacionesPieV2 de ESTE documento; `columnas`: las del detalle
// confirmado de la entrada de P2 ({ ordenColumna, encabezado }). Devuelve las decisiones del contrato v2
// para los ids de este documento y lo que no pudo aplicarse.
export const proyectarPieV2Perfil = ({ seccion, observaciones, columnas = [] }) => {
  const candidatas = new Map()
  for (const observacion of observaciones.filter(({ material }) => material === true)) {
    const etiqueta = etiquetaDe(observacion)
    if (etiqueta !== '') candidatas.set(etiqueta, [...(candidatas.get(etiqueta) ?? []), observacion])
  }
  const noAplicadas = []
  const asignadas = new Map()
  for (const regla of seccion.observaciones) {
    const encontradas = candidatas.get(regla.etiqueta) ?? []
    if (encontradas.length === 0) noAplicadas.push({ etiqueta: regla.etiqueta, id: null, motivo: 'OBSERVACION_AUSENTE' })
    else if (encontradas.length > 1) noAplicadas.push({ etiqueta: regla.etiqueta, id: null, motivo: 'OBSERVACION_AMBIGUA' })
    else if (signoDe(encontradas[0].valorNumerico) !== regla.signo) noAplicadas.push({ etiqueta: regla.etiqueta, id: encontradas[0].id, motivo: 'SIGNO_DISTINTO' })
    else asignadas.set(regla.etiqueta, { regla, id: encontradas[0].id })
  }
  const ordenPorEncabezado = columnasUnivocas(columnas)
  const decisiones = []
  for (const { regla, id } of asignadas.values()) {
    const { operacion, ...resto } = regla.decision
    let operacionContrato = null
    if (operacion != null) {
      const objetivo = operacion.objetivo === null ? null : asignadas.get(operacion.objetivo)?.id
      const sumandos = operacion.sumandos.map((etiqueta) => asignadas.get(etiqueta)?.id)
      const ordenes = operacion.columnas.map((encabezado) => ordenPorEncabezado.get(encabezado))
      if (objetivo === undefined || sumandos.includes(undefined) || ordenes.includes(undefined)) {
        noAplicadas.push({ etiqueta: regla.etiqueta, id, motivo: 'REFERENCIA_NO_RESUELTA' })
        continue
      }
      operacionContrato = { tipo: operacion.tipo, objetivo, sumandos, columnas: ordenes }
    }
    decisiones.push({ id, decision: { ...structuredClone(resto), operacion: operacionContrato } })
  }
  return { decisiones: decisiones.sort(porId), noAplicadas: noAplicadas.sort(porEtiqueta) }
}

// ── Aplicación verificada ──
const conDecisionesPerfil = (entrada, perfil) => {
  const { perfil: _anterior, ...decisiones } = entrada.decisiones
  return { ...entrada, decisiones: perfil.length === 0 ? decisiones : { ...decisiones, perfil } }
}

// Observaciones aprendidas que el resultado señala como causa de una incoherencia o, con todo decidido,
// de lo que impide verificar. Un diagnóstico sin ids señala a todas las aprendidas descartables. Los
// pendientes de selección tributaria LOCAL no las invalidan (la decisión portable sigue valiendo).
const culpablesDelPerfil = (resultado, descartables) => {
  const { incoherencias, pendientes, contradicciones, estado } = resultado.verificacionV2
  const completa = resultado.observaciones.every(({ material, decision, decisionValida }) => (
    !material || (decision != null && decisionValida === true && decision.rol !== 'PENDIENTE')))
  const diagnosticos = [...incoherencias, ...(completa && estado !== 'VERIFICADA' ? [...pendientes, ...contradicciones] : [])]
  const culpables = new Set()
  for (const { codigo, ids } of diagnosticos) {
    if (clasificarDiagnosticoPieV2(codigo, ids) === 'NO_BLOQUEA') continue
    if (ids.length === 0) for (const id of descartables) culpables.add(id)
    else for (const id of ids) if (descartables.has(id)) culpables.add(id)
  }
  return culpables
}

// Aplica el pie aprendido a una entrada de P2 (sin IA) y la verifica con P1.
//   seccion       pieV2 del perfil compatible (o null)
//   persistidas   decisiones PERFIL_LOCAL del vigente persistido de ESTE documento (prevalecen sobre la
//                 proyección y no se descartan: son decisiones del documento)
// Las decisiones del operador prevalecen sobre ambas. Una regla proyectada que causa una incoherencia, o
// que con todo decidido impide verificar, se descarta y su observación vuelve al residuo (hasta un punto
// fijo): nunca se reduce un control para conseguir avanzar.
// Devuelve { entrada, resultado, aplicadas, persistidas, noAplicadas } (`entrada` con decisiones.perfil).
export const aplicarPerfilPieV2 = ({ entrada, seccion = null, persistidas = [], verificar = verificarPieV2 }) => {
  const preparacion = prepararObservacionesPieV2(entrada.documento.conceptosPieObservados)
  const sinPerfil = conDecisionesPerfil(entrada, [])
  if (!preparacion.apto) {
    return { entrada: sinPerfil, resultado: verificar(sinPerfil), aplicadas: [], persistidas: [], noAplicadas: [] }
  }
  const materiales = new Set(preparacion.observaciones.filter(({ material }) => material).map(({ id }) => id))
  const delOperador = new Set(entrada.decisiones.operador.map(({ id }) => id))
  const delDocumento = (persistidas ?? []).filter(({ id }) => materiales.has(id) && !delOperador.has(id))
  const idsDocumento = new Set(delDocumento.map(({ id }) => id))
  const proyeccion = seccion == null ? { decisiones: [], noAplicadas: [] }
    : proyectarPieV2Perfil({ seccion, observaciones: preparacion.observaciones, columnas: entrada.detalle.columnas })
  let proyectadas = proyeccion.decisiones.filter(({ id }) => !delOperador.has(id) && !idsDocumento.has(id))
  const noAplicadas = [...proyeccion.noAplicadas]
  const etiquetaPorId = new Map(preparacion.observaciones.map((observacion) => [observacion.id, etiquetaDe(observacion)]))
  let resultado
  for (;;) {
    const candidata = conDecisionesPerfil(entrada, [...structuredClone(delDocumento), ...structuredClone(proyectadas)].sort(porId))
    resultado = verificar(candidata)
    if (resultado.apto !== true) break
    const culpables = culpablesDelPerfil(resultado, new Set(proyectadas.map(({ id }) => id)))
    if (culpables.size === 0) {
      return {
        entrada: candidata,
        resultado,
        aplicadas: proyectadas.map(({ id }) => id),
        persistidas: delDocumento.map(({ id }) => id),
        noAplicadas: noAplicadas.sort(porEtiqueta),
      }
    }
    for (const id of culpables) noAplicadas.push({ etiqueta: etiquetaPorId.get(id), id, motivo: 'NO_VERIFICA' })
    proyectadas = proyectadas.filter(({ id }) => !culpables.has(id))
  }
  return { entrada: sinPerfil, resultado: verificar(sinPerfil), aplicadas: [], persistidas: [], noAplicadas: [] }
}
