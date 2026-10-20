import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { suscribirSesionInvalida } from '../src/services/apiClient.js'
import {
  DocumentosComprasServiceError,
  confirmarRevision,
  confirmarVerificacion,
  crearDocumentoDesdeCapturaMovil,
  eliminarDocumento,
  evaluarCantidadDocumento,
  evaluarEconomiaRevision,
  extraerDocumento,
  listarPendientes,
  obtenerCandidatos,
  obtenerDocumento,
  obtenerPdf,
  obtenerReglasEconomicasProveedor,
  obtenerRevision,
  subirDocumento,
  subirPdf,
  sugerirInterpretacionEconomica,
  verificarDuplicadoDocumento,
} from '../src/services/documentosComprasService.js'

const DOCUMENTO = {
  id: '11111111-1111-4111-8111-111111111111',
  origen: 'PDF_SUBIDO',
  estado: 'PENDIENTE',
  pdfNombreOriginal: 'factura.pdf',
  pdfSizeBytes: '2048',
  pdfPageCount: 2,
  createdAt: '2026-08-23T12:00:00.000Z',
}

const conFetch = async (fetchImpl, prueba) => {
  const fetchAnterior = globalThis.fetch
  globalThis.fetch = fetchImpl
  try {
    await prueba()
  } finally {
    globalThis.fetch = fetchAnterior
  }
}

test('confirmarVerificacion envía el contrato acotado de correcciones documentales', async () => {
  const correcciones = {
    encabezado: { fechaEmision: '2026-09-10' },
    proveedor: { cuitObservado: '30-12345678-9', cuit: '30123456789' },
    lineas: [{
      numeroLinea: 1,
      cantidad: '0.018',
      valoresEconomicosObservados: [{
        ordenColumna: 7, valorObservado: '21554.59', valorDecimal: '21554.59',
      }],
    }],
    pie: { conceptosPieObservados: [{
      orden: 1, etiquetaObservada: 'TOTAL', valorObservado: '308619.1', valorDecimal: '308619.1',
    }] },
  }
  let request
  await conFetch(async (url, options) => {
    request = { url, options }
    return new Response(JSON.stringify({ ok: true, verificacionDocumental: { confirmada: true } }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    })
  }, async () => confirmarVerificacion(DOCUMENTO.id, true, correcciones))

  assert.match(request.url, new RegExp(`/documentos-compras/${DOCUMENTO.id}/verificacion-documental$`))
  assert.equal(request.options.method, 'PATCH')
  assert.deepEqual(JSON.parse(request.options.body), { confirmada: true, correcciones })
})

const respuestaJson = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' },
})

const documentoCapturaMovil = (cantidadPaginas) => ({
  ...DOCUMENTO,
  origen: 'CAPTURA_MOVIL',
  pdfPageCount: cantidadPaginas,
  tieneJson: false,
})

test('crearDocumentoDesdeCapturaMovil envía una imagen y su rotación como multipart', async () => {
  const file = new Blob(['imagen-1'], { type: 'image/jpeg' })
  Object.defineProperty(file, 'name', { value: 'pagina-1.jpg' })

  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3001/api/documentos-compras/captura-movil')
    assert.equal(options.method, 'POST')
    assert.equal(options.credentials, 'include')
    assert.equal(options.headers.has('Content-Type'), false)
    assert.ok(options.body instanceof FormData)
    assert.equal(options.body.getAll('imagenes').length, 1)
    assert.equal(options.body.get('imagenes').name, 'pagina-1.jpg')
    assert.equal(options.body.get('rotaciones'), '[2]')
    return respuestaJson({ ok: true, documento: documentoCapturaMovil(1) }, 201)
  }, async () => {
    const documento = await crearDocumentoDesdeCapturaMovil([
      { file, rotationQuarterTurns: 2 },
    ])
    assert.equal(documento.origen, 'CAPTURA_MOVIL')
  })
})

test('crearDocumentoDesdeCapturaMovil conserva orden visual y rotaciones de varias páginas', async () => {
  const files = ['primera', 'segunda', 'tercera'].map((nombre) => {
    const file = new Blob([nombre], { type: 'image/jpeg' })
    Object.defineProperty(file, 'name', { value: `${nombre}.jpg` })
    return file
  })

  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3001/api/documentos-compras/captura-movil')
    assert.deepEqual(
      options.body.getAll('imagenes').map((archivo) => archivo.name),
      ['primera.jpg', 'segunda.jpg', 'tercera.jpg'],
    )
    assert.equal(options.body.get('rotaciones'), '[0,3,1]')
    return respuestaJson({ ok: true, documento: documentoCapturaMovil(3) }, 201)
  }, async () => {
    await crearDocumentoDesdeCapturaMovil(files.map((file, indice) => ({
      file,
      rotationQuarterTurns: [0, 3, 1][indice],
    })))
  })
})

test('listarPendientes usa transporte autenticado y devuelve documentos', async () => {
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3001/api/documentos-compras')
    assert.equal(options.credentials, 'include')
    assert.equal(options.method, undefined)
    return respuestaJson({ ok: true, documentos: [DOCUMENTO] })
  }, async () => {
    assert.deepEqual(await listarPendientes(), [DOCUMENTO])
  })
})

test('obtenerDocumento consulta el detalle por id', async () => {
  await conFetch(async (url, options) => {
    assert.equal(url, `http://localhost:3001/api/documentos-compras/${DOCUMENTO.id}`)
    assert.equal(options.credentials, 'include')
    return respuestaJson({ ok: true, documento: DOCUMENTO })
  }, async () => {
    assert.deepEqual(await obtenerDocumento(DOCUMENTO.id), DOCUMENTO)
  })
})

test('obtenerRevision carga documento, datos y sugerencias sin transformarlos', async () => {
  const revision = {
    documento: DOCUMENTO,
    datos: { schemaVersion: 'compras_documento_v1', lineas: [] },
    sugerencias: { tipo: null, proveedor: null, lineas: [] },
    propuestasEconomicas: [{ numeroLinea: 1, estado: 'PROPUESTA' }],
    reglasEconomicasProveedor: { PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [] } },
    reglasEconomicasDocumentales: {},
    reglasEconomicasHistoricas: {},
    reglasEconomicas: { PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [] } },
  }
  await conFetch(async (url, options) => {
    assert.equal(url, `http://localhost:3001/api/documentos-compras/${DOCUMENTO.id}/revision`)
    assert.equal(options.credentials, 'include')
    return respuestaJson({ ok: true, ...revision })
  }, async () => {
    assert.deepEqual(await obtenerRevision(DOCUMENTO.id), {
      ...revision, capacidades: { interpretacionContextualIA: false, interpretacionIntegralIA: false, confirmacionPieV2: false },
      huellasEvidencia: {},
      estadoPieV2: null,
      interpretacionPerfil: null,
    })
  })
})

test('obtenerRevision usa colecciones económicas vacías sólo cuando el backend las omite', async () => {
  const revision = {
    documento: DOCUMENTO,
    datos: { schemaVersion: 'compras_documento_v1', lineas: [] },
    sugerencias: { tipo: null, proveedor: null, lineas: [] },
  }
  await conFetch(
    async () => respuestaJson({ ok: true, ...revision }),
    async () => assert.deepEqual(await obtenerRevision(DOCUMENTO.id), {
      ...revision,
      propuestasEconomicas: [],
      reglasEconomicasProveedor: {},
      reglasEconomicasDocumentales: {},
      reglasEconomicasHistoricas: {},
      reglasEconomicas: {},
      capacidades: { interpretacionContextualIA: false, interpretacionIntegralIA: false, confirmacionPieV2: false },
      huellasEvidencia: {},
      estadoPieV2: null,
      interpretacionPerfil: null,
    }),
  )
})

test('evaluarCantidadDocumento delega el cálculo al backend y conserva la resolución', async () => {
  const entrada = {
    semanticaCantidad: 'PACK',
    cantidadDocumental: '3',
    packVenta: '4',
    packCompra: '24',
    relacionProveedorDisponible: true,
  }
  const resolucionCantidad = {
    estado: 'PROPUESTA',
    cantidadSesPropuesta: '18.000000',
    cantidadSesConfirmada: null,
    origen: 'EVALUADOR',
    motivo: null,
  }

  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3001/api/documentos-compras/evaluar-cantidad')
    assert.equal(options.method, 'POST')
    assert.equal(options.credentials, 'include')
    assert.equal(options.headers.get('Content-Type'), 'application/json')
    assert.deepEqual(JSON.parse(options.body), entrada)
    return respuestaJson({ ok: true, resolucionCantidad })
  }, async () => {
    assert.deepEqual(await evaluarCantidadDocumento(entrada), resolucionCantidad)
  })
})

test('evaluarEconomiaRevision envía reglas transitorias y devuelve el preview del backend', async () => {
  const reglasEconomicas = {
    PRECIO_COSTO: {
      version: 1,
      tipo: 'EXPRESION',
      tokens: [{ tipo: 'COLUMNA', encabezado: 'P.Unit' }],
    },
  }
  const propuestasEconomicas = [{
    numeroLinea: 1,
    estado: 'PROPUESTA',
    motivo: null,
    resolucionEconomica: {},
  }]
  const packsCompraOperacionales = [{ numeroLinea: 5, packCompra: '24.000000' }]
  const contextoOperacional = {
    semanticaCantidad: 'PACK',
    articulos: [{
      numeroLinea: 5,
      articuloId: 7035,
      esCombustible: false,
      cantidadSesConfirmada: '6.000000',
    }],
  }
  const interpretacionDetalle = {
    columnas: [{ ordenColumna: 5, semantica: 'NETO_LINEA' }],
    lineas: [{ numeroLinea: 5, netoLinea: '1048.63' }],
  }
  await conFetch(async (url, options) => {
    assert.equal(
      url,
      `http://localhost:3001/api/documentos-compras/${DOCUMENTO.id}/evaluar-economia-revision`,
    )
    assert.equal(options.method, 'POST')
    assert.equal(options.credentials, 'include')
    assert.equal(options.headers.get('Content-Type'), 'application/json')
    assert.deepEqual(JSON.parse(options.body), {
      proveedorId: 21,
      reglasEconomicas,
      packsCompraOperacionales,
      contextoOperacional,
      interpretacionDetalle,
    })
    return respuestaJson({ ok: true, propuestasEconomicas })
  }, async () => {
    assert.deepEqual(
      await evaluarEconomiaRevision(
        DOCUMENTO.id, 21, reglasEconomicas, packsCompraOperacionales, contextoOperacional,
        interpretacionDetalle,
      ),
      propuestasEconomicas,
    )
  })
})

test('evaluarEconomiaRevision envía la interpretación de descuentos sólo cuando existe', async () => {
  const interpretacionDescuentos = {
    version: 1,
    grupos: [{
      articuloNumeroLinea: 1,
      origen: 'IA',
      huella: '1:7376.34@21.00|2:-1069.56@21.00',
      renglonesAbsorbidos: [{ numeroLinea: 2, rol: 'DESCUENTO_COMERCIAL' }],
    }],
  }
  const reglas = { PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [] } }
  const cuerpos = []
  await conFetch(async (url, options) => {
    cuerpos.push(JSON.parse(options.body))
    return respuestaJson({ ok: true, propuestasEconomicas: [] })
  }, async () => {
    await evaluarEconomiaRevision(DOCUMENTO.id, 21, reglas, [], null, null, interpretacionDescuentos)
    await evaluarEconomiaRevision(DOCUMENTO.id, 21, reglas, [], null, null, null)
  })
  assert.deepEqual(cuerpos[0].interpretacionDescuentos, interpretacionDescuentos)
  assert.equal(Object.hasOwn(cuerpos[1], 'interpretacionDescuentos'), false)
})

const sugerenciaAplicableApi = () => ({
  ok: true,
  estado: 'APLICABLE',
  aplicable: true,
  interpretacionIA: { respuesta: { estado: 'RESUELTO' }, modelo: 'gpt-6-astra' },
  verificacion: { grupos: [], cobertura: null, descuentosSinAsociar: [] },
  interpretacionDescuentos: {
    version: 1,
    grupos: [{
      articuloNumeroLinea: 1,
      origen: 'IA',
      huella: '1:7376.34@21.00|2:-1069.56@21.00',
      renglonesAbsorbidos: [{ numeroLinea: 2, rol: 'DESCUENTO_COMERCIAL' }],
    }],
  },
  reglaPrecioCosto: { version: 1, tipo: 'EXPRESION', tokens: [] },
  propuestasEconomicas: [{ numeroLinea: 1, estado: 'PROPUESTA', motivo: null, resolucionEconomica: {} }],
  bloqueos: [],
  advertencias: [],
})

test('sugerirInterpretacionEconomica envía el contexto transitorio vigente y valida el contrato', async () => {
  const reglas = { PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [] } }
  const packs = [{ numeroLinea: 1, packCompra: '24.000000' }]
  const contexto = { semanticaCantidad: 'UNIDADES', articulos: [] }
  const detalle = { columnas: [], lineas: [] }
  const pedidos = []
  await conFetch(async (url, options) => {
    pedidos.push({ url, metodo: options.method, cuerpo: JSON.parse(options.body) })
    return respuestaJson(sugerenciaAplicableApi())
  }, async () => {
    const sugerencia = await sugerirInterpretacionEconomica(DOCUMENTO.id, 21, reglas, packs, contexto, detalle)
    assert.equal(sugerencia.estado, 'APLICABLE')
    assert.equal(sugerencia.aplicable, true)
    assert.equal(Object.hasOwn(sugerencia, 'ok'), false)
    assert.equal(sugerencia.interpretacionDescuentos.grupos[0].origen, 'IA')
    await sugerirInterpretacionEconomica(DOCUMENTO.id, 21, {}, [], null, null)
  })
  assert.equal(pedidos.length, 2)
  assert.equal(
    pedidos[0].url,
    `http://localhost:3001/api/documentos-compras/${DOCUMENTO.id}/sugerir-interpretacion-economica`,
  )
  assert.equal(pedidos[0].metodo, 'POST')
  assert.deepEqual(pedidos[0].cuerpo, {
    proveedorId: 21,
    reglasEconomicas: reglas,
    packsCompraOperacionales: packs,
    contextoOperacional: contexto,
    interpretacionDetalle: detalle,
  })
  // No fabrica información: sin contexto ni detalle no los envía.
  assert.deepEqual(pedidos[1].cuerpo, {
    proveedorId: 21, reglasEconomicas: {}, packsCompraOperacionales: [],
  })
})

test('sugerirInterpretacionEconomica rechaza respuestas fuera de contrato sin registrarlas', async () => {
  const invalidas = {
    'estado desconocido': { ...sugerenciaAplicableApi(), estado: 'OTRO' },
    'aplicable sin interpretación': { ...sugerenciaAplicableApi(), interpretacionDescuentos: null },
    'aplicable con bloqueos': {
      ...sugerenciaAplicableApi(), bloqueos: [{ codigo: 'X', mensaje: 'x', renglones: [] }],
    },
    'aplicable sin regla': { ...sugerenciaAplicableApi(), reglaPrecioCosto: null },
    'aplicable sin propuestas': { ...sugerenciaAplicableApi(), propuestasEconomicas: [] },
    'estado APLICABLE con aplicable false': { ...sugerenciaAplicableApi(), aplicable: false },
    'no aplicable con interpretación': {
      ...sugerenciaAplicableApi(), estado: 'PARCIAL', aplicable: false,
    },
    'bloqueos mal formados': { ...sugerenciaAplicableApi(), bloqueos: ['x'] },
    'sin verificación': { ...sugerenciaAplicableApi(), verificacion: null },
    'propuesta mal formada': {
      ...sugerenciaAplicableApi(), propuestasEconomicas: [{ numeroLinea: 'uno', estado: 'PROPUESTA' }],
    },
    'interpretación con estructura inválida': {
      ...sugerenciaAplicableApi(),
      interpretacionDescuentos: { version: 1, grupos: [{ articuloNumeroLinea: 1 }] },
    },
  }
  for (const [nombre, cuerpo] of Object.entries(invalidas)) {
    await conFetch(async () => respuestaJson(cuerpo), async () => {
      await assert.rejects(
        sugerirInterpretacionEconomica(DOCUMENTO.id, 21, {}),
        (error) => error instanceof DocumentosComprasServiceError
          && error.message === 'La respuesta del análisis de descuentos no es válida.',
        nombre,
      )
    })
  }
})

test('sugerirInterpretacionEconomica acepta diagnósticos no aplicables y un error HTTP no se reintenta', async () => {
  const parcial = {
    ...sugerenciaAplicableApi(),
    estado: 'PARCIAL',
    aplicable: false,
    interpretacionDescuentos: null,
    reglaPrecioCosto: null,
    propuestasEconomicas: [],
    bloqueos: [{ codigo: 'COBERTURA_INCOMPLETA', mensaje: 'Hay renglones sin asignar', renglones: [3] }],
  }
  await conFetch(async () => respuestaJson(parcial), async () => {
    const sugerencia = await sugerirInterpretacionEconomica(DOCUMENTO.id, 21, {})
    assert.equal(sugerencia.estado, 'PARCIAL')
    assert.equal(sugerencia.bloqueos[0].codigo, 'COBERTURA_INCOMPLETA')
  })

  let llamadas = 0
  await conFetch(async () => {
    llamadas += 1
    return respuestaJson({ ok: false, error: 'Error interno del servidor' }, 503)
  }, async () => {
    await assert.rejects(
      sugerirInterpretacionEconomica(DOCUMENTO.id, 21, {}),
      (error) => error instanceof DocumentosComprasServiceError && error.status === 503,
    )
  })
  assert.equal(llamadas, 1)
})

const diagnosticoApi = (estado, cambios = {}) => ({
  ...sugerenciaAplicableApi(),
  estado,
  aplicable: false,
  interpretacionDescuentos: null,
  reglaPrecioCosto: null,
  propuestasEconomicas: [],
  bloqueos: [{ codigo: 'COBERTURA_INCOMPLETA', mensaje: 'Hay renglones sin asignar', renglones: [3] }],
  verificacion: {
    grupos: [{
      idPropuesto: 'L1',
      articuloNumeroLinea: 1,
      renglonesAbsorbidos: [2],
      valido: false,
      motivos: ['ALICUOTA_INCOMPATIBLE'],
      advertencias: [],
    }],
    cobertura: { renglonesOriginales: 4 },
    descuentosSinAsociar: [2],
  },
  ...cambios,
})
const conGrupo = (cambios) => {
  const diagnostico = diagnosticoApi('PARCIAL')
  diagnostico.verificacion.grupos = [{ ...diagnostico.verificacion.grupos[0], ...cambios }]
  return diagnostico
}

test('los diagnósticos PARCIAL y NO_APLICABLE bien formados se aceptan, incluso sin artículo identificado', async () => {
  for (const estado of ['PARCIAL', 'NO_APLICABLE']) {
    for (const diagnostico of [
      diagnosticoApi(estado),
      conGrupo({ articuloNumeroLinea: null, renglonesAbsorbidos: [] }),
      conGrupo({ netoDerivado: null }),
      conGrupo({ valido: true, netoDerivado: '6306.780000' }),
      { ...diagnosticoApi(estado), verificacion: { grupos: [], cobertura: null, descuentosSinAsociar: [] } },
    ]) {
      await conFetch(async () => respuestaJson({ ...diagnostico, estado }), async () => {
        const sugerencia = await sugerirInterpretacionEconomica(DOCUMENTO.id, 21, {})
        assert.equal(sugerencia.estado, estado)
      })
    }
  }
})

test('un diagnóstico mal formado produce un error seguro y nunca llega al panel', async () => {
  const mal = {
    'grupo null': (d) => { d.verificacion.grupos = [null] },
    'grupo no objeto': (d) => { d.verificacion.grupos = ['grupo'] },
    'grupos no-array': (d) => { d.verificacion.grupos = {} },
    'renglonesAbsorbidos no-array': (d) => { d.verificacion.grupos[0].renglonesAbsorbidos = '2' },
    'renglonesAbsorbidos ausente': (d) => { delete d.verificacion.grupos[0].renglonesAbsorbidos },
    'renglón no entero': (d) => { d.verificacion.grupos[0].renglonesAbsorbidos = [1.5] },
    'renglón en texto': (d) => { d.verificacion.grupos[0].renglonesAbsorbidos = ['2'] },
    'renglón no positivo': (d) => { d.verificacion.grupos[0].renglonesAbsorbidos = [0] },
    'renglones duplicados': (d) => { d.verificacion.grupos[0].renglonesAbsorbidos = [2, 2] },
    'valido no booleano': (d) => { d.verificacion.grupos[0].valido = 'false' },
    'valido ausente': (d) => { delete d.verificacion.grupos[0].valido },
    'motivos no-array': (d) => { d.verificacion.grupos[0].motivos = 'ALICUOTA_INCOMPATIBLE' },
    'motivos con elementos no texto': (d) => { d.verificacion.grupos[0].motivos = [1] },
    'artículo no entero': (d) => { d.verificacion.grupos[0].articuloNumeroLinea = 1.5 },
    'artículo en texto': (d) => { d.verificacion.grupos[0].articuloNumeroLinea = '1' },
    'artículo cero': (d) => { d.verificacion.grupos[0].articuloNumeroLinea = 0 },
    'netoDerivado no decimal': (d) => { d.verificacion.grupos[0].netoDerivado = 'abc' },
    'netoDerivado numérico': (d) => { d.verificacion.grupos[0].netoDerivado = 6306.78 },
    'advertencias del grupo no texto': (d) => { d.verificacion.grupos[0].advertencias = [1] },
    'descuentosSinAsociar no-array': (d) => { d.verificacion.descuentosSinAsociar = 2 },
    'descuentosSinAsociar ausente': (d) => { delete d.verificacion.descuentosSinAsociar },
    'descuentosSinAsociar en texto': (d) => { d.verificacion.descuentosSinAsociar = ['2'] },
    'descuentosSinAsociar no positivos': (d) => { d.verificacion.descuentosSinAsociar = [0, -1] },
    'descuentosSinAsociar duplicados': (d) => { d.verificacion.descuentosSinAsociar = [2, 2] },
    'cobertura array': (d) => { d.verificacion.cobertura = [] },
    'cobertura texto': (d) => { d.verificacion.cobertura = 'completa' },
    'renglones de un bloqueo no enteros': (d) => { d.bloqueos[0].renglones = ['3'] },
    'renglones de un bloqueo decimales': (d) => { d.bloqueos[0].renglones = [1.5] },
    'renglones de una advertencia no enteros': (d) => {
      d.advertencias = [{ codigo: 'X', mensaje: 'x', renglones: ['a'] }]
    },
    'verificación nula': (d) => { d.verificacion = null },
  }
  for (const estado of ['PARCIAL', 'NO_APLICABLE']) {
    for (const [nombre, deformar] of Object.entries(mal)) {
      const diagnostico = diagnosticoApi(estado)
      deformar(diagnostico)
      await conFetch(async () => respuestaJson(diagnostico), async () => {
        await assert.rejects(
          sugerirInterpretacionEconomica(DOCUMENTO.id, 21, {}),
          (error) => error instanceof DocumentosComprasServiceError
            && error.message === 'La respuesta del análisis de descuentos no es válida.',
          `${estado}: ${nombre}`,
        )
      })
    }
  }
})

test('evaluarEconomiaRevision rechaza un preview con contrato inválido', async () => {
  await conFetch(
    async () => respuestaJson({ ok: true, propuestasEconomicas: null }),
    async () => assert.rejects(
      evaluarEconomiaRevision(DOCUMENTO.id, 21, {}),
      (error) => error instanceof DocumentosComprasServiceError
        && error.message === 'La respuesta de evaluación económica no es válida.',
    ),
  )
})

test('obtenerReglasEconomicasProveedor consulta el proveedor explícito y acepta vacío', async () => {
  const urls = []
  await conFetch(async (url) => {
    urls.push(url)
    return respuestaJson({ ok: true, reglasEconomicasProveedor: {} })
  }, async () => {
    assert.deepEqual(await obtenerReglasEconomicasProveedor(DOCUMENTO.id, '7/8'), {})
  })
  assert.deepEqual(urls, [
    `http://localhost:3001/api/documentos-compras/${DOCUMENTO.id}/reglas-economicas-proveedor/7%2F8`,
  ])
})

test('obtenerReglasEconomicasProveedor rechaza un contrato inválido', async () => {
  await conFetch(
    async () => respuestaJson({ ok: true, reglasEconomicasProveedor: [] }),
    async () => assert.rejects(
      obtenerReglasEconomicasProveedor(DOCUMENTO.id, 7),
      (error) => error instanceof DocumentosComprasServiceError
        && error.message === 'La respuesta de reglas económicas del proveedor no es válida.',
    ),
  )
})

test('obtenerCandidatos preserva la línea, admite proveedor draft y limita a cinco', async () => {
  const candidatos = Array.from({ length: 7 }, (_, index) => ({ articuloId: index + 1 }))
  const urls = []
  await conFetch(async (url) => {
    urls.push(url)
    return respuestaJson({ ok: true, candidatos })
  }, async () => {
    assert.equal((await obtenerCandidatos(DOCUMENTO.id, 2)).length, 5)
    assert.equal((await obtenerCandidatos(DOCUMENTO.id, 2, '7/8')).length, 5)
  })
  assert.deepEqual(urls, [
    `http://localhost:3001/api/documentos-compras/${DOCUMENTO.id}/lineas/2/candidatos`,
    `http://localhost:3001/api/documentos-compras/${DOCUMENTO.id}/lineas/2/candidatos?proveedorId=7%2F8`,
  ])
})

test('obtenerRevision conserva el status y mensaje funcional del backend', async () => {
  await conFetch(
    async () => respuestaJson({ ok: false, error: 'El documento todavía no fue extraído.' }, 409),
    async () => {
      await assert.rejects(
        obtenerRevision(DOCUMENTO.id),
        (error) => error instanceof DocumentosComprasServiceError
          && error.status === 409
          && error.message === 'El documento todavía no fue extraído.',
      )
    },
  )
})

test('confirmarRevision envía POST y exclusivamente el payload documental esperado', async () => {
  const payload = {
    updatedAt: '2026-08-24T10:00:00.000Z',
    datos: { schemaVersion: 'compras_documento_v1', lineas: [] },
    tipoConfirmado: { tipoId: 1, codigoSes: 'FacCmp_A' },
    proveedorConfirmado: { proveedorId: 7 },
    articulosConfirmados: [],
  }
  const documento = {
    id: DOCUMENTO.id,
    estado: 'PENDIENTE',
    updatedAt: '2026-08-24T11:00:00.000Z',
    proveedorId: 7,
    listoParaRegistrar: true,
  }

  await conFetch(async (url, options) => {
    assert.equal(url, `http://localhost:3001/api/documentos-compras/${DOCUMENTO.id}/confirmar-revision`)
    assert.equal(options.method, 'POST')
    assert.equal(options.credentials, 'include')
    assert.equal(options.headers.get('Content-Type'), 'application/json')
    assert.deepEqual(JSON.parse(options.body), payload)
    assert.deepEqual(Object.keys(JSON.parse(options.body)).sort(), [
      'articulosConfirmados',
      'datos',
      'proveedorConfirmado',
      'tipoConfirmado',
      'updatedAt',
    ])
    return respuestaJson({ ok: true, documento, datos: payload.datos })
  }, async () => {
    assert.deepEqual(await confirmarRevision(DOCUMENTO.id, payload), {
      documento,
      datos: payload.datos,
    })
  })
})

test('confirmarRevision acepta listoParaRegistrar booleano tanto final como intermedio', async () => {
  for (const listoParaRegistrar of [true, false]) {
    const documento = {
      id: DOCUMENTO.id,
      estado: 'PENDIENTE',
      updatedAt: '2026-08-24T11:00:00.000Z',
      listoParaRegistrar,
    }
    const datos = { schemaVersion: 'compras_documento_v2', lineas: [] }

    await conFetch(
      async () => respuestaJson({ ok: true, documento, datos }),
      async () => assert.deepEqual(
        await confirmarRevision(DOCUMENTO.id, {}),
        { documento, datos },
      ),
    )
  }
})

test('confirmarRevision rechaza listoParaRegistrar ausente, null o no booleano', async () => {
  for (const listoParaRegistrar of [undefined, null, 'false', 0]) {
    const documento = {
      id: DOCUMENTO.id,
      estado: 'PENDIENTE',
      updatedAt: '2026-08-24T11:00:00.000Z',
      ...(listoParaRegistrar === undefined ? {} : { listoParaRegistrar }),
    }

    await conFetch(
      async () => respuestaJson({ ok: true, documento, datos: {} }),
      async () => assert.rejects(
        confirmarRevision(DOCUMENTO.id, {}),
        (error) => error instanceof DocumentosComprasServiceError
          && error.message === 'La respuesta de confirmación no es válida.',
      ),
    )
  }
})

test('confirmarRevision conserva 409 funcional y normaliza contratos inválidos', async () => {
  await conFetch(
    async () => respuestaJson({
      ok: false,
      error: 'El documento fue modificado. Volvé a cargar la revisión.',
    }, 409),
    async () => assert.rejects(
      confirmarRevision(DOCUMENTO.id, {}),
      (error) => error instanceof DocumentosComprasServiceError
        && error.status === 409
        && error.message === 'El documento fue modificado. Volvé a cargar la revisión.',
    ),
  )

  await conFetch(
    async () => respuestaJson({ ok: true, documento: DOCUMENTO, datos: {} }),
    async () => assert.rejects(
      confirmarRevision(DOCUMENTO.id, {}),
      (error) => error instanceof DocumentosComprasServiceError
        && error.message === 'La respuesta de confirmación no es válida.',
    ),
  )
})

test('obtenerCandidatos rechaza una respuesta inválida conservando su status', async () => {
  await conFetch(
    async () => respuestaJson({ ok: true, candidatos: null }, 200),
    async () => {
      await assert.rejects(
        obtenerCandidatos(DOCUMENTO.id, 1),
        (error) => error instanceof DocumentosComprasServiceError
          && error.status === 200
          && error.message === 'La respuesta de candidatos no es válida.',
      )
    },
  )
})

test('verificarDuplicadoDocumento reutiliza el contrato empresarial existente', async () => {
  await conFetch(async (url, options) => {
    assert.equal(
      url,
      'http://localhost:3001/api/comprobantes/verificar-duplicado?proveedor_id=20&punto_venta=1111&numero_comprobante=197635&comprobante_tipo_id=10',
    )
    assert.equal(options.credentials, 'include')
    return respuestaJson({ ok: true, duplicado: true, comprobante_id: 77 })
  }, async () => {
    assert.deepEqual(await verificarDuplicadoDocumento({
      proveedorId: 20,
      puntoVenta: 1111,
      numeroComprobante: 197635,
      comprobanteTipoId: 10,
    }), { duplicado: true, comprobanteId: 77 })
  })
})

test('verificarDuplicadoDocumento rechaza un contrato inválido con status seguro', async () => {
  await conFetch(
    async () => respuestaJson({ ok: true, duplicado: 'no' }),
    async () => assert.rejects(
      verificarDuplicadoDocumento({
        proveedorId: 20,
        puntoVenta: 1,
        numeroComprobante: 2,
        comprobanteTipoId: 10,
      }),
      (error) => error instanceof DocumentosComprasServiceError
        && error.status === 200
        && error.message === 'La respuesta de verificación de duplicado no es válida.',
    ),
  )
})

test('subirPdf envía únicamente el archivo en FormData sin fijar Content-Type', async () => {
  const archivo = new Blob(['%PDF-1.4'], { type: 'application/pdf' })

  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3001/api/documentos-compras')
    assert.equal(options.method, 'POST')
    assert.equal(options.credentials, 'include')
    assert.ok(options.body instanceof FormData)
    assert.deepEqual([...options.body.keys()], ['archivo'])
    const archivoEnviado = options.body.get('archivo')
    assert.equal(archivoEnviado.type, archivo.type)
    assert.equal(await archivoEnviado.text(), await archivo.text())
    assert.equal(options.headers.has('Content-Type'), false)
    return respuestaJson({ ok: true, documento: DOCUMENTO }, 201)
  }, async () => {
    assert.deepEqual(await subirPdf(archivo), DOCUMENTO)
  })
})

test('subirDocumento conserva el contrato HTTP y subirPdf permanece como alias compatible', () => {
  assert.equal(subirPdf, subirDocumento)
})

test('Documentos de Compras permite seleccionar PDF, JPG, JPEG y PNG desde escritorio', async () => {
  const source = await readFile(
    new URL('../src/components/documentos/DocumentosComprasPage.jsx', import.meta.url),
    'utf8',
  )

  assert.match(source, /accept="application\/pdf,image\/jpeg,image\/png,\.pdf,\.jpg,\.jpeg,\.png"/)
  assert.match(source, />\s*Subir documento\s*</)
  assert.match(source, /Subí un PDF, JPG o PNG para comenzar\./)
  assert.match(source, /await subirDocumento\(archivo\)/)
})

test('extraerDocumento usa POST con el id en la URL y sin body', async () => {
  const extraccion = {
    reutilizado: false,
    documento: { id: DOCUMENTO.id, estado: 'PENDIENTE', tieneJson: true },
    datos: { schemaVersion: 'compras_documento_v1', lineas: [] },
  }

  await conFetch(async (url, options) => {
    assert.equal(url, `http://localhost:3001/api/documentos-compras/${DOCUMENTO.id}/extraer`)
    assert.equal(options.method, 'POST')
    assert.equal(options.credentials, 'include')
    assert.equal(options.body, undefined)
    return respuestaJson({ ok: true, ...extraccion })
  }, async () => {
    assert.deepEqual(await extraerDocumento(DOCUMENTO.id), extraccion)
  })
})

test('extraerDocumento normaliza errores y rechaza contratos inválidos', async () => {
  await conFetch(
    async () => respuestaJson({ ok: false, error: 'No disponible' }, 409),
    async () => assert.rejects(
      extraerDocumento(DOCUMENTO.id),
      (error) => error instanceof DocumentosComprasServiceError
        && error.status === 409
        && error.message === 'No disponible',
    ),
  )

  await conFetch(
    async () => respuestaJson({ ok: true, reutilizado: false, documento: DOCUMENTO, datos: null }),
    async () => assert.rejects(
      extraerDocumento(DOCUMENTO.id),
      (error) => error instanceof DocumentosComprasServiceError
        && error.status === 200
        && error.message === 'La respuesta de extracción no es válida.',
    ),
  )
})

test('eliminarDocumento conserva DELETE y no envía body', async () => {
  await conFetch(async (url, options) => {
    assert.equal(url, `http://localhost:3001/api/documentos-compras/${DOCUMENTO.id}`)
    assert.equal(options.method, 'DELETE')
    assert.equal(options.body, undefined)
    return respuestaJson({ ok: true })
  }, async () => {
    assert.deepEqual(await eliminarDocumento(DOCUMENTO.id), { ok: true })
  })
})

test('obtenerPdf conserva la respuesta binaria como Blob', async () => {
  const contenido = '%PDF-1.4 prueba'
  await conFetch(async (url, options) => {
    assert.equal(url, `http://localhost:3001/api/documentos-compras/${DOCUMENTO.id}/pdf`)
    assert.equal(options.credentials, 'include')
    return new Response(contenido, { headers: { 'Content-Type': 'application/pdf' } })
  }, async () => {
    const pdf = await obtenerPdf(DOCUMENTO.id)
    assert.ok(pdf instanceof Blob)
    assert.equal(pdf.type, 'application/pdf')
    assert.equal(await pdf.text(), contenido)
  })
})

test('un 409 conserva el mensaje funcional para la operación', async () => {
  await conFetch(
    async () => respuestaJson({ ok: false, error: 'El Documento ya no está pendiente' }, 409),
    async () => {
      await assert.rejects(
        eliminarDocumento(DOCUMENTO.id),
        (error) => error instanceof DocumentosComprasServiceError
          && error.status === 409
          && error.message === 'El Documento ya no está pendiente',
      )
    },
  )
})

test('una respuesta inválida produce un error seguro', async () => {
  await conFetch(
    async () => new Response('error interno', { status: 500 }),
    async () => {
      await assert.rejects(
        listarPendientes(),
        (error) => error instanceof DocumentosComprasServiceError
          && error.status === 500
          && error.message === 'No se pudieron cargar los documentos.',
      )
    },
  )
})

test('un 401 documental conserva la invalidación global de sesión', async () => {
  let notificaciones = 0
  const desuscribir = suscribirSesionInvalida(() => { notificaciones += 1 })

  try {
    await conFetch(
      async () => respuestaJson({ ok: false, error: 'No autenticado' }, 401),
      async () => {
        await assert.rejects(listarPendientes(), DocumentosComprasServiceError)
        assert.equal(notificaciones, 1)
      },
    )
  } finally {
    desuscribir()
  }
})

test('obtenerRevision expone la capacidad de IA sólo cuando el backend la informa en true', async () => {
  const base = {
    documento: DOCUMENTO,
    datos: { schemaVersion: 'compras_documento_v2', lineas: [] },
    sugerencias: { tipo: null, proveedor: null, lineas: [] },
  }
  for (const [capacidades, esperado] of [
    [{ interpretacionContextualIA: true }, true],
    [{ interpretacionContextualIA: false }, false],
    [{ interpretacionContextualIA: 'true' }, false],
    [{}, false],
    [null, false],
    [undefined, false],
  ]) {
    await conFetch(
      async () => respuestaJson({ ok: true, ...base, ...(capacidades === undefined ? {} : { capacidades }) }),
      async () => {
        const revision = await obtenerRevision(DOCUMENTO.id)
        assert.deepEqual(revision.capacidades, { interpretacionContextualIA: esperado, interpretacionIntegralIA: false, confirmacionPieV2: false })
      },
    )
  }
})

test('DocumentosComprasServiceError conserva el code público del backend y no inventa uno', async () => {
  assert.equal(new DocumentosComprasServiceError('x', 409).code, null)
  assert.equal(new DocumentosComprasServiceError('x', 409, 'IA_ANALISIS_EN_CURSO').code, 'IA_ANALISIS_EN_CURSO')
  await conFetch(
    async () => respuestaJson({ ok: false, error: 'ocupado', code: 'IA_CAPACIDAD_AGOTADA' }, 429),
    async () => {
      await assert.rejects(
        obtenerRevision(DOCUMENTO.id),
        (error) => error instanceof DocumentosComprasServiceError
          && error.status === 429 && error.code === 'IA_CAPACIDAD_AGOTADA' && error.message === 'ocupado',
      )
    },
  )
  await conFetch(
    async () => respuestaJson({ ok: false, error: 'Error interno del servidor', code: 7 }, 500),
    async () => {
      await assert.rejects(obtenerRevision(DOCUMENTO.id), (error) => error.code === null)
    },
  )
})
