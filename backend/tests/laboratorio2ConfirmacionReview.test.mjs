import assert from 'node:assert/strict'
import test from 'node:test'

import { motivosDesactualizacion, validarConfirmacionReview } from '../src/domain/laboratorioIa/confirmacionRevisionLaboratorio2.js'
import { crearLaboratorio2Service } from '../src/services/laboratorio2Service.js'
import { crearEjecucionesOperativasEnMemoria } from './helpers/ejecucionesOperativasMemoria.mjs'

// Confirmación del Review ligada a la ejecución y vigencia de la interpretación COMPACTA_2 (Entrega 3). Todo local: sin IA, sin base.
const EMPRESA = '603a6243-4c30-469d-a321-0f06fa0dbe7f'
const DOC = '7f285a0f-8859-4563-8776-64bd92fdcd6a'
const PDF = 'a'.repeat(64)

const renglonUsado = { numeroLinea: 1, articuloSesId: 10, packCompraConfirmadoRevision: '6.000000', modoFacturacion: null, unidadesPorPackConfirmadas: null }
const registro = (id, cambios = {}) => ({
  ejecucionId: id, estado: 'COMPLETADA', creadaEn: `2026-11-13T0${id}:00:00.000Z`,
  documento: { id: DOC, proveedorImpreso: { razonSocial: 'Proveedor SA' } },
  versiones: { instrucciones: 'LABORATORIO_2_PROMPT_7_VOCABULARIO', esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', pdfSha256: PDF, entradaSha256: 'e'.repeat(64), solicitudSha256: 's'.repeat(64) },
  estructura: { valida: true, cobertura: { completa: true } },
  metricas: { modeloUtilizado: 'gpt-6.1-terra', razonamientoUtilizado: 'low' },
  entrada: { confirmadoPorOperador: { documentoId: DOC, renglones: [renglonUsado] } },
  respuestaOriginal: { json: { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', renglones: [], pieFiscal: { totalImpreso: null, origenTotal: 'INCIERTO', conceptos: [], incertidumbres: [] }, observaciones: [] } },
  ...cambios,
})
const guardado = (extra = {}) => ({ numeroLinea: 1, articuloSesId: 10, matchingCorrecto: true, packCompraConfirmadoRevision: '6.000000', vigencia: { vigente: true }, ...extra })

const crear = ({ registros, renglones = [guardado()], presentaciones }) => {
  const almacen = [...registros]
  const escrituras = []
  const servicio = crearLaboratorio2Service({
    contextoService: { obtenerContexto: async () => ({ documento: { id: DOC, pdfSha256: PDF }, matching: [{ numeroLinea: 1, tipoLinea: 'ARTICULO' }] }) },
    presentacionesService: { obtener: presentaciones ?? (async () => ({ renglones })) },
    ejecuciones: {
      listar: async () => almacen,
      actualizar: async ({ ejecucionId, cambios }) => {
        const indice = almacen.findIndex((item) => item.ejecucionId === ejecucionId)
        almacen[indice] = { ...almacen[indice], ...cambios(almacen[indice]) }
        escrituras.push(ejecucionId)
        return almacen[indice]
      },
    },
    // Estas pruebas cubren el almacén experimental (archivos); el operativo (PostgreSQL) se cubre en persistenciaOperativaReviewEtapa4.
    ejecucionesOperativas: crearEjecucionesOperativasEnMemoria().repo,
    crearCliente: () => { throw new Error('no debe consultar la IA') },
    cargarFuenteHidratacion: async () => { throw Object.assign(new Error('caso no admitido'), { code: 'LABO2_HIDRATACION_CASO_NO_ADMITIDO' }) },
    ahora: () => Date.parse('2026-11-17T12:00:00Z'),
  })
  return { servicio, almacen, escrituras }
}
const base = { db: {}, id: DOC, empresaId: EMPRESA, usuarioId: 'u1' }
const decisiones = { tributos: { 'pie:1': { tributoSesId: '9', tributosRolesID: '2' } }, iva: { 'pie:2': { alicuota: '21' } }, totalCalculadoConfirmado: true }

test('la confirmación queda ligada a la ejecución revisada y la hidratación posterior la devuelve', async () => {
  const { servicio, almacen } = crear({ registros: [registro('3')] })
  const original = structuredClone(almacen[0].respuestaOriginal)
  const resultado = await servicio.confirmarRevision({ ...base, ejecucionId: '3', cuerpo: { decisiones, proveedorId: 7 } })
  assert.equal(resultado.ejecucionId, '3')
  const confirmacion = resultado.confirmacionReview
  assert.deepEqual(confirmacion.decisiones, decisiones)
  assert.equal(confirmacion.proveedorId, 7)
  assert.equal(confirmacion.confirmadaEn, '2026-11-17T12:00:00.000Z')
  assert.deepEqual(confirmacion.vinculo, { pdfSha256: PDF, entradaSha256: 'e'.repeat(64), solicitudSha256: 's'.repeat(64), matching: [{ numeroLinea: 1, articuloSesId: 10, packCompraConfirmadoRevision: '6.000000' }] })
  assert.deepEqual(almacen[0].respuestaOriginal, original, 'la respuesta original de Terra no se sobrescribe')
  const fuente = await servicio.fuenteHidratacion(base)
  assert.equal(fuente.ejecucionId, '3')
  assert.deepEqual(fuente.confirmacionReview.decisiones, decisiones, 'la recarga conserva la asociación y las decisiones')
})

test('una ejecución anterior o desconocida no se puede confirmar y no se escribe nada', async () => {
  const { servicio, escrituras } = crear({ registros: [registro('3'), registro('2')] })
  for (const ejecucionId of ['2', '9']) {
    await assert.rejects(servicio.confirmarRevision({ ...base, ejecucionId, cuerpo: { decisiones } }), { code: 'LABO2_EJECUCION_DESACTUALIZADA', status: 409 })
  }
  assert.deepEqual(escrituras, [])
})

test('una consulta nueva deja sin vigencia la confirmación anterior: la nueva nace sin confirmar', async () => {
  const { servicio, almacen } = crear({ registros: [registro('3')] })
  await servicio.confirmarRevision({ ...base, ejecucionId: '3', cuerpo: { decisiones } })
  almacen.unshift(registro('4'))
  const fuente = await servicio.fuenteHidratacion(base)
  assert.equal(fuente.ejecucionId, '4')
  assert.equal(fuente.confirmacionReview, null, 'la ejecución vigente no hereda la confirmación de la anterior')
  await assert.rejects(servicio.confirmarRevision({ ...base, ejecucionId: '3', cuerpo: { decisiones } }), { code: 'LABO2_EJECUCION_DESACTUALIZADA' })
})

test('si cambia el matching, el Pack Compra o la evidencia la interpretación queda desactualizada y no continúa', async () => {
  const casos = [
    [{ articuloSesId: 11 }, 'ARTICULO_CAMBIADO'],
    [{ matchingCorrecto: false }, 'ARTICULO_CAMBIADO'],
    [{ packCompraConfirmadoRevision: '12.000000' }, 'PACKCOMPRA_CAMBIADO'],
    [{ vigencia: { vigente: false } }, 'EVIDENCIA_OCR_MODIFICADA'],
  ]
  for (const [cambio, codigo] of casos) {
    const { servicio, escrituras } = crear({ registros: [registro('3')], renglones: [guardado(cambio)] })
    await assert.rejects(servicio.fuenteHidratacion(base), (error) => error.code === 'LABO2_EJECUCION_DESACTUALIZADA' && error.status === 409 && error.message.includes(codigo), codigo)
    await assert.rejects(servicio.confirmarRevision({ ...base, ejecucionId: '3', cuerpo: { decisiones } }), { code: 'LABO2_EJECUCION_DESACTUALIZADA' })
    assert.deepEqual(escrituras, [])
  }
  const incompatible = crear({ registros: [registro('3')], presentaciones: async () => { throw Object.assign(new Error('x'), { status: 409 }) } })
  // Sólo los DocumentosComprasError 409/422 marcan identidad incompatible; otro error se propaga.
  await assert.rejects(incompatible.servicio.fuenteHidratacion(base), { message: 'x' })
})

test('motivosDesactualizacion: renglones distintos, pack equivalente y vigente sin motivos', () => {
  const usados = [renglonUsado]
  assert.deepEqual(motivosDesactualizacion({ usados, actuales: [guardado({ packCompraConfirmadoRevision: '6' })], requeridos: [1] }), [], 'mismo pack con otro formato')
  assert.deepEqual(motivosDesactualizacion({ usados, actuales: [guardado()], requeridos: [1, 2] }).map(({ codigo }) => codigo), ['RENGLONES_DISTINTOS'])
  assert.deepEqual(motivosDesactualizacion({ usados, actuales: [], requeridos: [1] }).map(({ codigo }) => codigo), ['EVIDENCIA_OCR_MODIFICADA'])
})

test('la confirmación valida y recorta lo que recibe', () => {
  assert.deepEqual(validarConfirmacionReview({ decisiones: { ...decisiones, basura: 1, tributos: { 'pie:1': { tributoSesId: 9, tributosRolesID: null, extra: 'x' } } }, proveedorId: '7' }).confirmacion, {
    decisiones: { tributos: { 'pie:1': { tributoSesId: '9', tributosRolesID: null } }, totalCalculadoConfirmado: true, iva: { 'pie:2': { alicuota: '21' } } }, proveedorId: 7,
  })
  assert.deepEqual(validarConfirmacionReview({}).confirmacion, { decisiones: { tributos: {}, totalCalculadoConfirmado: false }, proveedorId: null })
  for (const invalido of [null, [], { decisiones: [] }, { decisiones: { tributos: { a: { tributoSesId: 'abc' } } } }, { decisiones: { iva: { a: { alicuota: 'x' } } } }, { proveedorId: -1 }, { proveedorId: 'x' }]) {
    assert.ok(validarConfirmacionReview(invalido).error, JSON.stringify(invalido))
  }
})

test('una ejecución COMPACTA_1 histórica se hidrata como antes, sin exigir vigencia ni confirmación, y no se puede confirmar', async () => {
  const historica = registro('3', {
    versiones: { instrucciones: 'LABORATORIO_2_PROMPT_6', esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', pdfSha256: PDF },
    respuestaOriginal: { json: { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', renglones: [], observaciones: [] } },
  })
  const { servicio } = crear({ registros: [historica], presentaciones: async () => { throw new Error('la histórica no consulta la vigencia') } })
  const fuente = await servicio.fuenteHidratacion(base)
  assert.equal(fuente.ejecucionId, '3')
  assert.equal(fuente.contrato.familia, 'COMPACTA_1')
  await assert.rejects(servicio.confirmarRevision({ ...base, ejecucionId: '3', cuerpo: { decisiones } }), { code: 'LABO2_CONFIRMACION_NO_COMPACTA_2' })
})
