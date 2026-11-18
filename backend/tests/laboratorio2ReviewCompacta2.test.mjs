import assert from 'node:assert/strict'
import test from 'node:test'

import { analizarPieFiscal } from '../src/domain/laboratorioIa/contratoCompacta2.js'
import { DocumentosComprasError } from '../src/services/documentosComprasService.js'
import { cargarFuenteDesdeEjecucionesGuardadas } from '../src/services/laboratorio2HidratacionService.js'
import { crearLaboratorio2Service } from '../src/services/laboratorio2Service.js'

// Hidratación de Review con COMPACTA_2 + PROMPT_7_VOCABULARIO (Entrega 2): selección de la ejecución vigente y verificación de SES.
// Todo local: sin OpenAI, sin base y sin escribir.
const EMPRESA = '603a6243-4c30-469d-a321-0f06fa0dbe7f'
const DOC = '7f285a0f-8859-4563-8776-64bd92fdcd6a'
const PDF = 'a'.repeat(64)

const concepto = (extra) => ({ ordenAparicion: 1, etiqueta: 'X', clase: 'NETO_GRAVADO', alicuota: null, base: null, importe: '1000.00', origenImporte: 'OBSERVADO', tratamiento: 'NO_REGISTRAR', relacionConRenglones: 'SIN_RELACION', importeEnRenglones: null, evidencia: '', ...extra })
// Pie que no concilia: 1000 + 210 + 40 = 1250 contra un total impreso de 1260.
const respuestaC2 = () => ({
  version: 'LABORATORIO_2_RESPUESTA_COMPACTA_2',
  renglones: [{ numeroLinea: 1, articuloSesId: 1, cantidadFisica: '1', costoUnitarioFisico: '1000', netoLinea: '1000.00', impuestoInterno: null, importesDocumentales: [], explicacion: '', incertidumbres: [] }],
  pieFiscal: {
    totalImpreso: '1260.00', origenTotal: 'OBSERVADO', incertidumbres: [],
    conceptos: [
      concepto(),
      concepto({ ordenAparicion: 2, etiqueta: 'IVA 21%', clase: 'IVA', alicuota: '21', base: '1000.00', importe: '210.00', tratamiento: 'REGISTRAR' }),
      concepto({ ordenAparicion: 3, etiqueta: 'Percepción', clase: 'PERCEPCION_IVA', importe: '40.00', tratamiento: 'REGISTRAR' }),
    ],
  },
  observaciones: [],
})

const c1 = (id, cambios = {}) => ({
  ejecucionId: id, estado: 'COMPLETADA', creadaEn: `2026-11-13T0${id}:00:00.000Z`,
  documento: { id: DOC, proveedorImpreso: { razonSocial: 'Proveedor SA' } },
  versiones: { instrucciones: 'LABORATORIO_2_PROMPT_6', esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', pdfSha256: PDF },
  estructura: { valida: true, cobertura: { completa: true } },
  metricas: { modeloUtilizado: 'gpt-6.1-terra', razonamientoUtilizado: 'low' },
  entrada: { confirmadoPorOperador: { documentoId: DOC, renglones: [] } },
  respuestaOriginal: { json: { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', renglones: [], observaciones: [] } },
  ...cambios,
})
const c2 = (id, cambios = {}) => c1(id, {
  versiones: { instrucciones: 'LABORATORIO_2_PROMPT_7_VOCABULARIO', esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', pdfSha256: PDF, instruccionesSha256: 'h1', esquemaSha256: 'h2' },
  contextoComercial: { modalidadHabitual: 'PRESENTACIONES', observacion: 'por caja', procedencia: 'operador' },
  respuestaOriginal: { json: respuestaC2() },
  ...cambios,
})
const almacen = (registros) => ({ listar: async () => registros })
const cargar = (registros, extra = {}) => cargarFuenteDesdeEjecucionesGuardadas({ ejecuciones: almacen(registros), empresaId: EMPRESA, documentoId: DOC, pdfSha256: PDF, ...extra })

test('una ejecución COMPACTA_2 es la vigente: la respuesta de la IA y la verificación de SES van separadas', async () => {
  const nueva = c2('3')
  const original = structuredClone(nueva.respuestaOriginal.json)
  const fuente = await cargar([nueva, c1('2')])
  assert.equal(fuente.ejecucionId, '3')
  assert.equal(fuente.respuesta, nueva.respuestaOriginal.json)
  assert.deepEqual(fuente.respuesta, original, 'la respuesta original de Terra no se toca')
  assert.deepEqual(fuente.contrato, { familia: 'COMPACTA_2', prompt: 'LABORATORIO_2_PROMPT_7_VOCABULARIO', esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', huellaInstrucciones: 'h1', huellaEsquema: 'h2' })
  assert.deepEqual(fuente.contextoComercial, { modalidadHabitual: 'PRESENTACIONES', observacion: 'por caja', procedencia: 'operador' })
  assert.equal(fuente.verificacionSes.estructura, nueva.estructura)
  assert.deepEqual(fuente.verificacionSes.pieFiscal, analizarPieFiscal({ json: original }))
  assert.deepEqual(fuente.verificacionSes.pieFiscal.hallazgos.map(({ codigo }) => codigo), ['CONCILIACION_PIE'], 'la discrepancia del pie llega tal cual, sin corregirla')
  assert.equal(fuente.verificacionSes.pieFiscal.conciliacion.diferencia, '10.00')
})

test('una ejecución nueva no se reemplaza en silencio por una anterior', async () => {
  const noUtilizable = [
    c2('5', { estructura: { valida: false, cobertura: { completa: true } } }),
    c2('5', { estructura: { valida: true, cobertura: { completa: false } } }),
    c2('5', { metricas: { modeloUtilizado: 'gpt-6.1-terra', razonamientoUtilizado: 'medium' } }),
  ]
  for (const nueva of noUtilizable) {
    for (const anterior of [c1('4'), c2('3')]) {
      await assert.rejects(cargar([nueva, anterior]), (error) => error instanceof DocumentosComprasError && error.code === 'LABO2_HIDRATACION_EJECUCION_NO_UTILIZABLE' && error.status === 409)
    }
  }
  // Con COMPACTA_2 vigente no se usa la COMPACTA_1 aunque sea válida; con la nueva utilizable, es la nueva.
  assert.equal((await cargar([c1('9'), c2('1')])).ejecucionId, '1', 'la ejecución COMPACTA_2 prevalece sobre una COMPACTA_1 de cualquier fecha')
})

test('una consulta fallida o de otro PDF no es una interpretación y no cuenta; COMPACTA_1 sigue funcionando', async () => {
  assert.equal((await cargar([c2('5', { estado: 'FALLIDA' }), c2('4')])).ejecucionId, '4')
  const otroPdf = c2('5', { versiones: { instrucciones: 'LABORATORIO_2_PROMPT_7_VOCABULARIO', esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', pdfSha256: 'b'.repeat(64) } })
  const historica = await cargar([otroPdf, c1('2')])
  assert.equal(historica.ejecucionId, '2')
  assert.equal(historica.contrato.familia, 'COMPACTA_1')
  assert.equal(historica.verificacionSes, null, 'COMPACTA_1 no tiene pie fiscal que verificar')
  assert.equal(historica.contextoComercial, null)
  await assert.rejects(cargar([c2('1', { versiones: { instrucciones: 'LABORATORIO_2_PROMPT_6', esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', pdfSha256: PDF } })]), { code: 'LABO2_HIDRATACION_SIN_EJECUCION' })
})

test('soloCompacta2: sin interpretación COMPACTA_2 devuelve null y no toma la histórica', async () => {
  assert.equal(await cargar([c1('2')], { soloCompacta2: true }), null)
  assert.equal((await cargar([c1('2'), c2('1')], { soloCompacta2: true })).contrato.familia, 'COMPACTA_2')
})

test('el servicio da prioridad a la COMPACTA_2 guardada, también en los casos originales, y no llama a la IA', async () => {
  let consultas = 0
  const base = { db: {}, id: DOC, empresaId: EMPRESA }
  let usadaFuenteOriginal = 0
  const original = { ejecucionId: 'historica', entrada: { observadoEnDocumento: { comprobante: { proveedorImpreso: { cuit: '30' } } } }, respuesta: {}, metricas: {} }
  const crear = (registros) => crearLaboratorio2Service({
    contextoService: { obtenerContexto: async () => ({ documento: { id: DOC, pdfSha256: PDF } }) },
    ejecuciones: almacen(registros),
    presentacionesService: { obtener: async () => ({ renglones: [] }) }, // sin renglones con artículo: la vigencia del matching coincide
    crearCliente: () => { consultas += 1; throw new Error('no debe consultar la IA') },
    cargarFuenteHidratacion: async () => { usadaFuenteOriginal += 1; return original },
  })
  // buscarProveedorUnicoPorCuit consulta la base: sin CUIT ($queryRaw ausente) no hay proveedor y se pide al operador.
  const conNueva = await crear([c2('7')]).fuenteHidratacion(base)
  assert.equal(conNueva.ejecucionId, '7')
  assert.equal(usadaFuenteOriginal, 0)
  const sinNueva = await crear([c1('7')]).fuenteHidratacion(base)
  assert.equal(sinNueva.ejecucionId, 'historica')
  assert.equal(usadaFuenteOriginal, 1)
  await assert.rejects(crear([c2('8', { estructura: { valida: false, cobertura: { completa: true } } })]).fuenteHidratacion(base), { code: 'LABO2_HIDRATACION_EJECUCION_NO_UTILIZABLE' })
  assert.equal(usadaFuenteOriginal, 1, 'ante una nueva inutilizable no se cae a la fuente histórica')
  assert.equal(consultas, 0)
})
