import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { verificarResultadoFiscal } from '../../backend/src/domain/laboratorioIa/contratoFiscalCompleto.js'
import { comoFiscalExperimental1, verificarClasificacionRenglones } from '../../backend/src/domain/laboratorioIa/contratoFiscalClasificado.js'
import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../src/services/adaptadorLaboratorio2Comprobante.js'
import { prepararDatosInicialesNuevoComprobante } from '../src/components/comprobantes/nuevoComprobantePrecarga.js'
import {
  aplicarDecisionesReviewLabo2, construirVistaReview, decisionesIniciales, elegirRolDecision, elegirTributoDecision, motivoBloqueoReview, tributosPendientesDto,
} from '../src/components/labo2/labo2ReviewEstado.js'
import { esFuenteCompacta2 } from '../src/components/labo2/revisionLabo2Persistencia.js'
import { FAMILIA_FISCAL_CLASIFICADO, FAMILIA_HABITUAL, OPCIONES_INTERPRETACION, etiquetaInterpretacionDePrompt, interpretacionElegida } from '../src/components/labo2/labo2Estado.js'

// PROMPT_8.1 (FISCAL_CLASIFICADO_1): Terra clasifica cada renglón (tipoRenglon) y vincula cada percepción con su renglón (numeroLineaOrigen). SES verifica
// las referencias en el servidor y el adaptador las traslada sin asociar nada por importes ni descripciones. Sin red ni OpenAI.

const VERSION = 'LABORATORIO_2_RESPUESTA_FISCAL_CLASIFICADO_1'
const TIPO = { id: 3, descrip_abrev: 'FacCmp_A', cbte_fiscal: true }
const TIPOS_IVA = [0, 10.5, 21].map((alicuota, i) => ({ ivaTiposID: i + 1, alicuota: String(alicuota) }))
const TRIBUTOS = [{ tributosSubTablaID: 9, tributosTablaID: 1, tributoNombre: 'Percepción IVA', tributoNombreAbrev: 'PIVA', tributoAfipId: null, tributoTablaDescripcion: 'IVA' }]
const ROLES = [{ tributosRolesID: 2, nombre: 'Percepción' }]
const CATEGORIAS = { Factura: { filtroTipo: () => true } }
const FICHAS = { 1: { articulos_id: 1, descripcion: 'Artículo SES', cod_ses: 'S-1', es_combustible: false, precio_costo: 80, relacion_existe: false } }
const cero = { importe: '0', origen: 'INFERIDO' }
const fiscalLinea = (alicuota = '21', base = '100.00', importe = '21.00') => ({ iva: { alicuota, base, importe, origen: 'OBSERVADO' }, iclItc: cero, idc: cero, otroImpuestoInterno: cero, evidencia: 'x' })

const rArticulo = () => ({ numeroLinea: 1, tipoRenglon: 'ARTICULO', articuloSesId: 1, cantidadFisica: '2', costoUnitarioFisico: '50', netoLinea: '100.00', impuestoInterno: '0', importesDocumentales: [], explicacion: 'x', incertidumbres: [], fiscalLinea: fiscalLinea() })
const rComercial = (n, neto = '300.00') => ({ numeroLinea: n, tipoRenglon: 'CONCEPTO_COMERCIAL', articuloSesId: null, cantidadFisica: '1', costoUnitarioFisico: neto, netoLinea: neto, impuestoInterno: '0', importesDocumentales: [{ concepto: 'Servicio', columna: 'Neto', valor: neto }], explicacion: 'x', incertidumbres: [], fiscalLinea: fiscalLinea('21', neto, (Number(neto) * 0.21).toFixed(2)) })
const rPercepcion = (n, valor = '3101.24') => ({
  numeroLinea: n, tipoRenglon: 'PERCEPCION', articuloSesId: null, cantidadFisica: null, costoUnitarioFisico: null, netoLinea: null, impuestoInterno: '0',
  importesDocumentales: [{ concepto: 'Percepción IVA', columna: 'Final', valor }], explicacion: 'Percepción, no un artículo.', incertidumbres: [],
  fiscalLinea: { iva: { alicuota: null, base: null, importe: null, origen: 'INCIERTO' }, iclItc: cero, idc: cero, otroImpuestoInterno: cero, evidencia: 'x' },
})
const percepcion = (numeroLineaOrigen, importe = '3101.24', etiqueta = 'Percepción IVA') => ({ clase: 'PERCEPCION_IVA', etiqueta, importe, origen: 'OBSERVADO', evidencia: 'x', numeroLineaOrigen })
const oArticulo = { numeroLinea: 1, codigoImpreso: 'A', descripcionImpresa: 'Artículo impreso', cantidadImpresa: '2' }
const oPercepcion = (n, importe = '3.101,24', numerico = '3101.24') => ({
  numeroLinea: n, descripcionImpresa: 'IVA RG 5329 2023', unidadImpresa: null, cantidadImpresa: null, codigoImpreso: 'Percepción IVA',
  celdas: [{ ordenColumna: 5, valorImpreso: `$ ${importe}`, valorNumerico: numerico }],
})
const oComercial = (n) => ({ numeroLinea: n, codigoImpreso: 'FL', descripcionImpresa: 'Flete', cantidadImpresa: '1' })

// `lineas`: [{ ia, observado }]. total: neto 100 (+ comerciales) + IVA + percepciones aparte.
const armar = ({ lineas, percepciones, total = '3222.24', netoGravado = '100.00', iva = '21.00', mutar = () => {}, verificar = true }) => {
  const json = {
    version: VERSION, renglones: lineas.map((l) => l.ia), observaciones: [],
    pieFiscal: { totalImpreso: total, origenTotal: 'OBSERVADO', conceptos: [], incertidumbres: [] },
    resultadoFiscal: {
      netos: { gravado: netoGravado, noGravado: null, exento: null, sumaNetosRenglones: netoGravado, origen: 'OBSERVADO' },
      ivaPorAlicuota: [{ alicuota: '21', base: netoGravado, importe: iva, origen: 'OBSERVADO', evidencia: 'pie' }],
      impuestosInternos: { iclItc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, idc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, otros: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' } },
      percepciones, total: { importe: total, origen: 'OBSERVADO' },
      representacionesRepetidas: [], conciliacion: { totalComponentes: total, diferenciaConTotal: '0.00', diferenciasDocumentales: [] }, incertidumbres: [],
    },
  }
  const fuente = {
    caso: 'Sintética 8.1', ejecucionId: 'c1', metricas: { modelo: 'gpt-6.1-terra', razonamiento: 'low' }, contrato: { familia: 'FISCAL_CLASIFICADO_1' },
    entrada: {
      observadoEnDocumento: { comprobante: { tipo: 'FACTURA A', puntoVenta: '0026', numero: '00073210' }, renglones: lineas.map((l) => l.observado), pie: { totales: { total }, iva: [], conceptos: [] } },
      conocidoPorSes: { articulosPorRenglon: lineas.map((l) => ({ numeroLinea: l.ia.numeroLinea, articuloSesId: l.ia.articuloSesId, maestro: l.ia.articuloSesId == null ? null : { alicuotaIva: '21', esCombustible: false } })) },
      confirmadoPorOperador: { renglones: lineas.filter((l) => l.ia.articuloSesId != null).map((l) => ({ numeroLinea: l.ia.numeroLinea, articuloSesId: l.ia.articuloSesId, packCompraConfirmadoRevision: '1.000000' })) },
    },
    respuesta: json,
    verificacionSes: {
      estructura: { valida: true, errores: [], cobertura: { completa: true } },
      fiscalCompleto: verificarResultadoFiscal({ json: comoFiscalExperimental1(json) }),
      ...(verificar ? { clasificacion: verificarClasificacionRenglones({ json }) } : {}),
    },
  }
  mutar(fuente)
  return fuente
}
const nanni = (extra = {}) => armar({ lineas: [{ ia: rArticulo(), observado: oArticulo }, { ia: rPercepcion(2), observado: { ...oPercepcion(2), clasificacion: 'CONCEPTO' } }], percepciones: [percepcion(2)], ...extra })
const dtoDe = (fuente, total = '3222.24') => crearDtoNuevoComprobanteDesdeLaboratorio2({
  fuente, documento: { id: 'd1', comprobante: { letra: 'A', fechaEmision: '2026-09-09', total } }, proveedor: { id: 2689, razon_social: 'Proveedor', cuit: '30-0-0' },
  articulosPorId: FICHAS, tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, tributos: TRIBUTOS, tributosRoles: ROLES, ahora: new Date('2026-11-22'),
})
const resolver = (dto) => {
  let decisiones = decisionesIniciales()
  for (const pendiente of tributosPendientesDto(dto)) decisiones = elegirRolDecision(elegirTributoDecision(decisiones, pendiente.claveConcepto, '9'), pendiente.claveConcepto, '2')
  return decisiones
}

test('percepción clasificada por Terra con origen en el renglón: no es ítem, se cuenta una vez y el operador elige el tributo', () => {
  const dto = dtoDe(nanni())
  assert.equal(dto.origen, 'LABORATORIO_2_FISCAL_CLASIFICADO_1')
  assert.equal(dto.formulario.items.length, 1)
  assert.deepEqual(dto.metadataDocumental.conceptosFiscalesLaboratorio2.map((c) => [c.numeroLinea, c.claveConcepto, c.importe]), [[2, 'labo2:fiscal-percepcion-0', '3101.24']])
  assert.equal(dto.formulario.tributosAdicionales.length, 1)
  assert.equal(dto.formulario.totalManual, 3222.24)
  assert.equal(dto.metadataDocumental.diferenciaTotalDocumental, '0.00')
  assert.match(motivoBloqueoReview(dto, decisionesIniciales()), /tributo/)
  assert.equal(motivoBloqueoReview(dto, resolver(dto)), null)
  const precarga = prepararDatosInicialesNuevoComprobante({ datosIniciales: aplicarDecisionesReviewLabo2(dto, resolver(dto)), categorias: CATEGORIAS, tiposTodos: [TIPO], tiposIva: TIPOS_IVA })
  assert.deepEqual(precarga.tributosAdicionales.map((t) => [t.importe, t.tributoSesId, t.tributosRolesID]), [[3101.24, 9, 2]])
  assert.equal(precarga.items.length, 1)
})

test('el vínculo es estructural: el importe del renglón no se compara ni se usa, aunque el OCR del renglón no lo muestre', () => {
  const fuente = nanni({ mutar: (f) => { f.entrada.observadoEnDocumento.renglones[1] = { ...f.entrada.observadoEnDocumento.renglones[1], celdas: [], descripcionImpresa: 'Otro texto' } } })
  const dto = dtoDe(fuente)
  assert.deepEqual(dto.metadataDocumental.conceptosFiscalesLaboratorio2.map((c) => [c.numeroLinea, c.importe]), [[2, '3101.24']])
  assert.equal(dto.formulario.tributosAdicionales.length, 1)
})

test('Review: el renglón PERCEPCION sale de la tabla comercial y se muestra en la sección fiscal con su origen', () => {
  const fuente = nanni()
  const vista = construirVistaReview({ dto: dtoDe(fuente), fuente })
  assert.deepEqual(vista.renglones.map((r) => [r.numeroLinea, r.tipoRenglon]), [[1, 'ARTICULO']])
  assert.deepEqual(vista.resultadoFiscalIa.percepciones.map((p) => [p.importe, p.numeroLineaOrigen]), [['3101.24', 2]])
})

test('percepciones con importes idénticos (dos en el detalle y una sólo en el pie): cada una cuenta una vez, sin asociar por importe', () => {
  const lineas = [{ ia: rArticulo(), observado: oArticulo }, { ia: rPercepcion(2), observado: oPercepcion(2) }, { ia: rPercepcion(3), observado: oPercepcion(3) }]
  const fuente = armar({ lineas, percepciones: [percepcion(2, '3101.24', 'A'), percepcion(3, '3101.24', 'B'), percepcion(null, '3101.24', 'C (sólo pie)')], total: '9425.72' })
  const dto = dtoDe(fuente, '9425.72')
  assert.equal(dto.formulario.items.length, 1)
  assert.deepEqual(dto.formulario.tributosAdicionales.map((t) => [t.claveConcepto, t.importe]), [['labo2:fiscal-percepcion-0', 3101.24], ['labo2:fiscal-percepcion-1', 3101.24], ['labo2:fiscal-percepcion-2', 3101.24]])
  assert.deepEqual(dto.metadataDocumental.conceptosFiscalesLaboratorio2.map((c) => c.numeroLinea), [2, 3])
  const vista = construirVistaReview({ dto, fuente })
  assert.deepEqual(vista.renglones.map((r) => r.numeroLinea), [1])
})

test('percepción exclusivamente en el pie (numeroLineaOrigen null): tributo nuevo, ningún renglón retirado', () => {
  const fuente = armar({ lineas: [{ ia: rArticulo(), observado: oArticulo }], percepciones: [percepcion(null)] })
  const dto = dtoDe(fuente)
  assert.equal(dto.formulario.items.length, 1)
  assert.deepEqual(dto.metadataDocumental.conceptosFiscalesLaboratorio2, [])
  assert.deepEqual(tributosPendientesDto(dto).map((t) => t.importe), [3101.24])
})

test('percepción repetida en detalle y pie (una sola percepción informada): se contabiliza exactamente una vez', () => {
  const fuente = nanni({ mutar: (f) => { f.respuesta.resultadoFiscal.representacionesRepetidas = [{ concepto: 'Percepción IVA', importe: '3101.24', etiquetas: ['detalle', 'pie'] }] } })
  const dto = dtoDe(fuente)
  assert.equal(dto.formulario.tributosAdicionales.length, 1)
  assert.equal(dto.metadataDocumental.diferenciaTotalDocumental, '0.00')
})

test('referencias inválidas, contradictorias o ambiguas se informan y no se continúa: nada se descarta ni se duplica', () => {
  const lineas = [{ ia: rArticulo(), observado: oArticulo }, { ia: rPercepcion(2), observado: oPercepcion(2) }]
  assert.throws(() => dtoDe(armar({ lineas, percepciones: [percepcion(99)] })), /inconsistencias: .*renglón 99.*no existe/)
  assert.throws(() => dtoDe(armar({ lineas, percepciones: [percepcion(2), percepcion(2, '3101.24', 'Otra')] })), /más de una percepción/)
  assert.throws(() => dtoDe(armar({ lineas, percepciones: [percepcion(null)] })), /ninguna percepción del resultado fiscal lo referencia/)
  assert.throws(() => dtoDe(armar({ lineas: [{ ia: rArticulo(), observado: oArticulo }, { ia: rComercial(2), observado: oComercial(2) }], percepciones: [percepcion(2)], total: '3222.24' })), /no fue clasificado como percepción/)
  assert.throws(() => dtoDe(nanni({ verificar: false })), /Falta la verificación de SES de las referencias estructuradas/)
})

test('la clasificación de SES sólo se contrasta: una contradicción con Terra se informa y no se reclasifica en silencio', () => {
  const contradice = nanni({ mutar: (f) => { f.entrada.observadoEnDocumento.renglones[1].clasificacion = 'ARTICULO' } })
  assert.throws(() => dtoDe(contradice), /clasificado como artículo en el documento de SES y como PERCEPCION por la IA/)
  const comercialVsArticulo = armar({
    lineas: [{ ia: rArticulo(), observado: { ...oArticulo, clasificacion: 'CONCEPTO' } }], percepciones: [percepcion(null)],
  })
  assert.throws(() => dtoDe(comercialVsArticulo), /clasificado como concepto en el documento de SES y como ARTICULO por la IA/)
})

test('conceptos comerciales (flete, servicio) conservan su tratamiento: ítem -99, aunque su importe coincida con el de una percepción del pie', () => {
  const lineas = [{ ia: rArticulo(), observado: oArticulo }, { ia: rComercial(2, '3101.24'), observado: { ...oComercial(2), clasificacion: 'CONCEPTO' } }]
  const fuente = armar({ lineas, percepciones: [percepcion(null, '3101.24')], total: '3976.28', netoGravado: '3201.24', iva: '672.26' })
  const dto = dtoDe(fuente, '3976.28')
  assert.equal(dto.formulario.items.length, 2)
  assert.equal(dto.formulario.items[1].hfsql_articulos_id, -99)
  assert.deepEqual(dto.metadataDocumental.conceptosFiscalesLaboratorio2, [])
  assert.deepEqual(tributosPendientesDto(dto).map((t) => t.importe), [3101.24])
  const vista = construirVistaReview({ dto, fuente })
  assert.deepEqual(vista.renglones.map((r) => [r.numeroLinea, r.tipoRenglon, r.esConcepto]), [[1, 'ARTICULO', false], [2, 'CONCEPTO_COMERCIAL', true]])
})

test('sin conflicto de SES un concepto comercial sin clasificación previa también se materializa como ítem -99', () => {
  const lineas = [{ ia: rArticulo(), observado: oArticulo }, { ia: rComercial(2, '300.00'), observado: oComercial(2) }]
  const dto = dtoDe(armar({ lineas, percepciones: [], total: '484.00', netoGravado: '400.00', iva: '84.00' }), '484.00')
  assert.deepEqual(dto.formulario.items.map((i) => i.hfsql_articulos_id), [1, -99])
})

test('la interpretación se ofrece como opción seleccionable, se identifica por su prompt y la habitual pasó a PROMPT_8.2 (8.1 sigue seleccionable)', () => {
  assert.ok(OPCIONES_INTERPRETACION.some((o) => o.valor === FAMILIA_FISCAL_CLASIFICADO))
  assert.equal(interpretacionElegida(FAMILIA_FISCAL_CLASIFICADO), FAMILIA_FISCAL_CLASIFICADO)
  assert.equal(FAMILIA_HABITUAL, 'FISCAL_INCERTIDUMBRE_1')
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_8_1_FISCAL_CLASIFICADO_1'), 'Fiscal clasificado (PROMPT_8.1)')
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1'), null)
  assert.equal(esFuenteCompacta2({ contrato: { familia: 'FISCAL_CLASIFICADO_1' } }), true)
})

// ── Nanni: ejecución guardada con PROMPT_8 (sólo lectura), derivada a la forma 8.1 para el traslado completo ───────────────────────────────
const ARCHIVO = join(homedir(), '.ses-compras', 'laboratorio-ia', 'laboratorio-2', '603a6243-4c30-469d-a321-0f06fa0dbe7f', '6c0d78b9-de31-402e-b8ba-934dfe5e73af', 'e9587626-67c4-4732-8ac6-fb552dad0b19.json')
test('Nanni (derivada de la ejecución guardada): 11 artículos, renglón 12 percepción IVA de $3.101,24 con numeroLineaOrigen 12, fuera de la tabla comercial y contada una vez', (t) => {
  if (!existsSync(ARCHIVO)) { t.skip('sin la ejecución guardada de Nanni'); return }
  const guardada = JSON.parse(readFileSync(ARCHIVO, 'utf8'))
  const base = structuredClone(guardada.respuestaOriginal.json)
  const json = {
    ...base, version: VERSION,
    renglones: base.renglones.map((r) => ({ ...r, tipoRenglon: r.numeroLinea === 12 ? 'PERCEPCION' : 'ARTICULO' })),
    resultadoFiscal: { ...base.resultadoFiscal, percepciones: base.resultadoFiscal.percepciones.map((p) => ({ ...p, numeroLineaOrigen: 12 })) },
  }
  const entrada = structuredClone(guardada.entrada)
  entrada.observadoEnDocumento.renglones = entrada.observadoEnDocumento.renglones.map((r) => ({ ...r, clasificacion: r.numeroLinea === 12 ? 'CONCEPTO' : 'ARTICULO' }))
  const fuente = {
    caso: 'Nanni', ejecucionId: guardada.ejecucionId, metricas: guardada.metricas, contrato: { familia: 'FISCAL_CLASIFICADO_1' }, entrada, respuesta: json,
    verificacionSes: { estructura: guardada.estructura, fiscalCompleto: verificarResultadoFiscal({ json: comoFiscalExperimental1(json) }), clasificacion: verificarClasificacionRenglones({ json }) },
  }
  const fichas = Object.fromEntries(entrada.conocidoPorSes.articulosPorRenglon.filter((a) => a.articuloSesId != null).map((a) => [a.articuloSesId, {
    articulos_id: a.articuloSesId, descripcion: a.maestro?.descripcion ?? `Artículo ${a.articuloSesId}`, cod_ses: String(a.articuloSesId), es_combustible: false, precio_costo: 1, relacion_existe: false,
  }]))
  const dto = crearDtoNuevoComprobanteDesdeLaboratorio2({
    fuente, documento: { id: 'd', comprobante: { letra: 'A', fechaEmision: '2026-09-09', total: guardada.documento.comprobante.total } }, proveedor: { id: 2689, razon_social: 'Nanni', cuit: '30-0-0' },
    articulosPorId: fichas, tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, tributos: TRIBUTOS, tributosRoles: ROLES, ahora: new Date('2026-11-22'),
  })
  assert.equal(dto.formulario.items.length, 11)
  assert.deepEqual(dto.metadataDocumental.conceptosFiscalesLaboratorio2.map((c) => [c.numeroLinea, c.importe]), [[12, '3101.24']])
  assert.equal(dto.formulario.tributosAdicionales.length, 1)
  assert.equal(dto.formulario.totalManual, 128184.41)
  const vista = construirVistaReview({ dto, fuente })
  assert.equal(vista.renglones.length, 11)
  assert.equal(vista.renglones.some((r) => r.numeroLinea === 12), false)
  assert.equal(motivoBloqueoReview(dto, resolver(dto)), null)
  const precarga = prepararDatosInicialesNuevoComprobante({ datosIniciales: aplicarDecisionesReviewLabo2(dto, resolver(dto)), categorias: CATEGORIAS, tiposTodos: [TIPO], tiposIva: TIPOS_IVA })
  assert.deepEqual(precarga.tributosAdicionales.map((x) => x.importe), [3101.24])
  assert.equal(precarga.items.length, 11)
})
