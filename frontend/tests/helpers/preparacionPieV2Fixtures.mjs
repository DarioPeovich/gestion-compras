// Preparaciones PIE_V2_PREPARACION_2 AUTÉNTICAS para las pruebas del frontend: se generan con el
// dominio real del backend (P1, evaluación de la propuesta de IA y proyección pública) sobre escenarios
// sintéticos, de modo que el adaptador y el estado del frontend se prueban contra la forma real del
// contrato y no contra una copia escrita a mano.
import { normalizarEncabezado } from '../../../backend/src/domain/interpretacionFactura/normalizacion.js'
import { aplicarPerfilPieV2, aprenderPieV2DesdeResultado } from '../../../backend/src/domain/interpretacionPie/perfilPieV2.js'
import { proyectarPreparacionPieV2, resumirPerfilPreparacionPieV2 } from '../../../backend/src/domain/interpretacionPie/preparacionPieV2.js'
import { evaluarPropuestaIAPieV2 } from '../../../backend/src/domain/interpretacionPie/propuestaIAPieV2.js'
import { verificarPieV2 } from '../../../backend/src/domain/interpretacionPie/verificadorPieV2.js'
import { generarEscenarioPie } from '../../../backend/tests/helpers/generadorPieSintetico.mjs'

export const DOCUMENTO_ID_PIE_V2 = '11111111-1111-4111-8111-111111111111'
const DOCUMENTO = Object.freeze({ id: DOCUMENTO_ID_PIE_V2, updatedAt: '2026-10-18T09:00:00.000Z' })
const IA_EJECUTADA = Object.freeze({ estado: 'EJECUTADA', codigo: null, modelo: 'gpt-6-astra', duracionMs: 1234 })

// `opciones`: las del generador sintético del backend (p. ej. tributos globales en lugar de por renglón).
export const escenarioPieV2 = (semilla = 7, opciones = {}) => {
  const { entrada, ids } = generarEscenarioPie(opciones, semilla)
  return { entrada, ids, respuesta: structuredClone(entrada.decisiones.ia) }
}
export const decisionIAPieV2 = (respuesta, id) => {
  const { id: _id, explicacion: _explicacion, ...decision } = respuesta.observaciones.find((item) => item.id === id)
  return decision
}
const conDecisiones = (entrada, operador = [], resoluciones = []) => ({
  ...structuredClone(entrada), decisiones: { ia: null, operador, resolucionesTributariasOperador: resoluciones },
})
const proyectar = ({ resultado, ia = undefined, evaluacion = null }) => proyectarPreparacionPieV2({
  documento: DOCUMENTO, construccion: { construible: true }, resultado, ...(ia === undefined ? {} : { ia }), evaluacion,
})

// Sin IA: con las decisiones del operador dadas (todas → LISTA_PARA_CONFIRMAR; ninguna → REQUIERE_OPERADOR).
export const preparacionSinIA = ({ entrada, operador = [], resoluciones = [], ia = { estado: 'NO_SOLICITADA', codigo: null, modelo: null, duracionMs: null } }) => (
  proyectar({ resultado: verificarPieV2(conDecisiones(entrada, operador, resoluciones)), ia })
)

// Con la IA ejecutada sobre la respuesta dada (por defecto, la completa del generador).
export const preparacionConIA = ({ entrada, respuesta, operador = [], resoluciones = [] }) => {
  const base = conDecisiones(entrada, operador, resoluciones)
  const resultado = verificarPieV2(base)
  const evaluacion = evaluarPropuestaIAPieV2({ entrada: base, resultadoSinIA: resultado, respuestaIA: respuesta, huellaRespuesta: resultado.huellaInsumos })
  return proyectar({ resultado, ia: IA_EJECUTADA, evaluacion })
}

export const preparacionFallida = ({ entrada, codigo = 'IA_TIEMPO_AGOTADO' }) => proyectar({
  resultado: verificarPieV2(conDecisiones(entrada)), ia: { estado: 'FALLIDA', codigo, modelo: null, duracionMs: null },
})

export const preparacionNoAplicable = () => proyectarPreparacionPieV2({
  documento: DOCUMENTO, construccion: { construible: false, motivos: [{ codigo: 'VERIFICACION_DOCUMENTAL_NO_CONFIRMADA', detalle: 'x', numeroLinea: null }] },
})

export const respuestaHttpPreparacion = (preparacion) => ({ ok: true, preparacion })

// ── Pie aprendido del proveedor (PERFIL_LOCAL) ──
// Perfil portable aprendido del escenario confirmado por el operador (la respuesta completa del
// generador), aplicado y verificado con el dominio real sobre la entrada dada. `olvidar`: ids cuya regla
// se quita del perfil (quedan en el residuo).
export const REFERENCIA_PERFIL_PIE_V2 = Object.freeze({ perfilId: '7', revision: 2 })
// `conIA`: además, la IA (acción explícita) sobre el residuo, con lo aprendido como fijo (como el backend).
export const preparacionConPerfil = ({ entrada, respuesta, olvidar = [], ia = { estado: 'NO_REQUERIDA', codigo: null, modelo: null, duracionMs: null }, conIA = false }) => {
  const operador = respuesta.observaciones.map(({ id, explicacion: _explicacion, ...decision }) => ({ id, decision }))
  const confirmado = verificarPieV2(conDecisiones(entrada, operador))
  const columnas = entrada.detalle.columnas.map(({ ordenColumna, encabezado }) => ({ ordenColumna, encabezadoObservado: encabezado }))
  const etiquetasOlvidadas = new Set(confirmado.observaciones.filter(({ id }) => olvidar.includes(id)).map(({ etiquetaImpresa }) => normalizarEncabezado(etiquetaImpresa)))
  const { pieV2 } = aprenderPieV2DesdeResultado({ resultado: confirmado, columnas })
  const seccion = { ...pieV2, observaciones: pieV2.observaciones.filter(({ etiqueta }) => !etiquetasOlvidadas.has(etiqueta)) }
  const lectura = { estado: 'COMPATIBLE', referencia: { ...REFERENCIA_PERFIL_PIE_V2 }, seccion }
  const aplicacion = aplicarPerfilPieV2({ entrada: conDecisiones(entrada), seccion })
  const perfil = resumirPerfilPreparacionPieV2({ lectura, aplicacion, resultadoSinIA: aplicacion.resultado })
  const evaluacion = conIA ? evaluarPropuestaIAPieV2({
    entrada: aplicacion.entrada,
    resultadoSinIA: aplicacion.resultado,
    respuestaIA: { ...respuesta, observaciones: respuesta.observaciones.filter(({ id }) => perfil.sinResolver.includes(id)) },
    huellaRespuesta: aplicacion.resultado.huellaInsumos,
  }) : null
  return proyectarPreparacionPieV2({
    documento: DOCUMENTO,
    construccion: { construible: true },
    resultado: aplicacion.resultado,
    ia: conIA ? IA_EJECUTADA : ia,
    evaluacion,
    perfil,
  })
}
