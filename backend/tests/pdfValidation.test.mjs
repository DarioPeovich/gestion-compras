import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { PDFDocument } from 'pdf-lib'

import { clasificarDocumentoSubido, validarPdfSubido } from '../src/utils/pdfValidation.js'

const crearPdf = async (pages = 1) => {
  const pdf = await PDFDocument.create()
  for (let page = 0; page < pages; page += 1) pdf.addPage([200, 200])
  return Buffer.from(await pdf.save())
}

test('validación estructural de PDF subido', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'ses-pdf-validation-'))
  const filePath = path.join(root, 'upload.tmp')
  const file = { path: filePath, originalname: 'factura.pdf', mimetype: 'application/pdf' }

  try {
    await t.test('rechaza archivo ausente', async () => {
      await assert.rejects(validarPdfSubido(), (error) => error.status === 400)
    })

    await t.test('rechaza MIME no PDF', async () => {
      await writeFile(filePath, await crearPdf())
      await assert.rejects(
        validarPdfSubido({ file: { ...file, mimetype: 'text/plain' } }),
        (error) => error.status === 400,
      )
    })

    await t.test('rechaza archivo vacío', async () => {
      await writeFile(filePath, Buffer.alloc(0))
      await assert.rejects(validarPdfSubido({ file }), (error) => error.status === 400)
    })

    await t.test('rechaza magic bytes inválidos', async () => {
      await writeFile(filePath, Buffer.from('no-es-pdf'))
      await assert.rejects(validarPdfSubido({ file }), (error) => error.status === 400)
    })

    await t.test('rechaza PDF corrupto aunque tenga magic bytes', async () => {
      await writeFile(filePath, Buffer.from('%PDF-contenido-corrupto'))
      await assert.rejects(validarPdfSubido({ file }), (error) => error.status === 400)
    })

    await t.test('rechaza límites configurables de bytes y páginas', async () => {
      const pdf = await crearPdf(2)
      await writeFile(filePath, pdf)
      await assert.rejects(
        validarPdfSubido({ file, maxBytes: pdf.length - 1 }),
        (error) => error.status === 400,
      )
      await assert.rejects(
        validarPdfSubido({ file, maxPages: 1 }),
        (error) => error.status === 400,
      )
    })

    await t.test('acepta PDF real y devuelve tamaño y páginas', async () => {
      const pdf = await crearPdf(2)
      await writeFile(filePath, pdf)
      assert.deepEqual(await validarPdfSubido({ file }), {
        pageCount: 2,
        sizeBytes: pdf.length,
      })
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('clasifica formatos admitidos por extensión y MIME sin confiar sólo en la extensión', () => {
  const base = { path: 'upload.tmp' }

  assert.deepEqual(clasificarDocumentoSubido({
    file: { ...base, originalname: 'factura.PDF', mimetype: 'application/pdf' },
  }), { tipo: 'PDF', formato: 'pdf' })
  assert.deepEqual(clasificarDocumentoSubido({
    file: { ...base, originalname: 'factura.jpg', mimetype: 'image/jpeg' },
  }), { tipo: 'IMAGEN', formato: 'jpeg' })
  assert.deepEqual(clasificarDocumentoSubido({
    file: { ...base, originalname: 'factura.jpeg', mimetype: 'image/jpeg' },
  }), { tipo: 'IMAGEN', formato: 'jpeg' })
  assert.deepEqual(clasificarDocumentoSubido({
    file: { ...base, originalname: 'factura.png', mimetype: 'image/png' },
  }), { tipo: 'IMAGEN', formato: 'png' })
  assert.throws(
    () => clasificarDocumentoSubido({
      file: { ...base, originalname: 'factura.webp', mimetype: 'image/webp' },
    }),
    (error) => error.status === 400 && /extensión/.test(error.message),
  )
  assert.throws(
    () => clasificarDocumentoSubido({
      file: { ...base, originalname: 'factura.jpg', mimetype: 'image/png' },
    }),
    (error) => error.status === 400 && /MIME/.test(error.message),
  )
})
