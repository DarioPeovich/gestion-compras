import assert from 'node:assert/strict'
import test from 'node:test'

import {
  CATEGORIA_POR_CODIGO_ECONOMIA,
  CATEGORIA_POR_MOTIVO_EVALUADOR,
  CLASIFICACIONES_VERIFICACION_ECONOMIA,
  clasificarVerificacionEconomia,
} from '../src/services/clasificacionVerificacionEconomiaService.js'
import { RESOLUCION_ECONOMICA_MOTIVOS } from '../src/services/evaluadorEconomicoDocumentoComprasService.js'
import { crearRevisionDocumentoComprasService } from '../src/services/revisionDocumentoComprasService.js'
import { CASOS_INTEGRALES } from './helpers/interpretacionIntegralFixtures.mjs'

// Review V3 — Paso 1. Los resultados clasificados salen de la verificación SES REAL de la etapa
// ECONOMIA (interpretarEtapa con respuestas de IA simuladas), no de objetos armados a mano; sólo los
// casos de contrato incompleto o código desconocido alteran un resultado real.

const { ACEPTADA_DETERMINISTICAMENTE, RECHAZADA_CORREGIBLE, REQUIERE_DATOS_O_OPERADOR, NO_EVALUABLE } = CLASIFICACIONES_VERIFICACION_ECONOMIA
const DOC = '55555555-5555-4555-8555-555555555555'
const caso = CASOS_INTEGRALES.precioMenosImpuestoInterno

const crearDb = (datos, maestros) => ({
  compras_documentos: {
    findUnique: async () => ({ id: DOC, estado: 'PENDIENTE', datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2', updated_at: new Date('2026-10-22T10:00:00Z') }),
  },
  compras_proveedores: { findFirst: async ({ where }) => (where.id === 7 ? { id: 7 } : null) },
  compras_articulos_cache: { findMany: async () => maestros },
  compras_tributos_mapeo_proveedor: { findFirst: async () => null },
  compras_interpretacion_economica_proveedor: { findMany: async () => [] },
})
const COLUMNAS_CONFIRMADAS = [
  { ordenColumna: 1, semantica: 'CANTIDAD', tributo: null },
  { ordenColumna: 2, semantica: 'DESCRIPCION', tributo: null },
  { ordenColumna: 3, semantica: 'PRECIO_UNITARIO_LISTA', tributo: null },
  { ordenColumna: 4, semantica: 'TRIBUTO_LINEA', tributo: { destino: 'IMP_INTERNO', magnitud: 'UNITARIO_DOCUMENTAL' } },
  { ordenColumna: 5, semantica: 'NETO_LINEA', tributo: null },
]
const CANTIDAD_CONFIRMADA = { semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null, lineas: [{ numeroLinea: 1, cantidadSes: '6.000000' }] }
const col = (ordenColumna, magnitud = 'UNITARIO_DOCUMENTAL') => ({ tipo: 'COLUMNA', ordenColumna, magnitud })
const op = (valor) => ({ tipo: 'OPERADOR', valor })
const precio = (...tokens) => ({ estado: 'PROPUESTA', tokens })
const respuestaEconomia = (cambios = {}) => ({
  estado: 'RESUELTO',
  requiereOperador: false,
  precioCosto: precio(col(3), op('-'), col(4)),
  impInterno: { estado: 'COLUMNA', ordenColumna: 4, magnitud: 'UNITARIO_DOCUMENTAL' },
  icl: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
  idc: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
  renglonesNoArticulo: [],
  explicacion: 'El precio impreso incluye el impuesto interno.',
  ambiguedades: [],
  ...cambios,
})

const verificar = async ({ respuesta = respuestaEconomia(), documento, maestros = caso.maestros, cantidad = CANTIDAD_CONFIRMADA } = {}) => {
  const datos = documento ?? await caso.documento()
  const servicio = crearRevisionDocumentoComprasService({
    empresaHabilitadaIA: () => true,
    registrarIA: () => {},
    cargarTiposIva: async () => [{ ivaTiposID: 5, alicuota: '21.00' }],
    interpretacionEtapas: { consultarIA: async () => ({ respuesta: structuredClone(respuesta), metadatos: null }) },
  })
  return servicio.interpretarEtapa({
    db: crearDb(datos, maestros),
    id: DOC,
    payload: { etapa: 'ECONOMIA', proveedorId: 7, articulos: caso.articulos, clasificacionRenglones: [], columnas: COLUMNAS_CONFIRMADAS, cantidad },
    empresaId: '603a6243-4c30-469d-a321-0f06fa0dbe7f',
    usuarioId: 'u',
    windevApiUrl: 'http://windev.test/',
  })
}
const codigos = (clasificacion) => clasificacion.diagnosticos.map(({ codigo, categoria }) => `${codigo}:${categoria}`)

test('1. economía verificada y conciliada, sin diagnósticos SES → aceptada determinísticamente', async () => {
  const resultado = await verificar()
  assert.equal(resultado.estado, 'VERIFICADA')
  assert.deepEqual(clasificarVerificacionEconomia(resultado), {
    clasificacion: ACEPTADA_DETERMINISTICAMENTE, motivo: null, diagnosticos: [], conciliacion: { estado: 'CONCILIADA', motivo: null },
  })
})

test('2. conciliada con ambigüedades narrativas y respuesta PARCIAL (Baidist) → aceptada; estado V2 intacto', async () => {
  const resultado = await verificar({ respuesta: respuestaEconomia({
    estado: 'PARCIAL',
    requiereOperador: true,
    ambiguedades: [
      { numeroLinea: null, descripcion: 'La columna 4 confirmada como cantidad contiene «x0».' },
      { numeroLinea: null, descripcion: 'La suma de totales de línea difiere en $0,01 del total del comprobante.' },
    ],
  }) })
  // V2 no cambia: la respuesta parcial sigue mostrándose con pendientes para el operador.
  assert.equal(resultado.estado, 'CON_PENDIENTES')
  assert.equal(resultado.ambiguedades.length, 2)
  const clasificacion = clasificarVerificacionEconomia(resultado)
  assert.equal(clasificacion.clasificacion, ACEPTADA_DETERMINISTICAMENTE)
  assert.deepEqual(clasificacion.conciliacion, { estado: 'CONCILIADA', motivo: null })
})

test('3. expresión económica inválida, columna inexistente, división por cero y resultado negativo → corregibles', async () => {
  const casos = [
    // Gramática inválida: la regla se descarta y, en consecuencia, el tributo confirmado queda sin regla.
    [precio(col(3), op('-')), ['REGLA_INVALIDA:CORREGIBLE', 'CONTRADICE_TRIBUTO_CONFIRMADO:CORREGIBLE']],
    [precio(col(9)), ['REGLA_COLUMNA_INEXISTENTE:CORREGIBLE']],
    [precio(col(3), op('/'), { tipo: 'CONSTANTE', valor: '0' }), ['EVALUACION_SES_NO_RESUELTA:CORREGIBLE']],
    [precio(col(4), op('-'), col(3)), ['EVALUACION_SES_NO_RESUELTA:CORREGIBLE']],
    // Columna no económica: la regla de precio queda ausente como consecuencia.
    [precio(col(2)), ['REGLA_COLUMNA_NO_ECONOMICA:CORREGIBLE', 'EVALUACION_SES_NO_RESUELTA:CORREGIBLE']],
    // Ajuste contra el neto fuera de tolerancia (1200 × 6 ≠ 6000).
    [precio(col(3)), ['AJUSTE_PRECISION_NO_EXPLICADO:CORREGIBLE']],
  ]
  for (const [precioCosto, esperado] of casos) {
    const clasificacion = clasificarVerificacionEconomia(await verificar({ respuesta: respuestaEconomia({ precioCosto }) }))
    assert.equal(clasificacion.clasificacion, RECHAZADA_CORREGIBLE, JSON.stringify(precioCosto))
    assert.deepEqual(codigos(clasificacion), esperado)
  }
  const division = clasificarVerificacionEconomia(await verificar({ respuesta: respuestaEconomia({ precioCosto: precio(col(3), op('/'), { tipo: 'CONSTANTE', valor: '0' }) }) }))
  assert.equal(division.diagnosticos[0].motivoEvaluador, 'DIVISION_POR_CERO')
  assert.deepEqual(division.diagnosticos[0].renglones, [1])
})

test('4. conciliación global no satisfecha por diferencia documental → corregible', async () => {
  const documento = await caso.documento()
  documento.totalesExtraidos.netoGravado = '6100.00'
  const resultado = await verificar({ documento })
  assert.equal(resultado.calculos.conciliacionEconomica.motivo, 'DIFERENCIA_DOCUMENTAL')
  const clasificacion = clasificarVerificacionEconomia(resultado)
  assert.equal(clasificacion.clasificacion, RECHAZADA_CORREGIBLE)
  assert.deepEqual(clasificacion.diagnosticos, [{
    origen: 'PENDIENTE', codigo: 'CONCILIACION_NO_CIERRA', motivoEvaluador: 'DIFERENCIA_DOCUMENTAL', categoria: 'CORREGIBLE', renglones: [],
  }])
})

test('5. datos maestros indispensables ausentes o precio no determinable → requiere datos u operador', async () => {
  // Sin maestro del artículo SES no puede conciliar.
  const sinMaestro = clasificarVerificacionEconomia(await verificar({ maestros: [] }))
  assert.equal(sinMaestro.clasificacion, REQUIERE_DATOS_O_OPERADOR)
  assert.deepEqual(sinMaestro.diagnosticos.map((d) => [d.codigo, d.motivoEvaluador]), [['CONCILIACION_NO_CIERRA', 'DATOS_INSUFICIENTES']])
  // Maestro sin impuesto interno cuando la propuesta lo toma del maestro.
  const maestroSinValor = clasificarVerificacionEconomia(await verificar({
    maestros: [{ ...caso.maestros[0], imp_interno_monto: null }],
    respuesta: respuestaEconomia({ precioCosto: precio(col(3)), impInterno: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null } }),
  }))
  assert.equal(maestroSinValor.clasificacion, REQUIERE_DATOS_O_OPERADOR)
  assert.ok(maestroSinValor.diagnosticos.some((d) => d.motivoEvaluador === 'VALOR_MAESTRO_NO_DISPONIBLE' && d.categoria === 'REQUIERE_DATOS_O_OPERADOR'))
  // La IA declaró no determinable el precio: decide el operador.
  const noDeterminado = clasificarVerificacionEconomia(await verificar({ respuesta: respuestaEconomia({ precioCosto: { estado: 'NO_DETERMINABLE', tokens: [] } }) }))
  assert.equal(noDeterminado.clasificacion, REQUIERE_DATOS_O_OPERADOR)
})

test('6. cantidad SES no confirmada → requiere datos u operador', async () => {
  const resultado = await verificar({ cantidad: { ...CANTIDAD_CONFIRMADA, lineas: [] } })
  const clasificacion = clasificarVerificacionEconomia(resultado)
  assert.equal(clasificacion.clasificacion, REQUIERE_DATOS_O_OPERADOR)
  assert.deepEqual(codigos(clasificacion), ['CONCILIACION_NO_CIERRA:REQUIERE_DATOS_O_OPERADOR', 'CANTIDAD_NO_CONFIRMADA:REQUIERE_DATOS_O_OPERADOR'])
})

test('7. diagnóstico o motivo desconocido → no evaluable, nunca corregible', async () => {
  const base = await verificar({ respuesta: respuestaEconomia({ precioCosto: precio(col(3)) }) })
  const codigoNuevo = structuredClone(base)
  codigoNuevo.pendientes.push({ ambito: 'ECONOMIA', codigo: 'DIAGNOSTICO_FUTURO', mensaje: 'x', renglones: [], columnas: [] })
  const clasificacion = clasificarVerificacionEconomia(codigoNuevo)
  assert.deepEqual([clasificacion.clasificacion, clasificacion.motivo], [NO_EVALUABLE, 'DIAGNOSTICO_NO_CLASIFICABLE'])
  assert.ok(clasificacion.diagnosticos.some((d) => d.codigo === 'AJUSTE_PRECISION_NO_EXPLICADO' && d.categoria === 'CORREGIBLE'))

  const motivoNuevo = await verificar({ respuesta: respuestaEconomia({ precioCosto: precio(col(4), op('-'), col(3)) }) })
  motivoNuevo.calculos.propuestasEconomicas[0].motivo = 'MOTIVO_FUTURO'
  assert.equal(clasificarVerificacionEconomia(motivoNuevo).clasificacion, NO_EVALUABLE)

  const conciliacionNueva = structuredClone(await verificar({ maestros: [] }))
  conciliacionNueva.calculos.conciliacionEconomica.motivo = 'OTRO'
  assert.equal(clasificarVerificacionEconomia(conciliacionNueva).clasificacion, NO_EVALUABLE)
})

test('8. corregibles y no corregibles simultáneos → requiere datos u operador (sin reintento)', async () => {
  const resultado = await verificar({
    cantidad: { ...CANTIDAD_CONFIRMADA, lineas: [] },
    respuesta: respuestaEconomia({ precioCosto: precio(col(9)) }),
  })
  const clasificacion = clasificarVerificacionEconomia(resultado)
  assert.equal(clasificacion.clasificacion, REQUIERE_DATOS_O_OPERADOR)
  assert.deepEqual(codigos(clasificacion), ['REGLA_COLUMNA_INEXISTENTE:CORREGIBLE', 'CANTIDAD_NO_CONFIRMADA:REQUIERE_DATOS_O_OPERADOR'])
  // Un desconocido prevalece sobre ambos.
  const conDesconocido = structuredClone(resultado)
  conDesconocido.contradicciones.push({ codigo: 'OTRA_CONTRADICCION', mensaje: 'x', renglones: [], columnas: [] })
  assert.equal(clasificarVerificacionEconomia(conDesconocido).clasificacion, NO_EVALUABLE)
})

test('9. resultado incompleto, inválido o de otra etapa → no evaluable', async () => {
  const invalida = await verificar({ respuesta: { estado: 'RESUELTO' } })
  assert.deepEqual(codigos(clasificarVerificacionEconomia(invalida)), ['RESPUESTA_IA_INVALIDA:NO_EVALUABLE'])
  assert.equal(clasificarVerificacionEconomia(invalida).clasificacion, NO_EVALUABLE)

  const valido = await verificar()
  const alterar = (cambio) => { const copia = structuredClone(valido); cambio(copia); return clasificarVerificacionEconomia(copia) }
  const casos = [
    [null, 'RESULTADO_NO_ECONOMICO'],
    [undefined, 'RESULTADO_NO_ECONOMICO'],
    [{ ...structuredClone(valido), etapa: 'PIE' }, 'RESULTADO_NO_ECONOMICO'],
  ]
  for (const [entrada, motivo] of casos) assert.deepEqual([clasificarVerificacionEconomia(entrada).clasificacion, clasificarVerificacionEconomia(entrada).motivo], [NO_EVALUABLE, motivo])
  assert.equal(alterar((r) => { delete r.pendientes }).motivo, 'RESULTADO_INCOMPLETO')
  assert.equal(alterar((r) => { r.incoherencias = [{ mensaje: 'sin código' }]; r.estado = 'NO_APLICABLE' }).motivo, 'RESULTADO_INCOMPLETO')
  assert.equal(alterar((r) => { r.estado = 'OTRO' }).motivo, 'RESULTADO_INCOMPLETO')
  assert.equal(alterar((r) => { r.estado = 'NO_APLICABLE' }).motivo, 'RESULTADO_INCOMPLETO')
  assert.equal(alterar((r) => { r.calculos = null }).motivo, 'RESULTADO_INCOMPLETO')
  assert.equal(alterar((r) => { r.calculos.conciliacionEconomica = null }).motivo, 'CONCILIACION_AUSENTE')
  assert.equal(alterar((r) => { r.calculos.conciliacionEconomica.estado = 'NO_CONCILIADA' }).motivo, 'CONCILIACION_INCONSISTENTE')
  // Conciliación no satisfecha sin su diagnóstico.
  assert.equal(alterar((r) => {
    r.calculos.conciliacionEconomica.estado = 'NO_CONCILIADA'
    r.estado = 'CON_PENDIENTES'
    r.pendientes.push({ ambito: 'ECONOMIA', codigo: 'AJUSTE_PRECISION_NO_EXPLICADO', mensaje: 'x', renglones: [1], columnas: [] })
  }).motivo, 'CONCILIACION_INCONSISTENTE')
})

test('10. no muta el resultado recibido', async () => {
  const resultados = [
    await verificar(),
    await verificar({ respuesta: respuestaEconomia({ precioCosto: precio(col(3), op('/'), { tipo: 'CONSTANTE', valor: '0' }) }) }),
    await verificar({ cantidad: { ...CANTIDAD_CONFIRMADA, lineas: [] }, respuesta: respuestaEconomia({ precioCosto: precio(col(9)) }) }),
  ]
  const congelar = (valor) => {
    if (valor && typeof valor === 'object') { Object.values(valor).forEach(congelar); Object.freeze(valor) }
    return valor
  }
  for (const resultado of resultados) {
    const antes = structuredClone(resultado)
    const clasificacion = clasificarVerificacionEconomia(congelar(resultado))
    assert.deepEqual(resultado, antes)
    // La salida no comparte referencias mutables con la entrada.
    for (const diagnostico of clasificacion.diagnosticos) {
      assert.ok(![...resultado.incoherencias, ...resultado.pendientes, ...resultado.contradicciones].some((item) => item.renglones === diagnostico.renglones))
    }
    assert.notEqual(clasificacion.conciliacion, resultado.calculos?.conciliacionEconomica ?? undefined)
  }
})

test('las tablas son cerradas y sólo usan motivos reales del evaluador económico', () => {
  const motivosReales = new Set(Object.values(RESOLUCION_ECONOMICA_MOTIVOS))
  for (const tabla of Object.values(CATEGORIA_POR_MOTIVO_EVALUADOR)) {
    assert.ok(Object.isFrozen(tabla))
    for (const motivo of Object.keys(tabla)) assert.ok(motivosReales.has(motivo), motivo)
  }
  // Todo motivo del evaluador está clasificado para los renglones sin evaluación resuelta.
  assert.deepEqual(Object.keys(CATEGORIA_POR_MOTIVO_EVALUADOR.EVALUACION_SES_NO_RESUELTA).sort(), [...motivosReales].sort())
  assert.ok(Object.isFrozen(CATEGORIA_POR_CODIGO_ECONOMIA))
  assert.equal(CATEGORIA_POR_CODIGO_ECONOMIA.CONCILIACION_NO_CIERRA, undefined, 'la conciliación se clasifica por su motivo')
})
