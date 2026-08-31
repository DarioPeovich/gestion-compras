import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { PDFDocument } from 'pdf-lib'
import sharp from 'sharp'

import {
  CAPTURA_MOVIL_JPEG_QUALITY,
  CAPTURA_MOVIL_LIMIT_INPUT_PIXELS,
  CAPTURA_MOVIL_MAX_LADO,
  CapturaMovilPdfError,
  crearCapturaMovilPdfService,
} from '../src/services/capturaMovilPdfService.js'

const crearEntorno = async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'ses-captura-test-'))
  const originals = path.join(root, 'originales')
  await sharp({ create: { width: 1, height: 1, channels: 3, background: 'white' } })
    .jpeg()
    .toFile(path.join(root, 'inicializador.jpg'))
  await mkdir(originals)
  t.after(() => rm(root, { recursive: true, force: true }))
  return {
    root,
    originals,
    service: crearCapturaMovilPdfService({ temporaryRoot: root }),
  }
}

const crearImagen = async ({ directory, name, format = 'jpeg', width = 120, height = 80, orientation }) => {
  const filePath = path.join(directory, name)
  let pipeline = sharp({
    create: { width, height, channels: 3, background: { r: 220, g: 80, b: 40 } },
  })
  if (orientation) pipeline = pipeline.withMetadata({ orientation })
  if (format === 'jpeg') pipeline = pipeline.jpeg({ quality: 95 })
  else if (format === 'png') pipeline = pipeline.png()
  else if (format === 'webp') pipeline = pipeline.webp()
  await pipeline.toFile(filePath)
  pipeline.destroy()
  return filePath
}

const cargarPdf = async (filePath) => PDFDocument.load(await readFile(filePath))

const COLORES_EXIF = {
  rojo: [240, 20, 20],
  verde: [20, 220, 20],
  azul: [20, 20, 240],
  amarillo: [240, 220, 20],
  magenta: [240, 20, 220],
  cyan: [20, 220, 220],
}

const crearImagenExifAsimetrica = async ({ directory }) => {
  const width = 90
  const height = 60
  const cellWidth = 30
  const cellHeight = 30
  const matriz = [
    [COLORES_EXIF.rojo, COLORES_EXIF.verde, COLORES_EXIF.azul],
    [COLORES_EXIF.amarillo, COLORES_EXIF.magenta, COLORES_EXIF.cyan],
  ]
  const data = Buffer.alloc(width * height * 3)

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const color = matriz[Math.floor(y / cellHeight)][Math.floor(x / cellWidth)]
      const offset = (y * width + x) * 3
      data[offset] = color[0]
      data[offset + 1] = color[1]
      data[offset + 2] = color[2]
    }
  }

  const filePath = path.join(directory, 'orientada-asimetrica.jpg')
  await sharp(data, { raw: { width, height, channels: 3 } })
    .withMetadata({ orientation: 5 })
    .jpeg({ quality: 100, chromaSubsampling: '4:4:4' })
    .toFile(filePath)
  return filePath
}

const leerPixel = ({ data, info }, x, y) => {
  const offset = (y * info.width + x) * info.channels
  return [data[offset], data[offset + 1], data[offset + 2]]
}

const assertColorAproximado = (actual, esperado) => {
  for (let canal = 0; canal < 3; canal += 1) {
    assert.ok(Math.abs(actual[canal] - esperado[canal]) <= 40)
  }
}

const esperarError = async (promise, code) => {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof CapturaMovilPdfError)
    assert.equal(error.code, code)
    assert.doesNotMatch(error.message, /[A-Z]:\\|ses-captura-test/i)
    return true
  })
}

test('genera un PDF válido desde JPEG y expone metadata mínima', async (t) => {
  const entorno = await crearEntorno(t)
  const jpeg = await crearImagen({ directory: entorno.originals, name: 'pagina.jpg' })
  const resultado = await entorno.service.generarPdfDesdeImagenes({ paginas: [{ path: jpeg }] })

  assert.equal(resultado.pageCount, 1)
  assert.ok(resultado.pdfSizeBytes > 0)
  assert.deepEqual(resultado.paginas, [{
    width: 120,
    height: 80,
    formatoOriginal: 'jpeg',
    rotationQuarterTurns: 0,
  }])
  assert.equal((await readFile(resultado.pathPdfTemporal)).subarray(0, 5).toString('ascii'), '%PDF-')
  assert.equal((await cargarPdf(resultado.pathPdfTemporal)).getPageCount(), 1)
  await resultado.cleanup()
})

test('acepta PNG y genera una página JPEG normalizada', async (t) => {
  const entorno = await crearEntorno(t)
  const png = await crearImagen({ directory: entorno.originals, name: 'pagina.png', format: 'png' })
  const resultado = await entorno.service.generarPdfDesdeImagenes({ paginas: [{ path: png }] })

  assert.equal(resultado.paginas[0].formatoOriginal, 'png')
  assert.equal(resultado.pageCount, 1)
  await resultado.cleanup()
})

test('preserva el orden recibido en un PDF JPEG y PNG multipágina', async (t) => {
  const entorno = await crearEntorno(t)
  const primera = await crearImagen({ directory: entorno.originals, name: '1.jpg', width: 101, height: 81 })
  const segunda = await crearImagen({ directory: entorno.originals, name: '2.png', format: 'png', width: 202, height: 82 })
  const tercera = await crearImagen({ directory: entorno.originals, name: '3.jpg', width: 303, height: 83 })
  const resultado = await entorno.service.generarPdfDesdeImagenes({
    paginas: [primera, segunda, tercera].map((filePath) => ({ path: filePath })),
  })

  assert.equal(resultado.pageCount, 3)
  assert.deepEqual(resultado.paginas.map(({ width }) => width), [101, 202, 303])
  assert.equal((await cargarPdf(resultado.pathPdfTemporal)).getPageCount(), 3)
  await resultado.cleanup()
})

test('acepta el máximo de diez páginas y rechaza cero u once', async (t) => {
  const entorno = await crearEntorno(t)
  const imagen = await crearImagen({ directory: entorno.originals, name: 'pagina.jpg' })
  const resultado = await entorno.service.generarPdfDesdeImagenes({
    paginas: Array.from({ length: 10 }, () => ({ path: imagen })),
  })
  assert.equal(resultado.pageCount, 10)
  await resultado.cleanup()

  await esperarError(entorno.service.generarPdfDesdeImagenes({ paginas: [] }), 'INVALID_PAGE_COUNT')
  await esperarError(
    entorno.service.generarPdfDesdeImagenes({ paginas: Array.from({ length: 11 }, () => ({ path: imagen })) }),
    'INVALID_PAGE_COUNT',
  )
})

test('materializa giros de 0, 90, 180 y 270 grados', async (t) => {
  const entorno = await crearEntorno(t)
  const imagen = await crearImagen({ directory: entorno.originals, name: 'giro.jpg', width: 120, height: 80 })
  const resultado = await entorno.service.generarPdfDesdeImagenes({
    paginas: [0, 1, 2, 3].map((rotationQuarterTurns) => ({ path: imagen, rotationQuarterTurns })),
  })

  assert.deepEqual(
    resultado.paginas.map(({ width, height, rotationQuarterTurns }) => ({ width, height, rotationQuarterTurns })),
    [
      { width: 120, height: 80, rotationQuarterTurns: 0 },
      { width: 80, height: 120, rotationQuarterTurns: 1 },
      { width: 120, height: 80, rotationQuarterTurns: 2 },
      { width: 80, height: 120, rotationQuarterTurns: 3 },
    ],
  )
  await resultado.cleanup()
})

test('rechaza rotaciones fuera del contrato', async (t) => {
  const entorno = await crearEntorno(t)
  const imagen = await crearImagen({ directory: entorno.originals, name: 'pagina.jpg' })
  for (const rotationQuarterTurns of [-1, 4, 1.5, '1']) {
    await esperarError(
      entorno.service.generarPdfDesdeImagenes({ paginas: [{ path: imagen, rotationQuarterTurns }] }),
      'INVALID_ROTATION',
    )
  }
})

test('rechaza URI y Data URL sin confundir paths de unidades Windows', async (t) => {
  const entorno = await crearEntorno(t)
  for (const uri of [
    'http://servidor/imagen.jpg',
    'https://servidor/imagen.jpg',
    'ftp://servidor/imagen.jpg',
    'file:///temp/imagen.jpg',
    'data:image/jpeg;base64,AA==',
  ]) {
    await esperarError(
      entorno.service.generarPdfDesdeImagenes({ paginas: [{ path: uri }] }),
      'INVALID_IMAGE_PATH',
    )
  }

  for (const windowsPath of [
    'C:/ses-captura-path-inexistente/imagen.jpg',
    'D:\\ses-captura-path-inexistente\\imagen.jpg',
  ]) {
    await esperarError(
      entorno.service.generarPdfDesdeImagenes({ paginas: [{ path: windowsPath }] }),
      'IMAGE_NOT_FOUND',
    )
  }
})

test('reduce el lado mayor a 3000 y no agranda imágenes menores', async (t) => {
  const entorno = await crearEntorno(t)
  const grande = await crearImagen({ directory: entorno.originals, name: 'grande.jpg', width: 3200, height: 1600 })
  const chica = await crearImagen({ directory: entorno.originals, name: 'chica.png', format: 'png', width: 640, height: 480 })
  const resultado = await entorno.service.generarPdfDesdeImagenes({
    paginas: [{ path: grande }, { path: chica }],
  })

  assert.deepEqual(resultado.paginas.map(({ width, height }) => [width, height]), [[3000, 1500], [640, 480]])
  await resultado.cleanup()
})

test('rechaza archivo inexistente, no regular, corrupto y WebP', async (t) => {
  const entorno = await crearEntorno(t)
  const corrupto = path.join(entorno.originals, 'corrupto.jpg')
  await writeFile(corrupto, 'no-es-imagen')
  const webp = await crearImagen({ directory: entorno.originals, name: 'pagina.webp', format: 'webp' })

  await esperarError(
    entorno.service.generarPdfDesdeImagenes({ paginas: [{ path: path.join(entorno.originals, 'ausente.jpg') }] }),
    'IMAGE_NOT_FOUND',
  )
  await esperarError(
    entorno.service.generarPdfDesdeImagenes({ paginas: [{ path: entorno.originals }] }),
    'IMAGE_NOT_REGULAR_FILE',
  )
  await esperarError(entorno.service.generarPdfDesdeImagenes({ paginas: [{ path: corrupto }] }), 'INVALID_IMAGE')
  await esperarError(
    entorno.service.generarPdfDesdeImagenes({ paginas: [{ path: webp }] }),
    'UNSUPPORTED_IMAGE_FORMAT',
  )
})

test('auto-orienta EXIF espejado antes de aplicar el giro manual', async (t) => {
  const entorno = await crearEntorno(t)
  const imagen = await crearImagenExifAsimetrica({ directory: entorno.originals })
  const resultado = await entorno.service.generarPdfDesdeImagenes({
    paginas: [{ path: imagen, rotationQuarterTurns: 1 }],
  })
  const normalizada = await sharp(path.join(path.dirname(resultado.pathPdfTemporal), 'pagina-01.jpg'))
    .raw()
    .toBuffer({ resolveWithObject: true })

  assert.deepEqual(
    { width: resultado.paginas[0].width, height: resultado.paginas[0].height },
    { width: 90, height: 60 },
  )
  const posicionesEsperadas = [
    [15, 15, COLORES_EXIF.azul],
    [45, 15, COLORES_EXIF.verde],
    [75, 15, COLORES_EXIF.rojo],
    [15, 45, COLORES_EXIF.cyan],
    [45, 45, COLORES_EXIF.magenta],
    [75, 45, COLORES_EXIF.amarillo],
  ]
  for (const [x, y, color] of posicionesEsperadas) {
    assertColorAproximado(leerPixel(normalizada, x, y), color)
  }
  await resultado.cleanup()
})

test('cleanup es idempotente, elimina sólo temporales propios y conserva originales', async (t) => {
  const entorno = await crearEntorno(t)
  const imagen = await crearImagen({ directory: entorno.originals, name: 'original.jpg' })
  const resultado = await entorno.service.generarPdfDesdeImagenes({ paginas: [{ path: imagen }] })
  const operationDirectory = path.dirname(resultado.pathPdfTemporal)

  await resultado.cleanup()
  await resultado.cleanup()
  await assert.rejects(access(operationDirectory))
  assert.ok((await stat(imagen)).isFile())
})

test('un error a mitad de operación limpia normalizados previos y conserva originales', async (t) => {
  const entorno = await crearEntorno(t)
  const valida = await crearImagen({ directory: entorno.originals, name: 'valida.jpg' })
  const corrupta = path.join(entorno.originals, 'corrupta.png')
  await writeFile(corrupta, 'corrupta')

  await esperarError(
    entorno.service.generarPdfDesdeImagenes({ paginas: [{ path: valida }, { path: corrupta }] }),
    'INVALID_IMAGE',
  )

  assert.deepEqual((await readdir(entorno.root)).sort(), ['inicializador.jpg', 'originales'])
  assert.ok((await stat(valida)).isFile())
  assert.ok((await stat(corrupta)).isFile())
})

test('operaciones concurrentes usan directorios temporales distintos', async (t) => {
  const entorno = await crearEntorno(t)
  const imagen = await crearImagen({ directory: entorno.originals, name: 'pagina.jpg' })
  const [primera, segunda] = await Promise.all([
    entorno.service.generarPdfDesdeImagenes({ paginas: [{ path: imagen }] }),
    entorno.service.generarPdfDesdeImagenes({ paginas: [{ path: imagen }] }),
  ])

  assert.notEqual(path.dirname(primera.pathPdfTemporal), path.dirname(segunda.pathPdfTemporal))
  await Promise.all([primera.cleanup(), segunda.cleanup()])
})

test('encapsula un fallo de mkdtemp sin exponer el temporaryRoot', async () => {
  const temporaryRoot = path.join(tmpdir(), 'ses-captura-root-inexistente', 'nivel-inexistente')
  const service = crearCapturaMovilPdfService({ temporaryRoot })

  await assert.rejects(
    service.generarPdfDesdeImagenes({ paginas: [{ path: 'C:/imagen-inexistente.jpg' }] }),
    (error) => {
      assert.ok(error instanceof CapturaMovilPdfError)
      assert.equal(error.code, 'TEMPORARY_STORAGE_ERROR')
      assert.equal(error.message, 'No se pudo preparar el almacenamiento temporal de la captura')
      assert.ok(error.cause instanceof Error)
      assert.doesNotMatch(error.message, /ses-captura-root-inexistente|[A-Z]:\\/i)
      return true
    },
  )
})

test('expone las políticas técnicas V1 acordadas', () => {
  assert.equal(CAPTURA_MOVIL_MAX_LADO, 3000)
  assert.equal(CAPTURA_MOVIL_JPEG_QUALITY, 90)
  assert.equal(CAPTURA_MOVIL_LIMIT_INPUT_PIXELS, 50_000_000)
})
