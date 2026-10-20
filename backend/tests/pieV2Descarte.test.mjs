import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { ESCRITURA_PIE_V2_DISPONIBLE, empresaHabilitadaParaPieV2, escrituraPieV2Habilitada } from '../src/config/pieV2Config.js'
import { crearDocumentosComprasController } from '../src/controllers/documentosCompras.controller.js'
import { PieV2Error } from '../src/domain/interpretacionPie/erroresPieV2.js'
import { superarVigentePieV2 } from '../src/domain/interpretacionPie/persistenciaPieV2.js'
import router from '../src/routes/documentosCompras.routes.js'
import { SolicitudPieV2Error, crearPieV2DocumentoService } from '../src/services/pieV2DocumentoService.js'
import { validarDocumentoCompras } from '../src/utils/documentoComprasValidator.js'
import { FECHA_2, NATURALEZA, USUARIO, bloqueVigente, documentoV2Base } from './helpers/pieV2Persistido.mjs'

// R1 — descarte explícito y auditable del pie v2 vigente: mueve el vigente completo a la historia,
// preserva todo lo demás, usa control optimista y funciona con la bandera apagada.

const DOCUMENTO_ID = '55555555-5555-4555-8555-555555555555'
const VERSION = new Date('2026-10-16T12:30:00.000Z')
const JSON_VERSION = new Date('2026-10-16T12:45:00.000Z')
const AHORA = new Date('2026-10-16T16:00:00.000Z')
const EMPRESA = '603a6243-4c30-469d-a321-0f06fa0dbe7f'

const crearDb = ({ datos, estado = 'PENDIENTE', updatedAt = VERSION, count = 1 }) => {
  const escrituras = []
  return {
    escrituras,
    $transaction: async (callback) => callback({
      compras_documentos: {
        findUnique: async () => ({ id: DOCUMENTO_ID, estado, datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2', updated_at: updatedAt, json_updated_at: JSON_VERSION }),
        updateMany: async (args) => { escrituras.push(args); return { count } },
      },
    }),
  }
}
const descartar = (db, payload = { updatedAt: VERSION.toISOString() }) => crearPieV2DocumentoService({ ahora: () => AHORA })
  .descartarInterpretacionPieV2({ db, id: DOCUMENTO_ID, payload, usuarioId: USUARIO })
const rechazo = async (promesa) => {
  try { await promesa } catch (error) { return error }
  assert.fail('se esperaba un rechazo')
}
const documentoConVigente = async () => {
  const base = await documentoV2Base()
  return {
    ...base,
    interpretacionPieV2: bloqueVigente(),
    lineas: base.lineas.map((linea, indice) => (indice === 0 ? { ...linea, resolucionNaturalezaNeto: { ...NATURALEZA } } : linea)),
  }
}

test('descarte: mueve íntegro el vigente a la historia con fecha, usuario y motivo; preserva todo lo demás', async () => {
  const datos = await documentoConVigente()
  const db = crearDb({ datos })
  const resultado = await descartar(db)
  assert.equal(db.escrituras.length, 1)
  const [{ where, data }] = db.escrituras
  assert.deepEqual(where, { id: DOCUMENTO_ID, estado: 'PENDIENTE', updated_at: VERSION, json_updated_at: JSON_VERSION })
  assert.deepEqual(data.datos_json.interpretacionPieV2, {
    version: 1,
    vigente: null,
    superados: [{ ...datos.interpretacionPieV2.vigente, estado: 'SUPERADO', superadoEn: AHORA.toISOString(), superadoPorUsuarioId: USUARIO, motivo: 'DESCARTE_EXPLICITO' }],
  })
  const { interpretacionPieV2: _antes, ...restoAntes } = datos
  const { interpretacionPieV2: _despues, ...restoDespues } = data.datos_json
  assert.deepEqual(restoDespues, restoAntes, 'resolucionesPieFactura, naturalezas y todo lo demás quedan iguales')
  assert.deepEqual(data.datos_json.lineas[0].resolucionNaturalezaNeto, NATURALEZA)
  assert.equal(data.json_updated_by_usuario_id, USUARIO)
  assert.deepEqual([data.updated_at, data.json_updated_at], [AHORA, AHORA])
  assert.doesNotThrow(() => validarDocumentoCompras({ datos: data.datos_json, jsonSchemaVersion: 'compras_documento_v2' }))
  assert.deepEqual(resultado.documento, { id: DOCUMENTO_ID, updatedAt: AHORA })
})

test('un segundo descarte acumula la historia sin truncarla', async () => {
  const datos = await documentoConVigente()
  const historia = superarVigentePieV2({ bloque: datos.interpretacionPieV2, fecha: FECHA_2, usuarioId: USUARIO, motivo: 'DESCARTE_EXPLICITO' })
  const conNuevoVigente = { ...datos, interpretacionPieV2: { ...historia, vigente: bloqueVigente().vigente } }
  const db = crearDb({ datos: conNuevoVigente })
  await descartar(db)
  assert.equal(db.escrituras[0].data.datos_json.interpretacionPieV2.superados.length, 2)
  assert.deepEqual(db.escrituras[0].data.datos_json.interpretacionPieV2.superados[0], historia.superados[0])
})

test('sin vigente (sin bloque o sólo con historia): PIE_V2_SIN_VIGENTE, sin escribir', async () => {
  const base = await documentoV2Base()
  for (const datos of [base, { ...base, interpretacionPieV2: superarVigentePieV2({ bloque: bloqueVigente(), fecha: FECHA_2, usuarioId: USUARIO, motivo: 'DESCARTE_EXPLICITO' }) }]) {
    const db = crearDb({ datos })
    const error = await rechazo(descartar(db))
    assert.deepEqual([error.code, error.status], ['PIE_V2_SIN_VIGENTE', 409])
    assert.equal(db.escrituras.length, 0)
  }
})

test('concurrencia: versión distinta o actualización que no afecta exactamente una fila → PIE_V2_CONCURRENCIA', async () => {
  const datos = await documentoConVigente()
  const otraVersion = crearDb({ datos, updatedAt: new Date('2026-10-16T12:31:00.000Z') })
  assert.equal((await rechazo(descartar(otraVersion))).code, 'PIE_V2_CONCURRENCIA')
  assert.equal(otraVersion.escrituras.length, 0)
  assert.equal((await rechazo(descartar(crearDb({ datos, count: 0 })))).code, 'PIE_V2_CONCURRENCIA')
})

test('bloque persistido inválido: PIE_V2_PERSISTIDO_INVALIDO; documento procesado o solicitud inválida: rechazo', async () => {
  const datos = await documentoConVigente()
  datos.interpretacionPieV2.vigente.extra = true
  assert.equal((await rechazo(descartar(crearDb({ datos })))).code, 'PIE_V2_PERSISTIDO_INVALIDO')
  const valido = await documentoConVigente()
  assert.equal((await rechazo(descartar(crearDb({ datos: valido, estado: 'PROCESADO' })))).status, 409)
  for (const payload of [{}, { updatedAt: 'ayer' }, { updatedAt: VERSION.toISOString(), extra: 1 }, null]) {
    assert.ok((await rechazo(descartar(crearDb({ datos: valido }), payload))) instanceof SolicitudPieV2Error)
  }
})

test('bandera: disponible desde R2 pero sólo para empresas listadas; el descarte no depende de ella', async () => {
  assert.equal(ESCRITURA_PIE_V2_DISPONIBLE, true)
  assert.equal(empresaHabilitadaParaPieV2(EMPRESA, {}), false)
  assert.equal(empresaHabilitadaParaPieV2(EMPRESA, { SES_PIE_V2_EMPRESAS_HABILITADAS: EMPRESA }), true)
  for (const valor of [undefined, '', '   ', 'no-uuid', `${EMPRESA},no-uuid`]) {
    assert.equal(escrituraPieV2Habilitada(EMPRESA, { SES_PIE_V2_EMPRESAS_HABILITADAS: valor }), false, `falla cerrado: ${valor}`)
  }
  assert.equal(escrituraPieV2Habilitada(EMPRESA, { SES_PIE_V2_EMPRESAS_HABILITADAS: EMPRESA }), true)
  assert.equal(escrituraPieV2Habilitada('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', { SES_PIE_V2_EMPRESAS_HABILITADAS: EMPRESA }), false)
  const fuente = await readFile(new URL('../src/services/pieV2DocumentoService.js', import.meta.url), 'utf8')
  assert.doesNotMatch(fuente, /pieV2Config|SES_PIE_V2|process\.env/)
})

test('lectura con la bandera apagada: un documento con pie v2 se valida igual', async () => {
  const datos = await documentoConVigente()
  assert.equal(escrituraPieV2Habilitada(EMPRESA, {}), false)
  assert.doesNotThrow(() => validarDocumentoCompras({ datos, jsonSchemaVersion: 'compras_documento_v2' }))
})

const respuesta = () => {
  const res = { statusCode: 200, cuerpo: null }
  res.status = (codigo) => { res.statusCode = codigo; return res }
  res.json = (cuerpo) => { res.cuerpo = cuerpo; return res }
  return res
}

test('controlador y ruta: POST /:id/pie-v2/descartar; los errores cerrados exponen su código', async () => {
  const llamadas = []
  const controller = crearDocumentosComprasController({
    pieV2Service: { descartarInterpretacionPieV2: async (args) => { llamadas.push(args); throw new PieV2Error('PIE_V2_SIN_VIGENTE') } },
    confirmacionService: { confirmarRevision: async () => { throw new PieV2Error('PIE_V2_VIGENTE') } },
  })
  const req = { params: { id: DOCUMENTO_ID }, body: { updatedAt: VERSION.toISOString() }, prismaEmpresa: {}, auth: { usuarioId: USUARIO }, contextoEmpresa: { windevApiUrl: 'http://w' } }
  const res = respuesta()
  await controller.descartarInterpretacionPieV2(req, res, (error) => assert.fail(String(error)))
  assert.deepEqual([res.statusCode, res.cuerpo.code, res.cuerpo.ok], [409, 'PIE_V2_SIN_VIGENTE', false])
  assert.deepEqual(llamadas[0], { db: {}, id: DOCUMENTO_ID, payload: req.body, usuarioId: USUARIO })
  const confirmacion = respuesta()
  await controller.confirmarRevision(req, confirmacion, (error) => assert.fail(String(error)))
  assert.deepEqual([confirmacion.statusCode, confirmacion.cuerpo.code], [409, 'PIE_V2_VIGENTE'])
  const ruta = router.stack.find((capa) => capa.route?.path === '/:id/pie-v2/descartar')
  assert.ok(ruta?.route.methods.post)
})

test('R2: el único constructor de un vigente es la confirmación v2 del servidor', async () => {
  const { readdir } = await import('node:fs/promises')
  for (const carpeta of ['../src/services/', '../src/controllers/', '../src/routes/']) {
    for (const nombre of (await readdir(new URL(carpeta, import.meta.url))).filter((archivo) => archivo.endsWith('.js'))) {
      if (`${carpeta}${nombre}` === '../src/services/confirmacionPieV2Service.js') continue
      const fuente = await readFile(new URL(`${carpeta}${nombre}`, import.meta.url), 'utf8')
      assert.doesNotMatch(fuente, /confirmarVigentePieV2|construirEntradaVigentePieV2/, `${carpeta}${nombre}`)
    }
  }
})
