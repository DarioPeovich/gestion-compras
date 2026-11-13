import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../src/services/adaptadorLaboratorio2Comprobante.js'
import { prepararDatosInicialesNuevoComprobante } from '../src/components/comprobantes/nuevoComprobantePrecarga.js'
import { validarIngresoContingencia } from '../src/components/comprobantes/nuevoComprobanteContingencia.js'
import {
  aplicarDecisionesReviewLabo2,
  confirmarTotalCalculadoDecision,
  construirVistaReview,
  decisionesIniciales,
  motivoBloqueoReview,
  tributosPendientesDto,
  totalCalculadoSinConfirmar,
} from '../src/components/labo2/labo2ReviewEstado.js'

// Puente de hidratación de Laboratorio 2: pie documental estructurado de Luna, total calculado no verificado y numeración.

const TIPO = { id: 3, descrip_abrev: 'FacCmp_A', cbte_fiscal: true }
const TIPOS_IVA = [0, 10.5, 21].map((alicuota, i) => ({ ivaTiposID: i + 1, alicuota: String(alicuota) }))
const CATEGORIAS = { Factura: { filtroTipo: () => true } }

const PIE = () => ({
  totales: { netoGravado: '183084.58', netoNoGravado: null, exento: null, iva: '38447.76', total: null },
  iva: [{ alicuota: '21', baseImponible: null, importe: '38447.76' }, { alicuota: '10.5', baseImponible: null, importe: '0.00' }],
  conceptos: [
    { claveConcepto: 'c:0', codigoImpreso: null, descripcionImpresa: 'Imp. Internos', importe: '680946.68' },
    { claveConcepto: 'c:1', codigoImpreso: null, descripcionImpresa: 'Regímenes Espec.', importe: '0.00' },
  ],
})

const fuente = ({ pie = PIE(), puntoVenta = 56, numero = 121648 } = {}) => ({
  caso: 'Prueba', ejecucionId: 'e1', metricas: { modelo: 'gpt-6.1-terra', razonamiento: 'low' },
  entrada: {
    observadoEnDocumento: {
      comprobante: { tipo: 'FACTURA', letra: 'A', puntoVenta, numero },
      renglones: [{ numeroLinea: 1, codigoImpreso: 'A', descripcionImpresa: 'Artículo', cantidadImpresa: '10' }],
      ...(pie == null ? {} : { pie }),
    },
    conocidoPorSes: { articulosPorRenglon: [{ numeroLinea: 1, articuloSesId: 1, maestro: { alicuotaIva: '21', esCombustible: false } }] },
    confirmadoPorOperador: { renglones: [{ numeroLinea: 1, articuloSesId: 1, packCompraConfirmadoRevision: '1.000000' }] },
  },
  respuesta: {
    version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1',
    renglones: [{ numeroLinea: 1, articuloSesId: 1, cantidadFisica: '10', costoUnitarioFisico: '18308.458', netoLinea: '183084.58', impuestoInterno: '680946.40', importesDocumentales: [], explicacion: '', incertidumbres: [] }],
    // Redacción que el adaptador anterior no sabía leer: el pie documental no debe depender de ella.
    observaciones: ['El pie muestra IVA 38447.76; junto con el subtotal y los impuestos internos suma 902479.02.'],
  },
})
const ficha = { 1: { articulos_id: 1, descripcion: 'Artículo SES', cod_ses: 'S-1', es_combustible: false, precio_costo: 1, relacion_existe: false } }
const dtoDe = (f, total) => crearDtoNuevoComprobanteDesdeLaboratorio2({
  fuente: f,
  documento: { id: 'd1', comprobante: { letra: 'A', fechaEmision: '2025-06-17', total } },
  proveedor: { id: 7, razon_social: 'Proveedor SA' }, articulosPorId: ficha,
  tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, tributos: [], tributosRoles: [], ahora: new Date('2026-11-13'),
})

test('el pie sale de los datos estructurados de Luna, no del texto libre ni de la suma de renglones', () => {
  const dto = dtoDe(fuente(), '902479.02')
  const [fila] = dto.formulario.ivaFilas
  assert.equal(fila.base_imponible, 183084.58)
  assert.equal(fila.importe_iva, 38447.76)
  assert.equal(dto.formulario.pieOtros.imp_interno, 680946.68, 'no los 680946.40 de la suma de renglones')
  assert.equal(dto.formulario.totalManual, 902479.02)
  assert.equal(tributosPendientesDto(dto).length, 0, 'el pie concilia: no queda residual por identificar')
  assert.equal(dto.metadataDocumental.totalCalculado, undefined)
  assert.equal(dto.advertencias.length, 0)
})

test('sin total en el documento propone un total calculado, claramente marcado, y exige la confirmación del operador', () => {
  const dto = dtoDe(fuente(), null)
  const total = dto.metadataDocumental.totalCalculado
  assert.equal(total.valor, '902479.02')
  assert.equal(total.etiqueta, 'TOTAL CALCULADO — NO VERIFICADO EN DOCUMENTO')
  assert.equal(total.estado, 'CALCULADO_NO_VERIFICADO')
  assert.equal(total.confirmadoPorOperador, false)
  assert.deepEqual(total.componentes, { netoGravado: '183084.58', iva: '38447.76', impuestoInterno: '680946.68', otrosConceptos: '0.00' })
  assert.ok(dto.advertencias.some(({ codigo, mensaje }) => codigo === 'TOTAL_CALCULADO_NO_VERIFICADO' && mensaje.includes('NO VERIFICADO EN DOCUMENTO')))
  assert.equal(totalCalculadoSinConfirmar(dto), true)

  const vista = construirVistaReview({ dto, fuente: fuente() })
  assert.equal(vista.pie.totalCalculado.etiqueta, 'TOTAL CALCULADO — NO VERIFICADO EN DOCUMENTO')

  assert.match(motivoBloqueoReview(dto, decisionesIniciales()), /total calculado/i)
  const confirmado = confirmarTotalCalculadoDecision(decisionesIniciales(), true)
  assert.equal(motivoBloqueoReview(dto, confirmado), null)
  const aplicado = aplicarDecisionesReviewLabo2(dto, confirmado)
  assert.equal(aplicado.metadataDocumental.totalCalculado.confirmadoPorOperador, true)
  assert.equal(totalCalculadoSinConfirmar(aplicado), false)
  assert.match(aplicado.advertencias.find(({ codigo }) => codigo === 'TOTAL_CALCULADO_NO_VERIFICADO').mensaje, /sigue sin verificarse/)
  assert.equal(dto.metadataDocumental.totalCalculado.confirmadoPorOperador, false, 'el DTO de entrada no se muta')

  const precarga = prepararDatosInicialesNuevoComprobante({ datosIniciales: aplicado, categorias: CATEGORIAS, tiposTodos: [TIPO], tiposIva: TIPOS_IVA })
  assert.equal(precarga.totalManual, 902479.02)
  assert.equal(validarIngresoContingencia({ items: precarga.items, metadata: aplicado.metadataDocumental, pendientesRevisados: false, tributosAdicionales: precarga.tributosAdicionales, pieOtros: precarga.pieOtros }), null)
})

test('un total impreso en el pie estructurado es el documental: no se calcula ni se pide confirmar', () => {
  const pie = PIE()
  pie.totales.total = '902479.02'
  const dto = dtoDe(fuente({ pie }), null)
  assert.equal(dto.metadataDocumental.totalCalculado, undefined)
  assert.equal(dto.formulario.totalManual, 902479.02)
  assert.equal(totalCalculadoSinConfirmar(dto), false)
})

test('los demás conceptos del pie suman al total calculado y quedan como tributo pendiente del operador', () => {
  const pie = PIE()
  pie.conceptos.push({ claveConcepto: 'c:2', codigoImpreso: null, descripcionImpresa: 'Percepción IIBB', importe: '1000.00' })
  const dto = dtoDe(fuente({ pie }), null)
  assert.equal(dto.metadataDocumental.totalCalculado.valor, '903479.02')
  assert.equal(dto.metadataDocumental.totalCalculado.componentes.otrosConceptos, '1000.00')
  assert.deepEqual(tributosPendientesDto(dto).map((t) => t.importe), [1000])
})

test('sin total ni pie estructurado suficiente no se inventa ningún total', () => {
  assert.throws(() => dtoDe(fuente({ pie: null }), null), /no informa su total/)
  const pie = PIE()
  pie.totales.iva = null
  pie.iva = []
  assert.throws(() => dtoDe(fuente({ pie }), null), /no informa su total/)
})

test('sin pie estructurado se conserva la reconstrucción anterior (Lincoln, Baidist y Trafigura)', () => {
  const f = fuente({ pie: null })
  f.respuesta.observaciones = ['El pie suma 183084.58 de subtotal, 680946.40 de impuestos internos, 38447.76 de IVA y 0.00 de percepción: coincide con el total de 902478.74.']
  const dto = dtoDe(f, '902478.74')
  assert.equal(dto.formulario.ivaFilas[0].importe_iva, 38447.76)
  assert.equal(dto.formulario.pieOtros.imp_interno, 680946.4)
  assert.equal(dto.metadataDocumental.totalCalculado, undefined)
})

test('punto de venta y número conservan sus ceros iniciales', () => {
  const numerico = dtoDe(fuente({ puntoVenta: 56, numero: 121648 }), '902479.02').formulario
  assert.deepEqual([numerico.puntoVenta, numerico.nroComprobante], ['0056', '00121648'])
  const texto = dtoDe(fuente({ puntoVenta: '01111', numero: '00197635' }), '902479.02').formulario
  assert.deepEqual([texto.puntoVenta, texto.nroComprobante], ['01111', '00197635'], 'un texto completo no se altera')
  assert.deepEqual([dtoDe(fuente({ puntoVenta: '0004', numero: '00254179' }), '902479.02').formulario.puntoVenta], ['0004'])
})

// ── Ejecución guardada real de Nanni (13 renglones). Se omite si los archivos locales no están. ───────────────────────────────────
const EMPRESA = '603a6243-4c30-469d-a321-0f06fa0dbe7f'
const NANNI = '7f285a0f-8859-4563-8776-64bd92fdcd6a'
const RAIZ_BACKEND = new URL('../../backend/src/', import.meta.url)
const rutaBackend = (relativa) => pathToFileURL(new URL(relativa, RAIZ_BACKEND).pathname.replace(/^\/([A-Za-z]:)/, '$1')).href

test('Nanni (ejecución guardada): 13 renglones, pie documental correcto, total calculado a confirmar y numeración con ceros', async (t) => {
  if (!existsSync(join(homedir(), '.ses-compras', 'laboratorio-ia', 'laboratorio-2', EMPRESA, NANNI))) { t.skip('sin la ejecución guardada de Nanni'); return }
  const { cargarFuenteDesdeEjecucionesGuardadas } = await import(rutaBackend('services/laboratorio2HidratacionService.js'))
  const { crearEjecucionesLaboratorioIaStore } = await import(rutaBackend('services/laboratorioIaEjecucionesStore.js'))
  const { directorioResultadosLaboratorioIa } = await import(rutaBackend('config/laboratorioIaConfig.js'))
  const ejecuciones = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(directorioResultadosLaboratorioIa(), 'laboratorio-2') })
  const registro = (await ejecuciones.listar({ empresaId: EMPRESA, documentoId: NANNI }))[0]
  const f = await cargarFuenteDesdeEjecucionesGuardadas({ ejecuciones, empresaId: EMPRESA, documentoId: NANNI, pdfSha256: registro.versiones.pdfSha256 })
  const fichas = Object.fromEntries(f.entrada.conocidoPorSes.articulosPorRenglon.filter((a) => a.articuloSesId != null).map((a) => [a.articuloSesId, {
    articulos_id: a.articuloSesId, descripcion: a.maestro.descripcion, cod_ses: String(a.articuloSesId), es_combustible: false, precio_costo: 1, relacion_existe: false,
  }]))
  const dto = crearDtoNuevoComprobanteDesdeLaboratorio2({
    fuente: f, documento: { id: NANNI, comprobante: { letra: 'A', fechaEmision: '2025-06-17', total: null } }, proveedor: { id: 7, razon_social: 'Nanni' },
    articulosPorId: fichas, tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, tributos: [], tributosRoles: [], ahora: new Date('2026-11-13'),
  })
  assert.equal(dto.formulario.items.length, 13)
  const [iva] = dto.formulario.ivaFilas
  assert.deepEqual([iva.base_imponible, iva.importe_iva, dto.formulario.pieOtros.imp_interno], [183084.58, 38447.76, 680946.68])
  assert.equal(dto.formulario.totalManual, 902479.02)
  assert.equal(dto.metadataDocumental.totalCalculado.etiqueta, 'TOTAL CALCULADO — NO VERIFICADO EN DOCUMENTO')
  assert.equal(tributosPendientesDto(dto).length, 0)
  assert.deepEqual([dto.formulario.puntoVenta, dto.formulario.nroComprobante], ['0056', '00121648'])
  assert.ok(motivoBloqueoReview(dto, decisionesIniciales()))
  const aplicado = aplicarDecisionesReviewLabo2(dto, confirmarTotalCalculadoDecision(decisionesIniciales(), true))
  assert.equal(motivoBloqueoReview(dto, confirmarTotalCalculadoDecision(decisionesIniciales(), true)), null)
  const vista = construirVistaReview({ dto: aplicado, fuente: f })
  assert.equal(vista.renglones.length, 13)
  for (const fila of vista.renglones) {
    const original = f.respuesta.renglones.find((r) => r.numeroLinea === fila.numeroLinea)
    assert.deepEqual([fila.cantidadFisica, fila.costoUnitarioFisico, fila.netoLinea, fila.impuestoInterno], [original.cantidadFisica, original.costoUnitarioFisico, original.netoLinea, original.impuestoInterno])
  }
  const precarga = prepararDatosInicialesNuevoComprobante({ datosIniciales: aplicado, categorias: CATEGORIAS, tiposTodos: [TIPO], tiposIva: TIPOS_IVA })
  assert.equal(precarga.totalManual, 902479.02)
})
