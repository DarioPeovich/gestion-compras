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
    assert.equal(url, 'http://localhost:3000/api/documentos-compras/captura-movil')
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
    assert.equal(url, 'http://localhost:3000/api/documentos-compras/captura-movil')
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
    assert.equal(url, 'http://localhost:3000/api/documentos-compras')
    assert.equal(options.credentials, 'include')
    assert.equal(options.method, undefined)
    return respuestaJson({ ok: true, documentos: [DOCUMENTO] })
  }, async () => {
    assert.deepEqual(await listarPendientes(), [DOCUMENTO])
  })
})

test('obtenerDocumento consulta el detalle por id', async () => {
  await conFetch(async (url, options) => {
    assert.equal(url, `http://localhost:3000/api/documentos-compras/${DOCUMENTO.id}`)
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
    assert.equal(url, `http://localhost:3000/api/documentos-compras/${DOCUMENTO.id}/revision`)
    assert.equal(options.credentials, 'include')
    return respuestaJson({ ok: true, ...revision })
  }, async () => {
    assert.deepEqual(await obtenerRevision(DOCUMENTO.id), revision)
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
    assert.equal(url, 'http://localhost:3000/api/documentos-compras/evaluar-cantidad')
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
      `http://localhost:3000/api/documentos-compras/${DOCUMENTO.id}/evaluar-economia-revision`,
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
    `http://localhost:3000/api/documentos-compras/${DOCUMENTO.id}/reglas-economicas-proveedor/7%2F8`,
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
    `http://localhost:3000/api/documentos-compras/${DOCUMENTO.id}/lineas/2/candidatos`,
    `http://localhost:3000/api/documentos-compras/${DOCUMENTO.id}/lineas/2/candidatos?proveedorId=7%2F8`,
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
    assert.equal(url, `http://localhost:3000/api/documentos-compras/${DOCUMENTO.id}/confirmar-revision`)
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
      'http://localhost:3000/api/comprobantes/verificar-duplicado?proveedor_id=20&punto_venta=1111&numero_comprobante=197635&comprobante_tipo_id=10',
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
    assert.equal(url, 'http://localhost:3000/api/documentos-compras')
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
    assert.equal(url, `http://localhost:3000/api/documentos-compras/${DOCUMENTO.id}/extraer`)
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
    assert.equal(url, `http://localhost:3000/api/documentos-compras/${DOCUMENTO.id}`)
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
    assert.equal(url, `http://localhost:3000/api/documentos-compras/${DOCUMENTO.id}/pdf`)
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
