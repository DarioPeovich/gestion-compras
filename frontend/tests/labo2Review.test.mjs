import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../src/services/adaptadorLaboratorio2Comprobante.js'
import { prepararDatosInicialesNuevoComprobante } from '../src/components/comprobantes/nuevoComprobantePrecarga.js'
import { validarIngresoContingencia } from '../src/components/comprobantes/nuevoComprobanteContingencia.js'
import {
  aplicarDecisionesReviewLabo2,
  construirVistaReview,
  decisionesIniciales,
  elegirRolDecision,
  elegirTributoDecision,
  motivoBloqueoReview,
  tributosPendientesDto,
} from '../src/components/labo2/labo2ReviewEstado.js'

// Review de Laboratorio 2 (COMPACTA_1 + PROMPT_3): vista de lectura, pendientes y decisiones sobre el DTO vigente de NuevoComprobante.

const TIPO = { id: 3, descrip_abrev: 'FacCmp_A', cbte_fiscal: true }
const TIPOS_IVA = [0, 2.5, 5, 10.5, 21, 27].map((alicuota, i) => ({ ivaTiposID: i + 1, alicuota: String(alicuota) }))
const TRIBUTOS = [
  { tributosSubTablaID: 9, tributosTablaID: 1, tributoNombre: 'Percepción IIBB', tributoNombreAbrev: 'PIIBB', tributoAfipId: null, tributoTablaDescripcion: 'IIBB' },
  { tributosSubTablaID: 10, tributosTablaID: 1, tributoNombre: 'Otro tributo', tributoNombreAbrev: 'OTR', tributoAfipId: null, tributoTablaDescripcion: 'Otros' },
]
const ROLES = [{ tributosRolesID: 2, nombre: 'Percepción' }, { tributosRolesID: 3, nombre: 'Impuesto' }]
const CATEGORIAS = { Factura: { filtroTipo: () => true } }

const renglon = (numeroLinea, netoLinea, impuestoInterno, extra = {}) => ({
  numeroLinea, articuloSesId: numeroLinea, cantidadFisica: '2', costoUnitarioFisico: String(Number(netoLinea) / 2),
  netoLinea, impuestoInterno, importesDocumentales: [], explicacion: `Explicación ${numeroLinea}`, incertidumbres: [], ...extra,
})

const fuenteSintetica = () => ({
  caso: 'Prueba', ejecucionId: 'e1', metricas: { modelo: 'gpt-6.1-terra', razonamiento: 'low' },
  entrada: {
    observadoEnDocumento: { comprobante: { tipo: 'FACTURA A', puntoVenta: '0001', numero: '00000001' }, renglones: [{ numeroLinea: 1, codigoImpreso: 'A', descripcionImpresa: 'Artículo impreso', cantidadImpresa: '1', clasificacion: 'ARTICULO' }] },
    conocidoPorSes: { articulosPorRenglon: [{ numeroLinea: 1, articuloSesId: 1, maestro: { alicuotaIva: '21', esCombustible: false } }] },
    confirmadoPorOperador: { renglones: [{ numeroLinea: 1, articuloSesId: 1, packCompraConfirmadoRevision: '2.000000' }] },
  },
  respuesta: {
    version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1',
    renglones: [renglon(1, '100.00', '10.00', { incertidumbres: ['Redondeo a seis decimales.'] })],
    observaciones: ['El pie suma 100.00 de subtotal, 10.00 de impuestos internos, 21.00 de IVA y 5.00 de percepción.'],
  },
})

const dtoDe = (fuente, total, fichas) => crearDtoNuevoComprobanteDesdeLaboratorio2({
  fuente,
  documento: { id: 'd1', comprobante: { letra: 'A', fechaEmision: '2026-11-01', total } },
  proveedor: { id: 7, razon_social: 'Proveedor SA', cuit: '30-00000000-0' },
  articulosPorId: fichas,
  tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, tributos: TRIBUTOS, tributosRoles: ROLES, ahora: new Date('2026-11-13'),
})
const fichaSintetica = { 1: { articulos_id: 1, descripcion: 'Artículo SES', cod_ses: 'S-1', es_combustible: false, precio_costo: 80, relacion_existe: false } }
const dtoSintetico = () => dtoDe(fuenteSintetica(), '136.00', fichaSintetica)

test('la vista conserva los valores originales de COMPACTA_1 y muestra encabezado, proveedor, pie y total', () => {
  const fuente = fuenteSintetica()
  const vista = construirVistaReview({ dto: dtoDe(fuente, '136.00', fichaSintetica), fuente })
  assert.equal(vista.encabezado.proveedor.nombre, 'Proveedor SA')
  assert.equal(vista.encabezado.numero, '00000001')
  assert.equal(vista.encabezado.modelo, 'gpt-6.1-terra')
  assert.equal(vista.renglones.length, 1)
  const [fila] = vista.renglones
  assert.deepEqual([fila.cantidadFisica, fila.costoUnitarioFisico, fila.netoLinea, fila.impuestoInterno], ['2', '50', '100.00', '10.00'])
  assert.equal(fila.articulo.descripcion, 'Artículo SES')
  assert.equal(fila.packCompra, 2)
  assert.deepEqual(fila.incertidumbres, ['Redondeo a seis decimales.'])
  assert.equal(vista.pie.totalDocumental, 136)
  assert.equal(vista.pie.ivaFilas[0].importe, 21)
  assert.equal(vista.pie.impuestoInterno, 10)
  assert.ok(vista.advertencias.some(({ codigo }) => codigo === 'TRIBUTO_REQUIERE_OPERADOR'))
  assert.ok(vista.advertencias.some(({ codigo }) => codigo === 'INCERTIDUMBRES'))
})

test('la vista conserva todos los importes documentales originales con su denominación y valor', () => {
  const fuente = fuenteSintetica()
  fuente.respuesta.renglones[0].importesDocumentales = [
    { concepto: 'precio por bulto', columna: 'PRECIO', valor: '100.00' },
    { concepto: 'bonificación', columna: 'BONIF', valor: '5.00' },
    { concepto: 'ITC', columna: 'ITC', valor: '7.50' },
    { concepto: 'IDC', columna: 'IDC', valor: '2.50' },
  ]
  const vista = construirVistaReview({ dto: dtoDe(fuente, '136.00', fichaSintetica), fuente })
  assert.deepEqual(vista.renglones[0].importesDocumentales, fuente.respuesta.renglones[0].importesDocumentales)
})

test('el único pendiente es el tributo del pie sin identidad SES; sin decisión bloquea la continuación', () => {
  const dto = dtoSintetico()
  const pendientes = tributosPendientesDto(dto)
  assert.equal(pendientes.length, 1)
  assert.equal(pendientes[0].importe, 5)
  assert.match(motivoBloqueoReview(dto, decisionesIniciales()), /tributo/)
  const soloTributo = elegirTributoDecision(decisionesIniciales(), pendientes[0].claveConcepto, '9')
  assert.match(motivoBloqueoReview(dto, soloTributo), /rol/)
})

test('las decisiones completan tributo y rol, retiran el aviso y el pendiente, y no cambian el contrato ni los importes', () => {
  const dto = dtoSintetico()
  const original = structuredClone(dto)
  const clave = tributosPendientesDto(dto)[0].claveConcepto
  const decisiones = elegirRolDecision(elegirTributoDecision(decisionesIniciales(), clave, '9'), clave, '2')
  assert.equal(motivoBloqueoReview(dto, decisiones), null)
  const aplicado = aplicarDecisionesReviewLabo2(dto, decisiones)
  assert.deepEqual(dto, original, 'el DTO de entrada no se muta')
  assert.deepEqual(Object.keys(aplicado).sort(), Object.keys(dto).sort())
  assert.deepEqual(Object.keys(aplicado.formulario).sort(), Object.keys(dto.formulario).sort())
  const [tributo] = aplicado.formulario.tributosAdicionales
  assert.deepEqual([tributo.tributoSesId, tributo.tributosRolesID, tributo.importe, tributo.tributoNombre, tributo.rolNombre], [9, 2, 5, 'Percepción IIBB', 'Percepción'])
  assert.equal(aplicado.advertencias.length, 0)
  assert.equal(aplicado.metadataDocumental.pendientesContingencia.pie.length, 0)
  for (const campo of ['items', 'ivaFilas', 'pieOtros', 'totalManual']) assert.deepEqual(aplicado.formulario[campo], dto.formulario[campo], `${campo} intacto`)
  assert.equal(tributosPendientesDto(aplicado).length, 0)
})

test('un tributo o rol ajeno al catálogo no resuelve el pendiente', () => {
  const dto = dtoSintetico()
  const clave = tributosPendientesDto(dto)[0].claveConcepto
  const ajeno = elegirRolDecision(elegirTributoDecision(decisionesIniciales(), clave, '999'), clave, '2')
  assert.ok(motivoBloqueoReview(dto, ajeno))
  assert.equal(tributosPendientesDto(aplicarDecisionesReviewLabo2(dto, ajeno)).length, 1)
})

test('el DTO resuelto entra a NuevoComprobante por el mismo camino y queda registrable sin más confirmaciones', () => {
  const dto = dtoSintetico()
  const clave = tributosPendientesDto(dto)[0].claveConcepto
  const aplicado = aplicarDecisionesReviewLabo2(dto, elegirRolDecision(elegirTributoDecision(decisionesIniciales(), clave, '10'), clave, '3'))
  const precarga = prepararDatosInicialesNuevoComprobante({ datosIniciales: aplicado, categorias: CATEGORIAS, tiposTodos: [TIPO], tiposIva: TIPOS_IVA })
  assert.equal(precarga.tributosAdicionales[0].tributoSesId, 10)
  assert.equal(precarga.tributosAdicionales[0].tributosRolesID, 3)
  assert.equal(precarga.tributosAdicionales[0].importe, 5)
  assert.equal(precarga.totalManual, 136)
  assert.equal(precarga.items[0].ajuste_precision_neto, '0.000000')
  assert.equal(validarIngresoContingencia({
    items: precarga.items, metadata: aplicado.metadataDocumental, pendientesRevisados: false,
    tributosAdicionales: precarga.tributosAdicionales, pieOtros: precarga.pieOtros,
  }), null)
})

test('sin decisiones el DTO vigente no cambia: NuevoComprobante sigue pidiendo el tributo como antes', () => {
  const dto = dtoSintetico()
  const igual = aplicarDecisionesReviewLabo2(dto)
  assert.deepEqual(igual, dto)
})

// ── Ejecuciones guardadas reales (Lincoln, Baidist, Trafigura) ──────────────────────────────────────────────────────────────────────
// Usa los archivos locales del laboratorio (Luna, matching, PackCompra y la ejecución COMPACTA_1 de Terra Low). Los catálogos SES se
// simulan (no hay red ni IA). Los totales son los que la propia ejecución informa en sus observaciones. Se omite si no hay archivos.
const TOTALES = { 'Lincoln A 0004-00254179': '175568.63', 'Baidist A 0013-00044198': '280667.88', 'Trafigura/Puma A 01111-00197635': '90205407.17' }
const RUTA_SERVICIO = new URL('../../backend/src/services/laboratorio2HidratacionService.js', import.meta.url)
let servicio = null
try { if (existsSync(RUTA_SERVICIO)) servicio = await import(pathToFileURL(RUTA_SERVICIO.pathname.replace(/^\/([A-Za-z]:)/, '$1')).href) } catch { servicio = null }

for (const [documentoId, caso] of Object.entries(servicio?.CASOS_HIDRATACION_LABORATORIO_2 ?? {})) {
  test(`ejecución guardada ${caso.nombre}: Review muestra los valores originales, resuelve el pendiente y continúa a NuevoComprobante`, async (t) => {
    let fuente
    try { fuente = await servicio.cargarFuenteHidratacionLaboratorio2({ documentoId }) } catch (error) { t.skip(`sin archivos locales: ${error.message}`); return }
    const fichas = Object.fromEntries((fuente.entrada.conocidoPorSes.articulosPorRenglon ?? []).filter((a) => a.articuloSesId != null).map((a) => [a.articuloSesId, {
      articulos_id: a.articuloSesId, descripcion: a.maestro?.descripcion ?? `Artículo ${a.articuloSesId}`, cod_ses: String(a.articuloSesId), es_combustible: a.maestro?.esCombustible === true, precio_costo: 1, relacion_existe: false,
    }]))
    const total = TOTALES[caso.nombre]
    let dto
    try { dto = dtoDe(fuente, total, fichas) } catch (error) { assert.fail(`el puente existente no pudo hidratar ${caso.nombre}: ${error.message}`) }

    const vista = construirVistaReview({ dto, fuente })
    assert.equal(vista.renglones.length, fuente.respuesta.renglones.length)
    for (const fila of vista.renglones) {
      const original = fuente.respuesta.renglones.find((r) => r.numeroLinea === fila.numeroLinea)
      assert.deepEqual([fila.cantidadFisica, fila.costoUnitarioFisico, fila.netoLinea, fila.impuestoInterno], [original.cantidadFisica, original.costoUnitarioFisico, original.netoLinea, original.impuestoInterno], `${caso.nombre} renglón ${fila.numeroLinea}: valores originales`)
    }
    for (const fila of vista.renglones) {
      const original = fuente.respuesta.renglones.find((r) => r.numeroLinea === fila.numeroLinea)
      assert.deepEqual(fila.importesDocumentales, original.importesDocumentales.map(({ concepto, columna, valor }) => ({ concepto, columna, valor })), `${caso.nombre} renglón ${fila.numeroLinea}: importes documentales`)
    }
    t.diagnostic(`${caso.nombre}: ${vista.renglones.reduce((n, f) => n + f.importesDocumentales.length, 0)} importes documentales mostrados`)
    assert.equal(vista.pie.totalDocumental, Number(total))

    const pendientes = tributosPendientesDto(dto)
    let decisiones = decisionesIniciales()
    if (pendientes.length > 0) {
      assert.ok(motivoBloqueoReview(dto, decisiones), 'con pendientes no se puede continuar')
      for (const pendiente of pendientes) decisiones = elegirRolDecision(elegirTributoDecision(decisiones, pendiente.claveConcepto, '9'), pendiente.claveConcepto, '2')
    }
    assert.equal(motivoBloqueoReview(dto, decisiones), null)
    const aplicado = aplicarDecisionesReviewLabo2(dto, decisiones)
    assert.equal(tributosPendientesDto(aplicado).length, 0)
    const precarga = prepararDatosInicialesNuevoComprobante({ datosIniciales: aplicado, categorias: CATEGORIAS, tiposTodos: [TIPO], tiposIva: TIPOS_IVA })
    assert.equal(precarga.totalManual, Number(total))
    assert.equal(precarga.items.length, fuente.respuesta.renglones.length)
    assert.equal(validarIngresoContingencia({
      items: precarga.items, metadata: aplicado.metadataDocumental, pendientesRevisados: false,
      tributosAdicionales: precarga.tributosAdicionales, pieOtros: precarga.pieOtros,
    }), null)
    t.diagnostic(`${caso.nombre}: ${vista.renglones.length} renglones · ${pendientes.length} tributo(s) pendiente(s) · importes ${pendientes.map((p) => p.importe).join(', ') || '—'}`)
  })
}
