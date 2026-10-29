import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import {
  combinarConGuardado, construirRenglonesDocumentales, crearManejadorMatching, escribirGuardado, identificarDocumento,
  leerGuardado, registrarRenglon, resumir, validarEntradaRenglon,
} from '../scripts/experimentos/matchingPresentacionesIntegral5.js'

// Laboratorio IA — INTEGRAL_5: pantalla de matching y presentación confirmada. Sin OpenAI, base de datos ni red externa.
// El registro es un FIXTURE mínimo con la forma de la ejecución original; las descripciones traen «X6» para comprobar que
// el sistema NO deduce packs de ellas.

const registro = {
  ejecucionId: 'ejec-1',
  documento: { id: 'doc-1', pdf: { sha256: 'a'.repeat(64) }, comprobante: { categoria: 'FACTURA', letra: 'A', puntoVenta: 4, numero: 254179 }, proveedorImpreso: { razonSocial: 'Proveedor' } },
  entrada: {
    observadoEnDocumento: { renglones: [
      { numeroLinea: 1, codigoImpreso: '001', descripcionImpresa: 'GASEOSA PET X6 1500CC', cantidadImpresa: '1.000' },
      { numeroLinea: 2, codigoImpreso: '002', descripcionImpresa: 'AGUA 4X6', cantidadImpresa: '2.000' },
      { numeroLinea: 3, codigoImpreso: '003', descripcionImpresa: 'SIN ARTICULO', cantidadImpresa: '1.000' },
    ] },
    conocidoPorSes: { articulosPorRenglon: [
      { numeroLinea: 1, articuloSesId: 526, origenAsociacion: 'CORRECCION_OPERADOR', maestro: { disponible: true, descripcion: 'GASEOSA SES' } },
      { numeroLinea: 2, articuloSesId: 522, origenAsociacion: 'CORRECCION_OPERADOR', maestro: { disponible: false } },
      { numeroLinea: 3, articuloSesId: null, origenAsociacion: null, maestro: { disponible: false } },
    ] },
  },
}
const documento = identificarDocumento(registro, 'b'.repeat(64))
const renglones = construirRenglonesDocumentales(registro)
const ok = { confirmado: true, matchingCorrecto: true, modoFacturacion: 'PACK', unidadesPorPack: 6 }

test('los renglones salen de la ejecución y el que no tiene artículo SES queda sin matching', () => {
  assert.equal(renglones.length, 3)
  assert.deepEqual(renglones[0].matching, { articuloSesId: 526, origenAsociacion: 'CORRECCION_OPERADOR', descripcionSes: 'GASEOSA SES' })
  assert.equal(renglones[1].matching.descripcionSes, null)
  assert.equal(renglones[2].matching, null)
  assert.match(documento.descripcion, /Proveedor FACTURA A 0004-00254179/)
})

test('sin guardado todo está pendiente y no se infiere ninguna presentación de las descripciones', () => {
  const combinados = combinarConGuardado(renglones, { renglones: [] })
  assert.ok(combinados.every((r) => r.estado === 'PENDIENTE' && r.modoFacturacion === null && r.unidadesPorPack === null && !r.matchingCorrecto))
  assert.deepEqual(resumir(combinados), { total: 3, confirmados: 0, pendientes: 3, numerosPendientes: [1, 2, 3] })
})

test('validaciones de confirmación', () => {
  const v = (entrada, renglon = renglones[0]) => validarEntradaRenglon(entrada, renglon)
  assert.deepEqual(v(ok).valor, { confirmado: true, matchingCorrecto: true, modoFacturacion: 'PACK', unidadesPorPack: 6 })
  assert.match(v({ ...ok, unidadesPorPack: null }).error, /necesita unidades/)
  for (const invalido of [0, -3, 1.5, '6', NaN, Infinity]) assert.ok(v({ ...ok, unidadesPorPack: invalido }).error, String(invalido))
  assert.match(v({ ...ok, modoFacturacion: null, unidadesPorPack: null }).error, /elegir UNIDAD o PACK/)
  assert.match(v({ ...ok, modoFacturacion: 'CAJA' }).error, /UNIDAD o PACK/)
  assert.match(v({ ...ok, matchingCorrecto: false }).error, /corresponde/)
  assert.match(v(ok, renglones[2]).error, /sin artículo SES/)
  assert.match(v({ ...ok, confirmado: 'si' }).error, /confirmado/)
  assert.match(v({ ...ok, modoFacturacion: 'UNIDAD' }).error, /sólo corresponden a PACK/)
  assert.ok(v(null).error && v([]).error)
  // UNIDAD confirma sin unidades por pack.
  assert.deepEqual(v({ confirmado: true, matchingCorrecto: true, modoFacturacion: 'UNIDAD' }).valor.unidadesPorPack, null)
  // Un borrador parcial es válido pero un valor inválido nunca se guarda.
  assert.ok(v({ confirmado: false, matchingCorrecto: false, modoFacturacion: 'PACK' }).valor)
  assert.ok(v({ confirmado: false, matchingCorrecto: false, modoFacturacion: 'PACK', unidadesPorPack: 0 }).error)
  assert.ok(v({ confirmado: false, matchingCorrecto: true }, renglones[2]).error)
})

test('persistencia: se guarda, se recupera, se modifica y detecta cambios del matching', async () => {
  const carpeta = await mkdtemp(path.join(tmpdir(), 'integral5-'))
  try {
    const archivo = path.join(carpeta, 'sub', 'matching.json')
    let guardado = await leerGuardado(archivo, documento)
    assert.deepEqual(guardado.renglones, [])
    guardado = registrarRenglon({ guardado, renglon: renglones[0], valor: validarEntradaRenglon(ok, renglones[0]).valor, ahora: new Date('2026-10-29T12:00:00Z') })
    await escribirGuardado(archivo, guardado)

    const releido = await leerGuardado(archivo, documento)
    assert.deepEqual(releido.renglones[0], {
      documentoId: 'doc-1', numeroLinea: 1, codigoImpreso: '001', articuloSesId: 526, matchingCorrecto: true,
      modoFacturacion: 'PACK', unidadesPorPack: 6, estado: 'CONFIRMADO', confirmadoEn: '2026-10-29T12:00:00.000Z',
    })
    let combinados = combinarConGuardado(renglones, releido)
    assert.equal(combinados[0].estado, 'CONFIRMADO')
    assert.deepEqual(resumir(combinados), { total: 3, confirmados: 1, pendientes: 2, numerosPendientes: [2, 3] })

    // Modificar una confirmación anterior (PACK 6 → UNIDAD) reemplaza el registro, no lo duplica.
    const cambiado = registrarRenglon({ guardado: releido, renglon: renglones[0], valor: validarEntradaRenglon({ confirmado: true, matchingCorrecto: true, modoFacturacion: 'UNIDAD' }, renglones[0]).valor })
    assert.equal(cambiado.renglones.length, 1)
    assert.equal(cambiado.renglones[0].unidadesPorPack, null)
    assert.equal(releido.renglones[0].unidadesPorPack, 6, 'no muta el guardado recibido')

    // Si el artículo SES del renglón cambió, la confirmación vieja no vale.
    const otro = renglones.map((r) => (r.numeroLinea === 1 ? { ...r, matching: { ...r.matching, articuloSesId: 999 } } : r))
    combinados = combinarConGuardado(otro, releido)
    assert.equal(combinados[0].estado, 'PENDIENTE')
    assert.match(combinados[0].advertencia, /cambió/)
    assert.equal(combinados[0].modoFacturacion, null)

    // El archivo de otro documento se rechaza.
    await assert.rejects(leerGuardado(archivo, { ...documento, documentoId: 'otro' }), /otro documento/)
    await writeFile(archivo, JSON.stringify({ ...releido, version: 'x' }))
    await assert.rejects(leerGuardado(archivo, documento), /Versión/)
  } finally {
    await rm(carpeta, { recursive: true, force: true })
  }
})

test('API HTTP: guarda, valida, persiste y rechaza hosts y contenidos ajenos', async () => {
  const carpeta = await mkdtemp(path.join(tmpdir(), 'integral5-'))
  const archivo = path.join(carpeta, 'matching.json')
  const servidor = http.createServer(crearManejadorMatching({ renglones, documento, archivo, pagina: '<html></html>' }))
  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${servidor.address().port}`
  const poner = (n, cuerpo, cabeceras = { 'Content-Type': 'application/json' }) =>
    fetch(`${base}/api/renglones/${n}`, { method: 'PUT', headers: cabeceras, body: typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo) })
  try {
    assert.equal(await (await fetch(`${base}/`)).text(), '<html></html>')
    let estado = await (await fetch(`${base}/api/estado`)).json()
    assert.equal(estado.resumen.pendientes, 3)

    const exito = await poner(1, ok)
    assert.equal(exito.status, 200)
    assert.equal((await exito.json()).resumen.confirmados, 1)
    assert.equal((await poner(1, { ...ok, unidadesPorPack: 0 })).status, 400)
    assert.equal((await poner(3, ok)).status, 400)
    assert.equal((await poner(99, ok)).status, 404)
    assert.equal((await poner(1, ok, { 'Content-Type': 'text/plain' })).status, 415)
    assert.equal((await poner(1, '{no es json')).status, 400)
    assert.equal((await poner(1, JSON.stringify({ x: 'a'.repeat(20000) }))).status, 413)

    // Reiniciar el servidor (cerrar y volver a abrir la pantalla) conserva lo confirmado.
    const otro = http.createServer(crearManejadorMatching({ renglones, documento, archivo, pagina: '' }))
    await new Promise((resolve) => otro.listen(0, '127.0.0.1', resolve))
    estado = await (await fetch(`http://127.0.0.1:${otro.address().port}/api/estado`)).json()
    await new Promise((resolve) => otro.close(resolve))
    assert.equal(estado.renglones[0].estado, 'CONFIRMADO')
    assert.equal(estado.renglones[0].unidadesPorPack, 6)
    assert.equal(JSON.parse(await readFile(archivo, 'utf8')).renglones.length, 1)

    // Escrituras simultáneas sobre renglones distintos no se pisan.
    await Promise.all([poner(1, { confirmado: true, matchingCorrecto: true, modoFacturacion: 'UNIDAD' }), poner(2, { confirmado: false, matchingCorrecto: true, modoFacturacion: 'PACK', unidadesPorPack: 24 })])
    assert.deepEqual(JSON.parse(await readFile(archivo, 'utf8')).renglones.map((r) => [r.numeroLinea, r.estado]), [[1, 'CONFIRMADO'], [2, 'PENDIENTE']])
  } finally {
    await new Promise((resolve) => servidor.close(resolve))
    await rm(carpeta, { recursive: true, force: true })
  }
})

test('el host se valida con una petición cruda con Host ajeno', async () => {
  const servidor = http.createServer(crearManejadorMatching({ renglones, documento, archivo: path.join(tmpdir(), 'no-se-escribe.json'), pagina: '' }))
  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve))
  try {
    const estado = await new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port: servidor.address().port, path: '/api/estado', headers: { Host: 'atacante.example' } }, (res) => { res.resume(); resolve(res.statusCode) }).on('error', reject)
    })
    assert.equal(estado, 403)
  } finally {
    await new Promise((resolve) => servidor.close(resolve))
  }
})
