import assert from 'node:assert/strict'
import test from 'node:test'

import { crearRevisionDocumentoComprasService } from '../src/services/revisionDocumentoComprasService.js'
import {
  ESQUEMAS_ETAPA,
  INSTRUCCIONES_ETAPA,
  crearServicioInterpretacionEtapas,
} from '../src/services/interpretacionEtapasReviewService.js'
import { huellaEvidenciaRenglon } from '../src/utils/clasificacionRenglonesConfirmada.js'
import { OPENAI_ETAPAS_REASONING_EFFORT } from '../src/config/openaiEtapasConfig.js'
import { CASOS_INTEGRALES, construirDocumentoIntegral } from './helpers/interpretacionIntegralFixtures.mjs'

// IA por etapas de Review V2 con RESPUESTAS SIMULADAS. Validan contratos, contexto enviado, cálculo
// y verificación SES, contradicciones y ausencia de escrituras. NO prueban la capacidad de
// inferencia de la IA: eso sólo lo prueba una inferencia real.

const DOC = '55555555-5555-4555-8555-555555555555'
const EMPRESA = '603a6243-4c30-469d-a321-0f06fa0dbe7f'

const crearDb = (datos, maestros = []) => {
  const escrituras = []
  const escribir = (nombre) => async () => { escrituras.push(nombre); throw new Error(`escritura ${nombre}`) }
  return {
    escrituras,
    compras_documentos: {
      findUnique: async () => ({ id: DOC, estado: 'PENDIENTE', datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2', updated_at: new Date('2026-10-14T10:00:00Z') }),
      update: escribir('documento.update'), updateMany: escribir('documento.updateMany'),
    },
    compras_proveedores: { findFirst: async ({ where }) => (where.id === 7 ? { id: 7 } : null), update: escribir('proveedor.update') },
    compras_articulos_cache: { findMany: async () => maestros },
    compras_tributos_mapeo_proveedor: { findFirst: async () => null, upsert: escribir('mapeoTributario.upsert') },
    compras_interpretacion_economica_proveedor: { findMany: async () => [], create: escribir('regla.create') },
  }
}

const servicio = ({ respuesta, consultas = [], habilitada = true }) => crearRevisionDocumentoComprasService({
  empresaHabilitadaIA: () => habilitada,
  registrarIA: () => {},
  cargarTiposIva: async () => [{ ivaTiposID: 5, alicuota: '21.00' }],
  interpretacionEtapas: {
    consultarIA: async (argumentos) => {
      consultas.push(structuredClone(argumentos))
      return { respuesta: structuredClone(respuesta), metadatos: { modelo: 'simulado', razonamiento: 'medium', duracionMs: 1 } }
    },
  },
})

const payload = (etapa, { articulos, clasificacionRenglones = [], columnas = null, cantidad = null }) => ({
  etapa, proveedorId: 7, articulos, clasificacionRenglones, columnas, cantidad,
})
const interpretar = (svc, db, cuerpo) => svc.interpretarEtapa({ db, id: DOC, payload: cuerpo, empresaId: EMPRESA, usuarioId: 'u', windevApiUrl: 'http://windev.test/' })

const caso = CASOS_INTEGRALES.precioMenosImpuestoInterno
const COLUMNAS_CONFIRMADAS = [
  { ordenColumna: 1, semantica: 'CANTIDAD', tributo: null },
  { ordenColumna: 2, semantica: 'DESCRIPCION', tributo: null },
  { ordenColumna: 3, semantica: 'PRECIO_UNITARIO_LISTA', tributo: null },
  { ordenColumna: 4, semantica: 'TRIBUTO_LINEA', tributo: { destino: 'IMP_INTERNO', magnitud: 'UNITARIO_DOCUMENTAL' } },
  { ordenColumna: 5, semantica: 'NETO_LINEA', tributo: null },
]
const respuestaColumnas = (cambios = {}) => ({
  estado: 'RESUELTO',
  requiereOperador: false,
  columnas: COLUMNAS_CONFIRMADAS.map((columna) => ({
    ...columna,
    tributo: columna.tributo,
    explicacion: `Columna ${columna.ordenColumna}: relación con el neto impreso.`,
  })),
  ambiguedades: [],
  ...cambios,
})

// ═════════════ Contratos de la llamada ═════════════
test('cada etapa tiene instrucciones acotadas y un esquema estricto propio', () => {
  for (const etapa of ['COLUMNAS', 'CANTIDAD', 'ECONOMIA', 'PIE']) {
    assert.equal(ESQUEMAS_ETAPA[etapa].additionalProperties, false, etapa)
    assert.ok(INSTRUCCIONES_ETAPA[etapa].includes('Pregunta:'), etapa)
  }
  assert.match(INSTRUCCIONES_ETAPA.COLUMNAS, /no prejuzga si incluye impuestos/)
  assert.match(INSTRUCCIONES_ETAPA.ECONOMIA, /sin ningún impuesto/)
  assert.deepEqual(Object.keys(ESQUEMAS_ETAPA.ECONOMIA.properties).sort(),
    ['ambiguedades', 'estado', 'explicacion', 'icl', 'idc', 'impInterno', 'precioCosto', 'renglonesNoArticulo', 'requiereOperador'])
})

test('la llamada real usa el modelo y el esfuerzo de la etapa, sin almacenamiento ni reintentos', async () => {
  const llamadas = []
  const etapas = crearServicioInterpretacionEtapas({
    obtenerConfig: (etapa) => ({ apiKey: 'k', model: 'modelo-x', reasoningEffort: OPENAI_ETAPAS_REASONING_EFFORT[etapa], maxOutputTokens: 10, timeoutMs: 1, transporteTimeoutMs: 1 }),
    crearCliente: () => ({
      responses: {
        create: (parametros) => {
          llamadas.push(parametros)
          const final = { status: 'completed', output_text: JSON.stringify(respuestaColumnas()) }
          return { withResponse: async () => ({ request_id: 'req_1', data: (async function* () { yield { type: 'response.completed', response: final } })() }) }
        },
      },
    }),
  })
  const resultado = await etapas.consultarIA({ etapa: 'COLUMNAS', evidencia: { etapa: 'COLUMNAS' } })
  assert.equal(resultado.respuesta.estado, 'RESUELTO')
  assert.equal(llamadas.length, 1)
  assert.equal(llamadas[0].store, false)
  assert.equal(llamadas[0].stream, true)
  assert.deepEqual(OPENAI_ETAPAS_REASONING_EFFORT, { COLUMNAS: 'high', CANTIDAD: 'high', ECONOMIA: 'high', PIE: 'high' }, 'primera validación real: alto en las cuatro etapas')
  assert.deepEqual(llamadas[0].reasoning, { effort: 'high' })
  assert.equal(llamadas[0].text.format.strict, true)
  assert.equal(llamadas[0].text.format.name, 'review_etapa_columnas_v1')
})

// ═════════════ Etapa de columnas ═════════════
test('columnas: contexto separado (evidencia, maestros, decisiones), propuesta verificada y cero escrituras', async () => {
  const datos = await caso.documento()
  const db = crearDb(datos)
  const consultas = []
  const resultado = await interpretar(servicio({ respuesta: respuestaColumnas(), consultas }), db,
    payload('COLUMNAS', { articulos: caso.articulos }))
  assert.equal(resultado.estado, 'VERIFICADA', JSON.stringify(resultado.pendientes))
  assert.deepEqual(resultado.propuesta.columnas.find((c) => c.ordenColumna === 4).tributo, { destino: 'IMP_INTERNO', magnitud: 'UNITARIO_DOCUMENTAL' })
  assert.equal(resultado.explicaciones.length, 5)
  assert.deepEqual(db.escrituras, [])

  const evidencia = consultas[0].evidencia
  assert.deepEqual(Object.keys(evidencia).sort(), ['contextoSES', 'datosMaestros', 'decisionesOperador', 'etapa', 'evidenciaDocumental'])
  assert.ok(evidencia.evidenciaDocumental.pie, 'la evidencia incluye el pie')
  assert.equal(evidencia.datosMaestros[0].esCombustible, false)
  assert.equal(JSON.stringify(evidencia).includes('"articuloId"'), false, 'sin IDs locales')
  assert.equal(JSON.stringify(evidencia).includes('semanticaOcr'), false)
  assert.deepEqual(evidencia.decisionesOperador.renglones, [{ numeroLinea: 1, asociadoAArticuloSes: true, reclasificadoPorOperador: false }])
  assert.equal(Object.hasOwn(evidencia.decisionesOperador, 'columnas'), false, 'no hay columnas confirmadas todavía')
  assert.ok(evidencia.contextoSES.reglas.some((regla) => regla.startsWith('Costo unitario SES')))
})

test('stream: el resultado final pasa por los mismos validadores de SES y da el mismo resultado', async () => {
  const datos = await caso.documento()
  const directo = await interpretar(servicio({ respuesta: respuestaColumnas() }), crearDb(datos), payload('COLUMNAS', { articulos: caso.articulos }))
  const final = { status: 'completed', model: 'simulado', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(respuestaColumnas()) }] }] }
  const transmitido = crearRevisionDocumentoComprasService({
    empresaHabilitadaIA: () => true,
    registrarIA: () => {},
    cargarTiposIva: async () => [],
    interpretacionEtapas: crearServicioInterpretacionEtapas({
      obtenerConfig: () => ({ apiKey: 'k', model: 'simulado', reasoningEffort: 'high', maxOutputTokens: 10, timeoutMs: 600_000, transporteTimeoutMs: 660_000 }),
      crearCliente: () => ({
        responses: {
          create: () => ({
            withResponse: async () => ({
              request_id: 'req_1',
              data: (async function* () {
                yield { type: 'response.output_text.delta', delta: '{"estado"' }
                yield { type: 'response.completed', response: final }
              })(),
            }),
          }),
        },
        cerrar: async () => {},
      }),
    }),
  })
  const resultado = await interpretar(transmitido, crearDb(datos), payload('COLUMNAS', { articulos: caso.articulos }))
  const sinMetadatos = ({ metadatos: _metadatos, ...resto }) => resto
  assert.equal(resultado.estado, 'VERIFICADA')
  assert.deepEqual(sinMetadatos(resultado), sinMetadatos(directo))
})

test('columnas: una magnitud que depende de la conversión queda pendiente para la etapa económica', async () => {
  const datos = await caso.documento()
  const respuesta = respuestaColumnas()
  respuesta.columnas[3].tributo = { destino: 'IMP_INTERNO', magnitud: 'PENDIENTE_CONVERSION' }
  const resultado = await interpretar(servicio({ respuesta }), crearDb(datos), payload('COLUMNAS', { articulos: caso.articulos }))
  assert.equal(resultado.estado, 'CON_PENDIENTES')
  assert.deepEqual(resultado.pendientes.map((p) => p.codigo), ['MAGNITUD_PENDIENTE_CONVERSION'])
  assert.deepEqual(resultado.propuesta.columnas[3].tributo, { destino: 'IMP_INTERNO', magnitud: null })
})

test('columnas: contradice lo confirmado → se señala; tributo ICL sin combustibles → pendiente; incoherencia → no aplicable', async () => {
  const datos = await caso.documento()
  const respuesta = respuestaColumnas()
  respuesta.columnas[2].semantica = 'NETO_LINEA'
  respuesta.columnas[3].tributo = { destino: 'ICL', magnitud: 'TOTAL_LINEA' }
  const resultado = await interpretar(servicio({ respuesta }), crearDb(datos), payload('COLUMNAS', {
    articulos: caso.articulos, columnas: [COLUMNAS_CONFIRMADAS[2]],
  }))
  assert.equal(resultado.estado, 'CON_PENDIENTES')
  assert.ok(resultado.contradicciones.some((c) => c.codigo === 'CONTRADICE_COLUMNA_CONFIRMADA' && c.columnas[0] === 3))
  assert.ok(resultado.pendientes.some((p) => p.codigo === 'TRIBUTO_SIN_ARTICULOS_APLICABLES'))

  const incompleta = respuestaColumnas({ columnas: respuestaColumnas().columnas.slice(0, 4) })
  const sinDecision = await interpretar(servicio({ respuesta: incompleta }), crearDb(datos), payload('COLUMNAS', { articulos: caso.articulos }))
  assert.equal(sinDecision.estado, 'NO_APLICABLE')
  assert.equal(sinDecision.propuesta, null)
  assert.ok(sinDecision.incoherencias.some((i) => i.codigo === 'COLUMNA_SIN_DECISION'))
})

test('columnas: ambigüedades útiles se conservan para el operador', async () => {
  const datos = await caso.documento()
  const respuesta = respuestaColumnas({ estado: 'PARCIAL', ambiguedades: [{ ordenColumna: 3, descripcion: 'El precio podría incluir el impuesto interno: PRECIO − IMP INT explica el neto.' }] })
  const resultado = await interpretar(servicio({ respuesta }), crearDb(datos), payload('COLUMNAS', { articulos: caso.articulos }))
  assert.equal(resultado.estado, 'CON_PENDIENTES')
  assert.deepEqual(resultado.ambiguedades, [{ referencia: 3, descripcion: 'El precio podría incluir el impuesto interno: PRECIO − IMP INT explica el neto.' }])
})

// ═════════════ Etapa de cantidad y presentación ═════════════
test('cantidad: requiere columnas confirmadas; SES calcula la Cantidad SES por presentación con la columna o el maestro', async () => {
  const casoPresentacion = CASOS_INTEGRALES.cantidadPorPresentacion
  const datos = await casoPresentacion.documento()
  const columnas = [
    { ordenColumna: 1, semantica: 'CANTIDAD', tributo: null }, { ordenColumna: 2, semantica: 'UNIDADES_POR_PRESENTACION', tributo: null },
    { ordenColumna: 3, semantica: 'DESCRIPCION', tributo: null }, { ordenColumna: 4, semantica: 'PRECIO_UNITARIO_LISTA', tributo: null },
    { ordenColumna: 5, semantica: 'TRIBUTO_LINEA', tributo: { destino: 'IMP_INTERNO', magnitud: 'UNITARIO_SES' } },
    { ordenColumna: 6, semantica: 'NETO_LINEA', tributo: null },
  ]
  await assert.rejects(interpretar(servicio({ respuesta: {} }), crearDb(datos), payload('CANTIDAD', { articulos: casoPresentacion.articulos })),
    (error) => error.status === 400 && /columnas/.test(error.message))
  const respuesta = {
    estado: 'RESUELTO', requiereOperador: false, semanticaCantidad: 'PRESENTACION', ordenColumnaUnidadesPorPresentacion: 2,
    explicacion: 'La cantidad está en bultos; UxB indica las unidades por bulto.',
    renglones: [{ numeroLinea: 1, explicacion: '1 bulto × 10', datoFaltante: null }, { numeroLinea: 2, explicacion: '2 bultos × 12', datoFaltante: null }],
    ambiguedades: [],
  }
  const consultas = []
  const resultado = await interpretar(servicio({ respuesta, consultas }), crearDb(datos), payload('CANTIDAD', { articulos: casoPresentacion.articulos, columnas }))
  assert.equal(resultado.estado, 'VERIFICADA', JSON.stringify(resultado))
  assert.deepEqual(resultado.propuesta.resolucionCantidadDocumento, { version: 2, semanticaCantidad: 'PRESENTACION', ordenColumnaUnidadesPorPresentacion: 2 })
  assert.deepEqual(resultado.calculos.lineas.map((l) => [l.numeroLinea, l.cantidadImpresa, l.unidadesPorPresentacion, l.origenUnidades, l.cantidadSes]),
    [[1, '1', '10.000000', 'COLUMNA_DOCUMENTO', '10.000000'], [2, '2', '12.000000', 'COLUMNA_DOCUMENTO', '24.000000']])
  assert.equal(consultas[0].evidencia.decisionesOperador.columnas.length, 6, 'recibe las columnas confirmadas')

  // Sin columna: las unidades por presentación salen del maestro del proveedor; si faltan, se nombra el dato.
  const sinColumna = { ...respuesta, ordenColumnaUnidadesPorPresentacion: null, renglones: [{ numeroLinea: 2, explicacion: 'x', datoFaltante: 'PackCompra del artículo' }] }
  const articulos = [{ ...casoPresentacion.articulos[0], unidadesPorPresentacion: '6.000000' }, casoPresentacion.articulos[1]]
  const maestro = await interpretar(servicio({ respuesta: sinColumna }), crearDb(datos), payload('CANTIDAD', { articulos, columnas }))
  assert.deepEqual(maestro.calculos.lineas.map((l) => [l.origenUnidades, l.cantidadSes]), [['MAESTRO_PROVEEDOR_ARTICULO', '6.000000'], [null, null]])
  const faltante = maestro.pendientes.find((p) => p.codigo === 'UNIDADES_POR_PRESENTACION_NO_DISPONIBLES')
  assert.deepEqual(faltante.renglones, [2])
  assert.match(faltante.mensaje, /PackCompra del artículo/)
})

// ═════════════ Etapa económica ═════════════
const respuestaEconomia = (cambios = {}) => ({
  estado: 'RESUELTO',
  requiereOperador: false,
  precioCosto: { estado: 'PROPUESTA', tokens: [{ tipo: 'COLUMNA', ordenColumna: 3, magnitud: 'UNITARIO_DOCUMENTAL' }, { tipo: 'OPERADOR', valor: '-' }, { tipo: 'COLUMNA', ordenColumna: 4, magnitud: 'UNITARIO_DOCUMENTAL' }] },
  impInterno: { estado: 'COLUMNA', ordenColumna: 4, magnitud: 'UNITARIO_DOCUMENTAL' },
  icl: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
  idc: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
  renglonesNoArticulo: [],
  explicacion: 'El precio impreso incluye el impuesto interno.',
  ambiguedades: [],
  ...cambios,
})
const cantidadConfirmada = { semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null, lineas: [{ numeroLinea: 1, cantidadSes: '6.000000' }] }

test('economía: SES calcula el costo sin impuestos con la regla propuesta, concilia y no escribe', async () => {
  const datos = await caso.documento()
  const db = crearDb(datos, caso.maestros)
  const consultas = []
  const resultado = await interpretar(servicio({ respuesta: respuestaEconomia(), consultas }), db,
    payload('ECONOMIA', { articulos: caso.articulos, columnas: COLUMNAS_CONFIRMADAS, cantidad: cantidadConfirmada }))
  assert.equal(resultado.estado, 'VERIFICADA', JSON.stringify(resultado.pendientes.concat(resultado.contradicciones)))
  const costo = resultado.calculos.propuestasEconomicas.find((p) => p.numeroLinea === 1).resolucionEconomica.precioCosto
  assert.equal(costo.valorUnitarioSesPropuesto, '1000.000000', '1200 − 200: sin impuesto interno')
  assert.equal(resultado.calculos.conciliacionEconomica.estado, 'CONCILIADA')
  assert.ok(resultado.propuesta.reglasEconomicas.PRECIO_COSTO)
  assert.deepEqual(db.escrituras, [])
  assert.equal(consultas[0].evidencia.decisionesOperador.cantidad.cantidadSesPorRenglon[0].cantidadSes, '6.000000')
})

test('economía: contradecir un tributo confirmado o una fórmula que no explica el neto queda pendiente', async () => {
  const datos = await caso.documento()
  const resultado = await interpretar(servicio({ respuesta: respuestaEconomia({
    precioCosto: { estado: 'PROPUESTA', tokens: [{ tipo: 'COLUMNA', ordenColumna: 3, magnitud: 'UNITARIO_DOCUMENTAL' }] },
    impInterno: { estado: 'COLUMNA', ordenColumna: 4, magnitud: 'TOTAL_LINEA' },
  }) }), crearDb(datos, caso.maestros), payload('ECONOMIA', { articulos: caso.articulos, columnas: COLUMNAS_CONFIRMADAS, cantidad: cantidadConfirmada }))
  assert.equal(resultado.estado, 'CON_PENDIENTES')
  assert.ok(resultado.contradicciones.some((c) => c.codigo === 'CONTRADICE_TRIBUTO_CONFIRMADO'))
})

test('economía: un renglón marcado como concepto por el operador se interpreta como concepto; la IA no puede tratar un artículo como no artículo', async () => {
  const datos = await construirDocumentoIntegral({
    columnas: [
      { orden: 1, encabezado: 'CANT', economica: false, semanticaOcr: 'CANTIDAD' }, { orden: 2, encabezado: 'DESCRIPCION', economica: false, semanticaOcr: 'DESCRIPCION' },
      { orden: 3, encabezado: 'PRECIO', economica: true, semanticaOcr: 'PRECIO_UNITARIO_LISTA' }, { orden: 4, encabezado: 'IMPORTE', economica: true, semanticaOcr: 'NETO_LINEA' },
    ],
    lineas: [
      { numeroLinea: 1, tipo: 'ARTICULO', descripcion: 'Producto', cantidad: '2', neto: '200.00', celdas: { 1: '2', 2: 'Producto', 3: '100.00', 4: '200.00' } },
      { numeroLinea: 2, tipo: 'ARTICULO', descripcion: 'Servicio logístico', cantidad: '1', neto: '50.00', celdas: { 1: '1', 2: 'Servicio logístico', 3: '50.00', 4: '50.00' } },
    ],
    neto: '250.00', iva: '52.50', total: '302.50',
  })
  const columnas = [
    { ordenColumna: 1, semantica: 'CANTIDAD', tributo: null }, { ordenColumna: 2, semantica: 'DESCRIPCION', tributo: null },
    { ordenColumna: 3, semantica: 'PRECIO_UNITARIO_LISTA', tributo: null }, { ordenColumna: 4, semantica: 'NETO_LINEA', tributo: null },
  ]
  const articulos = [{ numeroLinea: 1, articuloId: 101, esCombustible: false, packVenta: '1.000000', unidadesPorPresentacion: null }]
  const clasificacionRenglones = [{ numeroLinea: 2, tipoLinea: 'CONCEPTO', huellaEvidencia: huellaEvidenciaRenglon(datos.lineas[1]) }]
  const cantidad = { semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null, lineas: [{ numeroLinea: 1, cantidadSes: '2.000000' }] }
  const base = {
    precioCosto: { estado: 'PROPUESTA', tokens: [{ tipo: 'COLUMNA', ordenColumna: 4, magnitud: 'TOTAL_LINEA' }] },
    impInterno: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
  }
  const consultas = []
  const resultado = await interpretar(servicio({
    respuesta: respuestaEconomia({ ...base, renglonesNoArticulo: [{ numeroLinea: 2, rol: 'CONCEPTO', articuloAsociado: null, alicuotaIva: null, explicacion: 'Cargo de flete independiente.' }] }),
    consultas,
  }), crearDb(datos, caso.maestros), payload('ECONOMIA', { articulos, clasificacionRenglones, columnas, cantidad }))
  assert.deepEqual(resultado.propuesta.roles, [{ numeroLinea: 2, rol: 'CONCEPTO', articuloAsociado: null }])
  assert.deepEqual(consultas[0].evidencia.decisionesOperador.renglones[1], { numeroLinea: 2, asociadoAArticuloSes: false, reclasificadoPorOperador: true })
  assert.ok(resultado.explicaciones.some((e) => e.numeroLinea === 2 && /flete/.test(e.texto)))

  const contradice = await interpretar(servicio({
    respuesta: respuestaEconomia({ ...base, renglonesNoArticulo: [
      { numeroLinea: 1, rol: 'CONCEPTO', articuloAsociado: null, alicuotaIva: null, explicacion: 'x' },
      { numeroLinea: 2, rol: 'CONCEPTO', articuloAsociado: null, alicuotaIva: null, explicacion: 'y' },
    ] }),
  }), crearDb(datos, caso.maestros), payload('ECONOMIA', { articulos, clasificacionRenglones, columnas, cantidad }))
  assert.ok(contradice.contradicciones.some((c) => c.codigo === 'CONTRADICE_ARTICULO_ASOCIADO'))

  // Huella obsoleta: la evidencia del renglón marcado cambió.
  await assert.rejects(interpretar(servicio({ respuesta: respuestaEconomia(base) }), crearDb(datos, caso.maestros),
    payload('ECONOMIA', { articulos, clasificacionRenglones: [{ numeroLinea: 2, tipoLinea: 'CONCEPTO', huellaEvidencia: 'a'.repeat(64) }], columnas, cantidad })),
  (error) => error.status === 400 && /evidencia/.test(error.message))
})

// ═════════════ Etapa de pie: una decisión semántica por importe impreso ═════════════
test('pie: IA propone etiquetas y efecto; SES vincula conceptos y resuelve el tributo con el mapping local', async () => {
  const datos = await caso.documento()
  const db = crearDb(datos)
  db.compras_tributos_mapeo_proveedor.findFirst = async ({ where }) => (
    where.tributo_logico === 'C_PERC_IIBB'
      ? { tributos_subtabla_id: 6, tributos_roles_id: 2 }
      : null
  )
  const respuesta = {
    estado: 'RESUELTO',
    requiereOperador: false,
    conceptos: [{
      claveConcepto: 'tributosGlobalesExtraidos:0', clasificacion: 'TRIBUTO', conceptoEstructural: null,
      etiquetaSemantica: 'Percepción IIBB PERC IIBB', efecto: 'SUMA_AL_TOTAL',
      explicacion: 'Es una percepción identificada en el pie y forma parte del total.',
    }],
    apariciones: [
      { orden: 1, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_GRAVADO', claveConcepto: null, explicacion: 'Subtotal neto.' },
      { orden: 2, clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, claveConcepto: null, explicacion: 'Subtotal auxiliar.' },
      { orden: 3, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'IVA_TOTAL', claveConcepto: 'ESTRUCTURAL:IVA_TOTAL', explicacion: 'IVA total.' },
      { orden: 4, clasificacion: 'TRIBUTO', conceptoEstructural: null, claveConcepto: 'tributosGlobalesExtraidos:0', explicacion: 'Percepción impresa.' },
      { orden: 5, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', claveConcepto: null, explicacion: 'Total final.' },
    ],
    ambiguedades: [],
  }
  const resultado = await interpretar(servicio({ respuesta }), db,
    payload('PIE', { articulos: caso.articulos, columnas: COLUMNAS_CONFIRMADAS, cantidad: cantidadConfirmada }))
  assert.equal(resultado.estado, 'VERIFICADA', JSON.stringify(resultado))
  assert.equal(resultado.propuesta.tarjetas.find((item) => item.orden === 4).etiquetaSemantica, 'Percepción IIBB PERC IIBB')
  assert.equal(resultado.propuesta.tarjetas.find((item) => item.orden === 4).efecto, 'SUMA_AL_TOTAL')
  assert.deepEqual(resultado.propuesta.resolucionesPieFactura.find((item) => item.claveConcepto === 'tributosGlobalesExtraidos:0'), {
    claveConcepto: 'tributosGlobalesExtraidos:0', conceptoEstructural: null, tipoResolucion: 'TRIBUTO_SES',
    tributoSesId: 6, tributosRolesID: 2,
  })
  assert.equal(resultado.propuesta.interpretacionPieObservadoConfirmada.conceptos.length, 5)
  assert.deepEqual(db.escrituras, [])
})

// ═════════════ Habilitación y respuesta inválida ═════════════
test('sin habilitación no se consulta a la IA; una respuesta fuera de contrato no se aplica', async () => {
  const datos = await caso.documento()
  const consultas = []
  await assert.rejects(interpretar(servicio({ respuesta: respuestaColumnas(), consultas, habilitada: false }), crearDb(datos),
    payload('COLUMNAS', { articulos: caso.articulos })), (error) => error.code === 'IA_NO_HABILITADA')
  assert.equal(consultas.length, 0)
  const invalida = await interpretar(servicio({ respuesta: { estado: 'RESUELTO' } }), crearDb(datos), payload('COLUMNAS', { articulos: caso.articulos }))
  assert.equal(invalida.estado, 'NO_APLICABLE')
  assert.equal(invalida.incoherencias[0].codigo, 'RESPUESTA_IA_INVALIDA')
})

test('un artículo sin asociar impide interpretar: el matching va primero', async () => {
  const datos = await caso.documento()
  await assert.rejects(interpretar(servicio({ respuesta: respuestaColumnas() }), crearDb(datos), payload('COLUMNAS', { articulos: [] })),
    (error) => error.status === 400 && /Asociá todos los artículos/.test(error.message))
})

test('blindaje: la verificación por etapas no depende del cliente de IA ni de su servicio', async () => {
  const { readFile } = await import('node:fs/promises')
  const fuente = await readFile(new URL('../src/services/verificacionEtapasReviewService.js', import.meta.url), 'utf8')
  assert.doesNotMatch(fuente, /interpretacionEtapasReviewService|interpretacionIntegralFacturaService|clienteOpenAIContextual|from 'openai'/)
})

// ═════════════ IVA de conceptos: la IA propone, SES verifica, el operador decide ═════════════
const documentoConConcepto = async ({ ivaColumna = true } = {}) => construirDocumentoIntegral({
  columnas: [
    { orden: 1, encabezado: 'CANT', economica: false, semanticaOcr: 'CANTIDAD' },
    { orden: 2, encabezado: 'DESCRIPCION', economica: false, semanticaOcr: 'DESCRIPCION' },
    { orden: 3, encabezado: 'PRECIO', economica: true, semanticaOcr: 'PRECIO_UNITARIO_LISTA' },
    { orden: 4, encabezado: 'IMPORTE', economica: true, semanticaOcr: 'NETO_LINEA' },
    ...(ivaColumna ? [{ orden: 5, encabezado: 'IVA', economica: true, semanticaOcr: 'IVA_IMPORTE' }] : []),
  ],
  lineas: [
    { numeroLinea: 1, tipo: 'ARTICULO', descripcion: 'Producto', cantidad: '2', neto: '200.00', celdas: { 1: '2', 2: 'Producto', 3: '100.00', 4: '200.00', 5: '42.00' } },
    { numeroLinea: 2, tipo: 'CONCEPTO', descripcion: 'Servicio logístico', cantidad: '1', neto: '50.00', celdas: { 1: '1', 2: 'Servicio logístico', 3: '50.00', 4: '50.00', 5: '10.50' } },
  ],
  neto: '250.00', iva: '52.50', total: '302.50',
})
const economiaConcepto = async ({ alicuotaIva, ivaColumna = true }) => {
  const datos = await documentoConConcepto({ ivaColumna })
  datos.lineas[1].extraido.ivaAlicuota = null
  const columnas = [
    { ordenColumna: 1, semantica: 'CANTIDAD', tributo: null }, { ordenColumna: 2, semantica: 'DESCRIPCION', tributo: null },
    { ordenColumna: 3, semantica: 'PRECIO_UNITARIO_LISTA', tributo: null }, { ordenColumna: 4, semantica: 'NETO_LINEA', tributo: null },
    ...(ivaColumna ? [{ ordenColumna: 5, semantica: 'IVA_IMPORTE', tributo: null }] : []),
  ]
  const respuesta = respuestaEconomia({
    precioCosto: { estado: 'PROPUESTA', tokens: [{ tipo: 'COLUMNA', ordenColumna: 4, magnitud: 'TOTAL_LINEA' }] },
    impInterno: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
    renglonesNoArticulo: [{ numeroLinea: 2, rol: 'CONCEPTO', articuloAsociado: null, alicuotaIva, explicacion: 'El IVA del renglón es el 21 % del neto.' }],
  })
  return interpretar(servicio({ respuesta }), crearDb(datos, caso.maestros), payload('ECONOMIA', {
    articulos: [{ numeroLinea: 1, articuloId: 101, esCombustible: false, packVenta: '1.000000', unidadesPorPresentacion: null }],
    columnas,
    cantidad: { semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null, lineas: [{ numeroLinea: 1, cantidadSes: '2.000000' }] },
  }))
}

test('economía: la alícuota de IVA propuesta para un concepto la verifica SES (importe del renglón y catálogo)', async () => {
  const verificada = await economiaConcepto({ alicuotaIva: '21.00' })
  assert.deepEqual(verificada.propuesta.ivaConceptos, [{ numeroLinea: 2, alicuota: '21.000000' }])
  const concepto = verificada.calculos.propuestasEconomicas.find((p) => p.numeroLinea === 2)
  assert.equal(concepto.estado, 'PROPUESTA')
  assert.deepEqual(
    (({ alicuotaPropuesta, importeDocumental, ivaTipoIdConfirmado, origen }) => ({ alicuotaPropuesta, importeDocumental, ivaTipoIdConfirmado, origen }))(concepto.resolucionEconomica.iva),
    { alicuotaPropuesta: '21.000000', importeDocumental: '10.500000', ivaTipoIdConfirmado: 5, origen: 'OPERADOR' })

  // 10,5 % no explica el IVA impreso del renglón (10,50 sobre 50,00): no se verifica.
  const rechazada = await economiaConcepto({ alicuotaIva: '10.5' })
  assert.ok(rechazada.pendientes.some((p) => p.codigo === 'IVA_CONCEPTO_NO_VERIFICADO' && p.renglones[0] === 2))
  assert.deepEqual(rechazada.propuesta.ivaConceptos, [], 'una alícuota no verificada no se aplica')
  assert.equal(rechazada.estado, 'CON_PENDIENTES')
})

test('economía: sin IVA impreso en el renglón, SES calcula el IVA con la alícuota propuesta y concilia contra el pie', async () => {
  const resultado = await economiaConcepto({ alicuotaIva: '21', ivaColumna: false })
  const concepto = resultado.calculos.propuestasEconomicas.find((p) => p.numeroLinea === 2)
  assert.equal(concepto.resolucionEconomica.iva.importeDocumental, '10.500000')
  assert.equal(resultado.calculos.conciliacionEconomica?.estado, 'CONCILIADA', JSON.stringify(resultado.pendientes))
})

test('reclasificación concepto → artículo: el renglón informado como concepto por el OCR exige su artículo asociado', async () => {
  const datos = await documentoConConcepto()
  const columnas = [
    { ordenColumna: 1, semantica: 'CANTIDAD', tributo: null }, { ordenColumna: 2, semantica: 'DESCRIPCION', tributo: null },
    { ordenColumna: 3, semantica: 'PRECIO_UNITARIO_LISTA', tributo: null }, { ordenColumna: 4, semantica: 'NETO_LINEA', tributo: null },
    { ordenColumna: 5, semantica: 'IVA_IMPORTE', tributo: null },
  ]
  const clasificacionRenglones = [{ numeroLinea: 2, tipoLinea: 'ARTICULO', huellaEvidencia: huellaEvidenciaRenglon(datos.lineas[1]) }]
  const articulo1 = { numeroLinea: 1, articuloId: 101, esCombustible: false, packVenta: '1.000000', unidadesPorPresentacion: null }
  await assert.rejects(interpretar(servicio({ respuesta: respuestaColumnas() }), crearDb(datos), payload('COLUMNAS', { articulos: [articulo1], clasificacionRenglones, columnas })),
    (error) => error.status === 400 && /Asociá todos los artículos/.test(error.message))
  const consultas = []
  const respuesta = respuestaColumnas({ columnas: columnas.map((c) => ({ ...c, explicacion: 'x' })) })
  await interpretar(servicio({ respuesta, consultas }), crearDb(datos), payload('COLUMNAS', {
    articulos: [articulo1, { ...articulo1, numeroLinea: 2, articuloId: 102 }], clasificacionRenglones,
  }))
  assert.deepEqual(consultas[0].evidencia.decisionesOperador.renglones[1], { numeroLinea: 2, asociadoAArticuloSes: true, reclasificadoPorOperador: true })
  // Declarar como "reclasificado" el mismo tipo que informó el documento no es una decisión válida.
  await assert.rejects(interpretar(servicio({ respuesta }), crearDb(datos), payload('COLUMNAS', {
    articulos: [articulo1], clasificacionRenglones: [{ ...clasificacionRenglones[0], tipoLinea: 'CONCEPTO' }],
  })), (error) => error.status === 400)
})
