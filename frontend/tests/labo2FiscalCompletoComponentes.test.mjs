import assert from 'node:assert/strict'
import test from 'node:test'

import { verificarResultadoFiscal } from '../../backend/src/domain/laboratorioIa/contratoFiscalCompleto.js'
import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../src/services/adaptadorLaboratorio2Comprobante.js'
import { aplicarDecisionesReviewLabo2, construirVistaReview, describirHallazgoSes, motivoBloqueoReview } from '../src/components/labo2/labo2ReviewEstado.js'

// Tratamiento de los componentes fiscales opcionales en Review: cero determinado, informado, no informado y sin resolver.
// Sin red ni OpenAI.

const TIPOS_IVA = [0, 10.5, 21].map((alicuota, i) => ({ ivaTiposID: i + 1, alicuota: String(alicuota) }))
const importe = (valor) => ({ importe: valor, origen: valor == null ? 'INCIERTO' : 'OBSERVADO' })
const renglon = (fiscal = {}) => ({
  numeroLinea: 1, articuloSesId: 1, cantidadFisica: '1', costoUnitarioFisico: '100', netoLinea: '100.00', impuestoInterno: null, importesDocumentales: [], explicacion: '', incertidumbres: [],
  fiscalLinea: { iva: { alicuota: '21', base: '100.00', importe: '21.00', origen: 'OBSERVADO' }, iclItc: importe(null), idc: importe(null), otroImpuestoInterno: importe(null), evidencia: '', ...fiscal },
})
const respuesta = ({ renglones = [renglon()], noGravado = null, total = '121.00', componentes = '121.00' } = {}) => ({
  version: 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1', renglones, observaciones: [], pieFiscal: { totalImpreso: total, origenTotal: 'OBSERVADO', conceptos: [], incertidumbres: [] },
  resultadoFiscal: {
    netos: { gravado: '100.00', noGravado, exento: null, sumaNetosRenglones: '100.00', origen: 'OBSERVADO' },
    ivaPorAlicuota: [{ alicuota: '21', base: '100.00', importe: '21.00', origen: 'OBSERVADO', evidencia: '' }],
    impuestosInternos: { iclItc: { importe: null, importeEnRenglones: null, origen: 'INCIERTO' }, idc: { importe: null, importeEnRenglones: null, origen: 'INCIERTO' }, otros: { importe: null, importeEnRenglones: null, origen: 'INCIERTO' } },
    percepciones: [], total: { importe: total, origen: 'OBSERVADO' }, representacionesRepetidas: [],
    conciliacion: { totalComponentes: componentes, diferenciaConTotal: '0.00', diferenciasDocumentales: [] }, incertidumbres: [],
  },
})
const fuente = (r, conVerificacion = true) => ({
  caso: 'Prueba', ejecucionId: 'f', metricas: { modelo: 'gpt-6.1-terra', razonamiento: 'low' }, contrato: { familia: 'FISCAL_EXPERIMENTAL_1' }, respuesta: r,
  ...(conVerificacion ? { verificacionSes: { estructura: { valida: true, errores: [], cobertura: { completa: true } }, pieFiscal: { hallazgos: [], conciliacion: null }, fiscalCompleto: verificarResultadoFiscal({ json: r }) } } : {}),
  entrada: {
    observadoEnDocumento: { comprobante: { tipo: 'FACTURA A', puntoVenta: '0001', numero: '00000001' }, renglones: [{ numeroLinea: 1, codigoImpreso: 'A', descripcionImpresa: 'Artículo', cantidadImpresa: '1', clasificacion: 'ARTICULO' }] },
    conocidoPorSes: { articulosPorRenglon: [{ numeroLinea: 1, articuloSesId: 1, maestro: { alicuotaIva: '21', esCombustible: false } }] },
    confirmadoPorOperador: { renglones: [{ numeroLinea: 1, articuloSesId: 1, packCompraConfirmadoRevision: '1.000000', modoFacturacion: null, unidadesPorPackConfirmadas: null }] },
  },
})
const crear = (f, total = '121.00') => crearDtoNuevoComprobanteDesdeLaboratorio2({
  fuente: f, documento: { id: 'doc', comprobante: { letra: 'A', fechaEmision: '2026-09-01', total } }, proveedor: { id: 1, razon_social: 'P', cuit: '30-0-0' },
  articulosPorId: { 1: { articulos_id: 1, descripcion: 'A', cod_ses: 'S-1', es_combustible: false, precio_costo: 1, relacion_existe: false } },
  tiposComprobante: [{ id: 3, descrip_abrev: 'FacCmp_A', cbte_fiscal: true }], tiposIva: TIPOS_IVA, tributos: [], tributosRoles: [], ahora: new Date('2026-11-19'),
})

test('sin evidencia de un impuesto opcional y con el total conciliado se continúa sin advertencia ni confirmación adicional', () => {
  const dto = crear(fuente(respuesta()))
  assert.equal(motivoBloqueoReview(dto), null)
  assert.deepEqual(dto.advertencias.map((a) => a.codigo), [])
  const meta = dto.metadataDocumental.fiscalCompletoLaboratorio2
  assert.equal(meta.componentesOpcionales.iclItc.estado, 'NO_INFORMADO')
  assert.equal(meta.componentesOpcionales.iclItc.importe, null, 'la ausencia no se convierte en un cero determinado en la metadata')
  assert.equal(meta.resultadoFiscal.impuestosInternos.iclItc.origen, 'INCIERTO', 'la procedencia original se conserva')
  assert.equal(dto.formulario.pieOtros.icl, 0, 'el DTO numérico lleva 0 sólo como adaptación para NuevoComprobante')
})

test('un cero determinado se conserva como cero determinado y no como no informado', () => {
  const dto = crear(fuente(respuesta({ noGravado: '0.00' })))
  const meta = dto.metadataDocumental.fiscalCompletoLaboratorio2
  assert.equal(meta.componentesOpcionales.noGravado.estado, 'CERO_DETERMINADO')
  assert.equal(meta.componentesOpcionales.noGravado.importe, '0.00')
  assert.ok(!meta.sinInformar.includes('netos.noGravado'))
  assert.ok(meta.sinInformar.includes('netos.exento'))
})

test('una incertidumbre material (la IA entregó importes del componente y no lo resolvió) queda pendiente aunque el total concilie', () => {
  const r = respuesta({ renglones: [renglon({ otroImpuestoInterno: importe('7.00') })] })
  const f = fuente(r)
  // El total sí concilia: ni el neto, ni el IVA ni el total impreso dependen del componente no resuelto.
  const dto = crear(f)
  assert.equal(dto.metadataDocumental.diferenciaTotalDocumental, '0.00')
  const advertencia = dto.advertencias.find((a) => a.codigo === 'FISCAL_COMPONENTE_SIN_RESOLVER')
  assert.ok(advertencia != null)
  assert.match(advertencia.mensaje, /impuestosInternos\.otros/)
  assert.match(advertencia.mensaje, /renglón 1 7\.00/)
  assert.match(motivoBloqueoReview(dto), /pendiente de revisión aunque el total concilie/)
  assert.equal(dto.metadataDocumental.fiscalCompletoLaboratorio2.componentesOpcionales.otros.estado, 'SIN_RESOLVER')
  // Las decisiones del operador sobre tributos no lo resuelven: sigue pendiente.
  assert.ok(motivoBloqueoReview(aplicarDecisionesReviewLabo2(dto, undefined)) != null)
  // Review lo muestra como hallazgo de la verificación.
  const vista = construirVistaReview({ dto, fuente: f })
  const hallazgo = vista.verificacionSes.hallazgos.find((h) => h.codigo === 'FISCAL_COMPONENTE_SIN_RESOLVER')
  assert.match(describirHallazgoSes(hallazgo), /queda pendiente de revisión/)
})

test('SES no completa la verificación: sin el estado de los componentes la hidratación se rechaza', () => {
  const r = respuesta()
  assert.throws(() => crear(fuente(r, false)), /Falta la verificación fiscal de SES/)
})

test('Review describe los hallazgos matemáticos nuevos', () => {
  const casos = [
    { codigo: 'FISCAL_NETOS_SUMA_RENGLONES', declarada: '99', renglones: '100' }, { codigo: 'FISCAL_NETOS_VS_RENGLONES', documento: '90', renglones: '100' },
    { codigo: 'FISCAL_BASES_IVA_VS_NETO_GRAVADO', bases: '95', gravado: '100' }, { codigo: 'FISCAL_BASE_IVA_LINEA', numeroLinea: 1, base: '90', neto: '100' },
    { codigo: 'FISCAL_IVA_LINEA_INCOHERENTE', numeroLinea: 1, importe: '25', esperado: '21' }, { codigo: 'FISCAL_IVA_ALICUOTA_INCOHERENTE', alicuota: '21.00', importe: '30', esperado: '21' },
    { codigo: 'FISCAL_IMPORTE_EN_RENGLONES', impuesto: 'otros', declarado: '8', renglones: '10' }, { codigo: 'FISCAL_IMPUESTO_INTERNO_LINEA', numeroLinea: 1, impuestoInterno: '9', detalle: '10' },
    { codigo: 'FISCAL_DIFERENCIA_INFORMADA', informada: '0', calculada: '5' },
  ]
  for (const hallazgo of casos) assert.doesNotMatch(describirHallazgoSes(hallazgo), /^Hallazgo /, hallazgo.codigo)
})
