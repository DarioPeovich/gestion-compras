import assert from 'node:assert/strict'
import test from 'node:test'

import { crearLaboratorio2Service } from '../src/services/laboratorio2Service.js'
import { cargarFuenteDesdeEjecucionesGuardadas } from '../src/services/laboratorio2HidratacionService.js'
import { DocumentosComprasError } from '../src/services/documentosComprasService.js'

// Hidratación de cualquier documento a partir de su última ejecución COMPACTA_1 + PROMPT_3 guardada (sin IA, sin escrituras).
const EMPRESA = '603a6243-4c30-469d-a321-0f06fa0dbe7f'
const DOC = '7f285a0f-8859-4563-8776-64bd92fdcd6a'
const PDF = 'a'.repeat(64)

const registro = (id, cambios = {}) => ({
  ejecucionId: id, estado: 'COMPLETADA', creadaEn: `2026-11-13T0${id}:00:00.000Z`,
  documento: { id: DOC, proveedorImpreso: { razonSocial: 'Proveedor SA' } },
  versiones: { instrucciones: 'LABORATORIO_2_PROMPT_3', esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', pdfSha256: PDF },
  estructura: { valida: true, cobertura: { completa: true } },
  metricas: { modeloUtilizado: 'gpt-6.1-terra', razonamientoUtilizado: 'low' },
  entrada: { confirmadoPorOperador: { documentoId: DOC, renglones: [] } },
  respuestaOriginal: { json: { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', renglones: [], observaciones: [] } },
  ...cambios,
})
const almacen = (registros) => ({ listar: async ({ empresaId, documentoId }) => { assert.equal(empresaId, EMPRESA); assert.equal(documentoId, DOC); return registros } })
const cargar = (registros, pdfSha256 = PDF) => cargarFuenteDesdeEjecucionesGuardadas({ ejecuciones: almacen(registros), empresaId: EMPRESA, documentoId: DOC, pdfSha256 })

test('usa la ejecución válida más reciente y conserva entrada y respuesta tal como se guardaron', async () => {
  const reciente = registro('3')
  const fuente = await cargar([reciente, registro('2')])
  assert.equal(fuente.ejecucionId, '3')
  assert.equal(fuente.entrada, reciente.entrada)
  assert.equal(fuente.respuesta, reciente.respuestaOriginal.json)
  assert.deepEqual(fuente.metricas, { modelo: 'gpt-6.1-terra', razonamiento: 'low', estado: 'COMPLETADA' })
  assert.equal(fuente.documentoId, DOC)
})

test('omite las ejecuciones que no cumplen las condiciones y falla si no queda ninguna', async () => {
  const invalidas = [
    registro('9', { estado: 'FALLIDA' }),
    registro('8', { estructura: { valida: false, cobertura: { completa: true } } }),
    registro('7', { estructura: { valida: true, cobertura: { completa: false } } }),
    registro('6', { versiones: { instrucciones: 'LABORATORIO_2_PROMPT_2', esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', pdfSha256: PDF } }),
    registro('5', { metricas: { modeloUtilizado: 'gpt-6.1-astra', razonamientoUtilizado: 'low' } }),
    registro('4', { metricas: { modeloUtilizado: 'gpt-6.1-terra', razonamientoUtilizado: 'medium' } }),
    registro('3', { respuestaOriginal: { json: { version: 'LABORATORIO_2_RESPUESTA_ECONOMICA_2' } } }),
    registro('2', { entrada: { confirmadoPorOperador: { documentoId: 'otro' } } }),
  ]
  await assert.rejects(cargar(invalidas), (error) => error instanceof DocumentosComprasError && error.code === 'LABO2_HIDRATACION_SIN_EJECUCION' && error.status === 404)
  assert.equal((await cargar([...invalidas, registro('1')])).ejecucionId, '1')
})

test('rechaza una ejecución de otro PDF o un documento sin huella de PDF', async () => {
  await assert.rejects(cargar([registro('1')], 'b'.repeat(64)), { code: 'LABO2_HIDRATACION_SIN_EJECUCION' })
  await assert.rejects(cargar([registro('1')], null), { code: 'LABO2_HIDRATACION_PDF_MODIFICADO' })
})

test('el servicio usa la ejecución guardada sólo para documentos fuera de los casos originales y no llama a la IA', async () => {
  let consultas = 0
  const contextoService = { obtenerContexto: async () => ({ documento: { id: DOC, pdfSha256: PDF } }) }
  const comun = {
    contextoService,
    ejecuciones: almacen([registro('1')]),
    crearCliente: () => { consultas += 1; throw new Error('no debe consultar la IA') },
  }
  const base = { db: { $queryRaw: async () => [{ id: 7 }] }, id: DOC, empresaId: EMPRESA }
  const noAdmitido = async () => { throw new DocumentosComprasError('x', 404, 'LABO2_HIDRATACION_CASO_NO_ADMITIDO') }
  const generico = await crearLaboratorio2Service({ ...comun, cargarFuenteHidratacion: noAdmitido }).fuenteHidratacion(base)
  assert.equal(generico.ejecucionId, '1')

  // Un caso original conserva su fuente si el almacén no tiene una interpretación COMPACTA_2 de este PDF (sólo la busca, no la modifica).
  const original = { ejecucionId: 'ab', entrada: { observadoEnDocumento: { comprobante: { proveedorImpreso: { cuit: '30' } } } }, respuesta: {}, metricas: {} }
  const intacto = await crearLaboratorio2Service({ ...comun, ejecuciones: almacen([registro('1')]), cargarFuenteHidratacion: async () => original }).fuenteHidratacion(base)
  assert.equal(intacto.ejecucionId, 'ab')

  // Cualquier otro error de la fuente original se propaga sin ocultarse con el respaldo.
  const roto = async () => { throw new DocumentosComprasError('PDF distinto', 409, 'LABO2_HIDRATACION_PDF_MODIFICADO') }
  await assert.rejects(crearLaboratorio2Service({ ...comun, cargarFuenteHidratacion: roto }).fuenteHidratacion(base), { code: 'LABO2_HIDRATACION_PDF_MODIFICADO' })
  assert.equal(consultas, 0)
})
