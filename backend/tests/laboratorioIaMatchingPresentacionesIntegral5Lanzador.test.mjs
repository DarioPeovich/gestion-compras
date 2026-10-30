import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { FUENTES_INTEGRIDAD, verificarIntegridadEjecucion } from '../scripts/experimentos/matchingPresentacionesIntegral5.js'

// Laboratorio IA — INTEGRAL_5: lanzador de la pantalla de matching con dos fuentes de integridad. Sin OpenAI, base de datos ni
// red externa: una ejecución SINTÉTICA de ocho renglones en una carpeta temporal y el servidor local en un puerto libre.

const LANZADOR = path.resolve(import.meta.dirname, '../scripts/experimentos/abrirMatchingPresentacionesIntegral5.mjs')
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const registro8 = () => ({
  ejecucionId: 'ejec-ocho',
  documento: { id: 'doc-ocho', pdf: { sha256: 'c'.repeat(64) }, comprobante: { categoria: 'FACTURA', letra: 'A', puntoVenta: 4, numero: 7 }, proveedorImpreso: { razonSocial: 'Proveedor' } },
  entrada: {
    observadoEnDocumento: { renglones: Array.from({ length: 8 }, (_, i) => ({ numeroLinea: i + 1, codigoImpreso: `C${i + 1}`, descripcionImpresa: `ARTICULO ${i + 1}`, cantidadImpresa: '1.000' })) },
    conocidoPorSes: { articulosPorRenglon: Array.from({ length: 8 }, (_, i) => ({ numeroLinea: i + 1, articuloSesId: 900 + i, origenAsociacion: 'CORRECCION_OPERADOR', maestro: { disponible: true, descripcion: `SES ${i + 1}` } })) },
  },
})
const puertoLibre = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)) }) })

const preparar = async () => {
  const carpeta = await mkdtemp(path.join(tmpdir(), 'lanzador5-'))
  const ejecucion = path.join(carpeta, 'ejecucion.json')
  await writeFile(ejecucion, JSON.stringify(registro8()))
  const huella = sha(await readFile(ejecucion))
  return { carpeta, ejecucion, huella, archivo: path.join(carpeta, 'confirmaciones', 'matching.json'), solicitud: path.join(carpeta, 'solicitud4.json') }
}
// Lanza el script; espera a que abra (devuelve el estado de la API) o a que termine con error (devuelve código y mensaje).
const lanzar = async (args) => {
  const puerto = await puertoLibre()
  const hijo = spawn(process.execPath, [LANZADOR, ...args, '--puerto', String(puerto)], { stdio: ['ignore', 'pipe', 'pipe'] })
  let salida = ''
  let errores = ''
  hijo.stdout.on('data', (d) => { salida += d })
  hijo.stderr.on('data', (d) => { errores += d })
  const fin = new Promise((resolve) => hijo.on('close', (codigo) => resolve({ codigo, salida, errores })))
  const abierto = new Promise((resolve) => {
    const intervalo = setInterval(() => { if (salida.includes('Abrí http')) { clearInterval(intervalo); resolve(true) } }, 25)
    fin.then(() => { clearInterval(intervalo); resolve(false) })
  })
  if (await abierto) {
    const estado = await (await fetch(`http://127.0.0.1:${puerto}/api/estado`)).json()
    hijo.kill()
    await fin
    return { abierto: true, estado, salida }
  }
  return { abierto: false, ...(await fin) }
}

test('verificarIntegridadEjecucion: exactamente una fuente y la huella calculada debe coincidir', () => {
  const hash = 'a'.repeat(64)
  assert.deepEqual(verificarIntegridadEjecucion({ hashEjecucion: hash, solicitudIntegral4: { ejecucionSha256: hash } }), { fuente: FUENTES_INTEGRIDAD.SOLICITUD_INTEGRAL_4 })
  assert.deepEqual(verificarIntegridadEjecucion({ hashEjecucion: hash, ejecucionSha256: hash }), { fuente: FUENTES_INTEGRIDAD.HUELLA_DECLARADA })
  assert.deepEqual(verificarIntegridadEjecucion({ hashEjecucion: hash, ejecucionSha256: hash.toUpperCase() }), { fuente: FUENTES_INTEGRIDAD.HUELLA_DECLARADA }, 'mayúsculas admitidas')
  assert.match(verificarIntegridadEjecucion({ hashEjecucion: hash, solicitudIntegral4: { ejecucionSha256: 'b'.repeat(64) } }).error, /no es la que recibió INTEGRAL_4/)
  assert.match(verificarIntegridadEjecucion({ hashEjecucion: hash, ejecucionSha256: 'b'.repeat(64) }).error, /no coincide con la declarada/)
  assert.match(verificarIntegridadEjecucion({ hashEjecucion: hash, ejecucionSha256: 'abc' }).error, /64 caracteres hexadecimales/)
  assert.match(verificarIntegridadEjecucion({ hashEjecucion: hash }).error, /exactamente una fuente/)
  assert.match(verificarIntegridadEjecucion({ hashEjecucion: hash, solicitudIntegral4: { ejecucionSha256: hash }, ejecucionSha256: hash }).error, /exactamente una fuente/)
  // Una solicitud sin huella nunca coincide, ni con una huella vacía.
  assert.ok(verificarIntegridadEjecucion({ hashEjecucion: hash, solicitudIntegral4: {} }).error)
})

test('lanzador con huella declarada correcta: abre los ocho renglones, todos pendientes, sin escribir confirmaciones', async () => {
  const p = await preparar()
  try {
    const r = await lanzar(['--ejecucion', p.ejecucion, '--ejecucion-sha256', p.huella, '--archivo', p.archivo])
    assert.equal(r.abierto, true)
    assert.match(r.salida, /8 renglones, 0 sin artículo SES/)
    assert.match(r.salida, /HUELLA_DECLARADA/)
    assert.deepEqual([r.estado.resumen.total, r.estado.resumen.confirmados, r.estado.resumen.pendientes], [8, 0, 8])
    assert.deepEqual(r.estado.renglones.map((x) => x.matching.articuloSesId), [900, 901, 902, 903, 904, 905, 906, 907])
    assert.equal(r.estado.archivo, path.resolve(p.archivo))
    await assert.rejects(readFile(p.archivo), /ENOENT/, 'abrir no crea el archivo de confirmaciones')
  } finally { await rm(p.carpeta, { recursive: true, force: true }) }
})

test('lanzador con huella declarada incorrecta, con dos fuentes, sin fuente o sin archivo propio: aborta sin abrir', async () => {
  const p = await preparar()
  try {
    await writeFile(p.solicitud, JSON.stringify({ ejecucionSha256: p.huella }))
    const casos = [
      [['--ejecucion', p.ejecucion, '--ejecucion-sha256', 'b'.repeat(64), '--archivo', p.archivo], /no coincide con la declarada/],
      [['--ejecucion', p.ejecucion, '--ejecucion-sha256', p.huella, '--solicitud-integral4', p.solicitud, '--archivo', p.archivo], /exactamente una fuente/],
      [['--ejecucion', p.ejecucion, '--archivo', p.archivo], /exactamente una fuente/],
      [['--ejecucion', p.ejecucion, '--ejecucion-sha256', p.huella], /indicar --archivo/],
    ]
    for (const [args, mensaje] of casos) {
      const r = await lanzar(args)
      assert.equal(r.abierto, false, args.join(' '))
      assert.notEqual(r.codigo, 0)
      assert.match(r.errores, mensaje)
    }
  } finally { await rm(p.carpeta, { recursive: true, force: true }) }
})

test('lanzador con la solicitud de INTEGRAL_4: sigue funcionando y rechaza una solicitud de otra ejecución', async () => {
  const p = await preparar()
  try {
    await writeFile(p.solicitud, JSON.stringify({ ejecucionSha256: p.huella }))
    const bien = await lanzar(['--ejecucion', p.ejecucion, '--solicitud-integral4', p.solicitud, '--archivo', p.archivo])
    assert.equal(bien.abierto, true)
    assert.match(bien.salida, /SOLICITUD_INTEGRAL_4/)
    await writeFile(p.solicitud, JSON.stringify({ ejecucionSha256: 'd'.repeat(64) }))
    const mal = await lanzar(['--ejecucion', p.ejecucion, '--solicitud-integral4', p.solicitud, '--archivo', p.archivo])
    assert.equal(mal.abierto, false)
    assert.match(mal.errores, /no es la que recibió INTEGRAL_4/)
  } finally { await rm(p.carpeta, { recursive: true, force: true }) }
})

test('lanzador: un archivo de confirmaciones de otro documento se rechaza aunque la huella coincida', async () => {
  const p = await preparar()
  try {
    const otro = path.join(p.carpeta, 'otro.json')
    await writeFile(otro, JSON.stringify({ version: 'matching_presentaciones_integral_5_v1', documento: { documentoId: 'doc-de-otra-factura', pdfSha256: 'e'.repeat(64) }, renglones: [] }))
    const r = await lanzar(['--ejecucion', p.ejecucion, '--ejecucion-sha256', p.huella, '--archivo', otro])
    assert.equal(r.abierto, false)
    assert.match(r.errores, /pertenece a otro documento/)
    assert.deepEqual(JSON.parse(await readFile(otro, 'utf8')).renglones, [], 'el archivo ajeno no se tocó')
  } finally { await rm(p.carpeta, { recursive: true, force: true }) }
})
