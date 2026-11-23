import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  CUIT_COMBUSTIBLE,
  PROVEEDOR_COMBUSTIBLE,
  REGLAS_COMBUSTIBLE,
  primeraFacturaConfirmada,
  segundaFacturaCombustible,
} from '../../backend/tests/helpers/facturaCombustibleColumnasFixtures.mjs'
import { crearRepoMappingTributario, crearRepoPerfiles } from '../../backend/tests/helpers/repositoriosPerfilEnMemoria.mjs'
import { resolverInterpretacionPerfilRevision } from '../../backend/src/services/interpretacionPerfilRevisionService.js'
import { crearAprendizajePerfilInterpretacionFactura } from '../../backend/src/services/perfilInterpretacionFacturaLocalService.js'
import { evaluarCantidadDocumentoCompras } from '../../backend/src/utils/evaluadorCantidadDocumentoCompras.js'
import { crearResolvedorInterpretacionFactura } from '../../backend/src/domain/interpretacionFactura/resolvedor.js'
import { proyectarInterpretacionPerfilPublica } from '../../backend/src/services/interpretacionPerfilRevisionService.js'
import { prepararResolucionesEconomicasConMaestros } from '../../backend/src/services/resolucionEconomicaRevisionDocumentoComprasService.js'
import {
  articulo,
  concepto,
  crearDocumento,
  crearPerfilDescuentoSigueArticulo,
} from '../../backend/tests/helpers/interpretacionFacturaFixtures.mjs'
import {
  DUPLICADO_ESTADOS,
  ORIGENES_REGLA_ECONOMICA,
  ORIGEN_DECISION_PERFIL_LOCAL,
  RESOLUCION_CANTIDAD_ORIGENES,
  aplicarEvaluacionCantidad,
  aplicarDecisionTributariaPaso2,
  aplicarEvaluacionEconomicaRevision,
  aplicarInterpretacionPerfilRevision,
  cambiarPackCompraRevision,
  cambiarProveedorRevision,
  cambiarSemanticaCantidadDocumento,
  cantidadesConvencionalesPuedenAvanzar,
  columnasDetallePuedenAvanzar,
  columnasResueltasDesdePerfil,
  crearEstadoDuplicado,
  crearConfiguracionPrecioFuncional,
  crearEstadoRevision,
  decisionesSinPerfilLocal,
  descartarPerfilLocalRevision,
  descripcionReglaPrecio,
  entradaEvaluacionCantidad,
  interpretacionCantidadPuedeAvanzar,
  materializarColumnasDetalleConfirmadas,
  mensajePendientePasoWizard,
  origenReglaEconomicaRevision,
  packsCompraPuedenAvanzar,
  precioCostoPuedeAvanzar,
  preguntasColumnasDetalle,
  reconstruirDecisionesTributariasPaso2,
  registrarDecisionColumnaOperador,
  registrarEvaluacionPrecioOperador,
  reinterpretarColumnaDetalle,
} from '../src/components/documentos/revisionDocumentoComprasState.js'
import { interpretacionPerfilValida, obtenerRevision } from '../src/services/documentosComprasService.js'

// Reutilización del aprendizaje entre facturas (caso real: factura de combustible con columnas ITC e
// IDC). El backend aprende de la primera confirmación (pie v2) y resuelve la segunda en GET /revision;
// el frontend sólo valida la proyección y la materializa: el paso de columnas queda resuelto con
// procedencia de perfil local, ITC → ICL e IDC → IDC por el total de la línea, sin IA.

// ── Backend real: aprendizaje (primera factura) y resolución (segunda) ──
const interpretacionDeSegunda = async (datos) => {
  const tx = { compras_perfil_interpretacion_factura: crearRepoPerfiles(), compras_tributos_mapeo_proveedor: crearRepoMappingTributario() }
  await crearAprendizajePerfilInterpretacionFactura({ registrar: () => {} }).aprender({
    tx, datos: primeraFacturaConfirmada(), jsonSchemaVersion: 'compras_documento_v2', reglasEconomicas: structuredClone(REGLAS_COMBUSTIBLE),
    proveedorId: PROVEEDOR_COMBUSTIBLE, cuitProveedor: CUIT_COMBUSTIBLE, omitirAprendizajeTributarioPieV1: true,
  })
  return resolverInterpretacionPerfilRevision({
    db: { compras_perfil_interpretacion_factura: tx.compras_perfil_interpretacion_factura },
    datos, proveedorId: PROVEEDOR_COMBUSTIBLE, leerReglasProveedor: async () => ({}),
  })
}
// Segunda factura tal como la ve Review: ITC e IDC son columnas económicas que el OCR no interpretó.
const segundaParaReview = () => {
  const datos = segundaFacturaCombustible()
  datos.estructuraColumnasEconomicas = [3, 4, 7, 8].map((ordenColumna) => ({
    ordenColumna,
    encabezadoObservado: datos.estructuraColumnasDetalle[ordenColumna - 1].encabezadoObservado,
    semantica: null,
    clasificacionSemantica: 'AMBIGUA',
    fundamento: null,
  }))
  return datos
}
const estadoReview = (datos) => crearEstadoRevision({ datos, sugerencias: { tipo: null, proveedor: null, lineas: [] } })
const aplicar = (estado, interpretacionPerfil) => aplicarInterpretacionPerfilRevision({
  estado,
  decisiones: reconstruirDecisionesTributariasPaso2({ datos: estado.datosDraft, reglasEconomicas: estado.reglasEconomicas }),
  interpretacionPerfil,
})
const pregunta = (estado, decisiones, encabezado) => preguntasColumnasDetalle(estado.datosDraft, decisiones).find((item) => item.encabezado === encabezado)

test('regresión del caso real: la segunda factura reconstruye el paso de columnas resuelto desde el perfil local', async () => {
  const datos = segundaParaReview()
  const interpretacion = await interpretacionDeSegunda(datos)
  assert.equal(interpretacionPerfilValida(interpretacion, datos), true, JSON.stringify(interpretacion))
  const base = estadoReview(datos)
  // Sin el perfil, Review vuelve a preguntar qué representan ITC e IDC.
  assert.equal(columnasDetallePuedenAvanzar(base.datosDraft, {}), false)
  const { estado, decisiones, aplicadas, omitidas, perfil } = aplicar(base, interpretacion)
  assert.deepEqual([aplicadas.length, omitidas], [8, []])
  assert.deepEqual(perfil, interpretacion.perfil)
  for (const [encabezado, destino] of [['ITC', 'ICL'], ['IDC', 'IDC']]) {
    const columna = pregunta(estado, decisiones, encabezado)
    assert.deepEqual(
      [columna.semantica, columna.resuelta, columna.origen, columna.aprendida, columna.decisionTributaria],
      ['TRIBUTO_LINEA', true, ORIGEN_DECISION_PERFIL_LOCAL, true, { destino, magnitud: 'TOTAL_LINEA' }],
      encabezado,
    )
  }
  assert.equal(columnasDetallePuedenAvanzar(estado.datosDraft, decisiones), true, 'no se pide una decisión manual idéntica')
  assert.equal(columnasResueltasDesdePerfil(estado.datosDraft, decisiones), true, 'no hace falta la IA')
  // Las reglas tributarias por columna quedan como decisiones transitorias (las mismas que tomaría el operador).
  assert.deepEqual(estado.reglasEconomicasTransitorias.ICL, { version: 1, tipo: 'COLUMNA', encabezado: 'ITC', magnitud: 'TOTAL_LINEA' })
  assert.deepEqual(estado.reglasEconomicasTransitorias.IDC, { version: 1, tipo: 'COLUMNA', encabezado: 'IDC', magnitud: 'TOTAL_LINEA' })
  // Al confirmar, la interpretación de columnas viaja como decisión del documento.
  const confirmadas = Object.fromEntries(materializarColumnasDetalleConfirmadas({ ...estado, reglasEconomicas: estado.reglasEconomicas }).columnas
    .map(({ ordenColumna, semantica }) => [ordenColumna, semantica]))
  assert.deepEqual([confirmadas[7], confirmadas[8]], ['TRIBUTO_LINEA', 'TRIBUTO_LINEA'])
})

test('precedencia: lo ya decidido en el documento o por el operador no se pisa', async () => {
  const datos = segundaParaReview()
  const interpretacion = await interpretacionDeSegunda(datos)
  // Decisión confirmada persistida del propio documento para ITC.
  const confirmada = estadoReview({
    ...datos,
    interpretacionColumnasDetalleConfirmada: { version: 1, columnas: [{ ordenColumna: 7, semantica: 'NO_APLICA' }] },
  })
  const conConfirmada = aplicar(confirmada, interpretacion)
  assert.ok(conConfirmada.omitidas.includes(7))
  assert.equal(pregunta(conConfirmada.estado, conConfirmada.decisiones, 'ITC').semantica, 'NO_APLICA')
  // Decisión del operador ya tomada para IDC.
  const base = estadoReview(datos)
  const delOperador = aplicarInterpretacionPerfilRevision({ estado: base, decisiones: { 8: { semantica: 'NO_APLICA' } }, interpretacionPerfil: interpretacion })
  assert.ok(delOperador.omitidas.includes(8))
  assert.deepEqual(delOperador.decisiones[8], { semantica: 'NO_APLICA' })
  // Una edición posterior del operador vuelve OPERADOR la procedencia.
  const aplicado = aplicar(base, interpretacion)
  const editadas = { ...aplicado.decisiones, 7: { semantica: 'TRIBUTO_LINEA', tributo: { destino: 'IDC', magnitud: 'TOTAL_LINEA' } } }
  assert.deepEqual([pregunta(aplicado.estado, editadas, 'ITC').origen, pregunta(aplicado.estado, editadas, 'ITC').aprendida], ['OPERADOR', false])
})

test('sólo un perfil local compatible se aplica; un encabezado que ya no coincide se omite', async () => {
  const datos = segundaParaReview()
  const interpretacion = await interpretacionDeSegunda(datos)
  const base = estadoReview(datos)
  for (const otra of [
    null,
    { ...interpretacion, estado: 'SIN_PERFIL_COMPATIBLE', origen: null, perfil: null, columnas: [] },
    { ...interpretacion, estado: 'DOCUMENTO_CONFIRMADO', origen: 'DOCUMENTO', perfil: null, columnas: [] },
  ]) {
    const resultado = aplicar(base, otra)
    assert.deepEqual([resultado.aplicadas, resultado.estado], [[], base])
  }
  const desfasada = { ...interpretacion, columnas: interpretacion.columnas.map((columna) => (columna.ordenColumna === 7 ? { ...columna, encabezado: 'OTRA' } : columna)) }
  const resultado = aplicar(base, desfasada)
  assert.ok(resultado.omitidas.includes(7))
  assert.equal(pregunta(resultado.estado, resultado.decisiones, 'ITC').resuelta, false)
})

test('transporte: obtenerRevision entrega la interpretación válida y descarta (null) una forma inválida', async () => {
  const datos = segundaParaReview()
  const interpretacion = await interpretacionDeSegunda(datos)
  const anterior = globalThis.fetch
  const respuesta = (interpretacionPerfil) => async () => new Response(JSON.stringify({
    ok: true, documento: { id: 'doc' }, datos, sugerencias: {}, ...(interpretacionPerfil === undefined ? {} : { interpretacionPerfil }),
  }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  try {
    globalThis.fetch = respuesta(interpretacion)
    assert.deepEqual((await obtenerRevision('doc')).interpretacionPerfil, interpretacion)
    for (const invalida of [
      { ...interpretacion, estado: 'OTRO' },
      { ...interpretacion, extra: 1 },
      { ...interpretacion, origen: 'GLOBAL' },
      { ...interpretacion, estado: 'SIN_PERFIL_COMPATIBLE' }, // columnas sin un perfil compatible
      { ...interpretacion, columnas: [...interpretacion.columnas, interpretacion.columnas[0]] }, // orden repetido
      { ...interpretacion, columnas: interpretacion.columnas.map((c) => (c.semantica === 'TRIBUTO_LINEA' ? { ...c, tributo: { destino: 'OTRO', magnitud: 'TOTAL_LINEA' } } : c)) },
    ]) {
      globalThis.fetch = respuesta(invalida)
      assert.equal((await obtenerRevision('doc')).interpretacionPerfil, null)
    }
    globalThis.fetch = respuesta(undefined)
    assert.equal((await obtenerRevision('doc')).interpretacionPerfil, null)
  } finally {
    globalThis.fetch = anterior
  }
})

test('página: materializa la interpretación al cargar, con trazabilidad y sin ofrecer la IA de columnas ya resueltas', async () => {
  const pagina = await readFile(new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url), 'utf8')
  assert.match(pagina, /const conPerfil = aplicarInterpretacionPerfilRevision\(\{\s*estado: estadoInicial,\s*decisiones: reconstruirDecisionesTributariasPaso2\(/)
  assert.match(pagina, /interpretacionPerfil: resultado\.interpretacionPerfil,/)
  assert.match(pagina, /setColumnasDetalleOverrides\(conPerfil\.decisiones\)/)
  assert.match(pagina, /Interpretación de columnas cargada desde el perfil aprendido del proveedor/)
  assert.match(pagina, /\{!columnasResueltasDesdePerfil\(estado\.datosDraft, columnasDetalleOverrides\) && panelEtapaIA\('COLUMNAS'\)\}/)
  const componente = await readFile(new URL('../src/components/documentos/SESColumnasDetalleRevision.jsx', import.meta.url), 'utf8')
  assert.match(componente, /\{pregunta\.aprendida && \([\s\S]*?data-procedencia="PERFIL_LOCAL"[\s\S]*?Perfil aprendido/)
})

// ═══ Cantidad aprendida (paso «Cantidad y Presentación (Pack)») ═══
// El perfil también proyecta la semántica de la cantidad. Se materializa como resolución v2 con origen
// PERFIL_LOCAL (nunca OPERADOR) y con las mismas invalidaciones que un cambio de semántica.
// Precedencia: DOCUMENTO_PERSISTIDO u OPERADOR > PERFIL_LOCAL > DEFAULT_PROVEEDOR > sin resolución.

// Artículos asociados con su maestro (pack de venta 1, como un combustible por litro).
const conMaestros = (estado) => ({
  ...estado,
  lineas: Object.fromEntries(Object.entries(estado.lineas).map(([numero, linea]) => [numero, linea.tipoLinea !== 'ARTICULO' ? linea : {
    ...linea,
    maestroArticuloProveedor: { ...linea.maestroArticuloProveedor, packCantidad: '1.000000' },
  }])),
})
const RESOLUCION_PERFIL_UNIDADES = Object.freeze({
  version: 2, semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null, origen: 'PERFIL_LOCAL',
})
const PREGUNTA_CANTIDAD = 'Confirmá qué representa la cantidad impresa en este comprobante.'
const mensajePaso4 = (estado) => mensajePendientePasoWizard({
  paso: 'PACK_COMPRA_ARTICULOS', estado, duplicado: crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO),
})

test('cantidad aprendida (resultado real de la segunda factura): UNIDADES desde el perfil local, sin IA ni elección manual', async () => {
  const datos = segundaParaReview()
  const interpretacion = await interpretacionDeSegunda(datos)
  assert.deepEqual(interpretacion.cantidad, { semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null }, 'llega del backend')
  const base = conMaestros(estadoReview(datos))
  assert.equal(base.resolucionCantidadDocumento, null)
  assert.equal(mensajePaso4(base), PREGUNTA_CANTIDAD, 'sin el perfil, Review vuelve a preguntar')

  const { estado, aplicadas, cantidadAplicada } = aplicar(base, interpretacion)
  assert.equal(aplicadas.length, 8, 'las columnas también')
  assert.equal(cantidadAplicada, true)
  assert.deepEqual(estado.resolucionCantidadDocumento, RESOLUCION_PERFIL_UNIDADES)
  assert.equal(RESOLUCION_CANTIDAD_ORIGENES.PERFIL_LOCAL, 'PERFIL_LOCAL')
  assert.equal(interpretacionCantidadPuedeAvanzar(estado.resolucionCantidadDocumento), true)
  assert.equal(packsCompraPuedenAvanzar(estado), false, 'UNIDADES no exime de definir el Pack Compra (pendiente = 0)')
  assert.notEqual(mensajePaso4(estado), PREGUNTA_CANTIDAD)
  // La evaluación posterior (el mismo evaluador del backend) da Cantidad SES = cantidad impresa.
  let evaluado = estado
  for (const linea of estado.datosDraft.lineas.filter(({ tipoLinea }) => tipoLinea === 'ARTICULO')) {
    const estadoLinea = evaluado.lineas[linea.numeroLinea]
    assert.equal(estadoLinea.resolucionCantidad, null, 'las cantidades derivadas se recalculan')
    const resolucion = evaluarCantidadDocumentoCompras(entradaEvaluacionCantidad(linea, estadoLinea, 'UNIDADES', estado.resolucionCantidadDocumento))
    assert.equal(Number(resolucion.cantidadSesPropuesta), Number(linea.extraido.cantidad), `línea ${linea.numeroLinea}`)
    evaluado = { ...evaluado, lineas: { ...evaluado.lineas, [linea.numeroLinea]: aplicarEvaluacionCantidad(estadoLinea, resolucion, 'k') } }
  }
  assert.equal(cantidadesConvencionalesPuedenAvanzar(evaluado), true)
  assert.match(mensajePaso4(evaluado), /por Unidades o por Pack/, 'el Pack Compra pendiente se resuelve antes')
  for (const linea of evaluado.datosDraft.lineas.filter(({ tipoLinea }) => tipoLinea === 'ARTICULO')) {
    evaluado = cambiarPackCompraRevision(evaluado, linea.numeroLinea, '1')
  }
  assert.equal(packsCompraPuedenAvanzar(evaluado), true)
  assert.equal(mensajePaso4(evaluado), 'Confirmá las cantidades SES para continuar.', 'nada pendiente en el paso 4')
  assert.equal(Object.values(evaluado.lineas).some((linea) => linea.resolucionPresentacion != null), false, 'no se inventa ningún Pack')
})

test('precedencia de la cantidad: lo persistido del documento y lo decidido por el operador no se reemplazan', async () => {
  const datos = segundaParaReview()
  const interpretacion = await interpretacionDeSegunda(datos)
  const persistida = estadoReview({ ...datos, resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'OTRA', ordenColumnaUnidadesPorPresentacion: null } })
  assert.equal(persistida.resolucionCantidadDocumento.origen, 'DOCUMENTO_PERSISTIDO')
  const conPersistida = aplicar(persistida, interpretacion)
  assert.equal(conPersistida.cantidadAplicada, false)
  assert.deepEqual(conPersistida.estado.resolucionCantidadDocumento, persistida.resolucionCantidadDocumento)

  const delOperador = cambiarSemanticaCantidadDocumento(estadoReview(datos), 'OTRA')
  const conOperador = aplicar(delOperador, interpretacion)
  assert.equal(conOperador.cantidadAplicada, false)
  assert.deepEqual([conOperador.estado.resolucionCantidadDocumento.origen, conOperador.estado.resolucionCantidadDocumento.semanticaCantidad], ['OPERADOR', 'OTRA'])
})

test('un default del proveedor sí se reemplaza por la cantidad del perfil', async () => {
  const datos = segundaParaReview()
  const interpretacion = await interpretacionDeSegunda(datos)
  const conDefault = crearEstadoRevision({ datos, sugerencias: { tipo: null, proveedor: { proveedor: { id: 501, semanticaCantidadDefault: 'PACK' } }, lineas: [] } })
  assert.equal(conDefault.resolucionCantidadDocumento.origen, 'DEFAULT_PROVEEDOR')
  const { estado, cantidadAplicada } = aplicar(conDefault, interpretacion)
  assert.equal(cantidadAplicada, true)
  assert.deepEqual(estado.resolucionCantidadDocumento, RESOLUCION_PERFIL_UNIDADES)
})

test('PRESENTACION conserva exactamente la columna enviada; OTRA no inventa cantidades ni presentaciones', async () => {
  const datos = segundaParaReview()
  const interpretacion = await interpretacionDeSegunda(datos)
  const presentacion = aplicar(estadoReview(datos), { ...interpretacion, cantidad: { semanticaCantidad: 'PRESENTACION', ordenColumnaUnidadesPorPresentacion: 2 } })
  assert.deepEqual(presentacion.estado.resolucionCantidadDocumento, {
    version: 2, semanticaCantidad: 'PRESENTACION', ordenColumnaUnidadesPorPresentacion: 2, origen: 'PERFIL_LOCAL',
  })
  const otra = aplicar(estadoReview(datos), { ...interpretacion, cantidad: { semanticaCantidad: 'OTRA', ordenColumnaUnidadesPorPresentacion: null } })
  assert.deepEqual(otra.estado.resolucionCantidadDocumento, {
    version: 2, semanticaCantidad: 'OTRA', ordenColumnaUnidadesPorPresentacion: null, origen: 'PERFIL_LOCAL',
  })
  assert.equal(interpretacionCantidadPuedeAvanzar(otra.estado.resolucionCantidadDocumento), true)
  for (const linea of Object.values(otra.estado.lineas)) {
    assert.deepEqual([linea.resolucionCantidad ?? null, linea.resolucionPresentacion ?? null], [null, null])
  }
})

test('una cantidad ausente, inválida o incompatible con el documento no modifica la cantidad', async () => {
  const datos = segundaParaReview()
  const interpretacion = await interpretacionDeSegunda(datos)
  const base = estadoReview(datos)
  for (const cantidad of [
    null,
    { semanticaCantidad: 'PACK', ordenColumnaUnidadesPorPresentacion: null },
    { semanticaCantidad: 'X', ordenColumnaUnidadesPorPresentacion: null },
    { semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: 3 },
    { semanticaCantidad: 'PRESENTACION', ordenColumnaUnidadesPorPresentacion: null },
    { semanticaCantidad: 'PRESENTACION', ordenColumnaUnidadesPorPresentacion: 99 },
  ]) {
    const resultado = aplicar(base, { ...interpretacion, cantidad })
    assert.equal(resultado.cantidadAplicada, false, JSON.stringify(cantidad))
    assert.equal(resultado.estado.resolucionCantidadDocumento, null, JSON.stringify(cantidad))
  }
  // Sin perfil compatible, nada.
  assert.equal(aplicar(base, { ...interpretacion, estado: 'SIN_PERFIL_COMPATIBLE', origen: null, perfil: null, columnas: [] }).cantidadAplicada, false)
})

test('una edición manual posterior vuelve OPERADOR la cantidad; cambiar de proveedor no conserva la del perfil anterior', async () => {
  const datos = segundaParaReview()
  const interpretacion = await interpretacionDeSegunda(datos)
  const { estado } = aplicar(estadoReview(datos), interpretacion)
  assert.equal(estado.resolucionCantidadDocumento.origen, 'PERFIL_LOCAL')
  assert.equal(cambiarSemanticaCantidadDocumento(estado, 'UNIDADES').resolucionCantidadDocumento.origen, 'OPERADOR')
  const otroProveedor = cambiarProveedorRevision(estado, { id: 999, semanticaCantidadDefault: null })
  assert.equal(otroProveedor.resolucionCantidadDocumento, null)
  const otroConDefault = cambiarProveedorRevision(estado, { id: 999, semanticaCantidadDefault: 'PACK' })
  assert.equal(otroConDefault.resolucionCantidadDocumento.origen, 'DEFAULT_PROVEEDOR')
})

test('paso 4: trazabilidad de la cantidad aprendida y sin la IA de cantidad cuando la aporta el perfil', async () => {
  const componente = await readFile(new URL('../src/components/documentos/SESComposicionArticulosWizard.jsx', import.meta.url), 'utf8')
  assert.match(componente, /resolucionCantidadDocumento\?\.origen === 'PERFIL_LOCAL'[\s\S]*?Cantidad cargada desde el perfil aprendido del proveedor/)
  const pagina = await readFile(new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url), 'utf8')
  assert.match(pagina, /estado\.resolucionCantidadDocumento\?\.origen !== RESOLUCION_CANTIDAD_ORIGENES\.PERFIL_LOCAL && panelEtapaIA\('CANTIDAD'\)/)
})

// ═══ Economía aprendida (paso «Precio de costo») ═══
// El perfil aporta la REGLA (y, si corresponde, la agrupación de descuentos derivada de esta factura);
// el costo lo calcula el evaluador SES con los datos de la factura actual. Procedencia PERFIL_LOCAL.
// Precedencia: DOCUMENTO_PERSISTIDO u OPERADOR > PERFIL_LOCAL > PROVEEDOR > sin regla.

const PRECIO_APRENDIDO = Object.freeze({
  version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'PRECIO/UNI', magnitudValor: 'UNITARIO_DOCUMENTAL' }],
})
const OTRA_REGLA_PRECIO = Object.freeze({
  version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'IMPORTE', magnitudValor: 'TOTAL_LINEA' }],
})
// La segunda factura como la evalúa SES: artículos asociados (combustible), Cantidad SES confirmada por
// el evaluador de cantidad y valores económicos observados de las columnas económicas.
const evaluarConSes = (estado) => {
  const datos = structuredClone(estado.datosDraft)
  for (const linea of datos.lineas) {
    linea.extraido.valoresEconomicosObservados = linea.extraido.valoresColumnasDetalleObservados
      .filter(({ ordenColumna }) => datos.estructuraColumnasEconomicas.some((columna) => columna.ordenColumna === ordenColumna))
    linea.resolucionArticulo = { estado: 'RESUELTO', articuloId: 7000 + linea.numeroLinea, codigoSes: 'SES', descripcionSes: 'SES', esCombustible: true, origenMatch: 'SELECCION_OPERADOR' }
    linea.resolucionCantidad = { estado: 'CONFIRMADA', cantidadSesPropuesta: `${linea.extraido.cantidad}.000000`, cantidadSesConfirmada: `${linea.extraido.cantidad}.000000`, origen: 'EVALUADOR', motivo: null }
  }
  datos.resolucionCantidadDocumento = { version: 2, semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null }
  const maestros = new Map(datos.lineas.map(({ numeroLinea }) => [7000 + numeroLinea, { hfsql_articulos_id: 7000 + numeroLinea, imp_interno_monto: '0.000000', alicuota_iva: '21.00' }]))
  return prepararResolucionesEconomicasConMaestros({ datos, reglasEconomicas: estado.reglasEconomicas, maestrosPorId: maestros })
}

test('economía aprendida (resultado real): la regla de precio llega validada, se materializa PERFIL_LOCAL y SES calcula con esta factura', async () => {
  const datos = segundaParaReview()
  const interpretacion = await interpretacionDeSegunda(datos)
  assert.deepEqual(interpretacion.economia, { precioCosto: PRECIO_APRENDIDO, agrupaciones: null, motivos: [] }, 'GET /revision la transporta')
  assert.equal(interpretacionPerfilValida(interpretacion, datos), true, 'el frontend la acepta')
  const base = estadoReview(datos)
  assert.equal(precioCostoPuedeAvanzar(base), false, 'sin el perfil falta definir el precio de costo')
  const { estado, economiaAplicada } = aplicar(base, interpretacion)
  assert.deepEqual(economiaAplicada, { agrupaciones: false, precioCosto: true })
  assert.equal(origenReglaEconomicaRevision(estado, 'PRECIO_COSTO'), ORIGENES_REGLA_ECONOMICA.PERFIL_LOCAL)
  assert.deepEqual(estado.reglasEconomicas.PRECIO_COSTO, PRECIO_APRENDIDO)
  assert.deepEqual(estado.reglasEconomicasTransitorias.PRECIO_COSTO, PRECIO_APRENDIDO, 'viaja al evaluador como cualquier regla vigente')
  // El paso de precio reconoce la configuración: columna PRECIO/UNI, «Por unidad impresa».
  const configuracion = crearConfiguracionPrecioFuncional(estado.reglasEconomicas.PRECIO_COSTO)
  assert.deepEqual([configuracion.reconocida, configuracion.precio.encabezado, configuracion.precio.magnitudValor], [true, 'PRECIO/UNI', 'UNITARIO_DOCUMENTAL'])
  assert.equal(descripcionReglaPrecio(estado.reglasEconomicas.PRECIO_COSTO).includes('PRECIO/UNI'), true)
  // Ningún importe inventado: hasta que SES evalúe no hay propuestas.
  assert.deepEqual(estado.propuestasEconomicas, [])
  // Las tributarias por columna también tienen procedencia de perfil.
  assert.deepEqual([origenReglaEconomicaRevision(estado, 'ICL'), origenReglaEconomicaRevision(estado, 'IDC')], ['PERFIL_LOCAL', 'PERFIL_LOCAL'])

  // Evaluación SES (el mismo evaluador del backend) con las reglas vigentes del estado.
  const propuestas = evaluarConSes(estado)
  assert.equal(propuestas.length, 3)
  assert.ok(propuestas.every(({ resolucionEconomica }) => resolucionEconomica.precioCosto.estado === 'PROPUESTA'))
  const precios = propuestas.map(({ resolucionEconomica }) => resolucionEconomica.precioCosto.valorUnitarioSesPropuesto)
  const impresos = datos.lineas.map((linea) => linea.extraido.valoresColumnasDetalleObservados.find(({ ordenColumna }) => ordenColumna === 3).valorDecimal)
  assert.deepEqual(precios.map(Number), impresos.map(Number), 'calculado con los precios impresos de ESTA factura')
  const evaluado = aplicarEvaluacionEconomicaRevision(estado, { reglasEconomicasTransitorias: estado.reglasEconomicasTransitorias, propuestasEconomicas: propuestas })
  assert.equal(precioCostoPuedeAvanzar(evaluado), true)
  assert.equal(origenReglaEconomicaRevision(evaluado, 'PRECIO_COSTO'), 'PERFIL_LOCAL', 'la evaluación automática no la vuelve del operador')
})

test('precedencia del precio de costo: documento persistido y operador no se reemplazan; un default del proveedor sí', async () => {
  const datos = segundaParaReview()
  const interpretacion = await interpretacionDeSegunda(datos)
  const sugerencias = { tipo: null, proveedor: null, lineas: [] }
  const persistida = crearEstadoRevision({ datos, sugerencias, reglasEconomicasDocumentales: { PRECIO_COSTO: OTRA_REGLA_PRECIO } })
  const conPersistida = aplicar(persistida, interpretacion)
  assert.equal(conPersistida.economiaAplicada.precioCosto, false)
  assert.deepEqual([conPersistida.estado.reglasEconomicas.PRECIO_COSTO, origenReglaEconomicaRevision(conPersistida.estado, 'PRECIO_COSTO')], [OTRA_REGLA_PRECIO, 'DOCUMENTO_PERSISTIDO'])

  const base = estadoReview(datos)
  const delOperador = aplicarEvaluacionEconomicaRevision(base, { reglasEconomicasTransitorias: { PRECIO_COSTO: OTRA_REGLA_PRECIO }, propuestasEconomicas: [] })
  const conOperador = aplicar(delOperador, interpretacion)
  assert.equal(conOperador.economiaAplicada.precioCosto, false)
  assert.deepEqual([conOperador.estado.reglasEconomicas.PRECIO_COSTO, origenReglaEconomicaRevision(conOperador.estado, 'PRECIO_COSTO')], [OTRA_REGLA_PRECIO, 'OPERADOR'])

  const conDefault = crearEstadoRevision({ datos, sugerencias, reglasEconomicasProveedor: { PRECIO_COSTO: OTRA_REGLA_PRECIO } })
  assert.equal(origenReglaEconomicaRevision(conDefault, 'PRECIO_COSTO'), 'PROVEEDOR')
  const conPerfil = aplicar(conDefault, interpretacion)
  assert.equal(conPerfil.economiaAplicada.precioCosto, true)
  assert.deepEqual([conPerfil.estado.reglasEconomicas.PRECIO_COSTO, origenReglaEconomicaRevision(conPerfil.estado, 'PRECIO_COSTO')], [PRECIO_APRENDIDO, 'PERFIL_LOCAL'])
})

test('una edición posterior del operador vuelve OPERADOR el precio; cambiar de proveedor descarta lo aprendido del anterior', async () => {
  const datos = segundaParaReview()
  const interpretacion = await interpretacionDeSegunda(datos)
  const { estado } = aplicar(estadoReview(datos), interpretacion)
  // Aunque el operador vuelva a confirmar la misma regla, pasa a ser suya.
  const confirmada = registrarEvaluacionPrecioOperador(estado, { reglasEconomicasTransitorias: estado.reglasEconomicasTransitorias, propuestasEconomicas: [] })
  assert.equal(origenReglaEconomicaRevision(confirmada, 'PRECIO_COSTO'), 'OPERADOR')
  const editada = registrarEvaluacionPrecioOperador(estado, {
    reglasEconomicasTransitorias: { ...estado.reglasEconomicasTransitorias, PRECIO_COSTO: OTRA_REGLA_PRECIO }, propuestasEconomicas: [],
  })
  assert.equal(origenReglaEconomicaRevision(editada, 'PRECIO_COSTO'), 'OPERADOR')
  // Cambio de proveedor: se van las reglas PERFIL_LOCAL (precio e ICL/IDC); una del operador se conserva.
  const otro = cambiarProveedorRevision(estado, { id: 999, semanticaCantidadDefault: null })
  assert.deepEqual([otro.reglasEconomicas.PRECIO_COSTO, otro.reglasEconomicasTransitorias, otro.reglasEconomicasPerfil], [undefined, {}, {}])
  const otroConOperador = cambiarProveedorRevision(editada, { id: 999, semanticaCantidadDefault: null })
  assert.deepEqual(otroConOperador.reglasEconomicasTransitorias.PRECIO_COSTO, OTRA_REGLA_PRECIO)
})

test('seguridad: una regla desconocida, incompleta o con referencias inexistentes no se acepta ni se aplica', async () => {
  const datos = segundaParaReview()
  const interpretacion = await interpretacionDeSegunda(datos)
  const conPrecio = (precioCosto, extra = {}) => ({ ...interpretacion, economia: { ...interpretacion.economia, precioCosto, ...extra } })
  for (const [nombre, invalida] of [
    ['token desconocido', conPrecio({ ...PRECIO_APRENDIDO, tokens: [{ tipo: 'FUNCION', encabezado: 'PRECIO/UNI' }] })],
    ['incompleta', conPrecio({ ...PRECIO_APRENDIDO, tokens: [...PRECIO_APRENDIDO.tokens, { tipo: 'OPERADOR', valor: '-' }] })],
    ['operador no permitido', conPrecio({ ...PRECIO_APRENDIDO, tokens: [...PRECIO_APRENDIDO.tokens, { tipo: 'OPERADOR', valor: '%' }, { tipo: 'CONSTANTE', valor: '2' }] })],
    ['magnitud no permitida', conPrecio({ ...PRECIO_APRENDIDO, tokens: [{ ...PRECIO_APRENDIDO.tokens[0], magnitudValor: 'POR_KILO' }] })],
    ['columna inexistente', conPrecio({ ...PRECIO_APRENDIDO, tokens: [{ ...PRECIO_APRENDIDO.tokens[0], encabezado: 'P. LISTA' }] })],
    ['versión no admitida', conPrecio({ ...PRECIO_APRENDIDO, version: 2 })],
    ['clave extra', conPrecio({ ...PRECIO_APRENDIDO, origen: 'PERFIL' })],
    ['descuento asociado sin agrupación', conPrecio({ ...PRECIO_APRENDIDO, tokens: [{ tipo: 'COLUMNA', encabezado: 'Descuento comercial asociado', magnitudValor: 'TOTAL_LINEA' }] })],
    ['economía con clave extra', { ...interpretacion, economia: { ...interpretacion.economia, reglas: {} } }],
    ['economía fuera de un perfil compatible', { ...interpretacion, estado: 'SIN_PERFIL_COMPATIBLE', origen: null, perfil: null, columnas: [] }],
  ]) {
    assert.equal(interpretacionPerfilValida(invalida, datos), false, nombre)
  }
  // Aunque llegara al estado, una regla incompleta no se aplica (nada se evalúa parcialmente).
  const { estado, economiaAplicada } = aplicar(estadoReview(datos), conPrecio({ ...PRECIO_APRENDIDO, tokens: [] }))
  assert.equal(economiaAplicada.precioCosto, false)
  assert.equal(estado.reglasEconomicas.PRECIO_COSTO, undefined)
})

test('agrupación de descuentos aprendida: se materializa con origen PERFIL y respalda la regla del descuento asociado', async () => {
  const sinCeldas = crearDocumento({ renglones: [articulo('6', '600.00'), concepto('-60.00'), articulo('3', '300.00'), concepto('-20.00')] })
  // Las celdas impresas de «Cant» e «Importe» (la columna que el perfil interpreta como NETO_LINEA).
  const datos = structuredClone(sinCeldas)
  for (const linea of datos.lineas) {
    for (const celda of linea.extraido.valoresColumnasDetalleObservados) {
      const valor = { 3: linea.extraido.cantidad, 10: linea.extraido.netoLinea }[celda.ordenColumna]
      if (valor != null) Object.assign(celda, { valorObservado: valor, valorDecimal: valor })
    }
  }
  const resultado = await crearResolvedorInterpretacionFactura({
    fuenteDocumento: { obtener: async () => null },
    fuenteLocal: { obtener: async () => ({ perfil: crearPerfilDescuentoSigueArticulo(), metadata: { perfilId: '7', revision: 2 } }) },
  }).resolver({ datos, pieIndependiente: true })
  const interpretacion = proyectarInterpretacionPerfilPublica({ resultado, datos })
  assert.equal(interpretacionPerfilValida(interpretacion, datos), true)
  const { estado, economiaAplicada } = aplicar(estadoReview(datos), interpretacion)
  assert.deepEqual(economiaAplicada, { agrupaciones: true, precioCosto: true })
  assert.deepEqual(estado.datosDraft.interpretacionDescuentosConfirmada, interpretacion.economia.agrupaciones)
  assert.ok(estado.datosDraft.interpretacionDescuentosConfirmada.grupos.every(({ origen }) => origen === 'PERFIL'))
  // Una agrupación ya existente en el documento no se reemplaza (y sin ella la regla no se aplica).
  const conAgrupacion = estadoReview({ ...datos, interpretacionDescuentosConfirmada: { version: 1, grupos: [] } })
  assert.equal(aplicar(conAgrupacion, interpretacion).economiaAplicada.agrupaciones, false)
  // Se reverifica sobre el borrador ya reinterpretado: sin neto impreso en la columna NETO_LINEA la
  // agrupación no se sostiene y no se aplica (ni la regla que depende de ella).
  const sinNeto = aplicar(estadoReview(sinCeldas), interpretacion)
  assert.deepEqual(sinNeto.economiaAplicada, { agrupaciones: false, precioCosto: false })
  assert.equal(sinNeto.estado.reglasEconomicas.PRECIO_COSTO, undefined)
})

test('página: evaluación automática por clave de insumos, procedencia visible y sin IA económica salvo una falla', async () => {
  const pagina = await readFile(new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url), 'utf8')
  const efecto = pagina.slice(pagina.indexOf('// Evaluación económica automática (SES)'), pagina.indexOf('// Asistencia contextual de IA'))
  assert.match(efecto, /const precioDelPerfil = origenReglaEconomicaRevision\(estado, 'PRECIO_COSTO'\) === ORIGENES_REGLA_ECONOMICA\.PERFIL_LOCAL/)
  assert.match(efecto, /if \(contexto\.articulos\.length !== articulos\.length\) return/, 'nunca una evaluación parcial')
  assert.match(efecto, /descuentos: construirInterpretacionDescuentosEconomia\(estado\)/)
  assert.match(efecto, /if \(evaluacionEconomicaAutomaticaRef\.current === key\) return/, 'una sola vez por clave')
  assert.doesNotMatch(efecto, /setDirty|setEconomiaModificada/, 'cargar el perfil no es una intervención manual')
  assert.match(pagina, /Precio de costo cargado desde el perfil aprendido del proveedor\./)
  assert.match(pagina, /\(origenReglaEconomicaRevision\(estado, 'PRECIO_COSTO'\) !== ORIGENES_REGLA_ECONOMICA\.PERFIL_LOCAL \|\| errorEvaluacionAutomatica !== ''\)\s*&& panelEtapaIA\('ECONOMIA'\)/)
  assert.match(pagina, /setEstado\(\(actual\) => registrarEvaluacionPrecioOperador\(actual, evaluacion\)\)/)
})

// ═══ Aislamiento por proveedor: cambiar de proveedor descarta TODO lo aprendido del anterior ═══
// Columnas, cantidad, agrupación y reglas económicas de procedencia PERFIL_LOCAL desaparecen; las
// decisiones del operador y del documento quedan; el perfil del nuevo proveedor no se aplica hasta que el
// backend lo confirme (GET /revision).
const PROVEEDOR_B = Object.freeze({ id: 999, semanticaCantidadDefault: null })
// Lo que hace la página al cambiar de proveedor: estado y decisiones de columnas juntos.
const cambiarAProveedorB = (estado, decisiones) => ({
  estado: cambiarProveedorRevision(estado, PROVEEDOR_B),
  decisiones: decisionesSinPerfilLocal(decisiones),
})
const sinPerfil = (estado) => ({ ...estado, perfilLocalAplicado: estado.perfilLocalAplicado ?? null })

test('aislamiento (regresión): perfil A aplicado → proveedor B queda exactamente como si el perfil nunca se hubiera aplicado', async () => {
  const datos = segundaParaReview()
  const interpretacion = await interpretacionDeSegunda(datos)
  const base = estadoReview(datos)
  const conPerfil = aplicar(base, interpretacion)
  // Perfil A: columnas, cantidad y economía con procedencia PERFIL_LOCAL.
  assert.deepEqual(Object.values(conPerfil.decisiones).map(({ origen }) => origen), Array(8).fill(ORIGEN_DECISION_PERFIL_LOCAL))
  assert.equal(conPerfil.estado.resolucionCantidadDocumento.origen, RESOLUCION_CANTIDAD_ORIGENES.PERFIL_LOCAL)
  assert.deepEqual(['PRECIO_COSTO', 'ICL', 'IDC'].map((destino) => origenReglaEconomicaRevision(conPerfil.estado, destino)), Array(3).fill('PERFIL_LOCAL'))
  assert.equal(columnasResueltasDesdePerfil(conPerfil.estado.datosDraft, conPerfil.decisiones), true)
  assert.equal(conPerfil.estado.perfilLocalAplicado.columnas.length, 8)

  const { estado, decisiones } = cambiarAProveedorB(conPerfil.estado, conPerfil.decisiones)
  // Equivalencia total con cambiar de proveedor sin haber aplicado el perfil: borrador (semánticas OCR,
  // campos de línea, confirmaciones), reglas, cantidad, evaluaciones y procedencias.
  assert.deepEqual(sinPerfil(estado), sinPerfil(cambiarProveedorRevision(base, PROVEEDOR_B)))
  assert.deepEqual(estado.datosDraft.estructuraColumnasDetalle, base.datosDraft.estructuraColumnasDetalle)
  assert.deepEqual(estado.datosDraft.estructuraColumnasEconomicas, base.datosDraft.estructuraColumnasEconomicas)
  assert.equal(Object.hasOwn(estado.datosDraft, 'interpretacionColumnasDetalleConfirmada'), false)
  // La evidencia observada no se alteró en ningún momento.
  assert.deepEqual(estado.datosDraft.lineas.map(({ extraido }) => extraido), datos.lineas.map(({ extraido }) => extraido))
  // Nada del perfil A: ni decisiones, ni reglas, ni cantidad, ni trazabilidad.
  assert.deepEqual(decisiones, {})
  assert.equal(preguntasColumnasDetalle(estado.datosDraft, decisiones).some(({ aprendida }) => aprendida), false)
  assert.deepEqual([estado.reglasEconomicasPerfil, estado.reglasEconomicasTransitorias, estado.perfilLocalAplicado], [{}, {}, null])
  assert.deepEqual(['PRECIO_COSTO', 'ICL', 'IDC'].map((destino) => origenReglaEconomicaRevision(estado, destino)), [null, null, null])
  assert.notEqual(estado.resolucionCantidadDocumento?.origen, RESOLUCION_CANTIDAD_ORIGENES.PERFIL_LOCAL)
  assert.deepEqual(estado.propuestasEconomicas, [])
  // El paso de columnas vuelve a quedar pendiente (ITC e IDC sin decidir) y la IA vuelve a ofrecerse.
  assert.equal(columnasDetallePuedenAvanzar(estado.datosDraft, decisiones), false)
  assert.equal(columnasResueltasDesdePerfil(estado.datosDraft, decisiones), false)
  // El perfil del proveedor B no se aplicó (no hay nada aprendido en el estado).
  assert.equal(JSON.stringify(estado).includes(ORIGEN_DECISION_PERFIL_LOCAL), false)
})

test('aislamiento: permanecen las decisiones del documento y del operador (incluida una columna aprendida que el operador retomó)', async () => {
  const datos = segundaParaReview()
  // Documento: %IVA confirmada y persistida.
  datos.interpretacionColumnasDetalleConfirmada = { version: 1, columnas: [{ ordenColumna: 5, semantica: 'IVA_ALICUOTA' }] }
  datos.estructuraColumnasDetalle[4].semantica = 'IVA_ALICUOTA'
  const interpretacion = await interpretacionDeSegunda(datos)
  let base = estadoReview(datos)
  // Operador (antes del perfil): IVA como importe de IVA.
  base = { ...base, datosDraft: reinterpretarColumnaDetalle(base.datosDraft, 6, 'IVA_IMPORTE') }
  const decisionesOperador = { ...reconstruirDecisionesTributariasPaso2({ datos: base.datosDraft, reglasEconomicas: base.reglasEconomicas }), 6: { semantica: 'IVA_IMPORTE' } }
  const conPerfil = aplicarInterpretacionPerfilRevision({ estado: base, decisiones: decisionesOperador, interpretacionPerfil: interpretacion })
  assert.deepEqual(conPerfil.omitidas, [5, 6], 'el perfil no pisa lo decidido')
  // Operador (después del perfil): retoma PRECIO/UNI, como hace la página al cambiar una semántica.
  let estado = registrarDecisionColumnaOperador(conPerfil.estado, 3)
  estado = { ...estado, datosDraft: reinterpretarColumnaDetalle(estado.datosDraft, 3, 'PRECIO_UNITARIO_FINAL') }
  const decisiones = { ...conPerfil.decisiones, 3: { semantica: 'PRECIO_UNITARIO_FINAL' } }

  const cambio = cambiarAProveedorB(estado, decisiones)
  assert.deepEqual(cambio.decisiones, {
    3: { semantica: 'PRECIO_UNITARIO_FINAL' }, 5: { semantica: 'IVA_ALICUOTA' }, 6: { semantica: 'IVA_IMPORTE' },
  }, 'operador (3, 6) y documento (5)')
  const semanticas = Object.fromEntries(cambio.estado.datosDraft.estructuraColumnasDetalle.map(({ ordenColumna, semantica }) => [ordenColumna, semantica]))
  assert.deepEqual(semanticas, { 1: null, 2: null, 3: 'PRECIO_UNITARIO_FINAL', 4: null, 5: 'IVA_ALICUOTA', 6: 'IVA_IMPORTE', 7: null, 8: null })
  assert.deepEqual(cambio.estado.datosDraft.interpretacionColumnasDetalleConfirmada.columnas.map(({ ordenColumna, semantica }) => [ordenColumna, semantica]),
    [[3, 'PRECIO_UNITARIO_FINAL'], [5, 'IVA_ALICUOTA'], [6, 'IVA_IMPORTE']])
  for (const [indice, linea] of cambio.estado.datosDraft.lineas.entries()) {
    const original = datos.lineas[indice].extraido
    assert.deepEqual(linea.extraido.valoresColumnasDetalleObservados, original.valoresColumnasDetalleObservados)
    assert.equal(linea.extraido.netoLinea, original.netoLinea)
    assert.equal(linea.extraido.precioUnitarioFinal, original.valoresColumnasDetalleObservados[2].valorDecimal, 'la decisión del operador sigue vigente')
  }
  // Columnas 4, 7 y 8 vuelven a su estado OCR; el paso queda pendiente por ITC e IDC.
  assert.deepEqual(cambio.estado.datosDraft.estructuraColumnasEconomicas.filter(({ ordenColumna }) => ordenColumna !== 3),
    base.datosDraft.estructuraColumnasEconomicas.filter(({ ordenColumna }) => ordenColumna !== 3))
  assert.equal(columnasDetallePuedenAvanzar(cambio.estado.datosDraft, cambio.decisiones), false)
  assert.deepEqual(preguntasColumnasDetalle(cambio.estado.datosDraft, cambio.decisiones)
    .filter(({ aceptada }) => aceptada).map(({ ordenColumna, origen }) => [ordenColumna, origen]), [[3, 'OPERADOR'], [5, 'OPERADOR'], [6, 'OPERADOR']])
})

test('aislamiento: una decisión tributaria del operador sobre una columna aprendida es suya y sobrevive al cambio de proveedor', async () => {
  const datos = segundaParaReview()
  const interpretacion = await interpretacionDeSegunda(datos)
  const conPerfil = aplicar(estadoReview(datos), interpretacion)
  const icl = conPerfil.decisiones[7].tributo
  // Lo que hace la página en cambiarTributoColumnaDetalle.
  const estado = registrarDecisionColumnaOperador(aplicarDecisionTributariaPaso2(conPerfil.estado, { ordenColumna: 7, ...icl }), 7, { tributo: true })
  const decisiones = { ...conPerfil.decisiones, 7: { semantica: 'TRIBUTO_LINEA', tributo: icl } }
  assert.equal(origenReglaEconomicaRevision(estado, icl.destino), 'OPERADOR')
  const cambio = cambiarAProveedorB(estado, decisiones)
  assert.deepEqual(Object.keys(cambio.decisiones), ['7'])
  assert.equal(cambio.estado.datosDraft.estructuraColumnasDetalle[6].semantica, 'TRIBUTO_LINEA')
  assert.deepEqual(Object.keys(cambio.estado.reglasEconomicasTransitorias), [icl.destino])
  assert.equal(origenReglaEconomicaRevision(cambio.estado, icl.destino), 'OPERADOR')
  assert.equal(origenReglaEconomicaRevision(cambio.estado, 'IDC'), null, 'la otra tributaria aprendida se descarta')
})

test('aislamiento: la agrupación de descuentos aprendida se descarta; una corregida por el operador queda', async () => {
  const sinCeldas = crearDocumento({ renglones: [articulo('6', '600.00'), concepto('-60.00'), articulo('3', '300.00'), concepto('-20.00')] })
  const datos = structuredClone(sinCeldas)
  for (const linea of datos.lineas) {
    for (const celda of linea.extraido.valoresColumnasDetalleObservados) {
      const valor = { 3: linea.extraido.cantidad, 10: linea.extraido.netoLinea }[celda.ordenColumna]
      if (valor != null) Object.assign(celda, { valorObservado: valor, valorDecimal: valor })
    }
  }
  const resultado = await crearResolvedorInterpretacionFactura({
    fuenteDocumento: { obtener: async () => null },
    fuenteLocal: { obtener: async () => ({ perfil: crearPerfilDescuentoSigueArticulo(), metadata: { perfilId: '7', revision: 2 } }) },
  }).resolver({ datos, pieIndependiente: true })
  const interpretacion = proyectarInterpretacionPerfilPublica({ resultado, datos })
  const base = estadoReview(datos)
  const conPerfil = aplicar(base, interpretacion)
  assert.deepEqual(conPerfil.economiaAplicada, { agrupaciones: true, precioCosto: true })
  const cambio = cambiarAProveedorB(conPerfil.estado, conPerfil.decisiones)
  assert.deepEqual(sinPerfil(cambio.estado), sinPerfil(cambiarProveedorRevision(base, PROVEEDOR_B)))
  assert.equal(Object.hasOwn(cambio.estado.datosDraft, 'interpretacionDescuentosConfirmada'), false)
  // El operador corrigió la agrupación (sólo el primer artículo): es suya y queda.
  const corregida = { version: 1, grupos: [{ ...conPerfil.estado.datosDraft.interpretacionDescuentosConfirmada.grupos[0], origen: 'OPERADOR' }] }
  const conCorreccion = { ...conPerfil.estado, datosDraft: { ...conPerfil.estado.datosDraft, interpretacionDescuentosConfirmada: corregida } }
  assert.deepEqual(cambiarProveedorRevision(conCorreccion, PROVEEDOR_B).datosDraft.interpretacionDescuentosConfirmada, corregida)
})

test('aislamiento: sin perfil aplicado el cambio de proveedor no cambia de comportamiento', () => {
  const base = estadoReview(segundaParaReview())
  assert.equal(descartarPerfilLocalRevision(base), base, 'misma referencia: nada que descartar')
  const decisiones = { 6: { semantica: 'IVA_IMPORTE' } }
  assert.equal(decisionesSinPerfilLocal(decisiones), decisiones)
})

test('página: el cambio de proveedor sincroniza decisiones, trazabilidad, IA y evaluación automática', async () => {
  const pagina = await readFile(new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url), 'utf8')
  const cambiar = pagina.slice(pagina.indexOf('const cambiarProveedor = (proveedor) => {'), pagina.indexOf('const refrescarEvidenciaPersistida'))
  assert.match(cambiar, /setEstado\(\(actual\) => cambiarProveedorRevision\(actual, proveedorParaSelector\(proveedor\)\)\)/)
  assert.match(cambiar, /setColumnasDetalleOverrides\(\(actual\) => decisionesSinPerfilLocal\(actual\)\)/)
  assert.match(cambiar, /setPerfilColumnasAplicado\(null\)/)
  assert.match(cambiar, /setErrorEvaluacionAutomatica\(''\)/)
  assert.doesNotMatch(cambiar, /setColumnasDetalleOverrides\(\{\}\)|cargarRevision\(/, 'no vacía todo ni recarga')
  // Salvaguarda para cualquier otro camino que descarte el perfil en el estado.
  assert.match(pagina, /const perfilLocalDescartado = estado != null && estado\.perfilLocalAplicado == null/)
  assert.match(pagina, /if \(!perfilLocalDescartado\) return\s+setColumnasDetalleOverrides\(\(actual\) => decisionesSinPerfilLocal\(actual\)\)\s+setPerfilColumnasAplicado\(null\)/)
  // Las ediciones del operador retoman la columna (un cambio de proveedor ya no la revierte).
  assert.match(pagina, /const actual = registrarDecisionColumnaOperador\(anterior, ordenColumna\)/)
  assert.match(pagina, /registrarDecisionColumnaOperador\(aplicarDecisionTributariaPaso2\(actual, \{[\s\S]*?\}\), ordenColumna, \{ tributo: true \}\)/)
  // El perfil sólo se aplica con lo que confirmó el backend al cargar la revisión.
  assert.equal(pagina.split('aplicarInterpretacionPerfilRevision({').length, 2)
  const carga = pagina.slice(pagina.indexOf('const cargarRevision = useCallback'), pagina.indexOf('const cambiarProveedor = (proveedor) => {'))
  assert.match(carga, /aplicarInterpretacionPerfilRevision\(\{[\s\S]*interpretacionPerfil: resultado\.interpretacionPerfil/)
  // La trazabilidad y el ocultamiento de la IA se derivan de las decisiones y procedencias vigentes.
  assert.match(pagina, /\{perfilColumnasAplicado != null && \(/)
  assert.match(pagina, /!columnasResueltasDesdePerfil\(estado\.datosDraft, columnasDetalleOverrides\) && panelEtapaIA\('COLUMNAS'\)/)
  assert.match(pagina, /origenReglaEconomicaRevision\(estado, 'PRECIO_COSTO'\) !== ORIGENES_REGLA_ECONOMICA\.PERFIL_LOCAL \|\| errorEvaluacionAutomatica !== ''/)
})
