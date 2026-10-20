import assert from 'node:assert/strict'
import test from 'node:test'

import { crearClienteOpenAIContextual } from '../src/services/clienteOpenAIContextual.js'
import {
  ESQUEMA_RESPUESTA_CONTEXTUAL,
  INSTRUCCIONES_CONTEXTUALES,
  InterpretacionContextualError,
  NOMBRE_SCHEMA_CONTEXTUAL,
  construirEvidenciaContextual,
  crearServicioInterpretacionContextual,
  verificarPropuestaContextual,
} from '../src/services/interpretacionEconomicaContextualService.js'
import { crearGuardaConcurrenciaIA } from '../src/services/iaContextualOperacion.js'
import { crearRevisionDocumentoComprasService } from '../src/services/revisionDocumentoComprasService.js'
import {
  ENCABEZADO_DESCUENTO_ASOCIADO,
  crearGrupoDescuentos,
} from '../src/utils/descuentosComercialesAbsorbidos.js'
import { crearDocumentoV2DesdeFixture } from './helpers/comprasDocumentoV2Sintetico.mjs'

const CLAVE_SECRETA = 'sk-prueba-no-filtrar-0123456789'

// ───────────────────────────── documento genérico (3 artículos con su descuento) ─────────────────

const COLUMNAS = [
  { ordenColumna: 1, encabezadoObservado: 'Cant./Precio', semantica: 'CANTIDAD' },
  { ordenColumna: 2, encabezadoObservado: 'Detalle', semantica: 'DESCRIPCION' },
  { ordenColumna: 3, encabezadoObservado: 'Importe', semantica: 'NETO_LINEA' },
]
const celdas = (cantidadPrecio, detalle, importe) => [
  { ordenColumna: 1, valorObservado: cantidadPrecio, valorDecimal: null },
  { ordenColumna: 2, valorObservado: detalle, valorDecimal: null },
  { ordenColumna: 3, valorObservado: importe, valorDecimal: importe },
]
const lineaArticulo = (numeroLinea, descripcion, cantidadPrecio, importe, alicuota = '21.00') => ({
  numeroLinea,
  tipoLinea: 'ARTICULO',
  extraido: {
    descripcion,
    netoLinea: importe,
    ivaAlicuota: alicuota,
    valoresColumnasDetalleObservados: celdas(cantidadPrecio, descripcion, importe),
  },
})
const lineaDescuento = (numeroLinea, importe, alicuota = '21.00') => ({
  numeroLinea,
  tipoLinea: 'CONCEPTO',
  extraido: {
    descripcion: 'Descuento',
    cantidad: null,
    netoLinea: importe,
    ivaAlicuota: alicuota,
    valoresColumnasDetalleObservados: celdas(null, 'Descuento', importe),
  },
})

const documentoGenerico = () => ({
  schemaVersion: 'compras_documento_v2',
  tipoDocumento: { categoriaExtraida: 'FACTURA', letraExtraida: 'A' },
  encabezado: { fechaEmision: '2026-10-02' },
  estructuraColumnasDetalle: COLUMNAS,
  estructuraColumnasEconomicas: [
    { ordenColumna: 3, encabezadoObservado: 'Importe', semantica: 'NETO_LINEA' },
  ],
  totalesExtraidos: { netoGravado: '8000.00', iva: '1680.00', total: '9680.00' },
  conceptosPieObservados: [],
  lineas: [
    lineaArticulo(1, 'Artículo uno', '5/1000.00', '5000.00'),
    lineaDescuento(2, '-500.00'),
    lineaArticulo(3, 'Artículo dos', '2/2000.00', '4000.00'),
    lineaDescuento(4, '-300.00'),
  ],
})

const lineaIA = (id, origen, roles, importe, descuento, extra = {}) => ({
  idPropuesto: id,
  renglonesOrigen: origen,
  rolesRenglones: roles,
  descripcion: id,
  cantidadDocumental: null,
  precioUnitarioImpreso: null,
  cantidadSES: null,
  equivalenciaCantidadSES: 'NO_DETERMINABLE',
  justificacionCantidadSES: 'sin evidencia',
  precioUnitarioAntesDescuento: null,
  descuentoTotal: descuento,
  precioUnitarioNeto: null,
  importeNeto: importe,
  confianza: 'ALTA',
  requiereOperador: false,
  ...extra,
})
const rolesPar = (art, dto) => [
  { renglon: art, rol: 'ARTICULO' }, { renglon: dto, rol: 'DESCUENTO_COMERCIAL' },
]
const respuestaBuena = () => ({
  estado: 'RESUELTO',
  lineasEconomicas: [
    lineaIA('L1', [1, 2], rolesPar(1, 2), '4500.00', '-500.00'),
    lineaIA('L2', [3, 4], rolesPar(3, 4), '3700.00', '-300.00'),
  ],
  renglonesSinAsignar: [],
  ambiguedades: [],
  requiereOperador: false,
})
const codigos = (resultado) => resultado.bloqueos.map((b) => b.codigo)

// ───────────────────────────── evidencia ─────────────────────────────

test('la evidencia enviada a la IA sólo contiene lo impreso y definiciones generales', () => {
  const evidencia = construirEvidenciaContextual(documentoGenerico())
  const texto = JSON.stringify(evidencia)
  for (const prohibido of ['tipoLinea', 'ARTICULO', 'CONCEPTO', 'semantica', 'resolucion', 'GlobalTerra']) {
    assert.equal(texto.includes(prohibido), false, prohibido)
  }
  assert.deepEqual(evidencia.evidenciaDocumental.columnasImpresas.map((c) => c.encabezadoImpreso), [
    'Cant./Precio', 'Detalle', 'Importe',
  ])
  assert.deepEqual(evidencia.evidenciaDocumental.renglones.map((r) => r.renglon), [1, 2, 3, 4])
  assert.equal(evidencia.evidenciaDocumental.renglones[0].celdas[0].valorImpreso, '5/1000.00')
  assert.equal(evidencia.evidenciaDocumental.pie.netoGravado, '8000.00')
  assert.ok(evidencia.contextoSES.reglas.length > 0)
})

// ───────────────────────────── traducción y verificación determinística ─────────────────────────

test('una propuesta verificable se traduce al contrato interno con huellas construidas por SES', () => {
  const datos = documentoGenerico()
  const resultado = verificarPropuestaContextual({ datos, respuesta: respuestaBuena() })

  assert.equal(resultado.estado, 'APLICABLE')
  assert.deepEqual(resultado.bloqueos, [])
  assert.deepEqual(resultado.cobertura.renglonesPerdidos, [])
  assert.deepEqual(resultado.descuentosSinAsociar, [])
  assert.deepEqual(resultado.interpretacionDescuentos, {
    version: 1,
    grupos: [
      crearGrupoDescuentos(datos, 1, [2], 'IA'),
      crearGrupoDescuentos(datos, 3, [4], 'IA'),
    ],
  })
  assert.ok(resultado.interpretacionDescuentos.grupos.every((g) => g.origen === 'IA'))
  assert.deepEqual(resultado.reglaPrecioCosto.tokens, [
    { tipo: 'COLUMNA', encabezado: 'Importe', magnitudValor: 'TOTAL_LINEA' },
    { tipo: 'OPERADOR', valor: '-' },
    { tipo: 'COLUMNA', encabezado: ENCABEZADO_DESCUENTO_ASOCIADO, magnitudValor: 'TOTAL_LINEA' },
  ])
  assert.deepEqual(resultado.grupos.map((g) => [g.valido, g.descuentoTotal, g.netoDerivado]), [
    [true, '-500.000000', '4500.000000'],
    [true, '-300.000000', '3700.000000'],
  ])
})

test('una línea sin descuento no genera grupo y una ambigüedad de cantidad sólo advierte', () => {
  const datos = documentoGenerico()
  const respuesta = respuestaBuena()
  respuesta.ambiguedades = [{ descripcion: 'cantidad por confirmar', renglones: [1], afecta: 'CANTIDAD_O_PRESENTACION' }]
  respuesta.lineasEconomicas[0].requiereOperador = false
  const resultado = verificarPropuestaContextual({ datos, respuesta })
  assert.equal(resultado.estado, 'APLICABLE')
  assert.equal(resultado.advertencias.some((a) => a.codigo === 'AMBIGUEDAD_INFORMADA'), true)
})

test('rechaza cobertura, duplicados, roles, importes y ambigüedades de asociación sin aplicar', () => {
  const datos = documentoGenerico()
  const casos = {
    COBERTURA_INCOMPLETA: (r) => { r.lineasEconomicas.pop() },
    RENGLONES_DUPLICADOS: (r) => { r.lineasEconomicas[1].renglonesOrigen = [2, 3, 4] },
    RENGLONES_INEXISTENTES: (r) => { r.renglonesSinAsignar = [99] },
    ROL_NO_DESCUENTO_COMERCIAL: (r) => { r.lineasEconomicas[0].rolesRenglones[1].rol = 'OTRO' },
    IA_REQUIERE_OPERADOR: (r) => { r.lineasEconomicas[0].requiereOperador = true },
    IMPORTES_NO_RECONSTRUIDOS: (r) => { r.lineasEconomicas[0].importeNeto = '4000.00' },
    AMBIGUEDAD_DECLARADA: (r) => {
      r.ambiguedades = [{ descripcion: 'dudas', renglones: [3], afecta: 'ASOCIACION_RENGLONES' }]
    },
    COMPOSICION_NO_SOPORTADA: (r) => {
      r.lineasEconomicas = [
        lineaIA('L1', [1, 3, 2, 4], [
          { renglon: 1, rol: 'ARTICULO' }, { renglon: 3, rol: 'ARTICULO' },
          { renglon: 2, rol: 'DESCUENTO_COMERCIAL' }, { renglon: 4, rol: 'DESCUENTO_COMERCIAL' },
        ], '8200.00', '-800.00'),
      ]
    },
  }
  for (const [codigo, mutar] of Object.entries(casos)) {
    const respuesta = respuestaBuena()
    mutar(respuesta)
    const resultado = verificarPropuestaContextual({ datos, respuesta })
    assert.notEqual(resultado.estado, 'APLICABLE', codigo)
    assert.equal(resultado.interpretacionDescuentos, null, codigo)
    assert.equal(resultado.reglaPrecioCosto, null, codigo)
    assert.ok(codigos(resultado).includes(codigo), `${codigo}: ${codigos(resultado)}`)
  }
})

test('una alícuota incompatible entre artículo y descuento no se traduce', () => {
  const datos = documentoGenerico()
  datos.lineas[1].extraido.ivaAlicuota = '10.50'
  const resultado = verificarPropuestaContextual({ datos, respuesta: respuestaBuena() })
  assert.equal(resultado.estado, 'PARCIAL')
  assert.ok(codigos(resultado).includes('ALICUOTA_INCOMPATIBLE'))
  assert.deepEqual(resultado.interpretacionDescuentos, null)
  assert.deepEqual(resultado.grupos.map((g) => g.valido), [false, true])
})

test('un negativo sin asociación verificada deja la sugerencia parcial y no aplicable', () => {
  const datos = documentoGenerico()
  const respuesta = respuestaBuena()
  respuesta.lineasEconomicas.pop()
  respuesta.renglonesSinAsignar = [3, 4]
  const resultado = verificarPropuestaContextual({ datos, respuesta })
  assert.equal(resultado.estado, 'PARCIAL')
  assert.deepEqual(resultado.descuentosSinAsociar, [4])
  assert.ok(codigos(resultado).includes('DESCUENTOS_SIN_ASOCIAR'))
  assert.equal(resultado.interpretacionDescuentos, null)
})

test('sin regla canónica o sin inferencia la propuesta no es aplicable', () => {
  const sinNeta = documentoGenerico()
  sinNeta.estructuraColumnasEconomicas = []
  const sinRegla = verificarPropuestaContextual({ datos: sinNeta, respuesta: respuestaBuena() })
  assert.equal(sinRegla.estado, 'NO_APLICABLE')
  assert.ok(codigos(sinRegla).includes('REGLA_CANONICA_NO_DISPONIBLE'))
  assert.equal(sinRegla.reglaPrecioCosto, null)

  const noInfiere = respuestaBuena()
  noInfiere.estado = 'NO_SE_PUEDE_INFERIR'
  assert.notEqual(verificarPropuestaContextual({ datos: documentoGenerico(), respuesta: noInfiere }).estado, 'APLICABLE')

  const invalida = verificarPropuestaContextual({ datos: documentoGenerico(), respuesta: { estado: 'RESUELTO' } })
  assert.equal(invalida.estado, 'NO_APLICABLE')
  assert.ok(codigos(invalida).includes('RESPUESTA_IA_INVALIDA'))
})

test('un neto derivado negativo no se traduce (descuento mayor que el artículo)', () => {
  const datos = documentoGenerico()
  datos.lineas[1].extraido.netoLinea = '-5500.00'
  datos.lineas[1].extraido.valoresColumnasDetalleObservados = celdas(null, 'Descuento', '-5500.00')
  const respuesta = respuestaBuena()
  respuesta.lineasEconomicas[0].importeNeto = '-500.00'
  respuesta.lineasEconomicas[0].descuentoTotal = '-5500.00'
  const resultado = verificarPropuestaContextual({ datos, respuesta })
  assert.ok(codigos(resultado).includes('NETO_DERIVADO_NEGATIVO'))
  assert.notEqual(resultado.estado, 'APLICABLE')
})

// ───────────────────────────── llamada a OpenAI (cliente simulado) ─────────────────────────────

const crearCliente = ({ resultado, error = null } = {}) => {
  const llamadas = { create: [], cerrar: 0, construccion: [] }
  const crearCliente = (opciones) => {
    llamadas.construccion.push(opciones)
    return {
      responses: {
        create: async (parametros) => {
          llamadas.create.push(parametros)
          if (error) throw error
          return resultado
        },
      },
      cerrar: async () => { llamadas.cerrar += 1 },
    }
  }
  return { llamadas, crearCliente }
}
const respuestaApi = (respuesta = respuestaBuena()) => ({
  status: 'completed',
  model: 'gpt-6-astra',
  usage: { input_tokens: 10, output_tokens: 20 },
  output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(respuesta) }] }],
})
const configPrueba = () => ({
  apiKey: CLAVE_SECRETA,
  model: 'gpt-6-astra',
  reasoningEffort: 'high',
  maxOutputTokens: 16000,
  timeoutMs: 300000,
})

test('una única inferencia con la configuración acordada, sin reintentos ni almacenamiento', async () => {
  const { llamadas, crearCliente: factory } = crearCliente({ resultado: respuestaApi() })
  const servicio = crearServicioInterpretacionContextual({
    obtenerConfig: configPrueba, crearCliente: factory, ahora: (() => { let t = 1000; return () => (t += 500) })(),
  })
  const { respuesta, metadatos } = await servicio.consultarIA({ datos: documentoGenerico() })

  assert.equal(llamadas.create.length, 1)
  const [parametros] = llamadas.create
  assert.equal(parametros.model, 'gpt-6-astra')
  assert.deepEqual(parametros.reasoning, { effort: 'high' })
  assert.equal(parametros.store, false)
  assert.equal(parametros.max_output_tokens, 16000)
  assert.equal(parametros.instructions, INSTRUCCIONES_CONTEXTUALES)
  assert.deepEqual(parametros.text.format, {
    type: 'json_schema', name: NOMBRE_SCHEMA_CONTEXTUAL, strict: true, schema: ESQUEMA_RESPUESTA_CONTEXTUAL,
  })
  assert.equal(parametros.input[0].role, 'user')
  assert.match(parametros.input[0].content[0].text, /Evidencia y contexto/)
  assert.deepEqual(llamadas.construccion, [{ apiKey: CLAVE_SECRETA, timeoutMs: 300000 }])
  assert.equal(llamadas.cerrar, 1)
  assert.equal(respuesta.estado, 'RESUELTO')
  assert.equal(metadatos.modelo, 'gpt-6-astra')
  assert.equal(metadatos.razonamiento, 'high')
  assert.equal(metadatos.duracionMs, 500)
  assert.deepEqual(metadatos.usage, { input_tokens: 10, output_tokens: 20 })
})

test('el esquema estricto no admite propiedades adicionales en ningún nivel', () => {
  const recorrer = (nodo) => {
    if (nodo?.type === 'object') {
      assert.equal(nodo.additionalProperties, false)
      assert.deepEqual([...nodo.required].sort(), Object.keys(nodo.properties).sort())
      Object.values(nodo.properties).forEach(recorrer)
    }
    if (nodo?.type === 'array') recorrer(nodo.items)
  }
  recorrer(ESQUEMA_RESPUESTA_CONTEXTUAL)
})

test('los errores de OpenAI se traducen sin exponer credenciales ni detalles internos', async () => {
  const casos = [
    [{ status: 401, message: `Incorrect API key provided: ${CLAVE_SECRETA}` }, 'OPENAI_AUTH_ERROR', 503],
    [{ status: 403, message: CLAVE_SECRETA }, 'OPENAI_AUTH_ERROR', 503],
    [{ status: 429, message: CLAVE_SECRETA }, 'OPENAI_RATE_LIMIT', 503],
    [Object.assign(new Error(CLAVE_SECRETA), { name: 'APIConnectionTimeoutError' }), 'OPENAI_TIMEOUT', 504],
    [Object.assign(new Error(CLAVE_SECRETA), { status: 500 }), 'OPENAI_ERROR', 502],
  ]
  for (const [fallo, codigo, status] of casos) {
    const { llamadas, crearCliente: factory } = crearCliente({ error: fallo })
    const servicio = crearServicioInterpretacionContextual({ obtenerConfig: configPrueba, crearCliente: factory })
    await assert.rejects(
      servicio.consultarIA({ datos: documentoGenerico() }),
      (error) => error instanceof InterpretacionContextualError
        && error.code === codigo && error.status === status
        && !error.message.includes(CLAVE_SECRETA) && error.cause === undefined,
    )
    assert.equal(llamadas.create.length, 1, 'sin reintentos')
    assert.equal(llamadas.cerrar, 1, 'siempre cierra el transporte')
  }
})

test('respuestas incompletas, rechazadas, vacías o con JSON inválido fallan sin aplicarse', async () => {
  const salidas = {
    OPENAI_INCOMPLETE: { status: 'incomplete' },
    OPENAI_INVALID_STATUS: { status: 'failed' },
    OPENAI_REFUSAL: { status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] },
    OPENAI_EMPTY_OUTPUT: { status: 'completed', output: [] },
    OPENAI_INVALID_JSON: { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '{no' }] }] },
  }
  for (const [codigo, resultado] of Object.entries(salidas)) {
    const { crearCliente: factory } = crearCliente({ resultado })
    const servicio = crearServicioInterpretacionContextual({ obtenerConfig: configPrueba, crearCliente: factory })
    await assert.rejects(
      servicio.consultarIA({ datos: documentoGenerico() }),
      (error) => error.code === codigo,
    )
  }
})

test('sin credencial configurada no se crea el cliente ni se llama a la IA', async () => {
  const { llamadas, crearCliente: factory } = crearCliente({ resultado: respuestaApi() })
  const servicio = crearServicioInterpretacionContextual({
    obtenerConfig: () => ({ ...configPrueba(), apiKey: null }), crearCliente: factory,
  })
  await assert.rejects(
    servicio.consultarIA({ datos: documentoGenerico() }),
    (error) => error.code === 'OPENAI_NOT_CONFIGURED' && error.status === 503,
  )
  assert.equal(llamadas.construccion.length, 0)
})

// ───────────────────────────── transporte HTTP ─────────────────────────────

test('el transporte usa un Agent con headersTimeout mayor o igual al timeout del SDK y se cierra', async () => {
  const registro = { agente: null, cliente: null, cerrado: 0 }
  class AgentFalso {
    constructor(opciones) { registro.agente = opciones; this.cerrado = false }
    async close() { registro.cerrado += 1 }
  }
  class OpenAIFalso {
    constructor(opciones) { registro.cliente = opciones; this.responses = { create: async () => ({}) } }
  }
  const fetchFalso = async () => ({})
  const cliente = crearClienteOpenAIContextual({
    apiKey: CLAVE_SECRETA,
    timeoutMs: 300000,
    OpenAIClass: OpenAIFalso,
    AgentClass: AgentFalso,
    fetchImpl: fetchFalso,
  })

  assert.ok(registro.agente.headersTimeout >= 300000)
  assert.ok(registro.agente.bodyTimeout >= 300000)
  assert.equal(registro.cliente.timeout, 300000)
  assert.equal(registro.cliente.maxRetries, 0)
  assert.equal(registro.cliente.fetch, fetchFalso)
  assert.equal(registro.cliente.fetchOptions.dispatcher instanceof AgentFalso, true)
  assert.equal(typeof cliente.responses.create, 'function')
  await cliente.cerrar()
  assert.equal(registro.cerrado, 1)
})

// ───────────────────────────── servicio de revisión (sólo lectura) ─────────────────────────────

const construirDocumentoReal = async () => {
  const datos = await crearDocumentoV2DesdeFixture()
  datos.estructuraColumnasEconomicas = [
    {
      ordenColumna: 4, encabezadoGrupoObservado: null, encabezadoObservado: 'PRECIO',
      semantica: 'PRECIO_UNITARIO_LISTA', clasificacionSemantica: 'DIRECTA', fundamento: null,
    },
    {
      ordenColumna: 5, encabezadoGrupoObservado: null, encabezadoObservado: 'Precio Neto',
      semantica: 'NETO_LINEA', clasificacionSemantica: 'DIRECTA', fundamento: null,
    },
  ]
  datos.estructuraColumnasDetalle = [
    { ordenColumna: 4, encabezadoObservado: 'PRECIO', semantica: 'PRECIO_UNITARIO_LISTA' },
    { ordenColumna: 5, encabezadoObservado: 'Precio Neto', semantica: 'NETO_LINEA' },
  ]
  datos.lineas[0].extraido.valoresEconomicosObservados.push(
    { ordenColumna: 5, valorObservado: '80750.00', valorDecimal: '80750.00' },
  )
  datos.lineas[0].extraido.netoLinea = '80750.00'
  datos.lineas[0].extraido.ivaAlicuota = '21.00'
  const descuento = datos.lineas[1]
  descuento.tipoLinea = 'CONCEPTO'
  descuento.resolucionArticulo = {
    estado: 'NO_APLICA', articuloId: null, codigoSes: null,
    descripcionSes: null, esCombustible: null, origenMatch: null,
  }
  Object.assign(descuento.extraido, {
    descripcion: 'DESCUENTO COMERCIAL',
    cantidad: null,
    precioUnitarioLista: null,
    descuentoPorcentaje: null,
    descuentoImporte: null,
    precioUnitarioFinal: null,
    netoLinea: '-1000.00',
    ivaAlicuota: '21.00',
    ivaImporte: null,
    importeTotalLinea: null,
    tributosExtraidos: [],
    valoresEconomicosObservados: [
      { ordenColumna: 4, valorObservado: null, valorDecimal: null },
      { ordenColumna: 5, valorObservado: '-1000.00', valorDecimal: '-1000.00' },
    ],
  })
  for (const linea of datos.lineas) {
    linea.extraido.valoresColumnasDetalleObservados = linea.extraido.valoresEconomicosObservados
      .map((valor) => ({ ...valor }))
  }
  datos.verificacionDocumental = { confirmada: true }
  return datos
}

const crearDbSoloLectura = (datos) => {
  const escrituras = []
  const rechazar = (nombre) => async () => { escrituras.push(nombre); throw new Error(`escritura ${nombre}`) }
  return {
    escrituras,
    compras_documentos: {
      findUnique: async () => ({
        id: '33333333-3333-4333-8333-333333333333',
        estado: 'PENDIENTE',
        pdf_nombre_original: 'f.pdf',
        pdf_page_count: 1,
        datos_json: datos,
        json_schema_version: 'compras_documento_v2',
        updated_at: new Date('2026-10-08T10:00:00Z'),
      }),
      update: rechazar('update'),
      updateMany: rechazar('updateMany'),
      create: rechazar('create'),
    },
    compras_proveedores: { findFirst: async ({ where }) => (where.id === 7 ? { id: 7 } : null) },
    compras_articulos_cache: {
      findMany: async () => [{
        hfsql_articulos_id: 101, descripcion: 'Artículo SES',
        imp_interno_monto: '0.000000', imp_transf_comb: null, imp_dioxido_carbono: null,
        alicuota_iva: '21.000000', extra: { es_combustible: false },
      }],
    },
    compras_interpretacion_economica_proveedor: {
      findMany: async () => [],
      create: rechazar('regla.create'),
      upsert: rechazar('regla.upsert'),
    },
  }
}

const payloadSugerencia = () => ({
  proveedorId: 7,
  reglasEconomicas: {},
  packsCompraOperacionales: [],
  contextoOperacional: {
    semanticaCantidad: 'UNIDADES',
    articulos: [{
      numeroLinea: 1, articuloId: 101, esCombustible: false, cantidadSesConfirmada: '100.000000',
    }],
  },
})

const respuestaDocumentoReal = (cambios = {}) => ({
  estado: 'RESUELTO',
  lineasEconomicas: [{
    ...lineaIA('L1', [1, 2], rolesPar(1, 2), '79750.00', '-1000.00'),
    cantidadSES: '100.000000',
    equivalenciaCantidadSES: 'DEMOSTRADA_POR_DOCUMENTO',
    precioUnitarioNeto: '797.500000',
    ...cambios,
  }],
  renglonesSinAsignar: [],
  ambiguedades: [],
  requiereOperador: false,
})

const crearServicioRevision = (respuesta, { llamadas = { n: 0 }, error = null } = {}) => (
  crearRevisionDocumentoComprasService({
    empresaHabilitadaIA: () => true,
    registrarIA: () => {},
    interpretacionContextual: {
      consultarIA: async () => {
        llamadas.n += 1
        if (error) throw error
        return { respuesta, metadatos: { modelo: 'gpt-6-astra', razonamiento: 'high', duracionMs: 1, usage: null } }
      },
    },
  })
)

test('la sugerencia separa IA, verificación, interpretación, regla y propuestas calculadas por SES', async () => {
  const datos = await construirDocumentoReal()
  const db = crearDbSoloLectura(datos)
  const llamadas = { n: 0 }
  const resultado = await crearServicioRevision(respuestaDocumentoReal(), { llamadas }).sugerirInterpretacionEconomica({
    db, id: '33333333-3333-4333-8333-333333333333', payload: payloadSugerencia(),
  })

  assert.equal(llamadas.n, 1)
  assert.equal(resultado.estado, 'APLICABLE')
  assert.equal(resultado.aplicable, true)
  assert.equal(resultado.interpretacionIA.respuesta.estado, 'RESUELTO')
  assert.equal(resultado.interpretacionIA.modelo, 'gpt-6-astra')
  assert.equal(resultado.interpretacionDescuentos.grupos[0].origen, 'IA')
  assert.equal(resultado.interpretacionDescuentos.grupos[0].articuloNumeroLinea, 1)
  assert.equal(resultado.reglaPrecioCosto.tokens[2].encabezado, ENCABEZADO_DESCUENTO_ASOCIADO)
  assert.deepEqual(resultado.bloqueos, [])
  // El costo lo calcula el evaluador SES con la interpretación y la regla canónica.
  assert.equal(resultado.propuestasEconomicas.length, 1)
  const economia = resultado.propuestasEconomicas[0].resolucionEconomica
  assert.equal(economia.precioCosto.valorUnitarioSesPropuesto, '797.500000')
  assert.equal(economia.precioCosto.origen, 'REGLA_PROVEEDOR')
  assert.equal(economia.ajustePrecisionNeto.netoDocumental, '79750.000000')
  assert.equal(resultado.verificacion.grupos[0].comparacionIA.coincide, true)
  // Sólo lectura: ninguna escritura sobre el documento ni sobre las reglas.
  assert.deepEqual(db.escrituras, [])
})

test('los importes de la IA no son autoridad: un precio discrepante bloquea la sugerencia', async () => {
  const datos = await construirDocumentoReal()
  const resultado = await crearServicioRevision(respuestaDocumentoReal({ precioUnitarioNeto: '999.000000' }))
    .sugerirInterpretacionEconomica({
      db: crearDbSoloLectura(datos), id: '33333333-3333-4333-8333-333333333333', payload: payloadSugerencia(),
    })
  assert.equal(resultado.estado, 'PARCIAL')
  assert.equal(resultado.aplicable, false)
  assert.equal(resultado.interpretacionDescuentos, null)
  assert.equal(resultado.reglaPrecioCosto, null)
  assert.deepEqual(resultado.propuestasEconomicas, [])
  assert.ok(codigos(resultado).includes('DIFERENCIA_PRECIO_IA_SES'))
})

test('sin Cantidad SES confirmada SES no puede calcular el costo y la sugerencia no se aplica', async () => {
  const datos = await construirDocumentoReal()
  const payload = payloadSugerencia()
  payload.contextoOperacional = null
  delete payload.contextoOperacional
  const resultado = await crearServicioRevision(respuestaDocumentoReal()).sugerirInterpretacionEconomica({
    db: crearDbSoloLectura(datos), id: '33333333-3333-4333-8333-333333333333', payload,
  })
  assert.equal(resultado.aplicable, false)
  assert.ok(codigos(resultado).includes('PROPUESTA_SES_NO_DISPONIBLE'))
})

test('las precondiciones evitan la llamada a la IA', async () => {
  const id = '33333333-3333-4333-8333-333333333333'
  const llamadas = { n: 0 }
  const servicio = crearServicioRevision(respuestaDocumentoReal(), { llamadas })

  const sinVerificar = await construirDocumentoReal()
  sinVerificar.verificacionDocumental = { confirmada: false }
  await assert.rejects(
    servicio.sugerirInterpretacionEconomica({ db: crearDbSoloLectura(sinVerificar), id, payload: payloadSugerencia() }),
    (error) => error.status === 409 && error.message.includes('Verificación Documental'),
  )

  const sinNegativos = await construirDocumentoReal()
  sinNegativos.lineas[1].extraido.netoLinea = '1000.00'
  sinNegativos.lineas[1].extraido.valoresColumnasDetalleObservados[1].valorDecimal = '1000.00'
  sinNegativos.lineas[1].extraido.valoresEconomicosObservados[1].valorDecimal = '1000.00'
  const sinRenglones = await servicio.sugerirInterpretacionEconomica({
    db: crearDbSoloLectura(sinNegativos), id, payload: payloadSugerencia(),
  })
  assert.equal(sinRenglones.estado, 'NO_APLICABLE')
  assert.equal(codigos(sinRenglones)[0], 'SIN_RENGLONES_NEGATIVOS')

  const sinColumnas = await construirDocumentoReal()
  for (const linea of sinColumnas.lineas) delete linea.extraido.valoresColumnasDetalleObservados
  delete sinColumnas.estructuraColumnasDetalle
  const sinEvidencia = await servicio.sugerirInterpretacionEconomica({
    db: crearDbSoloLectura(sinColumnas), id, payload: payloadSugerencia(),
  })
  assert.equal(codigos(sinEvidencia)[0], 'DOCUMENTO_SIN_COLUMNAS_DETALLE')

  await assert.rejects(
    servicio.sugerirInterpretacionEconomica({
      db: crearDbSoloLectura(await construirDocumentoReal()), id,
      payload: { ...payloadSugerencia(), proveedorId: 99 },
    }),
    (error) => error.status === 404,
  )
  assert.equal(llamadas.n, 0)
})

test('un error del servicio de IA se propaga traducido y no deja escrituras', async () => {
  const datos = await construirDocumentoReal()
  const db = crearDbSoloLectura(datos)
  const fallo = new InterpretacionContextualError('OPENAI_TIMEOUT', 'tiempo máximo', 504)
  await assert.rejects(
    crearServicioRevision(null, { error: fallo }).sugerirInterpretacionEconomica({
      db, id: '33333333-3333-4333-8333-333333333333', payload: payloadSugerencia(),
    }),
    (error) => error.status === 504,
  )
  assert.deepEqual(db.escrituras, [])
})

// ───────────────────────────── Etapa 3.1: estado global de la respuesta ─────────────────────────────

test('una respuesta PARCIAL no es aplicable aunque todas sus líneas parezcan válidas', () => {
  const respuesta = respuestaBuena()
  respuesta.estado = 'PARCIAL'
  const resultado = verificarPropuestaContextual({ datos: documentoGenerico(), respuesta })
  assert.equal(resultado.estado, 'PARCIAL')
  assert.ok(codigos(resultado).includes('IA_RESPUESTA_PARCIAL'))
  assert.equal(resultado.interpretacionDescuentos, null)
  assert.equal(resultado.reglaPrecioCosto, null)
  assert.deepEqual(resultado.grupos.map((g) => g.valido), [true, true])
})

test('una respuesta RESUELTA con requiereOperador global true no es aplicable', () => {
  const respuesta = respuestaBuena()
  respuesta.requiereOperador = true
  const resultado = verificarPropuestaContextual({ datos: documentoGenerico(), respuesta })
  assert.equal(resultado.estado, 'PARCIAL')
  assert.ok(codigos(resultado).includes('IA_REQUIERE_OPERADOR_GLOBAL'))
  assert.equal(resultado.interpretacionDescuentos, null)
  assert.equal(resultado.reglaPrecioCosto, null)
})

test('RESUELTO con requiereOperador false es el único camino aplicable', () => {
  const aplicable = verificarPropuestaContextual({ datos: documentoGenerico(), respuesta: respuestaBuena() })
  assert.equal(aplicable.estado, 'APLICABLE')
  assert.notEqual(aplicable.interpretacionDescuentos, null)
  assert.notEqual(aplicable.reglaPrecioCosto, null)

  for (const [estado, requiereOperador] of [
    ['RESUELTO', true], ['PARCIAL', false], ['PARCIAL', true],
    ['NO_SE_PUEDE_INFERIR', false], ['NO_SE_PUEDE_INFERIR', true],
  ]) {
    const respuesta = { ...respuestaBuena(), estado, requiereOperador }
    const resultado = verificarPropuestaContextual({ datos: documentoGenerico(), respuesta })
    assert.notEqual(resultado.estado, 'APLICABLE', `${estado}/${requiereOperador}`)
    assert.equal(resultado.interpretacionDescuentos, null)
    assert.equal(resultado.reglaPrecioCosto, null)
  }
  const sinInferir = verificarPropuestaContextual({
    datos: documentoGenerico(), respuesta: { ...respuestaBuena(), estado: 'NO_SE_PUEDE_INFERIR' },
  })
  assert.ok(codigos(sinInferir).includes('IA_NO_PUDO_INFERIR'))

  const sinBandera = respuestaBuena()
  delete sinBandera.requiereOperador
  const invalida = verificarPropuestaContextual({ datos: documentoGenerico(), respuesta: sinBandera })
  assert.equal(invalida.estado, 'NO_APLICABLE')
  assert.ok(codigos(invalida).includes('RESPUESTA_IA_INVALIDA'))
})

// ───────────────────────────── Etapa 3.1: partición exacta y roles ─────────────────────────────

const casosParticion = {
  'un renglón asignado y simultáneamente declarado sin asignar': [
    'RENGLON_ASIGNADO_Y_SIN_ASIGNAR', (r) => { r.renglonesSinAsignar = [2] },
  ],
  'duplicados dentro de renglonesSinAsignar': [
    'SIN_ASIGNAR_DUPLICADO', (r) => {
      r.lineasEconomicas.pop()
      r.renglonesSinAsignar = [3, 3, 4]
    },
  ],
  'duplicados dentro de renglonesOrigen': [
    'RENGLON_REPETIDO_EN_LINEA', (r) => {
      r.lineasEconomicas[0].renglonesOrigen = [1, 1, 2]
      r.lineasEconomicas[0].rolesRenglones = [...rolesPar(1, 2), { renglon: 1, rol: 'ARTICULO' }]
    },
  ],
  'asignación a más de una línea': [
    'RENGLONES_DUPLICADOS', (r) => {
      r.lineasEconomicas[1].renglonesOrigen = [2, 3, 4]
      r.lineasEconomicas[1].rolesRenglones = [
        { renglon: 2, rol: 'DESCUENTO_COMERCIAL' }, ...rolesPar(3, 4),
      ]
    },
  ],
  'renglones inexistentes': [
    'RENGLONES_INEXISTENTES', (r) => {
      r.lineasEconomicas.push(lineaIA('L3', [99], [{ renglon: 99, rol: 'OTRO' }], null, null))
    },
  ],
  'renglones perdidos': [
    'COBERTURA_INCOMPLETA', (r) => { r.lineasEconomicas.pop() },
  ],
  'idPropuesto vacío': [
    'IDPROPUESTO_INVALIDO', (r) => { r.lineasEconomicas[0].idPropuesto = '  ' },
  ],
  'idPropuesto duplicado': [
    'IDPROPUESTO_DUPLICADO', (r) => { r.lineasEconomicas[1].idPropuesto = 'L1' },
  ],
  'línea sin renglones de origen': [
    'LINEA_SIN_RENGLONES', (r) => {
      r.lineasEconomicas.push(lineaIA('L3', [], [], null, null))
    },
  ],
  'rolesRenglones con renglones duplicados': [
    'ROLES_DUPLICADOS', (r) => {
      r.lineasEconomicas[0].rolesRenglones = [...rolesPar(1, 2), { renglon: 2, rol: 'DESCUENTO_COMERCIAL' }]
    },
  ],
  'rolesRenglones con renglones faltantes': [
    'ROLES_FALTANTES', (r) => {
      r.lineasEconomicas[0].rolesRenglones = [{ renglon: 1, rol: 'ARTICULO' }]
    },
  ],
  'rolesRenglones con renglones extra': [
    'ROLES_EXTRA', (r) => {
      r.lineasEconomicas[0].rolesRenglones = [...rolesPar(1, 2), { renglon: 3, rol: 'ARTICULO' }]
    },
  ],
  'rolesRenglones con un rol distinto del esperado por SES': [
    'ROL_NO_DESCUENTO_COMERCIAL', (r) => {
      r.lineasEconomicas[0].rolesRenglones[1].rol = 'OTRO'
    },
  ],
  'rolesRenglones que rotula como artículo a un descuento y viceversa': [
    'ROL_NO_DESCUENTO_COMERCIAL', (r) => {
      r.lineasEconomicas[0].rolesRenglones = [
        { renglon: 1, rol: 'DESCUENTO_COMERCIAL' }, { renglon: 2, rol: 'ARTICULO' },
      ]
    },
  ],
}

for (const [nombre, [codigo, mutar]] of Object.entries(casosParticion)) {
  test(`partición exacta: ${nombre} se rechaza sin aplicar`, () => {
    const respuesta = respuestaBuena()
    mutar(respuesta)
    const resultado = verificarPropuestaContextual({ datos: documentoGenerico(), respuesta })
    assert.notEqual(resultado.estado, 'APLICABLE')
    assert.equal(resultado.interpretacionDescuentos, null)
    assert.equal(resultado.reglaPrecioCosto, null)
    assert.ok(codigos(resultado).includes(codigo), `${codigo} en ${codigos(resultado).join(',')}`)
  })
}

test('una línea con estructura inválida no genera asociación aunque sus importes cierren', () => {
  const respuesta = respuestaBuena()
  respuesta.lineasEconomicas[0].rolesRenglones = [{ renglon: 1, rol: 'ARTICULO' }]
  const resultado = verificarPropuestaContextual({ datos: documentoGenerico(), respuesta })
  assert.deepEqual(resultado.grupos.map((g) => g.idPropuesto), ['L2'])
  assert.equal(resultado.estado, 'PARCIAL')
})

// ───────────────────────────── Etapa 3.1: decimales provenientes de la IA ─────────────────────────────

const camposDecimales = ['cantidadSES', 'precioUnitarioNeto', 'importeNeto', 'descuentoTotal',
  'cantidadDocumental', 'precioUnitarioImpreso', 'precioUnitarioAntesDescuento']

test('un decimal no numérico de la IA es respuesta inválida determinística y nunca un error', () => {
  for (const campo of camposDecimales) {
    for (const valor of ['abc', '1,5', '1e3', 'NaN', '10 un']) {
      const respuesta = respuestaBuena()
      respuesta.lineasEconomicas[0][campo] = valor
      let resultado
      assert.doesNotThrow(() => {
        resultado = verificarPropuestaContextual({ datos: documentoGenerico(), respuesta })
      }, `${campo}=${valor}`)
      assert.equal(resultado.estado, 'NO_APLICABLE', `${campo}=${valor}`)
      assert.ok(codigos(resultado).includes('RESPUESTA_IA_INVALIDA'), `${campo}=${valor}`)
      assert.equal(resultado.interpretacionDescuentos, null)
      assert.match(resultado.bloqueos[0].mensaje, new RegExp(campo))
    }
  }
})

test('el servicio devuelve un bloqueo y no un error ante una cantidad o un precio no numéricos', async () => {
  const id = '33333333-3333-4333-8333-333333333333'
  for (const cambios of [{ cantidadSES: 'cien' }, { precioUnitarioNeto: 'caro' }]) {
    const db = crearDbSoloLectura(await construirDocumentoReal())
    const resultado = await crearServicioRevision(respuestaDocumentoReal(cambios))
      .sugerirInterpretacionEconomica({ db, id, payload: payloadSugerencia() })
    assert.equal(resultado.estado, 'NO_APLICABLE')
    assert.equal(resultado.aplicable, false)
    assert.ok(codigos(resultado).includes('RESPUESTA_IA_INVALIDA'))
    assert.equal(resultado.interpretacionDescuentos, null)
    assert.deepEqual(resultado.propuestasEconomicas, [])
    assert.deepEqual(db.escrituras, [])
  }
})

test('una cantidad válida de la IA distinta de la confirmada en SES sólo se informa', async () => {
  const id = '33333333-3333-4333-8333-333333333333'
  const resultado = await crearServicioRevision(respuestaDocumentoReal({
    cantidadSES: '50.000000', precioUnitarioNeto: '1595.000000',
  })).sugerirInterpretacionEconomica({
    db: crearDbSoloLectura(await construirDocumentoReal()), id, payload: payloadSugerencia(),
  })
  assert.equal(resultado.estado, 'APLICABLE')
  assert.equal(resultado.aplicable, true)
  const grupo = resultado.verificacion.grupos[0]
  assert.equal(grupo.comparacionIA.comparable, false)
  assert.equal(grupo.comparacionIA.coincide, null)
  const advertencia = resultado.advertencias.find((a) => a.codigo === 'CANTIDAD_IA_SES_DIFERENTE')
  assert.deepEqual(advertencia?.renglones, [1])
  assert.equal(codigos(resultado).includes('DIFERENCIA_PRECIO_IA_SES'), false)
  // SES sigue siendo la autoridad: el costo sale del evaluador con la Cantidad SES confirmada.
  assert.equal(
    resultado.propuestasEconomicas[0].resolucionEconomica.precioCosto.valorUnitarioSesPropuesto,
    '797.500000',
  )
})

test('cantidades y precios con formatos decimales compatibles se consideran equivalentes', async () => {
  const id = '33333333-3333-4333-8333-333333333333'
  for (const [cantidadSES, precioUnitarioNeto] of [
    ['100', '797.5'], ['100.0', '797.50'], ['100.000000', '797.500000'], ['+100', '797.5000'],
  ]) {
    const resultado = await crearServicioRevision(respuestaDocumentoReal({ cantidadSES, precioUnitarioNeto }))
      .sugerirInterpretacionEconomica({
        db: crearDbSoloLectura(await construirDocumentoReal()), id, payload: payloadSugerencia(),
      })
    assert.equal(resultado.estado, 'APLICABLE', `${cantidadSES}/${precioUnitarioNeto}`)
    const comparacion = resultado.verificacion.grupos[0].comparacionIA
    assert.equal(comparacion.comparable, true, `${cantidadSES}/${precioUnitarioNeto}`)
    assert.equal(comparacion.coincide, true)
    assert.equal(resultado.advertencias.some((a) => a.codigo === 'CANTIDAD_IA_SES_DIFERENTE'), false)
  }
})

// ───────────────────────────── Etapa 5B: habilitación, concurrencia y errores públicos ─────────────

const ID_DOC = '33333333-3333-4333-8333-333333333333'
const EMPRESA_HAB = '11111111-1111-4111-8111-111111111111'

const crearServicioOperativo = ({ habilitada = true, consultar, guardaIA, registros = [] } = {}) => {
  const llamadas = { n: 0 }
  const servicio = crearRevisionDocumentoComprasService({
    empresaHabilitadaIA: () => habilitada,
    registrarIA: (evento) => registros.push(evento),
    ...(guardaIA ? { guardaIA } : {}),
    interpretacionContextual: {
      consultarIA: async (...args) => {
        llamadas.n += 1
        if (consultar) return consultar(...args)
        return {
          respuesta: respuestaDocumentoReal(),
          metadatos: { modelo: 'gpt-6-astra', razonamiento: 'high', duracionMs: 7, usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 } },
        }
      },
    },
  })
  return { servicio, llamadas, registros }
}

const solicitar = async (servicio, extra = {}) => servicio.sugerirInterpretacionEconomica({
  db: crearDbSoloLectura(await construirDocumentoReal()),
  id: ID_DOC,
  payload: payloadSugerencia(),
  empresaId: EMPRESA_HAB,
  usuarioId: 'u-1',
  ...extra,
})

test('empresa no habilitada: IA_NO_HABILITADA sin llamar a la IA ni tocar la base', async () => {
  const { servicio, llamadas } = crearServicioOperativo({ habilitada: false })
  const db = crearDbSoloLectura(await construirDocumentoReal())
  let lecturas = 0
  db.compras_documentos.findUnique = async () => { lecturas += 1; throw new Error('no debía leer') }
  await assert.rejects(
    servicio.sugerirInterpretacionEconomica({
      db, id: ID_DOC, payload: payloadSugerencia(), empresaId: EMPRESA_HAB, usuarioId: 'u-1',
    }),
    (error) => error.code === 'IA_NO_HABILITADA' && error.status === 403,
  )
  assert.equal(llamadas.n, 0)
  assert.equal(lecturas, 0)
  assert.deepEqual(db.escrituras, [])
})

test('sin allowlist configurada el servicio real rechaza y no consulta a la IA', async () => {
  const anterior = process.env.SES_IA_CONTEXTUAL_EMPRESAS_HABILITADAS
  delete process.env.SES_IA_CONTEXTUAL_EMPRESAS_HABILITADAS
  try {
    const llamadas = { n: 0 }
    const servicio = crearRevisionDocumentoComprasService({
      interpretacionContextual: { consultarIA: async () => { llamadas.n += 1 } },
    })
    await assert.rejects(solicitar(servicio), (error) => error.code === 'IA_NO_HABILITADA')
    assert.equal(llamadas.n, 0)
  } finally {
    if (anterior !== undefined) process.env.SES_IA_CONTEXTUAL_EMPRESAS_HABILITADAS = anterior
  }
})

test('empresa habilitada: ejecuta una única consulta y registra el éxito con campos acotados', async () => {
  const { servicio, llamadas, registros } = crearServicioOperativo()
  const resultado = await solicitar(servicio)
  assert.equal(resultado.estado, 'APLICABLE')
  assert.equal(llamadas.n, 1)
  assert.equal(registros.length, 1)
  assert.equal(registros[0].resultado, 'ok')
  assert.equal(registros[0].empresaId, EMPRESA_HAB)
  assert.equal(registros[0].usuarioId, 'u-1')
  assert.equal(registros[0].documentoId, ID_DOC)
})

// Barrera explícita: `iniciada` se resuelve dentro de consultarIA, es decir, cuando la primera
// operación ya adquirió la guarda; no depende de turnos del event loop.
const crearConsultaBloqueada = () => {
  let liberar
  let marcarIniciada
  const bloqueo = new Promise((resolver) => { liberar = resolver })
  const iniciada = new Promise((resolver) => { marcarIniciada = resolver })
  const consultar = async () => {
    marcarIniciada()
    await bloqueo
    return { respuesta: respuestaDocumentoReal(), metadatos: { modelo: 'm', duracionMs: 1, usage: null } }
  }
  return { consultar, iniciada, liberar }
}

test('un análisis duplicado del mismo documento recibe IA_ANALISIS_EN_CURSO y no consulta de nuevo', async () => {
  const { consultar, iniciada, liberar } = crearConsultaBloqueada()
  const { servicio, llamadas } = crearServicioOperativo({
    guardaIA: crearGuardaConcurrenciaIA({ obtenerMaximo: () => 5 }),
    consultar,
  })
  const primera = solicitar(servicio)
  try {
    await iniciada
    const db2 = crearDbSoloLectura(await construirDocumentoReal())
    await assert.rejects(
      servicio.sugerirInterpretacionEconomica({
        db: db2, id: ID_DOC, payload: payloadSugerencia(), empresaId: EMPRESA_HAB, usuarioId: 'u-2',
      }),
      (error) => error.code === 'IA_ANALISIS_EN_CURSO' && error.status === 409,
    )
    assert.deepEqual(db2.escrituras, [])
  } finally {
    liberar()
    await primera.catch(() => {})
  }
  assert.equal((await primera).estado, 'APLICABLE')
  assert.equal(llamadas.n, 1)
})

test('el mismo usuario y el máximo global rechazan con IA_CAPACIDAD_AGOTADA; el cupo se libera', async () => {
  const { consultar, iniciada, liberar } = crearConsultaBloqueada()
  const { servicio, llamadas } = crearServicioOperativo({
    guardaIA: crearGuardaConcurrenciaIA({ obtenerMaximo: () => 1 }),
    consultar,
  })
  const primera = solicitar(servicio)
  try {
    await iniciada
    const otroDoc = '44444444-4444-4444-8444-444444444444'
    await assert.rejects(solicitar(servicio, { id: otroDoc }), (e) => e.code === 'IA_CAPACIDAD_AGOTADA' && e.status === 429)
    await assert.rejects(solicitar(servicio, { id: otroDoc, usuarioId: 'u-2' }), (e) => e.code === 'IA_CAPACIDAD_AGOTADA')
    assert.equal(llamadas.n, 1)
  } finally {
    liberar()
    await primera.catch(() => {})
  }
  await primera
  assert.equal((await solicitar(servicio)).estado, 'APLICABLE')
})

test('errores internos se traducen al contrato público y liberan el cupo sin reintentar', async () => {
  const casos = [
    [new InterpretacionContextualError('OPENAI_TIMEOUT', 'x', 504), 'IA_TIEMPO_AGOTADO', 504],
    [new InterpretacionContextualError('OPENAI_ERROR', 'sk-proj-ABCDEF1234567890', 502), 'IA_NO_DISPONIBLE', 503],
    [new InterpretacionContextualError('OPENAI_AUTH_ERROR', 'x', 503), 'IA_NO_DISPONIBLE', 503],
    [new InterpretacionContextualError('OPENAI_RATE_LIMIT', 'x', 503), 'IA_NO_DISPONIBLE', 503],
    [new InterpretacionContextualError('OPENAI_NOT_CONFIGURED', 'x', 503), 'IA_NO_DISPONIBLE', 503],
    [new InterpretacionContextualError('OPENAI_INVALID_JSON', 'x'), 'IA_NO_DISPONIBLE', 503],
  ]
  for (const [interno, codigoPublico, status] of casos) {
    const registros = []
    const guardaIA = crearGuardaConcurrenciaIA({ obtenerMaximo: () => 1 })
    interno.diagnostico = { openaiStatus: 500, openaiType: 'server_error', requestId: 'req_9' }
    const { servicio, llamadas } = crearServicioOperativo({
      guardaIA, registros, consultar: async () => { throw interno },
    })
    const db = crearDbSoloLectura(await construirDocumentoReal())
    await assert.rejects(
      servicio.sugerirInterpretacionEconomica({
        db, id: ID_DOC, payload: payloadSugerencia(), empresaId: EMPRESA_HAB, usuarioId: 'u-1',
      }),
      (error) => error.code === codigoPublico && error.status === status
        && !JSON.stringify({ m: error.message, c: error.cause }).includes('sk-proj'),
    )
    assert.equal(llamadas.n, 1, 'sin reintentos')
    assert.equal(guardaIA.activas(), 0, 'cupo liberado')
    assert.deepEqual(db.escrituras, [])
    assert.equal(registros.length, 1)
    assert.equal(registros[0].codigoInterno, interno.code)
    assert.equal(registros[0].codigoPublico, codigoPublico)
    assert.equal(registros[0].requestId, 'req_9')
    assert.equal(registros[0].message, undefined)
    assert.doesNotMatch(JSON.stringify(registros), /sk-proj/)
  }
})

test('el logger por defecto sólo emite campos permitidos (sin evidencia, prompt ni respuesta)', async () => {
  const lineas = []
  const originales = [console.info, console.error]
  console.info = (l) => lineas.push(l)
  console.error = (l) => lineas.push(l)
  try {
    const servicio = crearRevisionDocumentoComprasService({
      empresaHabilitadaIA: () => true,
      interpretacionContextual: {
        consultarIA: async () => ({
          respuesta: respuestaDocumentoReal(),
          metadatos: { modelo: 'gpt-6-astra', duracionMs: 5, usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } },
        }),
      },
    })
    await solicitar(servicio)
  } finally {
    ;[console.info, console.error] = originales
  }
  assert.equal(lineas.length, 1)
  const registro = JSON.parse(lineas[0])
  assert.deepEqual(Object.keys(registro).sort(), [
    'causaCode', 'causaRaizCode', 'codigoInterno', 'codigoPublico', 'documentoId', 'duracionMs', 'empresaId', 'errorCode',
    'errorName', 'evento', 'modelo', 'openaiStatus', 'openaiType', 'requestId', 'resultado', 'usage', 'usuarioId',
  ])
  assert.doesNotMatch(lineas[0], /lineasEconomicas|Evidencia|instructions|sk-/)
})

test('un error del SDK se traduce con diagnóstico acotado y sin mensaje, cuerpo ni credencial', async () => {
  const errorSdk = Object.assign(new Error(`falló ${CLAVE_SECRETA}`), {
    name: 'InternalServerError', status: 500, type: 'server_error', requestID: 'req_77',
    error: { message: 'detalle', type: 'server_error' }, cause: new Error(CLAVE_SECRETA),
  })
  const servicio = crearServicioInterpretacionContextual({
    obtenerConfig: () => ({
      apiKey: CLAVE_SECRETA, model: 'gpt-6-astra', reasoningEffort: 'high', maxOutputTokens: 16000, timeoutMs: 300000,
    }),
    crearCliente: () => ({ responses: { create: async () => { throw errorSdk } }, cerrar: async () => {} }),
  })
  const datos = await construirDocumentoReal()
  let capturado
  try { await servicio.consultarIA({ datos }) } catch (error) { capturado = error }
  assert.equal(capturado.code, 'OPENAI_ERROR')
  assert.deepEqual(capturado.diagnostico, {
    openaiStatus: 500, openaiType: 'server_error', requestId: 'req_77',
    errorName: 'InternalServerError', errorCode: null, causaCode: null, causaRaizCode: null,
  })
  assert.doesNotMatch(JSON.stringify({ m: capturado.message, d: capturado.diagnostico }), /sk-/)
  assert.equal(capturado.cause, undefined)
})

// ───────────────────────────── Etapa 5B.1: excepciones inesperadas y request ID ─────────────────

const errorConSecreto = () => {
  const error = new Error(`falló con ${CLAVE_SECRETA}`)
  error.stack = `Error: ${CLAVE_SECRETA}\n    at x`
  error.cause = new Error(CLAVE_SECRETA)
  error.body = { clave: CLAVE_SECRETA }
  error.error = { message: CLAVE_SECRETA }
  return error
}

test('una excepción inesperada devuelve IA_NO_DISPONIBLE con un único registro seguro y libera el cupo', async () => {
  const registros = []
  const guardaIA = crearGuardaConcurrenciaIA({ obtenerMaximo: () => 1 })
  const { servicio, llamadas } = crearServicioOperativo({
    guardaIA, registros, consultar: async () => { throw errorConSecreto() },
  })
  let capturado
  try { await solicitar(servicio) } catch (error) { capturado = error }
  assert.equal(capturado.code, 'IA_NO_DISPONIBLE')
  assert.equal(capturado.cause, undefined)
  assert.equal(llamadas.n, 1)
  assert.equal(guardaIA.activas(), 0)
  assert.equal(registros.length, 1)
  assert.equal(registros[0].codigoInterno, 'IA_ERROR_INESPERADO')
  assert.doesNotMatch(JSON.stringify([registros, capturado.message, capturado.stack]), /sk-prueba/)
})

test('configuración, evidencia y construcción del cliente que lanzan se traducen sin filtrar secretos', async () => {
  const datos = await construirDocumentoReal()
  const base = { apiKey: CLAVE_SECRETA, model: 'gpt-6-astra', reasoningEffort: 'high', maxOutputTokens: 16000, timeoutMs: 300000 }
  const casos = {
    configuracion: { obtenerConfig: () => { throw errorConSecreto() }, crearCliente: () => assert.fail() },
    cliente: { obtenerConfig: () => base, crearCliente: () => { throw errorConSecreto() } },
    transporte: {
      obtenerConfig: () => base,
      crearCliente: () => ({ responses: { create: async () => { throw errorConSecreto() } } }),
    },
  }
  for (const [nombre, deps] of Object.entries(casos)) {
    let capturado
    try { await crearServicioInterpretacionContextual(deps).consultarIA({ datos }) } catch (error) { capturado = error }
    assert.ok(capturado instanceof InterpretacionContextualError, nombre)
    assert.equal(capturado.code, 'OPENAI_ERROR', nombre)
    assert.equal(capturado.cause, undefined)
    assert.doesNotMatch(JSON.stringify([capturado.message, capturado.diagnostico, capturado.stack]), /sk-prueba/, nombre)
  }
  // Evidencia inválida: datos que no permiten construirla.
  let capturado
  try {
    await crearServicioInterpretacionContextual({
      obtenerConfig: () => base, crearCliente: () => assert.fail(),
    }).consultarIA({ datos: null })
  } catch (error) { capturado = error }
  assert.ok(capturado instanceof InterpretacionContextualError)
  assert.doesNotMatch(JSON.stringify([capturado.message, capturado.stack]), /sk-prueba/)
})

test('el request ID exitoso del SDK va al log seguro y no a la respuesta funcional ni a response.id', async () => {
  const registros = []
  const servicio = crearRevisionDocumentoComprasService({
    empresaHabilitadaIA: () => true,
    registrarIA: (evento) => registros.push(evento),
    interpretacionContextual: crearServicioInterpretacionContextual({
      obtenerConfig: () => ({
        apiKey: CLAVE_SECRETA, model: 'gpt-6-astra', reasoningEffort: 'high', maxOutputTokens: 16000, timeoutMs: 300000,
      }),
      crearCliente: () => ({
        responses: {
          create: async () => ({
            id: 'resp_no_es_request_id',
            _request_id: 'req_success',
            status: 'completed',
            model: 'gpt-6-astra',
            usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
            output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(respuestaDocumentoReal()) }] }],
          }),
        },
        cerrar: async () => {},
      }),
    }),
  })
  const resultado = await solicitar(servicio)
  assert.equal(resultado.estado, 'APLICABLE')
  assert.equal(registros.length, 1)
  assert.equal(registros[0].requestId, 'req_success')
  assert.doesNotMatch(JSON.stringify(resultado), /req_success|resp_no_es_request_id/)
})
