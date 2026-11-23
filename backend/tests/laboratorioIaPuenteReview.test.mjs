import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { crearLaboratorioIaEntradaIntegral5Service } from '../src/services/laboratorioIaEntradaIntegral5Service.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { ARCHIVO_PRESENTACIONES_LABORATORIO_IA, crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev } from './helpers/laboratorioIaFactura.mjs'

// Puente Review → Laboratorio IA: protección de confirmaciones del laboratorio y Pack Compra confirmado en la Revisión.
// Directorios temporales, contexto y fichas simulados: sin base de datos, sin red, sin IA y sin escrituras en HFSQL.

const EMPRESA = '11111111-1111-4111-8111-111111111111'
const ARTICULOS = { 2: 7703, 3: 7705, 4: 7693, 5: 12629, 6: 7706 }
const directorio = () => mkdtempSync(join(tmpdir(), 'lab-ia-puente-'))
const sinIA = () => { throw new Error('la IA no debe consultarse en este paso') }
const dbSoloLectura = () => new Proxy({}, {
  get: (_, tabla) => {
    if (tabla !== 'compras_proveedores') throw new Error(`acceso no permitido: ${String(tabla)}`)
    return { findUnique: async () => ({ hfsql_proveedores_id: 555 }) }
  },
})
const base = () => ({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA, windevApiUrl: 'http://windev.test' })
const archivoDe = (dir) => join(dir, EMPRESA, DOCUMENTO_ID, ARCHIVO_PRESENTACIONES_LABORATORIO_IA)

const armar = ({ dir, packMaestro = 12 }) => {
  const contextoService = { obtenerContexto: async () => contextoFactura() }
  const presentaciones = crearLaboratorioIaPresentacionesService({ contextoService, obtenerDirectorio: () => dir, ahora: () => new Date('2026-11-02T12:00:00.000Z') })
  const interpretacion = crearLaboratorioIaInterpretacionService({
    contextoService,
    crearCliente: sinIA,
    obtenerConfig: sinIA,
    // El maestro HFSQL informa su propio Pack Compra (12 por omisión), distinto del confirmado en la Revisión.
    fetchImpl: async (url) => ({ ok: true, json: async () => [{ ...fichaWinDev(Number(String(url).split('/').pop())), pack_compra: packMaestro }] }),
    ejecuciones: crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dir }),
  })
  return { presentaciones, entradaIntegral5: crearLaboratorioIaEntradaIntegral5Service({ contextoService, presentacionesService: presentaciones, interpretacionService: interpretacion }) }
}

// Lo que envía el traspaso desde la Revisión: borrador sin modo documental y con el Pack Compra confirmado.
const traspaso = (extra = {}) => ({
  origen: 'REVISION', confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null, ...extra,
})
const enviarTraspaso = (presentaciones, numeroLinea, extra = {}) => presentaciones.guardar({
  ...base(), numeroLinea, cuerpo: traspaso({ articuloSesId: ARTICULOS[numeroLinea], packCompraConfirmadoRevision: '6.000000', ...extra }),
})
const confirmarEnLaboratorio = (presentaciones, numeroLinea, extra = {}) => presentaciones.guardar({
  ...base(), numeroLinea,
  cuerpo: { articuloSesId: ARTICULOS[numeroLinea], confirmado: true, matchingCorrecto: true, modoFacturacion: 'UNIDAD', unidadesPorPack: null, ...extra },
})

test('el traspaso no deduce el modo documental: el renglón queda PENDIENTE sin modalidad y con el Pack Compra de la Revisión', async () => {
  const dir = directorio()
  const { presentaciones } = armar({ dir })
  const { registro } = await enviarTraspaso(presentaciones, 3)
  assert.equal(registro.estado, 'PENDIENTE')
  assert.equal(registro.modoFacturacion, null)
  assert.equal(registro.unidadesPorPack, null)
  assert.equal(registro.packCompraConfirmadoRevision, '6.000000')
  // La preparación de ENTRADA_2 sigue exigiendo que el operador elija expresamente UNIDAD o PACK.
  const { entradaIntegral5 } = armar({ dir })
  const preparada = await entradaIntegral5.preparar(base())
  assert.equal(preparada.preparada, false)
  assert.ok(preparada.problemas.some(({ numeroLinea, codigo }) => numeroLinea === 3 && codigo === 'PRESENTACION_PENDIENTE'))
})

test('Pack Compra de la Revisión = 6 y maestro HFSQL = 12: quedan diferenciados y la entrada identifica el confirmado', async () => {
  const dir = directorio()
  const { presentaciones, entradaIntegral5 } = armar({ dir, packMaestro: 12 })
  for (const numeroLinea of Object.keys(ARTICULOS).map(Number)) {
    await enviarTraspaso(presentaciones, numeroLinea)
    // El operador elige expresamente la presentación documental; el Pack Compra de la Revisión se conserva.
    await confirmarEnLaboratorio(presentaciones, numeroLinea, numeroLinea === 3 ? { modoFacturacion: 'PACK', unidadesPorPack: 6 } : {})
  }
  const resultado = await entradaIntegral5.preparar(base())
  assert.equal(resultado.preparada, true)
  const renglon = resultado.entrada.confirmadoPorOperador.renglones.find(({ numeroLinea }) => numeroLinea === 3)
  assert.equal(renglon.packCompraConfirmadoRevision, '6.000000')
  assert.equal(renglon.modoFacturacion, 'PACK')
  const maestro = resultado.entrada.conocidoPorSes.articulosPorRenglon.find(({ numeroLinea }) => numeroLinea === 3).maestro
  assert.equal(maestro.unidadesPorPackCompra, '12', 'el maestro HFSQL conserva su valor, sin sobrescribirse')
  assert.notEqual(maestro.unidadesPorPackCompra, renglon.packCompraConfirmadoRevision)
  assert.equal(Object.hasOwn(maestro, 'packCompraConfirmadoRevision'), false)
})

test('sin traspaso la entrada no incluye el campo y conserva el contrato anterior', async () => {
  const dir = directorio()
  const { presentaciones, entradaIntegral5 } = armar({ dir })
  for (const numeroLinea of Object.keys(ARTICULOS).map(Number)) await confirmarEnLaboratorio(presentaciones, numeroLinea)
  const { entrada } = await entradaIntegral5.preparar(base())
  assert.ok(entrada.confirmadoPorOperador.renglones.every((r) => !Object.hasOwn(r, 'packCompraConfirmadoRevision')))
})

test('un registro CONFIRMADO del laboratorio no se reemplaza desde la Revisión sin autorización explícita (servidor)', async () => {
  const dir = directorio()
  const { presentaciones } = armar({ dir })
  await confirmarEnLaboratorio(presentaciones, 2)
  const antes = readFileSync(archivoDe(dir), 'utf8')
  await assert.rejects(
    enviarTraspaso(presentaciones, 2),
    (error) => error.status === 409 && error.code === 'CONFIRMACION_EXISTENTE',
  )
  assert.equal(readFileSync(archivoDe(dir), 'utf8'), antes, 'no se escribió nada')
  // Con autorización explícita se reemplaza, y la confirmación anterior queda en el historial.
  const { registro, invalidadas } = await enviarTraspaso(presentaciones, 2, { reemplazarConfirmada: true })
  assert.equal(registro.estado, 'PENDIENTE')
  assert.equal(invalidadas.length, 1)
  assert.equal(invalidadas[0].estado, 'CONFIRMADO')
  assert.equal(invalidadas[0].motivoInvalidacion, 'REEMPLAZADA_POR_REVISION')
})

test('reconfirmar en el laboratorio conserva el Pack Compra de la Revisión; datos inválidos se rechazan', async () => {
  const dir = directorio()
  const { presentaciones } = armar({ dir })
  await enviarTraspaso(presentaciones, 2)
  const { registro } = await confirmarEnLaboratorio(presentaciones, 2)
  assert.equal(registro.packCompraConfirmadoRevision, '6.000000')
  for (const invalido of ['0', '-3', 'abc', '', 6]) {
    await assert.rejects(enviarTraspaso(presentaciones, 3, { packCompraConfirmadoRevision: invalido }), (error) => error.status === 400)
  }
  await assert.rejects(enviarTraspaso(presentaciones, 3, { origen: 'OTRO' }), (error) => error.status === 400)
})
