import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DocumentosComprasServiceError,
  obtenerRevision,
  prepararInterpretacionPieV2,
  validarPreparacionPieV2,
} from '../src/services/documentosComprasService.js'
import {
  DOCUMENTO_ID_PIE_V2,
  decisionIAPieV2,
  escenarioPieV2,
  preparacionConIA,
  preparacionFallida,
  preparacionNoAplicable,
  preparacionSinIA,
  respuestaHttpPreparacion,
} from './helpers/preparacionPieV2Fixtures.mjs'

// P7C-0 — transporte de la capacidad del pie v2 y servicio de preparación (POST /pie-v2/preparar). La
// respuesta del backend es NO confiable: el adaptador valida el contrato cerrado completo. Las
// preparaciones de prueba son las que proyecta el dominio real del backend.

const conFetch = async (fetchImpl, prueba) => {
  const anterior = globalThis.fetch
  globalThis.fetch = fetchImpl
  try { await prueba() } finally { globalThis.fetch = anterior }
}
const respuestaJson = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } })
const rechazo = async (promesa) => {
  try { await promesa } catch (error) { return error }
  assert.fail('se esperaba un error')
}
const preparaciones = () => {
  const { entrada, respuesta } = escenarioPieV2()
  const todas = respuesta.observaciones.map(({ id }) => ({ id, decision: decisionIAPieV2(respuesta, id) }))
  const ambigua = { ...respuesta, ambiguedades: [{ ids: [respuesta.observaciones[0].id], descripcion: 'dos lecturas' }] }
  return {
    LISTA_PARA_CONFIRMAR: preparacionSinIA({ entrada, operador: todas }),
    PROPUESTA_VERIFICADA: preparacionConIA({ entrada, respuesta }),
    REQUIERE_OPERADOR: preparacionSinIA({ entrada }),
    REQUIERE_OPERADOR_AMBIGUA: preparacionConIA({ entrada, respuesta: ambigua }),
    REQUIERE_OPERADOR_FALLIDA: preparacionFallida({ entrada }),
    NO_APLICABLE: preparacionNoAplicable(),
  }
}

// ═══ Capacidad ═══

test('obtenerRevision transporta capacidades.confirmacionPieV2 sólo cuando es exactamente true', async () => {
  const base = { documento: { id: DOCUMENTO_ID_PIE_V2 }, datos: { schemaVersion: 'compras_documento_v2', lineas: [] }, sugerencias: {} }
  const estadoPieV2 = { vigente: false, confirmadaEn: null, confirmadaPorUsuarioId: null, decisiones: { huellaInsumos: null, decisionesOperador: [], resolucionesTributariasOperador: [] } }
  for (const [valor, esperado] of [[true, true], [false, false], ['true', false], [1, false], [undefined, false], [null, false]]) {
    const capacidades = { interpretacionContextualIA: true, interpretacionIntegralIA: false, ...(valor === undefined ? {} : { confirmacionPieV2: valor }) }
    await conFetch(async () => respuestaJson({ ok: true, ...base, capacidades, estadoPieV2 }), async () => {
      const revision = await obtenerRevision(DOCUMENTO_ID_PIE_V2)
      assert.deepEqual(revision.capacidades, { interpretacionContextualIA: true, interpretacionIntegralIA: false, confirmacionPieV2: esperado }, String(valor))
    })
  }
  // Sin capacidades: todo deshabilitado (incluido el pie v2), las existentes no cambian.
  await conFetch(async () => respuestaJson({ ok: true, ...base }), async () => {
    assert.deepEqual((await obtenerRevision(DOCUMENTO_ID_PIE_V2)).capacidades, {
      interpretacionContextualIA: false, interpretacionIntegralIA: false, confirmacionPieV2: false,
    })
  })
})

// ═══ Estado persistido (reapertura, P7C-1) ═══

const VACIO_PIE_V2 = Object.freeze({ vigente: false, confirmadaEn: null, confirmadaPorUsuarioId: null, decisiones: { huellaInsumos: null, decisionesOperador: [], resolucionesTributariasOperador: [] } })
const vigentePieV2 = () => {
  const { respuesta } = escenarioPieV2()
  return {
    vigente: true, confirmadaEn: '2026-10-17T12:00:00.000Z', confirmadaPorUsuarioId: '22222222-2222-4222-8222-222222222222',
    decisiones: {
      huellaInsumos: 'b'.repeat(64),
      decisionesOperador: respuesta.observaciones.map(({ id }) => ({ id, decision: decisionIAPieV2(respuesta, id) })),
      resolucionesTributariasOperador: [{ id: respuesta.observaciones[0].id, tributoSesId: 7, tributosRolesID: 1 }],
    },
  }
}
const revisionCon = async (extra) => {
  const base = { documento: { id: DOCUMENTO_ID_PIE_V2 }, datos: { schemaVersion: 'compras_documento_v2', lineas: [] }, sugerencias: {} }
  let resultado
  await conFetch(async () => respuestaJson({ ok: true, ...base, ...extra }), async () => { resultado = await obtenerRevision(DOCUMENTO_ID_PIE_V2) })
  return resultado
}
const ERROR_ESTADO = 'La respuesta de revisión no es válida: el estado del pie v2 no cumple el contrato.'

test('obtenerRevision transporta estadoPieV2 vigente o vacío tal cual (copia) y null sin capacidad', async () => {
  const capacidades = { confirmacionPieV2: true }
  for (const estadoPieV2 of [vigentePieV2(), VACIO_PIE_V2]) {
    const revision = await revisionCon({ capacidades, estadoPieV2 })
    assert.deepEqual(revision.estadoPieV2, estadoPieV2)
    assert.notEqual(revision.estadoPieV2, estadoPieV2)
  }
  assert.equal((await revisionCon({ capacidades: { confirmacionPieV2: false } })).estadoPieV2, null)
  assert.equal((await revisionCon({})).estadoPieV2, null)
})

test('obtenerRevision falla cerrado ante un estadoPieV2 ausente con capacidad o mal formado', async () => {
  const capacidades = { confirmacionPieV2: true }
  const invalidos = [
    ['ausente con capacidad', undefined],
    ['null con capacidad', null],
    ['clave extra', { ...vigentePieV2(), extra: 1 }],
    ['vigente sin fecha', { ...vigentePieV2(), confirmadaEn: null }],
    ['fecha no ISO', { ...vigentePieV2(), confirmadaEn: '17/10/2026' }],
    ['huella mal formada', (() => { const e = vigentePieV2(); e.decisiones.huellaInsumos = 'abc'; return e })()],
    ['ids duplicados', (() => { const e = vigentePieV2(); e.decisiones.decisionesOperador.push(e.decisiones.decisionesOperador[0]); return e })()],
    ['decisión inválida', (() => { const e = vigentePieV2(); e.decisiones.decisionesOperador[0].decision = { rol: 'X' }; return e })()],
    ['id inválido', (() => { const e = vigentePieV2(); e.decisiones.decisionesOperador[0].id = 'linea-1'; return e })()],
    ['no vigente con datos', { ...VACIO_PIE_V2, confirmadaEn: '2026-10-17T12:00:00.000Z' }],
  ]
  for (const [nombre, estadoPieV2] of invalidos) {
    await conFetch(async () => respuestaJson({
      ok: true, documento: { id: DOCUMENTO_ID_PIE_V2 }, datos: { schemaVersion: 'compras_documento_v2', lineas: [] }, sugerencias: {},
      capacidades, ...(estadoPieV2 === undefined ? {} : { estadoPieV2 }),
    }), async () => {
      const error = await rechazo(obtenerRevision(DOCUMENTO_ID_PIE_V2))
      assert.equal(error.message, ERROR_ESTADO, nombre)
    })
  }
  // Presente pero inválido sin capacidad: también se rechaza (nunca se ignora en silencio).
  await conFetch(async () => respuestaJson({
    ok: true, documento: { id: DOCUMENTO_ID_PIE_V2 }, datos: { schemaVersion: 'compras_documento_v2', lineas: [] }, sugerencias: {},
    estadoPieV2: { vigente: 'si' },
  }), async () => {
    assert.equal((await rechazo(obtenerRevision(DOCUMENTO_ID_PIE_V2))).message, ERROR_ESTADO)
  })
})

// ═══ Solicitud HTTP ═══

test('prepararInterpretacionPieV2: POST exacto a /pie-v2/preparar y devuelve la preparación sin ok', async () => {
  const payload = { revision: { updatedAt: 'x' }, decisiones: [], resolucionesTributariasOperador: [], ia: 'SI_CORRESPONDE' }
  const { PROPUESTA_VERIFICADA: preparacion } = preparaciones()
  let pedido
  await conFetch(async (url, options) => {
    pedido = { url, options }
    return respuestaJson(respuestaHttpPreparacion(preparacion))
  }, async () => {
    const resultado = await prepararInterpretacionPieV2(DOCUMENTO_ID_PIE_V2, payload)
    assert.deepEqual(resultado, preparacion)
    assert.equal(Object.hasOwn(resultado, 'ok'), false)
  })
  assert.equal(pedido.url, `http://localhost:3001/api/documentos-compras/${DOCUMENTO_ID_PIE_V2}/pie-v2/preparar`)
  assert.equal(pedido.options.method, 'POST')
  assert.equal(new Headers(pedido.options.headers).get('Content-Type'), 'application/json')
  assert.equal(pedido.options.credentials, 'include')
  assert.deepEqual(JSON.parse(pedido.options.body), payload)
})

test('errores HTTP: conserva status y code mediante DocumentosComprasServiceError', async () => {
  for (const [status, code] of [[403, 'PIE_V2_NO_HABILITADO'], [409, 'PIE_V2_CONCURRENCIA'], [409, 'CONFIGURACION_TRIBUTARIA_INVALIDA'], [400, 'PIE_V2_SOLICITUD_INVALIDA']]) {
    await conFetch(async () => respuestaJson({ ok: false, error: 'mensaje fijo', code }, status), async () => {
      const error = await rechazo(prepararInterpretacionPieV2(DOCUMENTO_ID_PIE_V2, {}))
      assert.ok(error instanceof DocumentosComprasServiceError)
      assert.deepEqual([error.status, error.code, error.message], [status, code, 'mensaje fijo'])
    })
  }
  await conFetch(async () => respuestaJson({ ok: false, error: 'Catálogo caído' }, 503), async () => {
    const error = await rechazo(prepararInterpretacionPieV2(DOCUMENTO_ID_PIE_V2, {}))
    assert.deepEqual([error.status, error.code], [503, null])
  })
})

// ═══ Validación del contrato público ═══

test('acepta todos los estados públicos válidos proyectados por el backend', () => {
  for (const [nombre, preparacion] of Object.entries(preparaciones())) {
    assert.equal(validarPreparacionPieV2(preparacion, DOCUMENTO_ID_PIE_V2), true, nombre)
  }
  const saldoAgotado = structuredClone(preparaciones().REQUIERE_OPERADOR_FALLIDA)
  saldoAgotado.ia.codigo = 'IA_SALDO_AGOTADO'
  assert.equal(validarPreparacionPieV2(saldoAgotado, DOCUMENTO_ID_PIE_V2), true, 'IA_SALDO_AGOTADO')
})

test('rechaza estados, códigos o formas desconocidas e incoherencias que fingirían confirmabilidad', async () => {
  const validas = preparaciones()
  const variantes = [
    ['estado desconocido', 'REQUIERE_OPERADOR', (p) => { p.estado = 'LISTA' }],
    ['versión desconocida', 'REQUIERE_OPERADOR', (p) => { p.version = 'PIE_V2_PREPARACION_3' }],
    ['versión anterior (sin bloque perfil)', 'REQUIERE_OPERADOR', (p) => { p.version = 'PIE_V2_PREPARACION_1' }],
    ['persistido true', 'REQUIERE_OPERADOR', (p) => { p.persistido = true }],
    ['clave extra', 'REQUIERE_OPERADOR', (p) => { p.respuestaIA = {} }],
    ['clave faltante', 'REQUIERE_OPERADOR', (p) => { delete p.confirmableAlAceptar }],
    ['otro documento', 'REQUIERE_OPERADOR', (p) => { p.documento.id = '22222222-2222-4222-8222-222222222222' }],
    ['código IA desconocido', 'REQUIERE_OPERADOR_FALLIDA', (p) => { p.ia.codigo = 'IA_DESCONOCIDO' }],
    ['FALLIDA sin código', 'REQUIERE_OPERADOR_FALLIDA', (p) => { p.ia.codigo = null }],
    ['código sin FALLIDA', 'PROPUESTA_VERIFICADA', (p) => { p.ia.codigo = 'IA_TIEMPO_AGOTADO' }],
    ['estado IA desconocido', 'PROPUESTA_VERIFICADA', (p) => { p.ia.estado = 'OK' }],
    ['huella mal formada', 'PROPUESTA_VERIFICADA', (p) => { p.huellaInsumos = 'abc' }],
    ['huella ausente con estado apto', 'LISTA_PARA_CONFIRMAR', (p) => { p.huellaInsumos = null }],
    ['LISTA no confirmable', 'LISTA_PARA_CONFIRMAR', (p) => { p.confirmable = false }],
    ['LISTA con IA ejecutada', 'LISTA_PARA_CONFIRMAR', (p) => { p.ia = { estado: 'EJECUTADA', codigo: null, modelo: null, duracionMs: null } }],
    ['PROPUESTA no confirmable al aceptar', 'PROPUESTA_VERIFICADA', (p) => { p.confirmableAlAceptar = false }],
    ['PROPUESTA sin precargas', 'PROPUESTA_VERIFICADA', (p) => { p.decisionesPrecargables = []; for (const o of p.observaciones) o.precargable = false }],
    ['REQUIERE_OPERADOR confirmable', 'REQUIERE_OPERADOR', (p) => { p.confirmableAlAceptar = true }],
    ['NO_APLICABLE confirmable', 'NO_APLICABLE', (p) => { p.confirmable = true }],
    ['precarga sin marcar', 'PROPUESTA_VERIFICADA', (p) => { p.observaciones[0].precargable = false }],
    ['precarga con origen', 'PROPUESTA_VERIFICADA', (p) => { p.decisionesPrecargables[0].decision.origen = 'IA' }],
    ['precarga con explicación', 'PROPUESTA_VERIFICADA', (p) => { p.decisionesPrecargables[0].explicacion = 'x' }],
    ['explicación fuera de IA', 'LISTA_PARA_CONFIRMAR', (p) => { p.observaciones[0].explicacion = 'x' }],
    ['observación con clave extra', 'PROPUESTA_VERIFICADA', (p) => { p.observaciones[0].tributoSesId = 5 }],
    ['id de observación inválido', 'PROPUESTA_VERIFICADA', (p) => { p.observaciones[0].id = 'linea-1' }],
    ['sugerencia confirmada', 'PROPUESTA_VERIFICADA', (p) => { p.seleccionesTributariasSugeridas[0].confirmada = true }],
    ['verificación desconocida', 'REQUIERE_OPERADOR', (p) => { p.verificacion.estado = 'OK' }],
    ['aplicación sin forma', 'REQUIERE_OPERADOR', (p) => { p.aplicacionAutomatica = { aplicable: true } }],
  ]
  for (const [nombre, base, alterar] of variantes) {
    const preparacion = structuredClone(validas[base])
    alterar(preparacion)
    assert.equal(validarPreparacionPieV2(preparacion, DOCUMENTO_ID_PIE_V2), false, nombre)
    await conFetch(async () => respuestaJson(respuestaHttpPreparacion(preparacion)), async () => {
      const error = await rechazo(prepararInterpretacionPieV2(DOCUMENTO_ID_PIE_V2, {}))
      assert.ok(error instanceof DocumentosComprasServiceError, nombre)
      assert.equal(error.message, 'La respuesta de la preparación del pie no es válida.')
    })
  }
  // Cuerpo plano (sin `preparacion`) o con claves extra en el sobre.
  for (const cuerpo of [{ ok: true, ...validas.REQUIERE_OPERADOR }, { ok: true, preparacion: validas.REQUIERE_OPERADOR, extra: 1 }]) {
    await conFetch(async () => respuestaJson(cuerpo), async () => {
      assert.ok((await rechazo(prepararInterpretacionPieV2(DOCUMENTO_ID_PIE_V2, {}))) instanceof DocumentosComprasServiceError)
    })
  }
})

test('no reutiliza la etapa PIE v1 (interpretar-etapa)', async () => {
  const { readFile } = await import('node:fs/promises')
  const fuente = await readFile(new URL('../src/services/documentosComprasService.js', import.meta.url), 'utf8')
  const funcion = fuente.slice(fuente.indexOf('export const prepararInterpretacionPieV2'), fuente.indexOf('// Reverificación sin IA de un borrador integral'))
  assert.match(funcion, /\/pie-v2\/preparar/)
  assert.doesNotMatch(funcion, /interpretar-etapa|interpretarEtapaIA|respuestaEtapaIAValida/)
})
