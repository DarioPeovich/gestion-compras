import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ESTADOS_PIE_V2_REVIEW,
  FUENTES_DECISION_PIE_V2,
  MODOS_IA_PIE_V2,
  aceptarDecisionesPrecargadasPieV2,
  aceptarSeleccionesSugeridasPieV2,
  claveInsumosPieV2,
  construirBloqueConfirmacionPieV2,
  construirPayloadConfirmacionPieV2,
  crearEstadoPieV2,
  decisionesVisiblesPieV2,
  editarDecisionPieV2,
  elegirSeleccionTributariaPieV2,
  evaluarConfirmacionPieV2,
  iniciarPreparacionPieV2,
  invalidarPreparacionPieV2,
  quitarDecisionPieV2,
  quitarSeleccionTributariaPieV2,
  registrarFallaPieV2,
  registrarPreparacionPieV2,
  requiereReverificacionPieV2,
  sincronizarInsumosPieV2,
  usaConfirmacionPieV2,
} from '../src/components/documentos/pieV2ReviewState.js'
import {
  DUPLICADO_ESTADOS,
  cambiarResolucionConceptoPieFactura,
  construirPayloadConfirmacion,
  construirRevisionPreparacionPieV2,
  crearEstadoActualizacionArticuloProveedor,
  crearEstadoDuplicado,
  decidirConceptoPieObservado,
  capturarEvidenciaPersistidaPieV2,
  resolverTotalesEstructuralesClaros,
} from '../src/components/documentos/revisionDocumentoComprasState.js'
import {
  decisionIAPieV2,
  escenarioPieV2,
  preparacionConIA,
  preparacionFallida,
  preparacionNoAplicable,
  preparacionSinIA,
} from './helpers/preparacionPieV2Fixtures.mjs'

// P7C-0 — estado puro del pie v2 en Review y `revision` para prepararlo. Ninguna UI ni red: las
// preparaciones son las que proyecta el dominio real del backend sobre escenarios sintéticos.

const CAMPOS_DECISION = ['rol', 'concepto', 'incluye', 'alicuotaIva', 'identidadTributaria', 'operacion']
const congelar = (valor) => {
  if (valor && typeof valor === 'object') {
    Object.freeze(valor)
    for (const hijo of Object.values(valor)) congelar(hijo)
  }
  return valor
}
const REVISION = Object.freeze({ updatedAt: '2026-10-18T09:00:00.000Z', datos: { schemaVersion: 'compras_documento_v2' }, tipoConfirmado: { tipoId: 1, codigoSes: 'FacCmp_A' } })
const otraRevision = () => ({ ...structuredClone(REVISION), updatedAt: '2026-10-18T10:00:00.000Z' })

// Escenario: respuesta de IA completa del generador; `todas` = sus decisiones como decisiones de operador.
const contexto = () => {
  const { entrada, ids, respuesta } = escenarioPieV2()
  const todas = respuesta.observaciones.map(({ id }) => ({ id, decision: decisionIAPieV2(respuesta, id) }))
  return { entrada, ids, respuesta, todas }
}
// Ciclo de preparación: iniciar + registrar con la preparación dada.
const preparar = (estado, preparacion, opciones = {}) => {
  const { estado: cargando, secuencia, solicitud } = iniciarPreparacionPieV2(estado, { revision: REVISION, ...opciones })
  return { estado: registrarPreparacionPieV2(cargando, { secuencia, preparacion }), solicitud, cargando, secuencia }
}

// ═══ Preparación y modo de IA ═══

test('primera preparación SI_CORRESPONDE; reverificación NO_CONSULTAR; reintento explícito e insumos nuevos vuelven a SI_CORRESPONDE', () => {
  const inicial = crearEstadoPieV2()
  assert.equal(inicial.estado, ESTADOS_PIE_V2_REVIEW.INACTIVA)
  const primera = iniciarPreparacionPieV2(inicial, { revision: REVISION })
  assert.equal(primera.estado.estado, ESTADOS_PIE_V2_REVIEW.CARGANDO)
  assert.deepEqual(Object.keys(primera.solicitud), ['revision', 'decisiones', 'resolucionesTributariasOperador', 'ia'])
  assert.deepEqual(primera.solicitud, { revision: REVISION, decisiones: [], resolucionesTributariasOperador: [], ia: MODOS_IA_PIE_V2.SI_CORRESPONDE })
  assert.equal(primera.estado.claveInsumos, claveInsumosPieV2(REVISION))
  const segunda = iniciarPreparacionPieV2(primera.estado, { revision: structuredClone(REVISION) })
  assert.equal(segunda.solicitud.ia, MODOS_IA_PIE_V2.NO_CONSULTAR)
  assert.equal(iniciarPreparacionPieV2(segunda.estado, { revision: REVISION, reintentarIA: true }).solicitud.ia, MODOS_IA_PIE_V2.SI_CORRESPONDE)
  assert.equal(iniciarPreparacionPieV2(segunda.estado, { revision: otraRevision() }).solicitud.ia, MODOS_IA_PIE_V2.SI_CORRESPONDE)
  // La clave de insumos es determinística (independiente del orden de las claves).
  assert.equal(claveInsumosPieV2({ b: 1, a: { d: 2, c: 3 } }), claveInsumosPieV2({ a: { c: 3, d: 2 }, b: 1 }))
  for (const revision of [{ ...REVISION, pieV2: {} }, { ...REVISION, salidaRevision: {} }, null, []]) {
    assert.throws(() => iniciarPreparacionPieV2(inicial, { revision }))
  }
})

test('la preparación precarga las propuestas sin origen ni explicación y nunca las envía como del operador', () => {
  const { entrada, respuesta } = contexto()
  const propuesta = preparacionConIA({ entrada, respuesta })
  const { estado } = preparar(crearEstadoPieV2(), propuesta)
  assert.equal(estado.estado, ESTADOS_PIE_V2_REVIEW.LISTA)
  const visibles = decisionesVisiblesPieV2(estado)
  assert.equal(visibles.length, propuesta.decisionesPrecargables.length)
  for (const { fuente, decision } of visibles) {
    assert.equal(fuente, FUENTES_DECISION_PIE_V2.PRECARGA, 'precargada no es del operador')
    assert.deepEqual(Object.keys(decision), CAMPOS_DECISION)
  }
  // Una reverificación posterior no envía las precargas como decisiones del operador.
  const { solicitud } = iniciarPreparacionPieV2(estado, { revision: REVISION })
  assert.deepEqual([solicitud.decisiones, solicitud.ia], [[], MODOS_IA_PIE_V2.NO_CONSULTAR])
})

test('una propuesta nunca sustituye una decisión humana', () => {
  const { entrada, ids, respuesta } = contexto()
  const humana = { ...decisionIAPieV2(respuesta, ids['informativo:0']), rol: 'PENDIENTE' }
  const conHumana = editarDecisionPieV2(crearEstadoPieV2(), ids['informativo:0'], humana)
  const { estado, solicitud } = preparar(conHumana, preparacionConIA({ entrada, respuesta }))
  assert.deepEqual(solicitud.decisiones, [{ id: ids['informativo:0'], decision: humana }], 'la decisión humana viaja en la preparación')
  const visible = decisionesVisiblesPieV2(estado).find(({ id }) => id === ids['informativo:0'])
  assert.deepEqual([visible.fuente, visible.decision], [FUENTES_DECISION_PIE_V2.OPERADOR, humana])
  // Una decisión con metadatos (origen, explicación) no es una decisión del contrato.
  assert.throws(() => editarDecisionPieV2(crearEstadoPieV2(), ids.neto, { ...humana, origen: 'IA' }))
  assert.throws(() => editarDecisionPieV2(crearEstadoPieV2(), ids.neto, { ...humana, explicacion: 'x' }))
  assert.throws(() => editarDecisionPieV2(crearEstadoPieV2(), 'linea-1', humana))
})

// ═══ Bloque R2 ═══

test('PROPUESTA_VERIFICADA sin ediciones: bloque R2 exacto (enviadas + precargables, huella de la preparación)', () => {
  const { entrada, respuesta } = contexto()
  const propuesta = preparacionConIA({ entrada, respuesta })
  const { estado } = preparar(crearEstadoPieV2(), propuesta)
  const bloque = construirBloqueConfirmacionPieV2(estado)
  assert.deepEqual(Object.keys(bloque), ['huellaInsumos', 'decisiones', 'resolucionesTributariasOperador', 'perfil'])
  assert.equal(bloque.perfil, null, 'sin pie aprendido no viaja referencia de perfil')
  assert.equal(bloque.huellaInsumos, propuesta.huellaInsumos)
  assert.deepEqual(bloque.decisiones, [...propuesta.decisionesPrecargables].sort((a, b) => (a.id < b.id ? -1 : 1)))
  for (const { decision, ...resto } of bloque.decisiones) {
    assert.deepEqual(Object.keys(resto), ['id'])
    assert.deepEqual(Object.keys(decision), CAMPOS_DECISION)
  }
  assert.deepEqual(bloque.resolucionesTributariasOperador, [])
  const texto = JSON.stringify(bloque)
  for (const prohibido of ['origen', 'explicacion', 'procedencia', 'precargable', 'modelo', 'aplicacionAutomatica', 'fuente']) {
    assert.equal(texto.includes(prohibido), false, prohibido)
  }
  // Payload completo: la MISMA revision de la preparación más pieV2.
  assert.deepEqual(construirPayloadConfirmacionPieV2(estado), { ...REVISION, pieV2: bloque })
  assert.throws(() => construirPayloadConfirmacionPieV2(estado, { revisionActual: otraRevision() }), /INSUMOS_CAMBIARON/)
})

test('LISTA_PARA_CONFIRMAR con todas las decisiones humanas: el bloque lleva exactamente lo enviado', () => {
  const { entrada, todas } = contexto()
  let estado = crearEstadoPieV2()
  for (const { id, decision } of todas) estado = editarDecisionPieV2(estado, id, decision)
  const lista = preparacionSinIA({ entrada, operador: todas })
  const { estado: preparado, solicitud } = preparar(estado, lista)
  assert.equal(solicitud.ia, MODOS_IA_PIE_V2.SI_CORRESPONDE)
  const bloque = construirBloqueConfirmacionPieV2(preparado)
  assert.deepEqual(bloque.decisiones, solicitud.decisiones)
  assert.equal(bloque.huellaInsumos, lista.huellaInsumos)
})

test('no se puede confirmar sin preparación, sin huella, con ambigüedades, pendientes, selección local o estado no confirmable', () => {
  const { entrada, ids, respuesta, todas } = contexto()
  const motivo = (estado) => evaluarConfirmacionPieV2(estado).motivo
  assert.equal(motivo(crearEstadoPieV2()), 'SIN_PREPARACION')
  assert.equal(motivo(iniciarPreparacionPieV2(crearEstadoPieV2(), { revision: REVISION }).estado), 'SIN_PREPARACION', 'en curso')
  assert.equal(motivo(preparar(crearEstadoPieV2(), preparacionNoAplicable()).estado), 'HUELLA_AUSENTE')
  const ambigua = { ...respuesta, ambiguedades: [{ ids: [ids['informativo:0']], descripcion: 'dos lecturas' }] }
  assert.equal(motivo(preparar(crearEstadoPieV2(), preparacionConIA({ entrada, respuesta: ambigua })).estado), 'AMBIGUEDADES')
  const tasa = { ...respuesta, observaciones: respuesta.observaciones.map((item) => (item.id === ids['percepcion:0']
    ? { ...item, identidadTributaria: { clase: 'TASA', impuesto: null, jurisdiccion: null } } : item)) }
  assert.equal(motivo(preparar(crearEstadoPieV2(), preparacionConIA({ entrada, respuesta: tasa })).estado), 'SELECCION_TRIBUTARIA_PENDIENTE')
  assert.equal(motivo(preparar(crearEstadoPieV2(), preparacionSinIA({ entrada })).estado), 'NO_CONFIRMABLE')
  assert.equal(motivo(preparar(crearEstadoPieV2(), preparacionFallida({ entrada })).estado), 'NO_CONFIRMABLE')
  // aplicacionAutomatica.aplicable nunca sustituye la aceptación ni la confirmabilidad.
  const noConfirmable = structuredClone(preparacionSinIA({ entrada }))
  noConfirmable.aplicacionAutomatica = { aplicable: true, motivos: [] }
  assert.equal(motivo(preparar(crearEstadoPieV2(), noConfirmable).estado), 'NO_CONFIRMABLE')
  // Una observación con importe sin decisión visible bloquea aunque el estado diga lo contrario.
  let soloAlgunas = crearEstadoPieV2()
  for (const { id, decision } of todas.slice(1)) soloAlgunas = editarDecisionPieV2(soloAlgunas, id, decision)
  const lista = structuredClone(preparacionSinIA({ entrada, operador: todas }))
  const { estado: incompleto } = preparar(soloAlgunas, lista)
  const forzado = { ...incompleto, solicitudPreparada: { ...incompleto.solicitudPreparada, decisiones: todas.slice(1).sort((a, b) => (a.id < b.id ? -1 : 1)) } }
  assert.equal(motivo(forzado), 'PENDIENTES_MATERIALES')
  assert.throws(() => construirBloqueConfirmacionPieV2(forzado), /PENDIENTES_MATERIALES/)
})

test('una edición humana posterior exige reverificar sin IA; tras reverificar, el bloque refleja lo verificado', () => {
  const { entrada, ids, respuesta, todas } = contexto()
  const { estado } = preparar(crearEstadoPieV2(), preparacionConIA({ entrada, respuesta }))
  // Quitar o cambiar una precarga invalida la combinación verificada (quitarla deja además la observación
  // vaciada explícitamente: P7C-1D).
  assert.equal(evaluarConfirmacionPieV2(quitarDecisionPieV2(estado, ids.neto)).motivo, 'DECISIONES_QUITADAS')
  const editada = editarDecisionPieV2(estado, ids['informativo:0'], { ...decisionIAPieV2(respuesta, ids['informativo:0']), rol: 'INFORMATIVO' })
  assert.equal(requiereReverificacionPieV2(editada), true)
  // Aceptación explícita de las precargas + reverificación NO_CONSULTAR con todas como del operador.
  const aceptadas = aceptarDecisionesPrecargadasPieV2(editada)
  assert.ok(decisionesVisiblesPieV2(aceptadas).every(({ fuente }) => fuente === FUENTES_DECISION_PIE_V2.OPERADOR))
  const { estado: reverificado, solicitud } = preparar(aceptadas, preparacionSinIA({ entrada, operador: todas }))
  assert.equal(solicitud.ia, MODOS_IA_PIE_V2.NO_CONSULTAR)
  assert.equal(solicitud.decisiones.length, todas.length)
  assert.equal(requiereReverificacionPieV2(reverificado), false)
  assert.equal(evaluarConfirmacionPieV2(reverificado).puede, true)
})

test('una reverificación sin IA conserva las precargas visibles pero no habilita R2 hasta aceptarlas', () => {
  const { entrada, ids, respuesta } = contexto()
  const { estado } = preparar(crearEstadoPieV2(), preparacionConIA({ entrada, respuesta }))
  const editada = editarDecisionPieV2(estado, ids.neto, decisionIAPieV2(respuesta, ids.neto))
  const humanas = [{ id: ids.neto, decision: decisionIAPieV2(respuesta, ids.neto) }]
  const { estado: reverificado, solicitud } = preparar(editada, preparacionSinIA({ entrada, operador: humanas }))
  assert.deepEqual(solicitud.decisiones, humanas, 'sólo lo explícito del operador')
  const precargadas = decisionesVisiblesPieV2(reverificado).filter(({ fuente }) => fuente === FUENTES_DECISION_PIE_V2.PRECARGA)
  assert.equal(precargadas.length, respuesta.observaciones.length - 1)
  assert.equal(evaluarConfirmacionPieV2(reverificado).motivo, 'NO_CONFIRMABLE')
})

test('selecciones tributarias locales explícitas: sugerencias aceptadas sólo por acto explícito y bloque exacto', () => {
  const { entrada, ids, respuesta, todas } = contexto()
  const { estado } = preparar(crearEstadoPieV2(), preparacionConIA({ entrada, respuesta }))
  assert.equal(estado.preparacion.seleccionesTributariasSugeridas.length, 1)
  assert.deepEqual(estado.resolucionesTributarias, {}, 'una sugerencia no es una elección del operador')
  const aceptadas = aceptarSeleccionesSugeridasPieV2(aceptarDecisionesPrecargadasPieV2(estado))
  const [sugerencia] = estado.preparacion.seleccionesTributariasSugeridas
  assert.deepEqual(aceptadas.resolucionesTributarias, { [sugerencia.id]: { tributoSesId: sugerencia.tributoSesId, tributosRolesID: sugerencia.tributosRolesID } })
  assert.equal(evaluarConfirmacionPieV2(aceptadas).motivo, 'REQUIERE_REVERIFICACION')
  const resoluciones = [{ id: sugerencia.id, tributoSesId: sugerencia.tributoSesId, tributosRolesID: sugerencia.tributosRolesID }]
  const { estado: reverificado, solicitud } = preparar(aceptadas, preparacionSinIA({ entrada, operador: todas, resoluciones }))
  assert.deepEqual(solicitud.resolucionesTributariasOperador, resoluciones)
  assert.deepEqual(construirBloqueConfirmacionPieV2(reverificado).resolucionesTributariasOperador, resoluciones)
  // Elegir y quitar una selección local.
  const elegida = elegirSeleccionTributariaPieV2(crearEstadoPieV2(), ids['percepcion:0'], { tributoSesId: 9, tributosRolesID: 2 })
  assert.deepEqual(quitarSeleccionTributariaPieV2(elegida, ids['percepcion:0']).resolucionesTributarias, {})
  assert.throws(() => elegirSeleccionTributariaPieV2(crearEstadoPieV2(), ids['percepcion:0'], { tributoSesId: 0, tributosRolesID: 2 }))
})

// ═══ Invalidación, respuestas obsoletas y fallas ═══

test('cambio de insumos: invalida la preparación y las precargas; conserva lo explícito del operador', () => {
  const { entrada, ids, respuesta } = contexto()
  const humana = decisionIAPieV2(respuesta, ids.total)
  const base = editarDecisionPieV2(crearEstadoPieV2(), ids.total, humana)
  const { estado } = preparar(base, preparacionConIA({ entrada, respuesta }))
  assert.equal(sincronizarInsumosPieV2(estado, REVISION), estado, 'mismos insumos: sin cambios')
  const invalidado = sincronizarInsumosPieV2(estado, otraRevision())
  assert.equal(invalidado.estado, ESTADOS_PIE_V2_REVIEW.INACTIVA)
  assert.deepEqual([invalidado.preparacion, invalidado.claveInsumos], [null, null])
  assert.deepEqual(decisionesVisiblesPieV2(invalidado), [{ id: ids.total, fuente: FUENTES_DECISION_PIE_V2.OPERADOR, decision: humana }])
  assert.equal(evaluarConfirmacionPieV2(invalidado).motivo, 'SIN_PREPARACION')
  // Una respuesta que llega después de invalidar (o de un pedido anterior) se ignora.
  const { estado: cargando, secuencia } = iniciarPreparacionPieV2(base, { revision: REVISION })
  const preparacion = preparacionConIA({ entrada, respuesta })
  assert.equal(registrarPreparacionPieV2(invalidarPreparacionPieV2(cargando), { secuencia, preparacion }).estado, ESTADOS_PIE_V2_REVIEW.INACTIVA)
  const { estado: segundo } = iniciarPreparacionPieV2(cargando, { revision: REVISION })
  assert.equal(registrarPreparacionPieV2(segundo, { secuencia, preparacion }), segundo, 'respuesta de un pedido anterior')
})

test('fallas: PIE_V2_CONCURRENCIA → CONFLICTO_VERSION; error público cerrado; lo explícito se conserva', () => {
  const { ids, respuesta } = contexto()
  const base = editarDecisionPieV2(crearEstadoPieV2(), ids.total, decisionIAPieV2(respuesta, ids.total))
  const { estado: cargando, secuencia } = iniciarPreparacionPieV2(base, { revision: REVISION })
  const conflicto = registrarFallaPieV2(cargando, { secuencia, error: Object.assign(new Error('El documento fue modificado.'), { status: 409, code: 'PIE_V2_CONCURRENCIA' }) })
  assert.equal(conflicto.estado, ESTADOS_PIE_V2_REVIEW.CONFLICTO_VERSION)
  assert.deepEqual(conflicto.error, { code: 'PIE_V2_CONCURRENCIA', status: 409, mensaje: 'El documento fue modificado.' })
  const falla = registrarFallaPieV2(cargando, { secuencia, error: Object.assign(new Error('x'), { status: 500, code: 'CODIGO_INTERNO' }) })
  assert.deepEqual([falla.estado, falla.error.code, falla.error.status], [ESTADOS_PIE_V2_REVIEW.ERROR, null, 500])
  assert.equal(registrarFallaPieV2(cargando, { secuencia, error: {} }).error.mensaje, 'No se pudo preparar la interpretación del pie.')
  assert.equal(decisionesVisiblesPieV2(falla).length, 1)
  assert.equal(evaluarConfirmacionPieV2(falla).motivo, 'SIN_PREPARACION')
  assert.equal(registrarFallaPieV2(cargando, { secuencia: secuencia + 1, error: {} }), cargando, 'falla obsoleta ignorada')
})

test('pureza: ninguna operación muta sus argumentos (congelados)', () => {
  const { entrada, ids, respuesta } = contexto()
  const preparacion = congelar(preparacionConIA({ entrada, respuesta }))
  const revision = congelar(structuredClone(REVISION))
  const inicial = congelar(crearEstadoPieV2())
  const { estado: cargando, secuencia } = iniciarPreparacionPieV2(inicial, { revision })
  congelar(cargando)
  const lista = congelar(registrarPreparacionPieV2(cargando, { secuencia, preparacion }))
  const copia = structuredClone(lista)
  const operaciones = [
    () => editarDecisionPieV2(lista, ids.neto, decisionIAPieV2(respuesta, ids.neto)),
    () => quitarDecisionPieV2(lista, ids.neto),
    () => aceptarDecisionesPrecargadasPieV2(lista),
    () => aceptarSeleccionesSugeridasPieV2(lista),
    () => elegirSeleccionTributariaPieV2(lista, ids['percepcion:0'], { tributoSesId: 9, tributosRolesID: 2 }),
    () => invalidarPreparacionPieV2(lista),
    () => sincronizarInsumosPieV2(lista, otraRevision()),
    () => evaluarConfirmacionPieV2(lista),
    () => construirPayloadConfirmacionPieV2(lista),
    () => iniciarPreparacionPieV2(lista, { revision }),
  ]
  for (const operacion of operaciones) operacion()
  assert.deepEqual(lista, copia)
  // Lo devuelto no comparte referencias mutables con la preparación.
  const bloque = construirBloqueConfirmacionPieV2(lista)
  bloque.decisiones[0].decision.incluye.push('X')
  assert.deepEqual(lista, copia)
})

// ═══ Revision para preparar y compatibilidad v1 ═══

const COLUMNAS = [[1, 'Código', 'CODIGO'], [2, 'Descripción', 'DESCRIPCION'], [3, 'Cant', 'CANTIDAD'], [4, 'P.UNIT', 'PRECIO_UNITARIO_LISTA'], [5, 'Importe', 'NETO_LINEA']]
const crearDatosReview = () => resolverTotalesEstructuralesClaros({
  schemaVersion: 'compras_documento_v2',
  estructuraColumnasDetalle: COLUMNAS.map(([ordenColumna, encabezadoObservado, semantica]) => ({ ordenColumna, encabezadoObservado, semantica })),
  estructuraColumnasEconomicas: [{ ordenColumna: 4, encabezadoObservado: 'P.UNIT', semantica: 'PRECIO_UNITARIO_LISTA', clasificacionSemantica: 'DIRECTA', fundamento: null }],
  conceptosPieObservados: [
    { orden: 1, etiquetaObservada: 'SUBTOTAL', valorObservado: '100.00', valorDecimal: '100.00', semantica: 'NETO_GRAVADO' },
    { orden: 2, etiquetaObservada: 'Percepción IIBB', valorObservado: '3.00', valorDecimal: '3.00', semantica: null },
    { orden: 3, etiquetaObservada: 'TOTAL', valorObservado: '124.00', valorDecimal: '124.00', semantica: 'TOTAL_COMPROBANTE' },
  ],
  totalesExtraidos: { netoGravado: '100.00', netoNoGravado: null, exento: null, iva: '21.00', total: '124.00', tributosTotalesExtraidos: [] },
  tributosGlobalesExtraidos: [{ codigoObservado: null, descripcionObservada: 'Percepción IIBB', importe: '3.00' }],
  ivaExtraido: [],
  // Bloque v2 persistido: el cliente nunca lo envía (lo construye sólo el servidor).
  interpretacionPieV2: { version: 1, vigente: null, superados: [] },
  lineas: [{
    numeroLinea: 1,
    tipoLinea: 'ARTICULO',
    resolucionArticulo: { articuloId: 5072, esCombustible: false },
    extraido: {
      cantidad: '1.000',
      valoresColumnasDetalleObservados: COLUMNAS.map(([ordenColumna]) => ({ ordenColumna, valorObservado: '1', valorDecimal: '1' })),
      valoresEconomicosObservados: [{ ordenColumna: 4, valorObservado: '100.00', valorDecimal: '100.00' }],
    },
    resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesConfirmada: '1.000000' },
  }],
})
const crearEstadoReview = (datos = crearDatosReview()) => ({
  datosDraft: datos,
  // Como crearEstadoRevision: copia de la evidencia persistida (aquí, la misma que el borrador).
  evidenciaPersistidaPieV2: capturarEvidenciaPersistidaPieV2(datos),
  reglasEconomicas: {},
  tipo: { confirmado: true, seleccionado: { id: 10, descripAbrev: 'FacCmp_A' } },
  proveedor: { confirmado: true, seleccionado: { id: 149 } },
  lineas: {
    1: {
      confirmado: true,
      seleccionado: { articuloId: 5072 },
      origenSeleccion: 'BUSQUEDA_MANUAL',
      reemplazoMappingAceptado: false,
      maestroArticuloProveedor: { esCombustible: false, relacionExiste: true, packCompra: '1.000000' },
      actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
      resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesConfirmada: '1.000000' },
    },
  },
  resolucionCantidadDocumento: null,
})
const argumentosReview = (estado) => ({
  documento: { updatedAt: '2026-10-10T10:00:00.000Z' }, estado, duplicado: crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO),
})
// Pie v1 resuelto por completo (tributo con IDs locales y cada aparición observada decidida).
const conPieV1Resuelto = (estado) => {
  let resultado = cambiarResolucionConceptoPieFactura(estado, 'tributosGlobalesExtraidos:0', {
    claveConcepto: 'tributosGlobalesExtraidos:0', tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId: 31, tributosRolesID: 7,
  })
  resultado = decidirConceptoPieObservado(resultado, 2, 'tributosGlobalesExtraidos:0')
  return resultado
}

test('revision para preparar: sin pieV2 ni bloque persistido, posible con el pie v1 pendiente y sin mutar el borrador', () => {
  const estado = congelar(crearEstadoReview())
  assert.throws(() => construirPayloadConfirmacion(argumentosReview(estado)), 'el camino v1 exige el pie v1 resuelto')
  const revision = construirRevisionPreparacionPieV2(argumentosReview(estado))
  assert.equal(Object.hasOwn(revision, 'pieV2'), false)
  assert.equal(Object.hasOwn(revision, 'salidaRevision'), false)
  for (const campo of ['interpretacionPieV2', 'interpretacionPieObservadoConfirmada', 'resolucionesPieFactura']) {
    assert.equal(Object.hasOwn(revision.datos, campo), false, campo)
  }
  // Evidencia documental = la persistida (aquí igual al borrador; el backend la exige idéntica).
  for (const campo of ['conceptosPieObservados', 'totalesExtraidos', 'tributosGlobalesExtraidos', 'ivaExtraido', 'estructuraColumnasDetalle']) {
    assert.deepEqual(revision.datos[campo], estado.datosDraft[campo], campo)
  }
  assert.deepEqual(revision.datos.lineas.map(({ extraido }) => extraido), estado.datosDraft.lineas.map(({ extraido }) => extraido))
  assert.deepEqual(Object.keys(revision).sort(), ['articulosConfirmados', 'conceptosEconomicosConfirmados', 'datos', 'proveedorConfirmado', 'tipoConfirmado', 'updatedAt'])
  // Sin copia de la evidencia persistida no se arma (P7C-1E: falla cerrado).
  const { evidenciaPersistidaPieV2: _copia, ...sinCopia } = estado
  assert.throws(() => construirRevisionPreparacionPieV2(argumentosReview(sinCopia)), { code: 'EVIDENCIA_PERSISTIDA_AUSENTE' })
  // Mismas comprobaciones que la confirmación: una revisión incompleta no se arma.
  assert.throws(() => construirRevisionPreparacionPieV2(argumentosReview({ ...estado, tipo: { confirmado: false, seleccionado: null } })))
  assert.throws(() => construirRevisionPreparacionPieV2(argumentosReview(crearEstadoReview({ ...crearDatosReview(), schemaVersion: 'compras_documento_v1' }))))
})

test('mismo armado que la confirmación: sólo cambian los datos del pie (v1 y bloque v2)', () => {
  const estado = conPieV1Resuelto(crearEstadoReview())
  const confirmacion = construirPayloadConfirmacion(argumentosReview(estado))
  const revision = construirRevisionPreparacionPieV2(argumentosReview(estado))
  const sinPie = (datos) => {
    const copia = { ...datos }
    for (const campo of ['interpretacionPieV2', 'interpretacionPieObservadoConfirmada', 'resolucionesPieFactura']) delete copia[campo]
    return copia
  }
  assert.deepEqual({ ...revision, datos: sinPie(revision.datos) }, { ...confirmacion, datos: sinPie(confirmacion.datos) })
  // El camino v1 sigue materializando el pie v1 y nunca lleva pieV2.
  assert.ok(confirmacion.datos.interpretacionPieObservadoConfirmada)
  assert.ok(confirmacion.datos.resolucionesPieFactura)
  assert.equal(Object.hasOwn(confirmacion, 'pieV2'), false)
})

test('fallback v1: sin la capacidad exacta el Review sigue el flujo actual', () => {
  const v2 = { schemaVersion: 'compras_documento_v2' }
  assert.equal(usaConfirmacionPieV2({ capacidades: { confirmacionPieV2: true }, datos: v2 }), true)
  for (const capacidades of [{}, { confirmacionPieV2: false }, { confirmacionPieV2: 'true' }, null, undefined]) {
    assert.equal(usaConfirmacionPieV2({ capacidades, datos: v2 }), false)
  }
  assert.equal(usaConfirmacionPieV2({ capacidades: { confirmacionPieV2: true }, datos: { schemaVersion: 'compras_documento_v1' } }), false)
})
