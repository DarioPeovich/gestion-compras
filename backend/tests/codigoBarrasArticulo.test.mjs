import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { crearMatchingOperativoController } from '../src/controllers/matchingOperativo.controller.js'
import { crearExigirReservaEnMutaciones } from '../src/middleware/exigirReservaDocumento.js'
import { crearArticulosWebDevService, validarSolicitudCodigoBarras } from '../src/services/articulosWebDevService.js'

// Incorporación de código de barras faltante. WebDev es un doble: ninguna prueba escribe en HFSQL.
const URL_WEBDEV = 'http://windev.test'
const SOLICITUD = { articuloId: 8286, codigoBarras: '9990000000001' }

const conWebDev = (cuerpo, { status = 200 } = {}) => {
  const llamadas = []
  const servicio = crearArticulosWebDevService({
    fetchImpl: async (url, opciones) => {
      llamadas.push({ url, opciones })
      if (cuerpo instanceof Error) throw cuerpo
      return { status, json: async () => { if (typeof cuerpo === 'string') throw new SyntaxError('no es JSON'); return cuerpo } }
    },
  })
  return { llamadas, ejecutar: (solicitud = SOLICITUD) => servicio.incorporarCodigoBarras({ windevApiUrl: URL_WEBDEV, cuerpo: solicitud }) }
}

test('envía el contrato exacto de WebDev (artículo y código, sin proveedor ni operación) y reconoce el éxito', async () => {
  const t = conWebDev({ ok: true, articulosID: 8286, codigoBarras: '9990000000001' })
  assert.deepEqual(await t.ejecutar({ articuloId: 8286, codigoBarras: '  9990000000001 ' }), { articuloId: 8286, codigoBarras: '9990000000001', estado: 'INCORPORADO' })
  assert.equal(t.llamadas.length, 1)
  assert.equal(t.llamadas[0].url, 'http://windev.test/apicompras/articulos/incorporar-codigo-barras')
  assert.equal(t.llamadas[0].opciones.method, 'POST')
  assert.deepEqual(JSON.parse(t.llamadas[0].opciones.body), { articulosID: 8286, codigoBarras: '9990000000001' })
})

test('duplicado: informa el artículo propietario', async () => {
  const t = conWebDev({ ok: false, conflictoCodigoBarras: true, articuloActualID: 500, descripcionArticuloActual: 'ACEITE', error: 'Código de barras asignado a otro artículo' })
  assert.deepEqual(await t.ejecutar(), {
    ...SOLICITUD, estado: 'CONFLICTO', error: 'Código de barras asignado a otro artículo', propietario: { articuloId: 500, descripcion: 'ACEITE' },
  })
})

test('rechazos funcionales con HTTP 200 (sobrescritura y código inválido): se interpreta «ok»', async () => {
  for (const error of ['El artículo ya tiene código de barras', 'Código de barras inválido']) {
    assert.deepEqual(await conWebDev({ ok: false, error }).ejecutar(), { ...SOLICITUD, estado: 'RECHAZADO', error })
  }
})

test('sin confirmación inequívoca el resultado es INCIERTO y no se reenvía', async () => {
  const casos = [
    conWebDev(new Error('transporte')),
    conWebDev('<html>'),
    conWebDev({ ok: true, articulosID: 8286, codigoBarras: '9990000000001' }, { status: 500 }),
    conWebDev({ ok: true, articulosID: 1, codigoBarras: '9990000000001' }),
    conWebDev({ ok: true, articulosID: 8286, codigoBarras: 'OTRO' }),
    conWebDev({ error: 'sin ok' }),
  ]
  for (const caso of casos) {
    assert.equal((await caso.ejecutar()).estado, 'INCIERTO')
    assert.equal(caso.llamadas.length, 1)
  }
})

test('una solicitud inválida no sale de Node; 15 caracteres se admiten y 16 no se recortan', async () => {
  const t = conWebDev({ ok: true })
  for (const invalida of [
    null, [], {}, { articuloId: 0, codigoBarras: '1' }, { articuloId: '8286', codigoBarras: '1' }, { articuloId: 8286, codigoBarras: '   ' },
    { articuloId: 8286, codigoBarras: 123 }, { articuloId: 8286, codigoBarras: '1234567890123456' }, { ...SOLICITUD, proveedorId: 1 },
  ]) {
    await assert.rejects(t.ejecutar(invalida), (error) => error.status === 400 && error.code === 'CODIGO_BARRAS_SOLICITUD_INVALIDA', JSON.stringify(invalida))
  }
  assert.equal(t.llamadas.length, 0)
  assert.equal(validarSolicitudCodigoBarras({ articuloId: 1, codigoBarras: '123456789012345' }).codigoBarras, '123456789012345')
})

test('el controlador comprueba la asociación en la factura, usa la URL WebDev de la empresa y delega en el maestro de artículos', async () => {
  const llamadas = []
  const verificaciones = []
  const controlador = crearMatchingOperativoController({
    servicio: { exigirArticuloAsociado: async (parametros) => { verificaciones.push([parametros.documentoId, parametros.articuloId]) } }, laboratorio2: {},
    articulos: { incorporarCodigoBarras: async (parametros) => { llamadas.push(parametros); return { estado: 'INCORPORADO' } } },
  })
  const res = { body: null, json(cuerpo) { this.body = cuerpo } }
  await controlador.incorporarCodigoBarras({ body: SOLICITUD, params: { id: 'x' }, contextoEmpresa: { windevApiUrl: URL_WEBDEV }, prismaEmpresa: {} }, res, assert.fail)
  assert.deepEqual(res.body, { ok: true, resultado: { estado: 'INCORPORADO' } })
  assert.deepEqual(llamadas, [{ windevApiUrl: URL_WEBDEV, cuerpo: SOLICITUD }])
  assert.deepEqual(verificaciones, [['x', SOLICITUD.articuloId]])
})

test('la ruta queda detrás del guard de reserva siempre exigida: sin token responde RESERVA_REQUERIDA', async () => {
  const rutas = await readFile(new URL('../src/routes/matchingOperativo.routes.js', import.meta.url), 'utf8')
  const guard = rutas.indexOf('crearExigirReservaEnMutaciones({ exigida: () => true })')
  assert.ok(guard > 0 && guard < rutas.indexOf("router.post('/documentos/:id/codigo-barras', incorporarCodigoBarras)"))
  let error = null
  await crearExigirReservaEnMutaciones({ exigida: () => true })(
    { method: 'POST', params: { id: '494518be-e219-4cf8-b7bd-a7c4c2ae442c' }, headers: {} }, {}, (causa) => { error = causa },
  )
  assert.equal(error?.code, 'RESERVA_REQUERIDA')
})
