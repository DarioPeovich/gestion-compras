import assert from 'node:assert/strict'
import test from 'node:test'

import { suscribirSesionInvalida } from '../src/services/apiClient.js'
import {
  DocumentosComprasServiceError,
  eliminarDocumento,
  listarPendientes,
  obtenerDocumento,
  obtenerPdf,
  subirPdf,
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

const respuestaJson = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' },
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
