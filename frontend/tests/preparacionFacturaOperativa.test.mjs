import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  ESTADOS_FILA, FILTROS_RENGLONES, construirFilas, crearApiSincronizacion, filasParaGuardadoAutomatico, filtrarFilas,
  formatearTranscurrido, crearGuardaProcesar, motivoProcesarDeshabilitado, registroConfirmado, resumirFilas, siguientePendiente,
} from '../src/components/facturasIa/preparacionFacturaEstado.js'
import { crearSincronizadorPresentaciones, estadoInicialPresentaciones } from '../src/components/laboratorioIa/sincronizadorPresentaciones.js'
import { documentoIdDePeticion } from '../src/services/reservaDocumentoService.js'
import { MatchingOperativoError, confirmarRenglonOperativo, procesarFacturaOperativa, reconciliarRenglonOperativo } from '../src/services/matchingOperativoService.js'

// Preparación de factura (circuito operativo). Sin navegador ni red: estado derivado, sincronización por renglón con un servidor simulado, cliente HTTP con
// fetch simulado y verificación de rutas / preservación de las pantallas históricas. El gate real y la persistencia se prueban en el backend.
const DOC = '494518be-e219-4cf8-b7bd-a7c4c2ae442c'
const MATCHING = [
  { numeroLinea: 1, tipoLinea: 'ARTICULO', codigoProveedor: 'A1', descripcion: 'Queso cremoso', cantidad: '10' },
  { numeroLinea: 2, tipoLinea: 'CONCEPTO', codigoProveedor: null, descripcion: 'Flete', cantidad: null },
  { numeroLinea: 3, tipoLinea: 'ARTICULO', codigoProveedor: '0', descripcion: 'Leche entera', cantidad: '6' },
  { numeroLinea: 4, tipoLinea: 'ARTICULO', codigoProveedor: 'D4', descripcion: 'Dulce', cantidad: '2' },
]
const confirmado = (numeroLinea, articuloSesId, extra = {}) => ({
  numeroLinea, estado: 'PENDIENTE', matchingCorrecto: true, articuloSesId, modoFacturacion: null, unidadesPorPack: null, vigencia: { vigente: true, motivo: null }, ...extra,
})
const estadoSinc = (registros = {}, lineas = {}) => ({ ...estadoInicialPresentaciones, cargado: true, registros, lineas })
// Reconciliación que HFSQL respalda (relación vigente en SES con el mismo artículo).
const resuelta = (articuloId) => ({ datos: { estado: 'RESUELTO', origen: 'HFSQL_Y_APRENDIZAJE', articuloId, relacion: { existe: true }, candidatos: [articuloId] } })
const filasDe = (parametros = {}) => construirFilas({ matching: MATCHING, sincronizacion: estadoSinc(), reconciliaciones: {}, resultados: {}, ...parametros })

// ── Estado derivado ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('los renglones conservan el orden y la numeración del comprobante y el concepto no exige artículo', () => {
  const filas = filasDe()
  assert.deepEqual(filas.map(({ numeroLinea }) => numeroLinea), [1, 2, 3, 4])
  assert.equal(filas[1].estado, ESTADOS_FILA.NO_APLICA)
  assert.deepEqual(resumirFilas(filas), { requeridos: 3, resueltos: 0, pendientes: 3 })
})

test('un renglón sólo está GUARDADO cuando HFSQL respalda la vinculación: una confirmación histórica vigente por sí sola no alcanza', () => {
  const sincronizacion = estadoSinc({ 1: confirmado(1, 500), 3: confirmado(3, 600), 4: confirmado(4, 700) })
  const filas = filasDe({
    sincronizacion,
    reconciliaciones: {
      1: resuelta(500), // HFSQL respalda el artículo confirmado
      3: { datos: { estado: 'CANDIDATO', origen: 'APRENDIZAJE_NO_RESPALDADO_POR_HFSQL', articuloId: 600, candidatos: [600] } }, // aprendizaje sin relación en HFSQL
      4: { datos: { estado: 'PENDIENTE', origen: 'SIN_EVIDENCIA', articuloId: null, candidatos: [] } }, // sin propuesta: se ofrece el confirmado antes
    },
  })
  assert.deepEqual([filas[0].estado, filas[0].articuloId], [ESTADOS_FILA.GUARDADO, 500])
  assert.deepEqual([filas[2].estado, filas[2].sugerencia.articuloId, filas[2].sugerencia.origen], [ESTADOS_FILA.PENDIENTE, 600, 'APRENDIZAJE_NO_RESPALDADO_POR_HFSQL'])
  assert.equal(filas[2].articuloId, null)
  assert.deepEqual([filas[3].estado, filas[3].sugerencia.articuloId, filas[3].sugerencia.origen], [ESTADOS_FILA.PENDIENTE, 700, 'CONFIRMACION_PREVIA'])
  assert.deepEqual(resumirFilas(filas), { requeridos: 3, resueltos: 1, pendientes: 2 })
  assert.equal('packCompra' in filas[0], false)
})

test('lecturas en curso o con error nunca cuentan como verificadas; un artículo distinto del respaldado tampoco', () => {
  const sincronizacion = estadoSinc({ 1: confirmado(1, 500), 3: confirmado(3, 600), 4: confirmado(4, 700) })
  const filas = filasDe({ sincronizacion, reconciliaciones: { 1: { cargando: true }, 3: { error: 'sin red' }, 4: resuelta(701) } })
  assert.equal(filas[0].estado, ESTADOS_FILA.VERIFICANDO)
  assert.deepEqual([filas[2].estado, filas[2].reintentable], [ESTADOS_FILA.ERROR, true])
  assert.equal(filas[3].estado, ESTADOS_FILA.GUARDANDO, 'HFSQL respalda otro artículo: se propone ese y no se toma por guardado el viejo')
  assert.equal(filas[3].articuloId, 701)
  assert.equal(filasDe({ sincronizacion })[0].estado, ESTADOS_FILA.VERIFICANDO, 'sin reconciliación todavía: verificando')
  for (const invalido of [{ vigencia: { vigente: false } }, { matchingCorrecto: false }, { articuloSesId: 0 }]) {
    assert.equal(registroConfirmado(confirmado(1, 500, invalido)), false, JSON.stringify(invalido))
  }
})

test('Lincoln: 2 renglones respaldados por HFSQL y 9 con aprendizaje sin relación dan 2/11 resueltos, 9 pendientes con su artículo sugerido y Procesar deshabilitado', () => {
  const matching = Array.from({ length: 11 }, (_, i) => ({ numeroLinea: i + 1, tipoLinea: 'ARTICULO', codigoProveedor: 'C' + (i + 1), descripcion: 'Art ' + (i + 1), cantidad: '1' }))
  const articulos = [526, 522, 5004, 5015, 5343, 13379, 6881, 4973, 5072, 7035, 13319]
  const registros = Object.fromEntries(articulos.map((id, i) => [i + 1, confirmado(i + 1, id)]))
  const reconciliaciones = Object.fromEntries(articulos.map((id, i) => [i + 1, [0, 9].includes(i) ? resuelta(id) : { datos: { estado: 'CANDIDATO', origen: 'APRENDIZAJE_NO_RESPALDADO_POR_HFSQL', articuloId: id, candidatos: [id] } }]))
  const filas = construirFilas({ matching, sincronizacion: estadoSinc(registros), reconciliaciones, resultados: {} })
  assert.deepEqual(resumirFilas(filas), { requeridos: 11, resueltos: 2, pendientes: 9 })
  assert.deepEqual(filas.filter((fila) => fila.estado === ESTADOS_FILA.GUARDADO).map((fila) => fila.numeroLinea), [1, 10])
  assert.deepEqual(filas.filter((fila) => fila.estado === ESTADOS_FILA.PENDIENTE).map((fila) => [fila.numeroLinea, fila.sugerencia.articuloId]), [[2, 522], [3, 5004], [4, 5015], [5, 5343], [6, 13379], [7, 6881], [8, 4973], [9, 5072], [11, 13319]])
  assert.equal(filasParaGuardadoAutomatico(filas).length, 0, 'no se persiste nada sin que el operador pulse Usar')
  assert.match(motivoProcesarDeshabilitado({ editable: true, cargado: true, filas, preparacion: { datos: { preparada: true } }, procesando: false }), /Faltan 9/)
})

test('recuperación automática: sin confirmación se verifica; lo respaldado por HFSQL se guarda solo; lo demás queda pendiente con su sugerencia', () => {
  const verificando = filasDe({ reconciliaciones: { 1: { cargando: true } } })
  assert.equal(verificando[0].estado, ESTADOS_FILA.VERIFICANDO)
  const reconciliaciones = {
    1: { datos: { estado: 'RESUELTO', origen: 'HFSQL', articuloId: 500, relacion: { existe: true, packCompra: 12 }, candidatos: [500] } },
    3: { datos: { estado: 'CANDIDATO', origen: 'APRENDIZAJE_DESCRIPCION', articuloId: 600, relacion: { existe: true, packCompra: 6 }, candidatos: [600] } },
    4: { datos: { estado: 'PENDIENTE', origen: 'HFSQL_MULTIPLE', articuloId: null, candidatos: [700, 701] } },
  }
  const filas = filasDe({ reconciliaciones })
  assert.deepEqual([filas[0].estado, filas[0].autoGuardar, filas[0].articuloId], [ESTADOS_FILA.GUARDANDO, true, 500])
  assert.deepEqual([filas[2].estado, filas[2].sugerencia.articuloId], [ESTADOS_FILA.PENDIENTE, 600])
  assert.deepEqual([filas[3].estado, filas[3].sugerencia, filas[3].candidatos, filas[3].motivo], [ESTADOS_FILA.PENDIENTE, null, [700, 701], 'HFSQL_MULTIPLE'])
  assert.deepEqual(filasParaGuardadoAutomatico(filas), [{ numeroLinea: 1, articuloId: 500 }])
  assert.deepEqual(filasParaGuardadoAutomatico(filas, new Set([1])), [], 'una sola vez por renglón')
})

test('una reconciliación fallida, una operación en curso, un estado desconocido o un resultado pendiente se distinguen y nunca parecen guardados', () => {
  const filas = filasDe({
    sincronizacion: estadoSinc({}, { 1: { ocupado: true }, 3: { desconocido: true, error: 'sin verificar' } }),
    reconciliaciones: { 4: { error: 'No se pudo verificar' } },
  })
  assert.equal(filas[0].estado, ESTADOS_FILA.GUARDANDO)
  assert.deepEqual([filas[2].estado, filas[2].error], [ESTADOS_FILA.DESCONOCIDO, 'sin verificar'])
  assert.deepEqual([filas[3].estado, filas[3].reintentable], [ESTADOS_FILA.ERROR, true])
  const conflicto = { codigo: 'A1', articuloActualId: 12892, articuloSolicitadoId: 500 }
  const pendiente = filasDe({ sincronizacion: estadoSinc({ 1: confirmado(1, 400) }), resultados: { 1: { estado: 'PENDIENTE', motivo: 'CONFLICTO_CODIGO', error: 'x', conflicto, requiereAutorizacion: true, articuloId: 500 } } })[0]
  assert.deepEqual([pendiente.estado, pendiente.motivo, pendiente.conflicto, pendiente.requiereAutorizacion, pendiente.articuloIntento], [ESTADOS_FILA.PENDIENTE, 'CONFLICTO_CODIGO', conflicto, true, 500])
})

test('filtro Todos / Solo pendientes: respeta el orden, oculta lo guardado y el concepto, y el siguiente pendiente no altera el orden', () => {
  const filas = filasDe({ sincronizacion: estadoSinc({ 1: confirmado(1, 500) }), reconciliaciones: { 1: resuelta(500), 3: { datos: { estado: 'PENDIENTE', origen: 'SIN_EVIDENCIA', candidatos: [] } }, 4: { error: 'x' } } })
  assert.deepEqual(filtrarFilas(filas, FILTROS_RENGLONES.TODOS).map((f) => f.numeroLinea), [1, 2, 3, 4])
  assert.deepEqual(filtrarFilas(filas, FILTROS_RENGLONES.PENDIENTES).map((f) => f.numeroLinea), [3, 4])
  assert.equal(siguientePendiente(filas, 0).numeroLinea, 3)
  assert.equal(siguientePendiente(filas, 3).numeroLinea, 4)
  assert.equal(siguientePendiente(filas, 4).numeroLinea, 3, 'da la vuelta si ya no hay más adelante')
  assert.equal(siguientePendiente(filasDe({ sincronizacion: estadoSinc({ 1: confirmado(1, 1), 3: confirmado(3, 3), 4: confirmado(4, 4) }), reconciliaciones: { 1: resuelta(1), 3: resuelta(3), 4: resuelta(4) } })), null)
})

test('Procesar factura sólo se habilita con reserva, estado verificado, todo guardado y la entrada preparada (prepararLabo2 es la autoridad)', () => {
  const todoGuardado = filasDe({ sincronizacion: estadoSinc({ 1: confirmado(1, 500), 3: confirmado(3, 600), 4: confirmado(4, 700) }), reconciliaciones: { 1: resuelta(500), 3: resuelta(600), 4: resuelta(700) } })
  const lista = { datos: { preparada: true } }
  const base = { editable: true, cargado: true, filas: todoGuardado, preparacion: lista, procesando: false }
  assert.equal(motivoProcesarDeshabilitado(base), null)
  assert.match(motivoProcesarDeshabilitado({ ...base, editable: false }), /reserva/)
  assert.match(motivoProcesarDeshabilitado({ ...base, cargado: false }), /cargando/)
  assert.match(motivoProcesarDeshabilitado({ ...base, procesada: true }), /ya fue procesada/)
  assert.match(motivoProcesarDeshabilitado({ ...base, procesando: true }), /procesando/)
  const pendientes = filasDe({ reconciliaciones: { 1: { datos: { estado: 'PENDIENTE', candidatos: [] } }, 3: { datos: { estado: 'PENDIENTE', candidatos: [] } }, 4: { datos: { estado: 'PENDIENTE', candidatos: [] } } } })
  assert.match(motivoProcesarDeshabilitado({ ...base, filas: pendientes }), /Faltan 3/)
  assert.match(motivoProcesarDeshabilitado({ ...base, filas: filasDe({ sincronizacion: estadoSinc({}, { 1: { ocupado: true } }) }) }), /en proceso/)
  assert.match(motivoProcesarDeshabilitado({ ...base, filas: filasDe({ sincronizacion: estadoSinc({ 3: confirmado(3, 600), 4: confirmado(4, 700) }, { 1: { desconocido: true } }), reconciliaciones: { 3: resuelta(600), 4: resuelta(700) } }) }), /sin verificar/)
  assert.match(motivoProcesarDeshabilitado({ ...base, preparacion: { cargando: true } }), /Verificando/)
  assert.match(motivoProcesarDeshabilitado({ ...base, preparacion: { datos: { preparada: false } } }), /todavía no está lista/)
  assert.equal(motivoProcesarDeshabilitado({ ...base, preparacion: { error: 'falló' } }), 'falló')
  assert.match(motivoProcesarDeshabilitado({ ...base, filas: [] }), /no tiene renglones/)
})

test('el contador de tiempo es el transcurrido real en mm:ss, sin porcentajes ni estimaciones', () => {
  assert.equal(formatearTranscurrido(0), '00:00')
  assert.equal(formatearTranscurrido(5_900), '00:05')
  assert.equal(formatearTranscurrido(83_000), '01:23')
  assert.equal(formatearTranscurrido(-10), '00:00')
  assert.equal(formatearTranscurrido(Number.NaN), '00:00')
})

// ── Sincronización por renglón con un servidor simulado (reutiliza el sincronizador existente) ───────────────────────────────────────────
const crearServidor = () => {
  const registros = {}
  const resultados = {}
  const eventos = []
  let respuesta = (numeroLinea, decision) => ({ estado: 'GUARDADO', numeroLinea, articuloId: decision.articuloId })
  const servidor = {
    registros, resultados, eventos,
    responder: (funcion) => { respuesta = funcion },
    pausa: null,
    confirmar: async (_, numeroLinea, decision) => {
      eventos.push(['confirmar', numeroLinea, decision])
      if (servidor.pausa) await servidor.pausa
      const resultado = respuesta(numeroLinea, decision)
      if (resultado.estado === 'GUARDADO') registros[numeroLinea] = confirmado(numeroLinea, decision.articuloId)
      return resultado
    },
    obtener: async () => ({ renglones: Object.values(registros), invalidadas: [] }),
  }
  return servidor
}
const crearSincronizacion = (servidor) => {
  const resultados = {}
  const verificados = {}
  const api = crearApiSincronizacion({
    obtener: servidor.obtener, confirmar: servidor.confirmar,
    registrarResultado: (n, r) => { resultados[n] = r }, limpiarResultado: (n) => { delete resultados[n] },
    registrarVerificado: (n, articuloId) => { verificados[n] = articuloId },
  })
  let estado = estadoInicialPresentaciones
  const sincronizador = crearSincronizadorPresentaciones({ documentoId: DOC, api, alCambiar: (nuevo) => { estado = nuevo } })
  return { sincronizador, resultados, verificados, estado: () => estado }
}

test('confirmar un renglón: pasa por «guardando», el servidor lo confirma y recién entonces figura GUARDADO (persistencia inmediata, sin botón Guardar)', async () => {
  const servidor = crearServidor()
  const { sincronizador, estado, resultados, verificados } = crearSincronizacion(servidor)
  await sincronizador.cargar()
  assert.equal(filasDe({ sincronizacion: estado() })[0].estado, ESTADOS_FILA.VERIFICANDO)
  let liberar
  servidor.pausa = new Promise((resolver) => { liberar = resolver })
  const promesa = sincronizador.guardar(1, { articuloId: 500 })
  await new Promise((resolver) => setImmediate(resolver))
  assert.equal(filasDe({ sincronizacion: estado() })[0].estado, ESTADOS_FILA.GUARDANDO)
  assert.equal(filasDe({ sincronizacion: estado() })[0].articuloId, null, 'todavía no figura como guardado')
  liberar()
  assert.deepEqual(await promesa, { ok: true, desconocido: false })
  // La confirmación satisfactoria del servidor (que verificó HFSQL) conserva el estado Guardado sin depender de una reconciliación anterior desfasada.
  const desfasada = { 1: { datos: { estado: 'CANDIDATO', origen: 'APRENDIZAJE_NO_RESPALDADO_POR_HFSQL', articuloId: 500, candidatos: [500] } } }
  const fila = filasDe({ sincronizacion: estado(), resultados, verificados, reconciliaciones: desfasada })[0]
  assert.deepEqual([fila.estado, fila.articuloId], [ESTADOS_FILA.GUARDADO, 500])
  assert.equal(filasDe({ sincronizacion: estado(), resultados, reconciliaciones: desfasada })[0].estado, ESTADOS_FILA.PENDIENTE, 'sin esa verificación del servidor, la lectura desfasada no la respalda')
  assert.deepEqual(servidor.eventos, [['confirmar', 1, { articuloId: 500 }]])
})

test('un resultado PENDIENTE del servidor (conflicto de código) no se muestra como guardado: se conserva el conflicto y el reintento autorizado lo resuelve', async () => {
  const servidor = crearServidor()
  const conflicto = { codigo: 'A1', articuloActualId: 12892, articuloSolicitadoId: 500 }
  servidor.responder((numeroLinea, decision) => (decision.reasignacion
    ? { estado: 'GUARDADO', numeroLinea }
    : { estado: 'PENDIENTE', numeroLinea, motivo: 'CONFLICTO_CODIGO', error: 'Código de proveedor asignado a otro artículo', conflicto, requiereAutorizacion: true }))
  const { sincronizador, estado, resultados, verificados } = crearSincronizacion(servidor)
  await sincronizador.cargar()
  const fallido = await sincronizador.guardar(1, { articuloId: 500 })
  assert.equal(fallido.ok, false)
  assert.deepEqual(verificados, {}, 'un resultado pendiente no verifica nada')
  const pendiente = filasDe({ sincronizacion: estado(), resultados })[0]
  assert.deepEqual([pendiente.estado, pendiente.motivo, pendiente.conflicto, pendiente.requiereAutorizacion], [ESTADOS_FILA.PENDIENTE, 'CONFLICTO_CODIGO', conflicto, true])
  assert.equal(Object.keys(servidor.registros).length, 0)
  // Sin autorización explícita no se reasigna: sólo con la acción del operador viaja `reasignacion` con el artículo informado por el servidor.
  assert.equal(servidor.eventos.some(([, , decision]) => decision.reasignacion != null), false)
  const autorizado = await sincronizador.guardar(1, { articuloId: 500, reasignacion: { autorizada: true, articuloAnteriorId: conflicto.articuloActualId } })
  assert.equal(autorizado.ok, true)
  assert.equal(filasDe({ sincronizacion: estado(), resultados, verificados })[0].estado, ESTADOS_FILA.GUARDADO)
})

test('un fallo del servidor conserva lo ya guardado, deja el renglón con error y permite reintentar; si no puede verificar, queda bloqueado', async () => {
  const servidor = crearServidor()
  servidor.registros[3] = confirmado(3, 600)
  let falla = true
  servidor.responder((numeroLinea, decision) => { if (falla) throw new Error('Servicio no disponible'); return { estado: 'GUARDADO', numeroLinea, articuloId: decision.articuloId } })
  const { sincronizador, estado, resultados } = crearSincronizacion(servidor)
  await sincronizador.cargar()
  const fallido = await sincronizador.guardar(1, { articuloId: 500 })
  assert.equal(fallido.ok, false)
  const filas = filasDe({ sincronizacion: estado(), resultados, reconciliaciones: { 3: resuelta(600) } })
  assert.deepEqual([filas[0].estado, filas[0].error], [ESTADOS_FILA.ERROR, 'Servicio no disponible'])
  assert.equal(filas[2].estado, ESTADOS_FILA.GUARDADO, 'lo ya guardado se conserva')
  falla = false
  assert.equal((await sincronizador.guardar(1, { articuloId: 500 })).ok, true)
  // Sin poder leer el estado real, el renglón queda bloqueado (nunca se asume).
  servidor.obtener = async () => { throw new Error('sin red') }
  const sinLectura = crearSincronizacion(servidor)
  await sinLectura.sincronizador.cargar()
  assert.equal(sinLectura.estado().cargaFallida, true)
})

test('dos confirmaciones del mismo renglón se serializan y las de renglones distintos no se bloquean entre sí', async () => {
  const servidor = crearServidor()
  const { sincronizador } = crearSincronizacion(servidor)
  await sincronizador.cargar()
  await Promise.all([sincronizador.guardar(1, { articuloId: 500 }), sincronizador.guardar(1, { articuloId: 501 }), sincronizador.guardar(3, { articuloId: 600 })])
  assert.deepEqual(servidor.eventos.filter(([, n]) => n === 1).map(([, , decision]) => decision.articuloId), [500, 501])
  assert.equal(servidor.registros[1].articuloSesId, 501)
  assert.equal(servidor.registros[3].articuloSesId, 600)
})

// ── Cliente HTTP ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const conFetch = async (fetchFalso, operacion) => {
  const original = globalThis.fetch
  globalThis.fetch = fetchFalso
  try { return await operacion() } finally { globalThis.fetch = original }
}
const json = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } })

test('el cliente usa las rutas del matching operativo y la reserva viaja en cabeceras sólo cuando está activa (la ruta nueva pertenece a la factura)', async () => {
  assert.equal(documentoIdDePeticion(`/matching-operativo/documentos/${DOC}/renglones/1/confirmacion`), DOC)
  assert.equal(documentoIdDePeticion(`/matching-operativo/documentos/${DOC}/procesar`), DOC)
  const vistas = []
  await conFetch(async (url, opciones) => { vistas.push([String(url), opciones?.method ?? 'GET', opciones?.body]); return json({ ok: true, renglon: { estado: 'GUARDADO' }, ejecucionId: 'e1' }) }, async () => {
    assert.equal((await confirmarRenglonOperativo(DOC, 3, { articuloId: 5 })).estado, 'GUARDADO')
    assert.equal((await reconciliarRenglonOperativo(DOC, 3)).estado, 'GUARDADO')
    assert.equal((await procesarFacturaOperativa(DOC)).ejecucionId, 'e1')
  })
  assert.deepEqual(vistas.map(([url, metodo]) => [url.split('/api')[1], metodo]), [
    [`/matching-operativo/documentos/${DOC}/renglones/3/confirmacion`, 'POST'],
    [`/matching-operativo/documentos/${DOC}/renglones/3/reconciliacion`, 'GET'],
    [`/matching-operativo/documentos/${DOC}/procesar`, 'POST'],
  ])
  assert.deepEqual(JSON.parse(vistas[0][2]), { articuloId: 5 })
  assert.deepEqual(JSON.parse(vistas[2][2]), {}, 'Procesar no envía familia, modelo ni contexto: el servidor usa la interpretación habitual')
})

test('procesar con vinculaciones pendientes: el 409 del gate conserva el código y la lista de pendientes; los errores no exponen detalles técnicos', async () => {
  await conFetch(async () => json({ ok: false, code: 'MATCHING_INCOMPLETO', error: 'Hay vinculaciones pendientes', pendientes: [{ numeroLinea: 2, motivo: 'SIN_CONFIRMACION', error: 'x' }] }, 409), async () => {
    await assert.rejects(procesarFacturaOperativa(DOC), (error) => {
      assert.ok(error instanceof MatchingOperativoError)
      assert.deepEqual([error.status, error.code, error.pendientes.map((p) => p.numeroLinea)], [409, 'MATCHING_INCOMPLETO', [2]])
      return true
    })
  })
  await conFetch(async () => new Response('<html>', { status: 502 }), async () => {
    await assert.rejects(confirmarRenglonOperativo(DOC, 1, { articuloId: 1 }), /No se pudo guardar el artículo del renglón/)
  })
})

// ── Rutas y preservación de las pantallas históricas ────────────────────────────────────────────────────────────────────────────────────
test('la ruta nueva existe y las rutas y componentes originales siguen declarados e intactos', async () => {
  const router = await readFile(new URL('../src/router/AppRouter.jsx', import.meta.url), 'utf8')
  assert.ok(router.includes('path="/documentos-compras/:documentoId/preparacion-factura"'))
  assert.ok(router.includes('<PreparacionFacturaPage />'))
  for (const ruta of ['/documentos-compras/:documentoId/labo-2"', '/documentos-compras/:documentoId/labo-2/review"', '/documentos-compras/:documentoId/labo-2/ingreso"']) {
    assert.ok(router.includes(`path="${ruta}`), ruta)
  }
  for (const componente of ['<Labo2Page />', '<Labo2ReviewPage />']) assert.ok(router.includes(componente), componente)
  // El Ingreso experimental ya no tiene pantalla en el router: la URL redirige al Review (el componente histórico se conserva sin ruta).
  assert.ok(router.includes('<RedirigirIngresoLabo2 />') && !router.includes('<IngresoLabo2ComprobantePage />'))
  const bandeja = await readFile(new URL('../src/components/labo2/rutaRegistroDocumento.js', import.meta.url), 'utf8')
  assert.ok(bandeja.includes('preparacion-factura'), 'la bandeja entra al circuito operativo')
})

test('la Preparación es independiente: no importa ni reemplaza Labo2Page / Labo2ReviewPage y no toca NuevoComprobante', async () => {
  for (const archivo of ['PreparacionFacturaPage.jsx', 'PreparacionRenglon.jsx', 'DocumentoFacturaPanel.jsx', 'usePreparacionFactura.js', 'preparacionFacturaEstado.js']) {
    const fuente = await readFile(new URL(`../src/components/facturasIa/${archivo}`, import.meta.url), 'utf8')
    assert.equal(/labo2\/Labo2(Review)?Page|NuevoComprobante|IngresoLabo2Comprobante/.test(fuente.replace(/\/\/.*$/gm, '')), false, archivo)
  }
  const pagina = await readFile(new URL('../src/components/facturasIa/PreparacionFacturaPage.jsx', import.meta.url), 'utf8')
  assert.match(pagina, /PRESERVACIÓN DELIBERADA/)
  const hook = await readFile(new URL('../src/components/facturasIa/usePreparacionFactura.js', import.meta.url), 'utf8')
  for (const necesario of ['crearSincronizadorPresentaciones', 'obtenerContextoLaboratorio', 'obtenerPdf', 'obtenerCandidatos', 'prepararLabo2', 'articulosService']) assert.ok(hook.includes(necesario), necesario)
  assert.equal(/consultarLabo2|interpretarIntegral/.test(hook), false, 'no se consulta a Terra desde el navegador: lo hace el servidor tras su gate')
})

test('la pantalla exige la reserva (no hay modo de sólo lectura) y los controles se bloquean sin ella o mientras se procesa', async () => {
  const pagina = await readFile(new URL('../src/components/facturasIa/PreparacionFacturaPage.jsx', import.meta.url), 'utf8')
  assert.ok(pagina.includes("useReservaDocumento(documentoId)"))
  assert.ok(pagina.includes('activa: reserva.editable'))
  assert.ok(pagina.includes('!reserva.editable ?'), 'sin reserva se muestra el estado de la reserva, no los renglones')
  assert.ok(pagina.includes('const controlesBloqueados = !reserva.editable || proceso.procesando'))
  assert.ok(pagina.includes('Puede demorar más de un minuto'))
  assert.equal(/progressbar|<progress/i.test(pagina), false, 'sin barra de progreso ni pasos ficticios')
})

test('la Preparación no pide ni muestra PackCompra, y el hook consulta la entrada con la familia sin PackCompra', async () => {
  for (const archivo of ['PreparacionFacturaPage.jsx', 'PreparacionRenglon.jsx', 'usePreparacionFactura.js', 'preparacionFacturaEstado.js']) {
    const fuente = (await readFile(new URL(`../src/components/facturasIa/${archivo}`, import.meta.url), 'utf8')).replace(/\/\/.*$/gm, '')
    for (const prohibido of ['borradorDePack', 'decisionDePack', 'packDeRegistro', 'Unidades por pack', 'Pack ×', 'packCompra']) assert.equal(fuente.includes(prohibido), false, `${archivo}: ${prohibido}`)
  }
  const hook = await readFile(new URL('../src/components/facturasIa/usePreparacionFactura.js', import.meta.url), 'utf8')
  assert.ok(hook.includes("prepararLabo2(documentoId, FAMILIA_SIN_PACK)") && hook.includes("'FISCAL_AUTONOMA_SIN_PACK_1'"))
})

// ── P1: reprocesamiento accidental ───────────────────────────────────────────────────────────────
test('tras un procesamiento exitoso no se emite un segundo POST; un doble clic simultáneo tampoco duplica', async () => {
  const posts = []
  let liberar
  const compuerta = new Promise((resolver) => { liberar = resolver })
  await conFetch(async (url, opciones) => { posts.push([String(url), opciones?.method]); await compuerta; return json({ ok: true, ejecucionId: 'e1' }) }, async () => {
    const procesar = crearGuardaProcesar(() => procesarFacturaOperativa(DOC))
    const primera = procesar()
    const duplicada = procesar() // doble clic mientras la primera sigue en curso
    liberar()
    assert.equal((await primera).ejecucionId, 'e1')
    assert.equal(await duplicada, null)
    assert.equal(await procesar(), null, 'después del éxito la guarda ignora toda invocación')
    assert.equal(await procesar(), null)
  })
  assert.equal(posts.length, 1, 'un solo POST /procesar')
  assert.ok(posts[0][0].endsWith(`/matching-operativo/documentos/${DOC}/procesar`))
})

test('tras un procesamiento fallido la guarda se libera y se puede reintentar (nuevo POST)', async () => {
  const posts = []
  let intento = 0
  await conFetch(async (url, opciones) => { posts.push([String(url), opciones?.method]); intento += 1; return intento === 1 ? json({ ok: false, code: 'MATCHING_INCOMPLETO', error: 'pendientes', pendientes: [] }, 409) : json({ ok: true, ejecucionId: 'e2' }) }, async () => {
    const procesar = crearGuardaProcesar(() => procesarFacturaOperativa(DOC))
    await assert.rejects(procesar(), MatchingOperativoError)
    assert.equal(procesar.procesada(), false)
    assert.equal((await procesar()).ejecucionId, 'e2')
    assert.equal(procesar.procesada(), true)
    assert.equal(await procesar(), null)
  })
  assert.equal(posts.length, 2)
})

test('la página bloquea Procesar y los controles de edición tras el éxito y la invocación pasa por la guarda del hook', async () => {
  const pagina = await readFile(new URL('../src/components/facturasIa/PreparacionFacturaPage.jsx', import.meta.url), 'utf8')
  assert.ok(pagina.includes('const procesada = proceso.resultado != null'))
  assert.ok(pagina.includes('const controlesBloqueados = !reserva.editable || proceso.procesando || procesada'))
  assert.ok(pagina.includes('procesada: procesada'), 'el motivo de deshabilitado conoce el éxito')
  assert.ok(pagina.includes('if (proceso.procesando || procesada || datos.procesar.procesada()) return'))
  const hook = await readFile(new URL('../src/components/facturasIa/usePreparacionFactura.js', import.meta.url), 'utf8')
  assert.ok(hook.includes('crearGuardaProcesar(async () => exigirEjecucionUtilizable(await procesarFacturaOperativa(documentoId)))'), 'la guarda sólo da por exitosa una ejecución utilizable')
})

test('el hook reconcilia todos los renglones requeridos al cargar (sin excluir los que ya tienen confirmación histórica) y no guarda nada por su cuenta salvo lo respaldado', async () => {
  const hook = await readFile(new URL('../src/components/facturasIa/usePreparacionFactura.js', import.meta.url), 'utf8')
  assert.ok(hook.includes('.filter((n) => !reconciliados.current.has(n))'))
  assert.equal(hook.includes("estado === 'CONFIRMADO'"), false, 'una confirmación histórica no exime de reconciliar')
  assert.ok(hook.includes('registrarVerificado'))
  assert.ok(hook.includes('verificados'))
})
