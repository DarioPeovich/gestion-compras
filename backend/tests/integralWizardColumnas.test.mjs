import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ACCIONES_INTEGRAL_COLUMNAS,
  accionIntegralEnColumnas,
  avanceBloqueadoPorDesvio,
} from '../../frontend/src/components/documentos/navegacionIntegralWizard.js'
import {
  DUPLICADO_ESTADOS,
  MAESTRO_ARTICULO_PROVEEDOR_ESTADOS,
  columnasDetallePuedenAvanzar,
  correspondenciasArticulosPuedenAvanzar,
  crearEstadoDuplicado,
  crearEstadoRevision,
  reconstruirDecisionesTributariasPaso2,
} from '../../frontend/src/components/documentos/revisionDocumentoComprasState.js'
import {
  aceptarSugerenciaIntegral,
  construirClaveInsumosIntegral,
  construirPayloadInterpretacionIntegral,
  registrarSugerenciaIntegralVigente,
} from '../../frontend/src/components/documentos/sugerenciaIntegralEstado.js'
import { crearRevisionDocumentoComprasService } from '../src/services/revisionDocumentoComprasService.js'
import { CASOS_INTEGRALES } from './helpers/interpretacionIntegralFixtures.mjs'

// MICROCIERRE 4.1 — Desde un documento limpio con columnas tributarias pendientes (ITC/IDC), el
// operador analiza con IA desde el Paso 2 sin decidirlas a mano; la propuesta verificada por SES
// completa las columnas y los gates normales vuelven a regir. Módulos reales del frontend y del
// backend integral; la IA está simulada.

const DOC = '33333333-3333-4333-8333-333333333333'
const EMPRESA = '11111111-1111-4111-8111-111111111111'
const UPDATED_AT = new Date('2026-10-10T10:00:00.000Z')
const SIN_DUPLICADO = crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO)
const caso = CASOS_INTEGRALES.combustibleTotalLinea

const crearDb = (datos) => {
  const escrituras = []
  const rechazar = (nombre) => async () => { escrituras.push(nombre); throw new Error(`escritura ${nombre}`) }
  return {
    escrituras,
    compras_documentos: {
      findUnique: async () => ({
        id: DOC, estado: 'PENDIENTE', pdf_nombre_original: 'f.pdf', pdf_page_count: 1,
        datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2', updated_at: UPDATED_AT,
      }),
      update: rechazar('documento.update'), updateMany: rechazar('documento.updateMany'),
    },
    compras_proveedores: { findFirst: async ({ where }) => (where.id === 7 ? { id: 7 } : null) },
    compras_articulos_cache: { findMany: async ({ where }) => caso.maestros.filter((m) => where.hfsql_articulos_id.in.includes(m.hfsql_articulos_id)) },
    compras_tributos_mapeo_proveedor: { findFirst: async () => null },
    compras_interpretacion_economica_proveedor: { findMany: async () => [] },
  }
}
const servicio = (consultarIA) => crearRevisionDocumentoComprasService({
  empresaHabilitadaIA: () => false, empresaHabilitadaIAIntegral: () => true, registrarIA: () => {},
  cargarTiposIva: async () => [], preseleccionar: async () => [], interpretacionIntegral: { consultarIA },
})
const analizar = async (datos, estado, consultarIA) => {
  const db = crearDb(datos)
  const resultado = await servicio(consultarIA).sugerirInterpretacionIntegral({
    db, id: DOC, payload: construirPayloadInterpretacionIntegral(estado), empresaId: EMPRESA, usuarioId: 'u-1',
  })
  const sugerencia = structuredClone(resultado)
  delete sugerencia.metadatos
  return { sugerencia, db }
}

// Encabezado resuelto; el artículo se asocia sólo si se pide (para el caso sin matching).
const estadoLimpio = (datos, { asociar = true } = {}) => {
  const estado = crearEstadoRevision({
    datos,
    sugerencias: { tipo: { tipo: { id: 1, descripAbrev: 'FacCmp_A' } }, proveedor: { proveedor: { id: 7 } }, lineas: [] },
    propuestasEconomicas: [],
    reglasEconomicasProveedor: {},
  })
  estado.tipo.confirmado = true
  estado.proveedor.confirmado = true
  return asociar ? asociarArticulos(estado) : estado
}
const asociarArticulos = (estado) => {
  const siguiente = structuredClone(estado)
  for (const local of caso.articulos) {
    Object.assign(siguiente.lineas[local.numeroLinea], {
      seleccionado: { articuloId: local.articuloId, codigoSes: String(local.articuloId), descripcion: `Artículo ${local.articuloId}` },
      confirmado: true,
      origenSeleccion: 'BUSQUEDA_MANUAL',
      maestroArticuloProveedor: {
        ...siguiente.lineas[local.numeroLinea].maestroArticuloProveedor,
        estado: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO, proveedorId: 7, articuloId: local.articuloId,
        packCantidad: '1', packCompra: null, relacionExiste: false, esCombustible: local.esCombustible,
      },
    })
  }
  return siguiente
}
// Lo que hace la página: las decisiones del Paso 2 se reconstruyen desde el estado aplicado.
const columnasResueltas = (estado, overrides = reconstruirDecisionesTributariasPaso2({
  datos: estado.datosDraft, reglasEconomicas: estado.reglasEconomicas,
})) => columnasDetallePuedenAvanzar(estado.datosDraft, overrides)

test('Paso 2: con matching completo se analiza y aplica sin decidir antes las columnas ITC/IDC', async () => {
  const datos = await caso.documento()
  const estado = estadoLimpio(datos)
  assert.equal(columnasResueltas(estado), false, 'ITC e IDC siguen pendientes en el Paso 2')
  assert.equal(accionIntegralEnColumnas({ iaIntegralHabilitada: true, estado, duplicado: SIN_DUPLICADO }), ACCIONES_INTEGRAL_COLUMNAS.ANALIZAR)
  const consultas = []
  const { sugerencia, db } = await analizar(datos, estado, async () => {
    consultas.push(1)
    return { respuesta: caso.respuesta(), metadatos: {} }
  })
  assert.equal(consultas.length, 1)
  assert.deepEqual(db.escrituras, [])
  assert.equal(sugerencia.estado, 'APLICABLE_INTEGRAL', JSON.stringify(sugerencia.bloqueos))
  const registrado = registrarSugerenciaIntegralVigente(estado, sugerencia, construirClaveInsumosIntegral(estado, DOC), DOC)
  assert.equal(columnasResueltas(registrado), false, 'registrar la propuesta no cambia Review')
  const aplicado = aceptarSugerenciaIntegral(registrado, undefined, { documentoId: DOC })
  assert.equal(columnasResueltas(aplicado), true, 'la propuesta aplicada completa las columnas del detalle')
  assert.equal(avanceBloqueadoPorDesvio({ pasoActual: 'CORRESPONDENCIA_ARTICULOS', desvio: true, columnasResueltas: columnasResueltas(aplicado) }), false)
})

test('Paso 2 sin matching: se asocia por desvío y se analiza desde Correspondencia', async () => {
  const datos = await caso.documento()
  const sinMatching = estadoLimpio(datos, { asociar: false })
  assert.equal(accionIntegralEnColumnas({ iaIntegralHabilitada: true, estado: sinMatching, duplicado: SIN_DUPLICADO }), ACCIONES_INTEGRAL_COLUMNAS.ASOCIAR_ARTICULOS)
  // Durante el desvío Correspondencia no avanza con las columnas pendientes.
  assert.equal(avanceBloqueadoPorDesvio({ pasoActual: 'CORRESPONDENCIA_ARTICULOS', desvio: true, columnasResueltas: columnasResueltas(sinMatching) }), true)
  const asociado = asociarArticulos(sinMatching)
  assert.equal(correspondenciasArticulosPuedenAvanzar(asociado), true)
  assert.equal(columnasResueltas(asociado), false, 'asociar artículos no resuelve columnas')
  assert.deepEqual(asociado.datosDraft, sinMatching.datosDraft, 'el desvío no toca el borrador')
  assert.equal(accionIntegralEnColumnas({ iaIntegralHabilitada: true, estado: asociado, duplicado: SIN_DUPLICADO }), ACCIONES_INTEGRAL_COLUMNAS.ANALIZAR)
  const { sugerencia } = await analizar(datos, asociado, async () => ({ respuesta: caso.respuesta(), metadatos: {} }))
  const aplicado = aceptarSugerenciaIntegral(
    registrarSugerenciaIntegralVigente(asociado, sugerencia, construirClaveInsumosIntegral(asociado, DOC), DOC),
    undefined, { documentoId: DOC },
  )
  assert.equal(columnasResueltas(aplicado), true)
  assert.equal(avanceBloqueadoPorDesvio({ pasoActual: 'CORRESPONDENCIA_ARTICULOS', desvio: true, columnasResueltas: true }), false, 'rigen los gates normales')
})

test('PARCIAL, NO_APLICABLE o error: ningún cambio económico, matching conservado y regreso al Paso 2', async () => {
  const datos = await caso.documento()
  const estado = estadoLimpio(datos)
  const foto = JSON.stringify(estado)
  const resultados = []
  for (const consultarIA of [
    async () => ({ respuesta: { ...caso.respuesta(), requiereOperador: true }, metadatos: {} }),
    async () => ({ respuesta: { ...caso.respuesta(), estado: 'NO_INTERPRETABLE' }, metadatos: {} }),
    async () => { throw new Error('caída del proveedor') },
  ]) {
    const salida = await analizar(datos, estado, consultarIA).then((r) => r.sugerencia, (error) => ({ error: error.code ?? error.name }))
    resultados.push(salida.estado ?? salida.error)
    // La UI sólo registra una propuesta APLICABLE_INTEGRAL: nada entra al estado de Review.
    if (salida.estado === 'APLICABLE_INTEGRAL') assert.fail('no debía ser aplicable')
  }
  assert.ok(resultados.every((r) => r !== 'APLICABLE_INTEGRAL'), JSON.stringify(resultados))
  assert.equal(JSON.stringify(estado), foto, 'Review intacto')
  assert.equal(correspondenciasArticulosPuedenAvanzar(estado), true, 'matching conservado')
  assert.equal(columnasResueltas(estado), false, 'las columnas no se dan por confirmadas')
  assert.equal(avanceBloqueadoPorDesvio({ pasoActual: 'COLUMNAS_DETALLE', desvio: true, columnasResueltas: false }), false, 'el Paso 2 sigue disponible para continuar a mano')
  assert.equal(accionIntegralEnColumnas({ iaIntegralHabilitada: false, estado, duplicado: SIN_DUPLICADO }), null, 'sin IA no hay acción especial')
})
