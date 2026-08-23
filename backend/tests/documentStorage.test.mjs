import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  crearDocumentStorage,
  crearStorageKeyDocumento,
  DocumentStorageError,
} from '../src/services/documentStorage.js'
import { calcularSha256Archivo } from '../src/utils/fileHash.js'

const EMPRESA_A = '11111111-1111-4111-8111-111111111111'
const EMPRESA_B = '22222222-2222-4222-8222-222222222222'
const DOCUMENTO_ID = '33333333-3333-4333-8333-333333333333'

const leerStream = async (stream) => {
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return Buffer.concat(chunks)
}

test('storage documental local: seguridad, operaciones, hash y aislamiento', async (t) => {
  const testRoot = await mkdtemp(path.join(tmpdir(), 'ses-document-storage-'))
  const storageRoot = path.join(testRoot, 'storage')
  const sourcePath = path.join(testRoot, 'origen.pdf')
  const contenidoA = Buffer.from('%PDF-archivo-empresa-a')
  const contenidoB = Buffer.from('%PDF-archivo-empresa-b')
  const storageKey = crearStorageKeyDocumento({
    documentoId: DOCUMENTO_ID,
    fecha: new Date('2026-08-22T12:00:00.000Z'),
  })

  await t.test('A genera una storage key POSIX determinista', () => {
    assert.equal(storageKey, `documentos/2026/08/${DOCUMENTO_ID}.pdf`)
  })

  await t.test('B rechaza documentoId inválido', () => {
    assert.throws(
      () => crearStorageKeyDocumento({ documentoId: 'invalido' }),
      (error) => error instanceof DocumentStorageError && error.code === 'INVALID_DOCUMENT_ID',
    )
  })

  await t.test('configuración ausente falla recién al utilizar el storage', () => {
    const rootAnterior = process.env.SES_DOCUMENT_STORAGE_ROOT
    delete process.env.SES_DOCUMENT_STORAGE_ROOT
    try {
      assert.throws(
        () => crearDocumentStorage(),
        (error) => error.code === 'STORAGE_NOT_CONFIGURED',
      )
    } finally {
      if (rootAnterior !== undefined) process.env.SES_DOCUMENT_STORAGE_ROOT = rootAnterior
    }
  })

  const storage = crearDocumentStorage({ root: storageRoot })

  await t.test('C rechaza empresaId inválido', async () => {
    await assert.rejects(
      storage.exists({ empresaId: 'empresa-libre', storageKey }),
      (error) => error.code === 'INVALID_EMPRESA_ID',
    )
  })

  const invalidKeys = [
    ['/documentos/a.pdf', 'D absoluta'],
    ['../a.pdf', 'E traversal inicial'],
    ['documentos/../../a.pdf', 'E traversal interno'],
    ['..\\a.pdf', 'F backslash'],
    ['C:\\a.pdf', 'F ruta Windows'],
    ['\\\\server\\a.pdf', 'F UNC'],
    ['http://example.test/a.pdf', 'G HTTP'],
    ['https://example.test/a.pdf', 'G HTTPS'],
    ['file://documentos/a.pdf', 'G file URL'],
    ['', 'G key vacía'],
  ]

  for (const [invalidKey, label] of invalidKeys) {
    await t.test(`${label}: rechaza storageKey insegura`, async () => {
      await assert.rejects(
        storage.exists({ empresaId: EMPRESA_A, storageKey: invalidKey }),
        (error) => error.code === 'INVALID_STORAGE_KEY',
      )
    })
  }

  await writeFile(sourcePath, contenidoA)

  await t.test('H-I-N-O guarda, crea directorios y devuelve metadatos reales', async () => {
    const metadata = await storage.put({ empresaId: EMPRESA_A, storageKey, sourcePath })
    assert.equal(metadata.sizeBytes, contenidoA.length)
    assert.match(metadata.sha256, /^[0-9a-f]{64}$/)
    assert.equal(metadata.sha256, createHash('sha256').update(contenidoA).digest('hex'))

    const destination = path.join(storageRoot, EMPRESA_A, ...storageKey.split('/'))
    assert.deepEqual(await readFile(destination), contenidoA)
  })

  await t.test('J-K exists distingue existente e inexistente', async () => {
    assert.equal(await storage.exists({ empresaId: EMPRESA_A, storageKey }), true)
    assert.equal(
      await storage.exists({ empresaId: EMPRESA_A, storageKey: storageKey.replace('.pdf', '-otro.pdf') }),
      false,
    )
  })

  await t.test('L no sobrescribe un archivo existente', async () => {
    await writeFile(sourcePath, Buffer.from('contenido-nuevo'))
    await assert.rejects(
      storage.put({ empresaId: EMPRESA_A, storageKey, sourcePath }),
      (error) => error.code === 'FILE_EXISTS',
    )
    const stream = await storage.openReadStream({ empresaId: EMPRESA_A, storageKey })
    assert.deepEqual(await leerStream(stream), contenidoA)
  })

  await t.test('M openReadStream entrega el contenido y no expone paths', async () => {
    const stream = await storage.openReadStream({ empresaId: EMPRESA_A, storageKey })
    assert.deepEqual(await leerStream(stream), contenidoA)
    await assert.rejects(
      storage.openReadStream({ empresaId: EMPRESA_A, storageKey: 'documentos/inexistente.pdf' }),
      (error) => error.code === 'FILE_NOT_FOUND' && !error.message.includes(storageRoot),
    )
  })

  await t.test('N SHA-256 por stream es reproducible y cambia con el contenido', async () => {
    await writeFile(sourcePath, contenidoA)
    const hashA1 = await calcularSha256Archivo(sourcePath)
    const hashA2 = await calcularSha256Archivo(sourcePath)
    await writeFile(sourcePath, contenidoB)
    const hashB = await calcularSha256Archivo(sourcePath)
    assert.equal(hashA1, hashA2)
    assert.notEqual(hashA1, hashB)
    assert.match(hashB, /^[0-9a-f]{64}$/)
  })

  await t.test('R misma key queda aislada por empresa', async () => {
    await storage.put({ empresaId: EMPRESA_B, storageKey, sourcePath })
    const streamA = await storage.openReadStream({ empresaId: EMPRESA_A, storageKey })
    const streamB = await storage.openReadStream({ empresaId: EMPRESA_B, storageKey })
    assert.deepEqual(await leerStream(streamA), contenidoA)
    assert.deepEqual(await leerStream(streamB), contenidoB)
  })

  await t.test('cuarentena mueve, restaura y elimina definitivamente', async () => {
    const trashSourceKey = storageKey.replace('.pdf', '-trash.pdf')
    await writeFile(sourcePath, contenidoA)
    await storage.put({ empresaId: EMPRESA_A, storageKey: trashSourceKey, sourcePath })

    const { trashKey } = await storage.moveToTrash({
      empresaId: EMPRESA_A,
      storageKey: trashSourceKey,
    })
    assert.match(trashKey, /^\.trash\/[0-9a-f-]+\.pdf$/)
    assert.equal(await storage.exists({ empresaId: EMPRESA_A, storageKey: trashSourceKey }), false)
    assert.equal(await storage.exists({ empresaId: EMPRESA_A, storageKey: trashKey }), true)

    await storage.restoreFromTrash({
      empresaId: EMPRESA_A,
      storageKey: trashSourceKey,
      trashKey,
    })
    assert.equal(await storage.exists({ empresaId: EMPRESA_A, storageKey: trashSourceKey }), true)

    const segundaCuarentena = await storage.moveToTrash({
      empresaId: EMPRESA_A,
      storageKey: trashSourceKey,
    })
    assert.equal(await storage.deleteTrash({
      empresaId: EMPRESA_A,
      trashKey: segundaCuarentena.trashKey,
    }), true)
    assert.equal(await storage.deleteTrash({
      empresaId: EMPRESA_A,
      trashKey: segundaCuarentena.trashKey,
    }), false)
  })

  await t.test('S rechaza un componente físico symlink si la plataforma lo permite', async () => {
    const outside = path.join(testRoot, 'outside')
    const empresaRoot = path.join(storageRoot, EMPRESA_A)
    const unsafe = path.join(empresaRoot, 'inseguro')
    await mkdir(empresaRoot, { recursive: true })
    await mkdir(outside)

    try {
      const { symlink } = await import('node:fs/promises')
      await symlink(outside, unsafe, process.platform === 'win32' ? 'junction' : 'dir')
    } catch (error) {
      if (error.code === 'EPERM') return
      throw error
    }

    await assert.rejects(
      storage.put({ empresaId: EMPRESA_A, storageKey: 'inseguro/a.pdf', sourcePath }),
      (error) => error.code === 'PATH_OUTSIDE_ROOT',
    )
  })

  await t.test('P-Q delete elimina y es idempotente', async () => {
    assert.equal(await storage.delete({ empresaId: EMPRESA_A, storageKey }), true)
    assert.equal(await storage.exists({ empresaId: EMPRESA_A, storageKey }), false)
    assert.equal(await storage.delete({ empresaId: EMPRESA_A, storageKey }), false)
  })

  await rm(testRoot, { recursive: true, force: true })
  await t.test('T limpia el directorio temporal', async () => {
    await assert.rejects(statPath(testRoot), (error) => error.code === 'ENOENT')
  })
})

const statPath = async (filePath) => {
  const { stat } = await import('node:fs/promises')
  return stat(filePath)
}
