import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { sha256 } from '../scripts/experimentos/catalogoDerivacionesIntegral3.js'
import { identificarDocumento } from '../scripts/experimentos/matchingPresentacionesIntegral5.js'
import { construirRepositorioReglasIntegral5 } from '../scripts/experimentos/reutilizacionReglasIntegral5.js'
import { ejecutarReutilizacionExperimental, escribirInformeVerificado } from '../scripts/experimentos/reutilizacionRealIntegral5.js'

// Laboratorio IA — prueba real de reutilización: protecciones del lanzador. Usa una ejecución SINTÉTICA armada con la entrada
// real de la primera factura (mismo proveedor y columnas) y el repositorio reconstruido de la evidencia local; sin IA ni red.

const base = path.join(process.env.USERPROFILE ?? '', '.ses-compras', 'experimentos')
const rutas = {
  entrada: path.join(base, 'integral-5-preparacion-3', 'entrada-integral-5.json'),
  respuesta: path.join(base, 'integral-5-ejecucion-1', 'respuesta-integral-5-1.json'),
  evaluacion: path.join(base, 'integral-5-ejecucion-1', 'evaluacion-integral-5-1.json'),
}
const LANZADOR = path.resolve(import.meta.dirname, '../scripts/experimentos/reutilizarReglasIntegral5Real.mjs')
const soloConEvidencia = { skip: Object.values(rutas).every(existsSync) ? false : 'requiere la evidencia local real de INTEGRAL_5' }

const construir = () => {
  const entradaOrigen = JSON.parse(readFileSync(rutas.entrada, 'utf8'))
  const sobre = JSON.parse(readFileSync(rutas.respuesta, 'utf8'))
  const repositorio = construirRepositorioReglasIntegral5({
    entrada: entradaOrigen,
    respuesta: sobre.json,
    evaluacion: JSON.parse(readFileSync(rutas.evaluacion, 'utf8')),
    evidencia: { respuestaId: sobre.respuestaId, huellaArchivoRespuesta: 'prueba' },
  })
  const { confirmadoPorOperador, ...entrada } = entradaOrigen
  const registro = {
    ejecucionId: 'ejecucion-sintetica-otra-factura',
    documento: { id: 'documento-otra-factura', pdf: { sha256: 'a'.repeat(64) }, comprobante: { categoria: 'FACTURA', letra: 'A', puntoVenta: 4, numero: 99999999 }, proveedorImpreso: { razonSocial: 'Lincoln Refrescos' } },
    entrada,
  }
  const bytes = Buffer.from(JSON.stringify(registro))
  const hash = sha256(bytes)
  const guardado = {
    version: 'matching_presentaciones_integral_5_v1',
    documento: identificarDocumento(registro, hash),
    renglones: confirmadoPorOperador.renglones.map(({ numeroLinea, articuloSesId }) => ({
      numeroLinea,
      documentoId: registro.documento.id,
      codigoImpreso: entrada.observadoEnDocumento.renglones.find((r) => r.numeroLinea === numeroLinea).codigoImpreso,
      articuloSesId,
      estado: 'CONFIRMADO',
      matchingCorrecto: true,
      modoFacturacion: 'PACK',
      unidadesPorPack: 6,
    })),
  }
  return { repositorio, registro, bytes, hash, guardado, autorizacion: { ejecucionSha256: hash, cantidadReglas: repositorio.reglas.length } }
}
const ejecutar = (c, cambios = {}) => ejecutarReutilizacionExperimental({
  bytesEjecucion: c.bytes, ejecucionSha256Declarada: c.hash, guardadoMatching: c.guardado, repositorio: c.repositorio, autorizacion: c.autorizacion, ...cambios,
})

test('rechaza una ejecución con SHA-256 incorrecto', soloConEvidencia, () => {
  const c = construir()
  assert.throws(() => ejecutar(c, { ejecucionSha256Declarada: 'b'.repeat(64) }), /no coincide con la declarada/)
  assert.throws(() => ejecutar(c, { bytesEjecucion: Buffer.concat([c.bytes, Buffer.from(' ')]) }), /no coincide con la declarada/)
})

test('rechaza confirmaciones pertenecientes a otra factura', soloConEvidencia, () => {
  const c = construir()
  const otra = structuredClone(c.guardado)
  otra.documento.documentoId = 'documento-de-la-primera-factura'
  assert.throws(() => ejecutar(c, { guardadoMatching: otra }), /no son válidas para esta factura/)
  const otraEjecucion = structuredClone(c.guardado)
  otraEjecucion.documento.ejecucionSha256 = 'c'.repeat(64)
  assert.throws(() => ejecutar(c, { guardadoMatching: otraEjecucion }), /otra ejecución/)
  const incompleta = structuredClone(c.guardado)
  incompleta.renglones.pop()
  assert.throws(() => ejecutar(c, { guardadoMatching: incompleta }), /sin confirmación/)
})

test('rechaza un repositorio alterado, aunque sea en una sola fórmula', soloConEvidencia, () => {
  const c = construir()
  const alterado = structuredClone(c.repositorio)
  const regla = alterado.reglas.find(({ formulaOriginal }) => formulaOriginal != null)
  regla.formulaOriginal += ' + 1'
  assert.throws(() => ejecutar(c, { repositorio: alterado }), /repositorio de reglas está alterado/)
  const sinHuella = structuredClone(c.repositorio)
  sinHuella.reglas.pop()
  assert.throws(() => ejecutar(c, { repositorio: sinHuella }), /alterado/)
})

test('la autorización experimental sólo vale para la ejecución y la cantidad de reglas indicadas', soloConEvidencia, () => {
  const c = construir()
  assert.throws(() => ejecutar(c, { autorizacion: { ...c.autorizacion, ejecucionSha256: 'd'.repeat(64) } }), /no corresponde a esta ejecución/)
  assert.throws(() => ejecutar(c, { autorizacion: { ...c.autorizacion, cantidadReglas: 7 } }), /cubre 7 reglas/)
  assert.throws(() => ejecutar(c, { autorizacion: null }), /no corresponde a esta ejecución/)
  const informe = ejecutar(c)
  assert.equal(informe.autorizacionExperimental.persistida, false)
  assert.equal(informe.autorizacionExperimental.equivaleAConfirmacionDefinitiva, false)
  assert.equal(informe.autorizacionExperimental.ejecucionSha256, c.hash)
  assert.equal(informe.limites.iaConsultada, false)
  assert.equal(informe.limites.confirmacionDefinitivaRegistrada, false)
  assert.equal(informe.limites.habilitadaParaUsoProductivo, false)
  // Un repositorio que ya trae reglas confirmadas no es el que se autorizó.
  const confirmado = structuredClone(c.repositorio)
  confirmado.reglas[0].estadoValidacion.confirmadaPorOperador = true
  assert.throws(() => ejecutar(c, { repositorio: confirmado }), /alterado|ya contiene reglas confirmadas/)
})

test('conserva el estado de las 8 reglas y no modifica los objetos de entrada', soloConEvidencia, () => {
  const c = construir()
  const antes = JSON.stringify({ repositorio: c.repositorio, guardado: c.guardado, registro: c.registro })
  const informe = ejecutar(c)
  assert.equal(JSON.stringify({ repositorio: c.repositorio, guardado: c.guardado, registro: c.registro }), antes)
  assert.equal(informe.estadoDeLasReglas.conservado, true)
  assert.equal(informe.estadoDeLasReglas.estado, 'CANDIDATAS_VERIFICADAS_NO_CONFIRMADAS')
  assert.equal(informe.estadoDeLasReglas.porRegla.length, 8)
  for (const { estadoValidacion } of informe.estadoDeLasReglas.porRegla) {
    assert.equal(estadoValidacion.confirmadaPorOperador, false)
    assert.equal(estadoValidacion.habilitadaParaReutilizacion, false)
    assert.equal(estadoValidacion.validadaEnOtraFacturaReal, false)
  }
  assert.equal(informe.resumen.renglones, c.registro.entrada.observadoEnDocumento.renglones.length)
  assert.ok(informe.resumen.reglasEjercitadas <= 8)
  assert.ok(informe.renglones.every((renglon) => renglon.entradasIntactas === true))
  assert.ok(informe.renglones.every((renglon) => renglon.compatibilidad.compatible === true))
})

test('el lanzador sólo escribe el informe nuevo: los archivos de entrada quedan idénticos', soloConEvidencia, async () => {
  const c = construir()
  const carpeta = await mkdtemp(path.join(tmpdir(), 'reutilizacion5-'))
  try {
    const archivos = {
      ejecucion: path.join(carpeta, 'ejecucion.json'),
      matching: path.join(carpeta, 'matching.json'),
      repositorio: path.join(carpeta, 'repositorio.json'),
      salida: path.join(carpeta, 'informe.json'),
    }
    await writeFile(archivos.ejecucion, c.bytes)
    await writeFile(archivos.matching, `${JSON.stringify(c.guardado, null, 2)}\n`)
    await writeFile(archivos.repositorio, `${JSON.stringify(c.repositorio, null, 2)}\n`)
    const huellas = async () => Promise.all([archivos.ejecucion, archivos.matching, archivos.repositorio].map(async (ruta) => sha256(await readFile(ruta))))
    const antes = await huellas()
    const args = (extra = {}) => ['--ejecucion', archivos.ejecucion, '--ejecucion-sha256', c.hash, '--matching', archivos.matching, '--repositorio', archivos.repositorio,
      '--autorizar-experimental', c.hash, '--reglas-autorizadas', '8', '--salida', archivos.salida].map((valor, i, lista) => (extra[lista[i - 1]] ?? valor))
    const correr = (lista) => spawnSync(process.execPath, [LANZADOR, ...lista], { encoding: 'utf8' })

    const mal = correr(args({ '--autorizar-experimental': 'e'.repeat(64) }))
    assert.notEqual(mal.status, 0)
    assert.match(mal.stderr, /no corresponde a esta ejecución/)
    assert.equal(existsSync(archivos.salida), false, 'una falla no deja informe')

    const bien = correr(args())
    assert.equal(bien.status, 0, bien.stderr)
    assert.match(bien.stdout, /Reglas ejercitadas: \d+ de 8/)
    assert.deepEqual(await huellas(), antes)
    const informe = JSON.parse(await readFile(archivos.salida, 'utf8'))
    assert.equal(informe.estadoDeLasReglas.conservado, true)
    assert.deepEqual(informe.archivosDeEntrada.map(({ sha256: h }) => h), antes)

    const repetido = correr(args())
    assert.notEqual(repetido.status, 0, 'no sobrescribe un informe existente')
    assert.deepEqual(await huellas(), antes)

    const sustituyendo = correr(args({ '--salida': archivos.repositorio }))
    assert.notEqual(sustituyendo.status, 0)
    assert.match(sustituyendo.stderr, /no puede sustituir un archivo de entrada/)
    const dentro = correr(args({ '--salida': path.resolve(import.meta.dirname, 'informe-prohibido.json') }))
    assert.notEqual(dentro.status, 0)
    assert.match(dentro.stderr, /fuera del repositorio/)
    assert.deepEqual(await huellas(), antes)
  } finally { await rm(carpeta, { recursive: true, force: true }) }
})

test('transparencia: conserva lo que el evaluador recibió y lo identifica como autorización experimental no persistida', soloConEvidencia, () => {
  const c = construir()
  const informe = ejecutar(c)
  for (const renglon of informe.renglones) {
    const t = renglon.autorizacionExperimentalDelEvaluador
    assert.equal(t.evaluadorRecibioConfirmacionRealTrue, true)
    assert.equal(t.bloquesOriginalesDelEvaluador.limites.confirmacionReal, true, 'valor original del evaluador, sin alterar')
    assert.equal(t.bloquesOriginalesDelEvaluador.confirmacion.tipo, 'OPERADOR')
    assert.equal(t.bloquesOriginalesDelEvaluador.confirmacion.reglasHabilitadas, 8)
    assert.match(t.origen, /AUTORIZACION_EXPERIMENTAL_CREADA_EN_MEMORIA/)
    assert.equal(t.representaConfirmacionDefinitivaDelAprendizaje, false)
    assert.equal(t.persistida, false)
    assert.equal(t.habilitaReglasParaProduccion, false)
  }
  assert.ok(c.repositorio.reglas.every(({ estadoValidacion }) => !estadoValidacion.confirmadaPorOperador))
})

test('referencia documental: valores observados tal cual, sin cálculos ni valores inventados', soloConEvidencia, () => {
  const c = construir()
  const informe = ejecutar(c)
  const columnas = c.registro.entrada.observadoEnDocumento.columnas
  for (const renglon of informe.renglones) {
    const origen = c.registro.entrada.observadoEnDocumento.renglones.find(({ numeroLinea }) => numeroLinea === renglon.numeroLinea)
    const ref = renglon.referenciaDocumental
    assert.equal(ref.cantidadImpresa, origen.cantidadImpresa ?? null)
    assert.equal(ref.celdas.length, (origen.celdas ?? []).length)
    for (const celda of ref.celdas) {
      const original = origen.celdas.find(({ ordenColumna }) => ordenColumna === celda.ordenColumna)
      assert.equal(celda.valorImpreso, original.valorImpreso ?? null)
      assert.equal(celda.valorNumerico, original.valorNumerico ?? null)
      assert.equal(celda.encabezadoImpreso, columnas.find(({ ordenColumna }) => ordenColumna === celda.ordenColumna)?.encabezadoImpreso ?? null)
    }
    assert.ok(Object.keys(renglon.referenciaDocumental).every((clave) => ['codigoImpreso', 'descripcionImpresa', 'cantidadImpresa', 'unidadImpresa', 'celdas'].includes(clave)), 'sin diferencias ni campos calculados')
  }
  // Un campo ausente en la entrada queda null, nunca se infiere.
  const sinCantidad = structuredClone(c.registro)
  delete sinCantidad.entrada.observadoEnDocumento.renglones[0].cantidadImpresa
  const bytes = Buffer.from(JSON.stringify(sinCantidad))
  const hash = sha256(bytes)
  const guardado = structuredClone(c.guardado)
  guardado.documento = identificarDocumento(sinCantidad, hash)
  const resultado = ejecutarReutilizacionExperimental({ bytesEjecucion: bytes, ejecucionSha256Declarada: hash, guardadoMatching: guardado, repositorio: c.repositorio, autorizacion: { ejecucionSha256: hash, cantidadReglas: 8 } })
  assert.equal(resultado.renglones[0].referenciaDocumental.cantidadImpresa, null)
})

test('orden de escritura: el informe sólo se escribe si las entradas siguen intactas y nunca sobrescribe', async () => {
  const carpeta = await mkdtemp(path.join(tmpdir(), 'escritura5-'))
  try {
    const entrada = path.join(carpeta, 'entrada.json')
    const salida = path.join(carpeta, 'informe.json')
    await writeFile(entrada, 'contenido original')
    const entradas = [{ ruta: entrada, sha256: sha256(Buffer.from('contenido original')) }]
    await writeFile(entrada, 'contenido alterado')
    await assert.rejects(escribirInformeVerificado({ informe: { a: 1 }, salida, entradas }), /cambió durante la ejecución/)
    assert.equal(existsSync(salida), false, 'una entrada alterada no deja informe')
    await writeFile(entrada, 'contenido original')
    await escribirInformeVerificado({ informe: { a: 1 }, salida, entradas })
    assert.deepEqual(JSON.parse(await readFile(salida, 'utf8')), { a: 1 })
    await assert.rejects(escribirInformeVerificado({ informe: { a: 2 }, salida, entradas }), /EEXIST/)
    assert.deepEqual(JSON.parse(await readFile(salida, 'utf8')), { a: 1 }, 'no sobrescribe')
  } finally { await rm(carpeta, { recursive: true, force: true }) }
})
