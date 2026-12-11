import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import express from 'express'
import multer from 'multer'

import {
  CAPTURA_MOVIL_MAX_ARCHIVOS,
  CAPTURA_MOVIL_MAX_BYTES_POR_CAMPO,
  CAPTURA_MOVIL_MAX_BYTES_POR_IMAGEN,
  CAPTURA_MOVIL_MAX_BYTES_TOTALES,
  CAPTURA_MOVIL_LIMITE_PARTES,
  CapturaMovilUploadError,
  crearProcesarUploadCapturaMovil,
  limpiarArchivosCapturaMovil,
  prepararPaginasCapturaMovil,
} from '../src/middleware/capturaMovilUpload.js'

const archivo = (index, size = 100) => ({ path: `temporal-${index}`, size })

const esperarError = (callback, code) => {
  assert.throws(callback, (error) => {
    assert.ok(error instanceof CapturaMovilUploadError)
    assert.equal(error.status, 400)
    assert.equal(error.code, code)
    return true
  })
}

test('prepara una o diez imágenes, conserva orden y aplica rotaciones default', () => {
  assert.deepEqual(prepararPaginasCapturaMovil({
    files: [archivo(1)],
    body: {},
    query: {},
  }), [{ path: 'temporal-1', rotationQuarterTurns: 0 }])

  const files = Array.from({ length: 10 }, (_, index) => archivo(index))
  const paginas = prepararPaginasCapturaMovil({ files, body: {}, query: {} })
  assert.equal(paginas.length, CAPTURA_MOVIL_MAX_ARCHIVOS)
  assert.deepEqual(paginas.map(({ path: filePath }) => filePath), files.map(({ path: filePath }) => filePath))
})

test('valida rotaciones explícitas, cantidad y valores', () => {
  const files = [archivo(1), archivo(2)]
  assert.deepEqual(prepararPaginasCapturaMovil({
    files,
    body: { rotaciones: '[0,3]' },
    query: {},
  }).map(({ rotationQuarterTurns }) => rotationQuarterTurns), [0, 3])

  for (const rotaciones of ['no-json', '{}', '[0]', '[0,4]', '[0,1.5]']) {
    esperarError(
      () => prepararPaginasCapturaMovil({ files, body: { rotaciones }, query: {} }),
      'CAPTURA_ROTACIONES_INVALIDAS',
    )
  }
})

test('rechaza cero, once, tamaño individual y acumulado sin fixtures gigantes', () => {
  esperarError(
    () => prepararPaginasCapturaMovil({ files: [], body: {}, query: {} }),
    'CAPTURA_SIN_IMAGENES',
  )
  esperarError(
    () => prepararPaginasCapturaMovil({
      files: Array.from({ length: 11 }, (_, index) => archivo(index)),
      body: {},
      query: {},
    }),
    'CAPTURA_DEMASIADAS_IMAGENES',
  )
  esperarError(
    () => prepararPaginasCapturaMovil({
      files: [archivo(1, CAPTURA_MOVIL_MAX_BYTES_POR_IMAGEN + 1)],
      body: {},
      query: {},
    }),
    'CAPTURA_TAMANIO_IMAGEN_EXCEDIDO',
  )
  esperarError(
    () => prepararPaginasCapturaMovil({
      files: Array.from({ length: 7 }, (_, index) => archivo(index, 9 * 1024 * 1024)),
      body: {},
      query: {},
    }),
    'CAPTURA_TAMANIO_TOTAL_EXCEDIDO',
  )
  assert.equal(CAPTURA_MOVIL_MAX_BYTES_TOTALES, 60 * 1024 * 1024)
})

test('rechaza campos multipart y query no declarados', () => {
  for (const input of [
    { body: { empresaId: 'no-usar' }, query: {} },
    { body: { origen: 'PDF_SUBIDO' }, query: {} },
    { body: {}, query: { usuarioId: 'no-usar' } },
    { body: {}, query: { storageKey: 'no-usar' } },
  ]) {
    esperarError(
      () => prepararPaginasCapturaMovil({ files: [archivo(1)], ...input }),
      'CAPTURA_CAMPO_INESPERADO',
    )
  }
})

test('middleware traduce campo incorrecto y limpia temporales ya recibidos', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'ses-captura-upload-test-'))
  const filePath = path.join(root, 'temporal.jpg')
  await writeFile(filePath, 'imagen')
  t.after(() => rm(root, { recursive: true, force: true }))
  const multerUpload = {
    array: () => (req, res, callback) => callback(new multer.MulterError('LIMIT_UNEXPECTED_FILE', 'otro')),
  }
  const middleware = crearProcesarUploadCapturaMovil({ multerUpload })
  const req = { files: [{ path: filePath, size: 6 }], once() {}, removeListener() {} }
  const error = await new Promise((resolve) => middleware(req, {}, resolve))

  assert.equal(error.code, 'CAPTURA_CAMPO_IMAGEN_INVALIDO')
  await assert.rejects(stat(filePath), (fsError) => fsError.code === 'ENOENT')
})

test('middleware construye páginas y cleanup elimina originales de éxito', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'ses-captura-upload-ok-'))
  const filePath = path.join(root, 'temporal.jpg')
  await writeFile(filePath, 'imagen')
  t.after(() => rm(root, { recursive: true, force: true }))
  const multerUpload = { array: () => (req, res, callback) => callback() }
  const middleware = crearProcesarUploadCapturaMovil({ multerUpload })
  const req = {
    files: [{ path: filePath, size: 6 }],
    body: { rotaciones: '[2]' },
    query: {},
    once() {},
    removeListener() {},
  }
  const error = await new Promise((resolve) => middleware(req, {}, resolve))

  assert.equal(error, undefined)
  assert.deepEqual(req.capturaMovilPaginas, [{ path: filePath, rotationQuarterTurns: 2 }])
  await limpiarArchivosCapturaMovil(req.files)
  await assert.rejects(stat(filePath), (fsError) => fsError.code === 'ENOENT')
})

test('Multer real aplica límites multipart y no deja temporales ante errores', async (t) => {
  const uploadRoot = path.join(tmpdir(), 'ses-compras-captura-movil-upload')
  const listarTemporales = async () => readdir(uploadRoot).catch((error) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  const iniciales = (await listarTemporales()).sort()
  const app = express()
  app.post('/captura', crearProcesarUploadCapturaMovil(), async (req, res) => {
    await limpiarArchivosCapturaMovil(req.files)
    res.status(201).json({ paginas: req.capturaMovilPaginas })
  })
  app.use((error, req, res, next) => {
    void limpiarArchivosCapturaMovil(req.files).then(() => {
      res.status(error.status || 500).json({ code: error.code })
    })
  })
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const { port } = server.address()
  const enviar = (form) => fetch(`http://127.0.0.1:${port}/captura`, { method: 'POST', body: form })
  const agregarImagenes = (form, cantidad, field = 'imagenes') => {
    for (let index = 0; index < cantidad; index += 1) {
      form.append(field, new Blob([`imagen-${index}`], { type: 'image/jpeg' }), `${index}.jpg`)
    }
  }

  const una = new FormData()
  agregarImagenes(una, 1)
  const respuestaUna = await enviar(una)
  assert.equal(respuestaUna.status, 201)
  assert.deepEqual((await respuestaUna.json()).paginas.map(({ rotationQuarterTurns }) => rotationQuarterTurns), [0])

  const diez = new FormData()
  agregarImagenes(diez, 10)
  diez.append('rotaciones', JSON.stringify(Array.from({ length: 10 }, (_, index) => index % 4)))
  const respuestaDiez = await enviar(diez)
  assert.equal(respuestaDiez.status, 201)
  assert.deepEqual(
    (await respuestaDiez.json()).paginas.map(({ rotationQuarterTurns }) => rotationQuarterTurns),
    [0, 1, 2, 3, 0, 1, 2, 3, 0, 1],
  )

  const camposExcedidos = new FormData()
  agregarImagenes(camposExcedidos, 1)
  camposExcedidos.append('rotaciones', '[0]')
  camposExcedidos.append('extra', 'no-admitido')
  const respuestaCamposExcedidos = await enviar(camposExcedidos)
  assert.equal(respuestaCamposExcedidos.status, 400)
  assert.equal((await respuestaCamposExcedidos.json()).code, 'CAPTURA_DEMASIADOS_CAMPOS')

  const campoExcedido = new FormData()
  agregarImagenes(campoExcedido, 1)
  campoExcedido.append('rotaciones', '0'.repeat(CAPTURA_MOVIL_MAX_BYTES_POR_CAMPO + 1))
  const respuestaCampoExcedido = await enviar(campoExcedido)
  assert.equal(respuestaCampoExcedido.status, 400)
  assert.equal((await respuestaCampoExcedido.json()).code, 'CAPTURA_TAMANIO_CAMPO_EXCEDIDO')

  const once = new FormData()
  agregarImagenes(once, 11)
  const respuestaOnce = await enviar(once)
  assert.equal(respuestaOnce.status, 400)
  assert.equal((await respuestaOnce.json()).code, 'CAPTURA_DEMASIADAS_IMAGENES')

  const incorrecto = new FormData()
  agregarImagenes(incorrecto, 1, 'archivo')
  const respuestaIncorrecta = await enviar(incorrecto)
  assert.equal(respuestaIncorrecta.status, 400)
  assert.equal((await respuestaIncorrecta.json()).code, 'CAPTURA_CAMPO_IMAGEN_INVALIDO')

  assert.deepEqual((await listarTemporales()).sort(), iniciales)
})

test('Multer real traduce el exceso de partes y limpia archivos temporales', async (t) => {
  assert.equal(CAPTURA_MOVIL_LIMITE_PARTES, 12)
  const root = await mkdtemp(path.join(tmpdir(), 'ses-captura-partes-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const multerUpload = multer({
    dest: root,
    limits: {
      files: CAPTURA_MOVIL_MAX_ARCHIVOS,
      fileSize: CAPTURA_MOVIL_MAX_BYTES_POR_IMAGEN,
      fields: 10,
      fieldSize: CAPTURA_MOVIL_MAX_BYTES_POR_CAMPO,
      parts: 2,
    },
  })
  const app = express()
  app.post('/captura', crearProcesarUploadCapturaMovil({ multerUpload }), async (req, res) => {
    await limpiarArchivosCapturaMovil(req.files)
    res.status(201).end()
  })
  app.use((error, req, res, next) => {
    void limpiarArchivosCapturaMovil(req.files).then(() => {
      res.status(error.status || 500).json({ code: error.code })
    })
  })
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  t.after(() => new Promise((resolve) => server.close(resolve)))

  const form = new FormData()
  form.append('imagenes', new Blob(['imagen'], { type: 'image/jpeg' }), 'imagen.jpg')
  form.append('rotaciones', '[0]')
  // Multer 2.5.0: `parts` es el máximo admitido; con parts: 2, la tercera parte lo excede.
  form.append('adicional', 'x')
  const response = await fetch(`http://127.0.0.1:${server.address().port}/captura`, {
    method: 'POST',
    body: form,
  })

  assert.equal(response.status, 400)
  assert.equal((await response.json()).code, 'CAPTURA_DEMASIADAS_PARTES')
  assert.deepEqual(await readdir(root), [])
})
