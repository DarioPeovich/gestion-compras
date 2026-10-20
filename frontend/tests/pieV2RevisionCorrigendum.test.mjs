import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { validarDecisionPieV2 } from '../../backend/src/domain/interpretacionPie/contratoPieV2.js'
import { puedeContinuarIngresoDocumento } from '../src/components/documentos/ingresoDocumentoComprasState.js'
import { crearCoordinadorPieV2 } from '../src/components/documentos/pieV2RevisionCoordinador.js'
import {
  ESTADOS_PIE_V2_REVIEW,
  MODOS_IA_PIE_V2,
  construirPayloadConfirmacionPieV2,
  decisionesOperadorPieV2,
  decisionesVisiblesPieV2,
} from '../src/components/documentos/pieV2ReviewState.js'
import {
  decisionDesdeOpcionPieV2,
  efectoSelectorInterpretacionPieV2,
  efectoSelectorTributoLocalPieV2,
  filasPieV2,
  opcionDeDecisionPieV2,
} from '../src/components/documentos/pieV2RevisionVista.js'
import { continuarRevisionDocumentoCompras } from '../src/components/documentos/revisionDocumentoComprasState.js'
import { confirmarRevision, prepararInterpretacionPieV2 } from '../src/services/documentosComprasService.js'
import {
  DOCUMENTO_ID_PIE_V2,
  decisionIAPieV2,
  escenarioPieV2,
  preparacionConIA,
  preparacionSinIA,
  respuestaHttpPreparacion,
} from './helpers/preparacionPieV2Fixtures.mjs'

// P7C-1C — corrigendum de P7C-1: (1) un pie v2 no persistido no saltea confirmar-revision; (2) un
// selector vaciado o incompleto quita la decisión anterior; (3) identidades ICL, IDC y percepción de
// otro impuesto; (4) «Siguiente» no reintenta y el transporte deduplica montajes independientes.

const REVISION = Object.freeze({ updatedAt: '2026-10-18T09:00:00.000Z', datos: { schemaVersion: 'compras_documento_v2' } })
const URL_BASE = `http://localhost:3001/api/documentos-compras/${DOCUMENTO_ID_PIE_V2}`

const respuestaJson = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } })
const conFetch = async (fetchImpl, prueba) => {
  const anterior = globalThis.fetch
  globalThis.fetch = fetchImpl
  try { await prueba() } finally { globalThis.fetch = anterior }
}

// Backend simulado (dominio real): IA sólo con SI_CORRESPONDE y residuo; si no, determinístico.
const backend = (escenario = escenarioPieV2()) => {
  const { entrada, respuesta } = escenario
  const materiales = respuesta.observaciones.map(({ id }) => id)
  const llamadas = []
  const responder = (solicitud) => {
    llamadas.push(structuredClone(solicitud))
    const operador = solicitud.decisiones
    const resoluciones = solicitud.resolucionesTributariasOperador
    const residuo = materiales.filter((id) => !operador.some((item) => item.id === id))
    if (solicitud.ia === MODOS_IA_PIE_V2.SI_CORRESPONDE && residuo.length > 0) return preparacionConIA({ entrada, respuesta, operador, resoluciones })
    return preparacionSinIA({ entrada, operador, resoluciones, ia: { estado: residuo.length === 0 ? 'NO_REQUERIDA' : 'NO_SOLICITADA', codigo: null, modelo: null, duracionMs: null } })
  }
  return { ...escenario, llamadas, responder, preparar: async (solicitud) => responder(solicitud) }
}
const todasDelOperador = ({ respuesta }) => respuesta.observaciones.map(({ id }) => ({ id, decision: decisionIAPieV2(respuesta, id) }))
const persistidoVigente = (escenario) => ({
  vigente: true, confirmadaEn: '2026-10-17T12:00:00.000Z', confirmadaPorUsuarioId: '22222222-2222-4222-8222-222222222222',
  decisiones: { huellaInsumos: 'a'.repeat(64), decisionesOperador: todasDelOperador(escenario), resolucionesTributariasOperador: [] },
})
const DOCUMENTO_LISTO = Object.freeze({ id: DOCUMENTO_ID_PIE_V2, estado: 'PENDIENTE', listoParaRegistrar: true })
const continuable = ({ dirty, vigente, requerido = true }) => puedeContinuarIngresoDocumento({
  documento: DOCUMENTO_LISTO, revisionPersistida: true, dirty, progreso: { completa: true }, pieV2: { requerido, vigente },
})

// ═══ 1. Persistencia v2 obligatoria ═══

test('puedeContinuarIngreso exige un pie v2 persistido vigente sólo cuando el documento usa el pie v2', () => {
  assert.equal(continuable({ dirty: false, vigente: false }), false)
  assert.equal(continuable({ dirty: false, vigente: true }), true)
  assert.equal(continuable({ dirty: true, vigente: true }), false)
  assert.equal(continuable({ dirty: false, vigente: false, requerido: false }), true, 'flujo v1 sin cambios')
  assert.equal(puedeContinuarIngresoDocumento({ documento: DOCUMENTO_LISTO, revisionPersistida: true, dirty: false, progreso: { completa: true } }), true)
})

test('regresión: revisión persistida y lista, capacidad v2 y pie v2 no vigente → confirma con el payload v2, nunca navega directo', async () => {
  const simulado = backend()
  const pedidos = []
  const eventos = []
  await conFetch(async (url, opciones) => {
    const cuerpo = JSON.parse(opciones.body)
    pedidos.push({ url, cuerpo })
    if (url === `${URL_BASE}/pie-v2/preparar`) return respuestaJson(respuestaHttpPreparacion(simulado.responder(cuerpo)))
    if (url === `${URL_BASE}/confirmar-revision`) {
      eventos.push('confirmar-revision')
      return respuestaJson({ ok: true, documento: { ...DOCUMENTO_LISTO, updatedAt: '2026-10-18T09:05:00.000Z' }, datos: {} })
    }
    throw new Error(`inesperado: ${url}`)
  }, async () => {
    const coordinador = crearCoordinadorPieV2({ preparar: (solicitud) => prepararInterpretacionPieV2(DOCUMENTO_ID_PIE_V2, solicitud) })
    // Estado de la página tras GET /revision: revisión documental persistida, lista, sin cambios; vigente false.
    let dirty = false
    let pieFacturaModificado = false
    let pieV2Vigente = false
    coordinador.reiniciar({ vigente: false, confirmadaEn: null, confirmadaPorUsuarioId: null, decisiones: { huellaInsumos: null, decisionesOperador: [], resolucionesTributariasOperador: [] } })
    await coordinador.asegurarPreparacion(REVISION)
    assert.equal(coordinador.estado().preparacion.estado, 'PROPUESTA_VERIFICADA')
    // «Siguiente»: la aceptación de precargas marca la revisión como modificada en ese momento.
    const lista = await coordinador.aceptarYReverificar(REVISION, { alAceptarPrecargas: () => { dirty = true; pieFacturaModificado = true } })
    assert.equal(lista, true)
    assert.deepEqual([dirty, pieFacturaModificado], [true, true])
    // Aun si nada hubiera marcado dirty, sin pie v2 vigente no se continúa directo.
    assert.equal(continuable({ dirty: false, vigente: pieV2Vigente }), false)
    const navegado = await continuarRevisionDocumentoCompras({
      puedeContinuarIngreso: continuable({ dirty, vigente: pieV2Vigente }),
      confirmarRevision: async () => {
        const resultado = await confirmarRevision(DOCUMENTO_ID_PIE_V2, construirPayloadConfirmacionPieV2(coordinador.estado(), { revisionActual: REVISION }))
        pieV2Vigente = true
        return { listoParaRegistrar: resultado.documento.listoParaRegistrar }
      },
      recargarRevision: async () => { eventos.push('recargar') },
      navegarIngreso: () => { eventos.push('navegar') },
    })
    assert.equal(navegado, true)
    assert.deepEqual(eventos, ['confirmar-revision', 'navegar'], 'primero confirmar-revision, después el ingreso')
    const confirmacion = pedidos.find(({ url }) => url.endsWith('/confirmar-revision')).cuerpo
    assert.equal(confirmacion.pieV2.huellaInsumos, coordinador.estado().preparacion.huellaInsumos)
    assert.deepEqual(confirmacion.pieV2.decisiones.map(({ id }) => id).sort(), simulado.respuesta.observaciones.map(({ id }) => id).sort())
    assert.equal(continuable({ dirty: false, vigente: pieV2Vigente }), true, 'tras confirmar, el indicador local queda vigente')
  })
})

test('reabrir un pie v2 vigente sin cambiar nada no genera una modificación falsa y continúa directo', async () => {
  const simulado = backend()
  const coordinador = crearCoordinadorPieV2({ preparar: simulado.preparar })
  coordinador.reiniciar(persistidoVigente(simulado))
  await coordinador.asegurarPreparacion(REVISION)
  let marcado = false
  assert.equal(await coordinador.aceptarYReverificar(REVISION, { alAceptarPrecargas: () => { marcado = true } }), true)
  assert.equal(marcado, false)
  assert.equal(simulado.llamadas.length, 1)
  assert.equal(continuable({ dirty: false, vigente: true }), true)
})

test('página: indicador de pie v2 vigente, exigencia al continuar y marca de modificación al aceptar precargas', async () => {
  const pagina = await readFile(new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url), 'utf8')
  assert.match(pagina, /setPieV2Vigente\(resultado\.estadoPieV2\?\.vigente === true\)/)
  assert.match(pagina, /pieV2: \{ requerido: usaPieV2, vigente: pieV2Vigente \}/)
  assert.match(pagina, /setPieFacturaModificado\(false\)\s*if \(usaPieV2\) setPieV2Vigente\(true\)/)
  assert.match(pagina, /aceptarYReverificar\(revisionPieV2\.revision, \{\s*alAceptarPrecargas: \(\) => \{\s*setPieFacturaModificado\(true\)\s*setDirty\(true\)/)
  for (const [callback, metodo] of [['onQuitarDecision', 'quitarDecision'], ['onQuitarTributoLocal', 'quitarSeleccionTributaria']]) {
    assert.match(pagina, new RegExp(`${callback}=\\{\\(id\\) => \\{\\s*coordinadorPieV2\\.${metodo}\\(id\\)\\s*setPieFacturaModificado\\(true\\)\\s*setDirty\\(true\\)`))
  }
})

// ═══ 2. Un selector vaciado no conserva la decisión anterior ═══

test('decisión anterior → selector vacío: la decisión se quita, no viaja y no se avanza', async () => {
  const simulado = backend()
  const coordinador = crearCoordinadorPieV2({ preparar: simulado.preparar })
  for (const { id, decision } of todasDelOperador(simulado)) coordinador.editarDecision(id, decision)
  await coordinador.asegurarPreparacion(REVISION)
  assert.equal(coordinador.estado().preparacion.estado, 'LISTA_PARA_CONFIRMAR')
  const id = simulado.ids.neto
  assert.deepEqual(efectoSelectorInterpretacionPieV2(''), { accion: 'QUITAR' })
  coordinador.quitarDecision(id)
  const fila = filasPieV2(coordinador.estado()).find((item) => item.id === id)
  assert.deepEqual([fila.decision, fila.pendiente], [null, true], 'la fila no muestra la decisión anterior')
  const llamadas = simulado.llamadas.length
  assert.equal(await coordinador.aceptarYReverificar(REVISION), false)
  assert.equal(simulado.llamadas.length, llamadas, 'sin reverificación inútil (P7C-1D)')
  assert.equal(decisionesOperadorPieV2(coordinador.estado()).some((item) => item.id === id), false, 'no se enviaría')
  assert.throws(() => construirPayloadConfirmacionPieV2(coordinador.estado(), { revisionActual: REVISION }))
})

test('percepción de IIBB sin provincia: no conserva la decisión anterior', async () => {
  const simulado = backend()
  const coordinador = crearCoordinadorPieV2({ preparar: simulado.preparar })
  await coordinador.asegurarPreparacion(REVISION)
  const id = simulado.ids['percepcion:0']
  assert.ok(decisionesVisiblesPieV2(coordinador.estado()).some((item) => item.id === id), 'había una precarga')
  const efecto = efectoSelectorInterpretacionPieV2('PERCEPCION_IIBB', { jurisdiccion: '' })
  assert.deepEqual(efecto, { accion: 'QUITAR' })
  coordinador.quitarDecision(id)
  assert.equal(filasPieV2(coordinador.estado()).find((item) => item.id === id).decision, null)
  const llamadas = simulado.llamadas.length
  assert.equal(await coordinador.aceptarYReverificar(REVISION), false)
  assert.equal(simulado.llamadas.length, llamadas, 'sin reverificación inútil (P7C-1D)')
  assert.equal(decisionesOperadorPieV2(coordinador.estado()).some((item) => item.id === id), false, 'no se enviaría')
  // Con la provincia elegida, vuelve a ser una decisión completa.
  assert.equal(efectoSelectorInterpretacionPieV2('PERCEPCION_IIBB', { jurisdiccion: 'AR-B' }).accion, 'EDITAR')
})

test('selección tributaria anterior → tributo o rol vacío: desaparece de resolucionesTributariasOperador', async () => {
  const simulado = backend()
  const coordinador = crearCoordinadorPieV2({ preparar: simulado.preparar })
  const id = simulado.ids['percepcion:0']
  for (const { id: otra, decision } of todasDelOperador(simulado)) coordinador.editarDecision(otra, decision)
  coordinador.elegirSeleccionTributaria(id, { tributoSesId: 77, tributosRolesID: 2 })
  await coordinador.asegurarPreparacion(REVISION)
  assert.deepEqual(simulado.llamadas[0].resolucionesTributariasOperador, [{ id, tributoSesId: 77, tributosRolesID: 2 }])
  for (const [tributo, rol] of [['77', ''], ['', '2'], [null, null]]) assert.deepEqual(efectoSelectorTributoLocalPieV2(tributo, rol), { accion: 'QUITAR' })
  assert.deepEqual(efectoSelectorTributoLocalPieV2('77', '2'), { accion: 'ELEGIR', seleccion: { tributoSesId: 77, tributosRolesID: 2 } })
  coordinador.quitarSeleccionTributaria(id)
  await coordinador.aceptarYReverificar(REVISION)
  assert.deepEqual(simulado.llamadas.at(-1).resolucionesTributariasOperador, [])
})

test('panel: los selectores vacíos o incompletos llaman a quitar', async () => {
  const panel = await readFile(new URL('../src/components/documentos/SESPieV2Revision.jsx', import.meta.url), 'utf8')
  assert.match(panel, /if \(efecto\.accion === 'EDITAR'\) onCambiar\(fila\.id, efecto\.decision\)\s*else onQuitar\(fila\.id\)/)
  assert.match(panel, /if \(efecto\.accion === 'ELEGIR'\) onElegir\(id, efecto\.seleccion\)\s*else onQuitar\(id\)/)
  assert.match(panel, /onCambiar=\{onCambiarDecision\} onQuitar=\{onQuitarDecision\}/)
  assert.match(panel, /onElegir=\{onElegirTributoLocal\}\s*onQuitar=\{onQuitarTributoLocal\}/)
})

// ═══ 3. ICL, IDC y percepción de otro impuesto ═══

test('ICL, IDC y percepción de otro impuesto: decisiones válidas del contrato y round-trip exacto', () => {
  const esperadas = {
    ICL: { clase: 'ICL', impuesto: null, jurisdiccion: null },
    IDC: { clase: 'IDC', impuesto: null, jurisdiccion: null },
    PERCEPCION_OTRO: { clase: 'PERCEPCION', impuesto: 'OTRO', jurisdiccion: null },
  }
  for (const [clave, identidad] of Object.entries(esperadas)) {
    const decision = decisionDesdeOpcionPieV2(clave)
    assert.deepEqual(validarDecisionPieV2(decision), { valida: true, errores: [] }, clave)
    assert.deepEqual([decision.rol, decision.concepto, decision.identidadTributaria], ['COMPONENTE', 'TRIBUTO', identidad])
    assert.deepEqual(opcionDeDecisionPieV2(decisionDesdeOpcionPieV2(clave)), { clave })
  }
})

test('pie de combustible tipo Trafigura: observaciones pendientes decididas a mano como ICL e IDC; el tributo local lo exige el backend', async () => {
  // ICL e IDC impresos como importes globales del pie (no por renglón).
  const escenario = escenarioPieV2(7, { tributosLinea: [], percepciones: 2 })
  const simulado = backend(escenario)
  const coordinador = crearCoordinadorPieV2({ preparar: async (solicitud) => preparacionSinIA({
    entrada: escenario.entrada, operador: solicitud.decisiones, resoluciones: solicitud.resolucionesTributariasOperador,
  }) })
  await coordinador.asegurarPreparacion(REVISION)
  const [idIcl, idIdc] = [escenario.ids['percepcion:0'], escenario.ids['percepcion:1']]
  const pendientes = filasPieV2(coordinador.estado()).filter(({ pendiente }) => pendiente).map(({ id }) => id)
  assert.ok(pendientes.includes(idIcl) && pendientes.includes(idIdc))
  for (const { id, decision } of todasDelOperador(simulado)) {
    const manual = id === idIcl ? efectoSelectorInterpretacionPieV2('ICL') : id === idIdc ? efectoSelectorInterpretacionPieV2('IDC') : { decision }
    coordinador.editarDecision(id, manual.decision)
  }
  // Identidad portable decidida: sin inferir ids locales, el backend exige el tributo local.
  assert.equal(await coordinador.aceptarYReverificar(REVISION), false)
  const { preparacion } = coordinador.estado()
  assert.deepEqual(preparacion.resolucionesTributariasPendientes.map(({ id }) => id).sort(), [idIcl, idIdc].sort())
  assert.equal(preparacion.observaciones.find(({ id }) => id === idIcl).decision.identidadTributaria.clase, 'ICL')
  assert.equal(preparacion.observaciones.find(({ id }) => id === idIdc).decision.identidadTributaria.clase, 'IDC')
  coordinador.elegirSeleccionTributaria(idIcl, { tributoSesId: 501, tributosRolesID: 1 })
  coordinador.elegirSeleccionTributaria(idIdc, { tributoSesId: 502, tributosRolesID: 1 })
  assert.equal(await coordinador.aceptarYReverificar(REVISION), true)
})

// ═══ 4. Sin reintento desde «Siguiente»; deduplicación de transporte ═══

const fallaUna = (error, simulado) => {
  let primera = true
  return async (solicitud) => {
    if (primera) { primera = false; simulado.llamadas.push(solicitud); throw error }
    return simulado.preparar(solicitud)
  }
}
const CONFLICTO = Object.assign(new Error('El documento fue modificado.'), { status: 409, code: 'PIE_V2_CONCURRENCIA' })
const TRANSPORTE = Object.assign(new Error('Failed to fetch'), { status: null })

test('«Siguiente» en ERROR o CONFLICTO_VERSION no prepara: sólo Reintentar o Recargar', async () => {
  for (const [error, estadoEsperado] of [[TRANSPORTE, ESTADOS_PIE_V2_REVIEW.ERROR], [CONFLICTO, ESTADOS_PIE_V2_REVIEW.CONFLICTO_VERSION]]) {
    const simulado = backend()
    const coordinador = crearCoordinadorPieV2({ preparar: fallaUna(error, simulado) })
    await coordinador.asegurarPreparacion(REVISION)
    assert.equal(coordinador.estado().estado, estadoEsperado)
    let marcado = false
    assert.equal(await coordinador.aceptarYReverificar(REVISION, { alAceptarPrecargas: () => { marcado = true } }), false)
    assert.equal(simulado.llamadas.length, 1, 'ninguna petición nueva')
    assert.equal(marcado, false)
    if (estadoEsperado === ESTADOS_PIE_V2_REVIEW.CONFLICTO_VERSION) {
      assert.equal(coordinador.reintentar(REVISION), null, 'ante un conflicto sólo se recarga')
      assert.equal(simulado.llamadas.length, 1)
    } else {
      await coordinador.reintentar(REVISION)
      assert.equal(simulado.llamadas.length, 2, 'Reintentar sí prepara')
      assert.equal(simulado.llamadas[1].ia, MODOS_IA_PIE_V2.SI_CORRESPONDE)
    }
  }
})

test('«Siguiente» que espera una petición en curso terminada en error o conflicto devuelve false sin pedir otra', async () => {
  for (const error of [TRANSPORTE, CONFLICTO]) {
    const simulado = backend()
    let rechazar
    const coordinador = crearCoordinadorPieV2({
      preparar: (solicitud) => new Promise((_resolver, rechazo) => { simulado.llamadas.push(solicitud); rechazar = rechazo }),
    })
    const pedido = coordinador.asegurarPreparacion(REVISION)
    const siguiente = coordinador.aceptarYReverificar(REVISION)
    rechazar(error)
    await pedido
    assert.equal(await siguiente, false)
    assert.equal(simulado.llamadas.length, 1)
  }
})

test('transporte: dos coordinadores independientes (dos montajes) que piden lo mismo comparten una sola llamada HTTP', async () => {
  const simulado = backend()
  const llamadasHttp = []
  let liberar = []
  await conFetch((url, opciones) => {
    llamadasHttp.push(JSON.parse(opciones.body))
    return new Promise((resolver) => liberar.push(() => resolver(respuestaJson(respuestaHttpPreparacion(simulado.responder(JSON.parse(opciones.body)))))))
  }, async () => {
    const crear = () => crearCoordinadorPieV2({ preparar: (solicitud) => prepararInterpretacionPieV2(DOCUMENTO_ID_PIE_V2, solicitud) })
    const [primero, segundo] = [crear(), crear()]
    const pedidos = [primero.asegurarPreparacion(REVISION), segundo.asegurarPreparacion(REVISION)]
    await new Promise((resolver) => setImmediate(resolver))
    assert.equal(llamadasHttp.length, 1, 'una sola llamada de transporte')
    liberar.forEach((fn) => fn())
    liberar = []
    await Promise.all(pedidos)
    for (const coordinador of [primero, segundo]) assert.equal(coordinador.estado().preparacion.estado, 'PROPUESTA_VERIFICADA')
    assert.notEqual(primero.estado().preparacion, segundo.estado().preparacion, 'cada consumidor recibe su copia')
    // Terminada la anterior, una llamada posterior idéntica se ejecuta normalmente (no hay caché).
    const tercero = crear()
    const posterior = tercero.asegurarPreparacion(REVISION)
    await new Promise((resolver) => setImmediate(resolver))
    assert.equal(llamadasHttp.length, 2)
    liberar.forEach((fn) => fn())
    await posterior
  })
})

test('transporte: solicitudes diferentes nunca se deduplican y un rechazo libera la entrada', async () => {
  const simulado = backend()
  let fallar = true
  const cuerpos = []
  await conFetch(async (_url, opciones) => {
    cuerpos.push(JSON.parse(opciones.body))
    if (fallar) throw new TypeError('Failed to fetch')
    return respuestaJson(respuestaHttpPreparacion(simulado.responder(JSON.parse(opciones.body))))
  }, async () => {
    const base = { revision: REVISION, decisiones: [], resolucionesTributariasOperador: [], ia: MODOS_IA_PIE_V2.SI_CORRESPONDE }
    const resultados = await Promise.allSettled([
      prepararInterpretacionPieV2(DOCUMENTO_ID_PIE_V2, base),
      prepararInterpretacionPieV2(DOCUMENTO_ID_PIE_V2, { ...base, ia: MODOS_IA_PIE_V2.NO_CONSULTAR }),
      prepararInterpretacionPieV2('22222222-2222-4222-8222-222222222222', base),
    ])
    assert.equal(cuerpos.length, 3, 'payloads o documentos distintos: tres llamadas')
    assert.ok(resultados.every(({ status }) => status === 'rejected'))
    // El orden de las claves no cambia la identidad canónica de la solicitud.
    fallar = false
    const reordenada = { ia: base.ia, resolucionesTributariasOperador: [], decisiones: [], revision: { datos: REVISION.datos, updatedAt: REVISION.updatedAt } }
    const [a, b] = await Promise.all([prepararInterpretacionPieV2(DOCUMENTO_ID_PIE_V2, base), prepararInterpretacionPieV2(DOCUMENTO_ID_PIE_V2, reordenada)])
    assert.equal(cuerpos.length, 4, 'tras el rechazo la entrada se liberó; las dos idénticas comparten una llamada')
    assert.deepEqual(a, b)
    assert.notEqual(a, b)
  })
})
