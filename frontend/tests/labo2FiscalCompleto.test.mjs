import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { verificarResultadoFiscal } from '../../backend/src/domain/laboratorioIa/contratoFiscalCompleto.js'
import { analizarPieFiscal } from '../../backend/src/domain/laboratorioIa/contratoCompacta2.js'
import { restablecerClasificacionRenglones } from '../../backend/src/services/laboratorio2HidratacionService.js'
import { calcularComprobanteCompras } from '../../backend/src/services/calculoComprobanteComprasService.js'
import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../src/services/adaptadorLaboratorio2Comprobante.js'
import {
  aplicarDecisionesReviewLabo2, construirVistaReview, decisionesIniciales, describirHallazgoSes, elegirRolDecision, elegirTributoDecision, motivoBloqueoReview, tributosPendientesDto,
} from '../src/components/labo2/labo2ReviewEstado.js'
import { esFuenteCompacta2 } from '../src/components/labo2/revisionLabo2Persistencia.js'
import { tributosIngresoContingencia } from '../src/components/comprobantes/nuevoComprobanteContingencia.js'

// Review de Laboratorio 2 con FISCAL_EXPERIMENTAL_1: la IA entrega fiscalLinea y resultadoFiscal; SES los transporta y verifica sin inferir.
// Sin red ni OpenAI. La segunda parte usa las cuatro respuestas reales del experimento (fuera del repositorio); si faltan, esas pruebas se omiten.

const TIPO = { id: 3, descrip_abrev: 'FacCmp_A', cbte_fiscal: true }
const TIPOS_IVA = [0, 2.5, 5, 10.5, 21, 27].map((alicuota, i) => ({ ivaTiposID: i + 1, alicuota: String(alicuota) }))
const TRIBUTOS = [{ tributosSubTablaID: 9, tributosTablaID: 1, tributoNombre: 'Percepción IIBB', tributoNombreAbrev: 'PIIBB', tributoAfipId: null, tributoTablaDescripcion: 'IIBB' }]
const ROLES = [{ tributosRolesID: 2, nombre: 'Percepción' }]
const FICHAS = { 1: { articulos_id: 1, descripcion: 'Artículo SES', cod_ses: 'S-1', es_combustible: false, precio_costo: 80, relacion_existe: false } }
const importeFiscal = (importe, origen = 'OBSERVADO') => ({ importe, origen })

const renglon = (extra = {}) => ({
  numeroLinea: 1, articuloSesId: 1, cantidadFisica: '2', costoUnitarioFisico: '50', netoLinea: '100.00', impuestoInterno: '10.00', importesDocumentales: [], explicacion: 'x', incertidumbres: [],
  fiscalLinea: { iva: { alicuota: '21', base: '100.00', importe: '21.00', origen: 'OBSERVADO' }, iclItc: importeFiscal(null, 'INCIERTO'), idc: importeFiscal(null, 'INCIERTO'), otroImpuestoInterno: importeFiscal('10.00'), evidencia: 'x' },
  ...extra,
})
const resultado = (extra = {}) => ({
  netos: { gravado: '100.00', noGravado: null, exento: null, sumaNetosRenglones: '100.00', origen: 'OBSERVADO' },
  ivaPorAlicuota: [{ alicuota: '21', base: '100.00', importe: '21.00', origen: 'OBSERVADO', evidencia: 'pie' }],
  impuestosInternos: { iclItc: { importe: null, importeEnRenglones: null, origen: 'INCIERTO' }, idc: { importe: null, importeEnRenglones: null, origen: 'INCIERTO' }, otros: { importe: '10.00', importeEnRenglones: '10.00', origen: 'OBSERVADO' } },
  percepciones: [],
  total: { importe: '131.00', origen: 'OBSERVADO' },
  representacionesRepetidas: [{ concepto: 'Impuestos internos', importe: '10.00', etiquetas: ['en renglones', 'en pie'] }],
  conciliacion: { totalComponentes: '131.00', diferenciaConTotal: '0.00', diferenciasDocumentales: [] },
  incertidumbres: ['No se discrimina ICL ni IDC.'],
  ...extra,
})
const respuesta = ({ renglones = [renglon()], resultadoFiscal = resultado(), pieFiscal } = {}) => ({
  version: 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1', renglones, observaciones: [],
  pieFiscal: pieFiscal ?? { totalImpreso: '131.00', origenTotal: 'OBSERVADO', conceptos: [], incertidumbres: [] },
  resultadoFiscal,
})
const entrada = () => ({
  observadoEnDocumento: { comprobante: { tipo: 'FACTURA A', puntoVenta: '0001', numero: '00000001' }, renglones: [{ numeroLinea: 1, codigoImpreso: 'A', descripcionImpresa: 'Artículo impreso', cantidadImpresa: '1', clasificacion: 'ARTICULO' }] },
  conocidoPorSes: { articulosPorRenglon: [{ numeroLinea: 1, articuloSesId: 1, maestro: { alicuotaIva: '21', esCombustible: false } }] },
  confirmadoPorOperador: { renglones: [{ numeroLinea: 1, articuloSesId: 1, packCompraConfirmadoRevision: '2.000000', modoFacturacion: null, unidadesPorPackConfirmadas: null }] },
})
const fuente = (r = respuesta()) => ({
  caso: 'Prueba', ejecucionId: 'f1', metricas: { modelo: 'gpt-6.1-terra', razonamiento: 'low' }, contrato: { familia: 'FISCAL_EXPERIMENTAL_1' }, entrada: entrada(), respuesta: r,
  verificacionSes: { estructura: { valida: true, errores: [], cobertura: { completa: true } }, pieFiscal: { hallazgos: [], conciliacion: null }, fiscalCompleto: verificarResultadoFiscal({ json: r }) },
})
const crear = (f = fuente(), total = '131.00') => crearDtoNuevoComprobanteDesdeLaboratorio2({
  fuente: f, documento: { id: 'doc', comprobante: { letra: 'A', fechaEmision: '2026-09-01', total } }, proveedor: { id: 1, razon_social: 'P', cuit: '30-0-0' },
  articulosPorId: FICHAS, tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, tributos: TRIBUTOS, tributosRoles: ROLES, ahora: new Date('2026-11-19'),
})

test('transporta el IVA y los impuestos de fiscalLinea y el pie de resultadoFiscal sin recalcular', () => {
  const dto = crear()
  assert.equal(dto.origen, 'LABORATORIO_2_FISCAL_EXPERIMENTAL_1')
  assert.deepEqual(dto.formulario.ivaFilas.map((f) => [f.alicuota, f.base_imponible, f.importe_iva]), [[21, 100, 21]])
  assert.deepEqual(dto.formulario.pieOtros, { icl: 0, idc: 0, imp_interno: 10, iibb: 0, munic: 0 })
  assert.equal(dto.formulario.items[0].imp_interno_monto, 5) // 10.00 del renglón / 2 unidades
  assert.equal(dto.formulario.totalManual, 131)
  assert.equal(dto.metadataDocumental.diferenciaTotalDocumental, '0.00')
  assert.equal(dto.advertencias.some((a) => a.codigo === 'DIFERENCIA_TOTAL_DOCUMENTAL'), false)
})

test('no reinterpreta pieFiscal ni la proyección: un pieFiscal distinto no cambia el DTO', () => {
  const base = crear()
  const otro = crear(fuente(respuesta({ pieFiscal: { totalImpreso: '999.00', origenTotal: 'OBSERVADO', incertidumbres: ['otra'], conceptos: [{ ordenAparicion: 1, etiqueta: 'IVA', clase: 'IVA', alicuota: '10.5', base: '5', importe: '777.00', origenImporte: 'OBSERVADO', tratamiento: 'REGISTRAR', relacionConRenglones: 'SIN_RELACION', importeEnRenglones: null, evidencia: '' }] } })))
  assert.deepEqual(otro.formulario.ivaFilas, base.formulario.ivaFilas)
  assert.deepEqual(otro.formulario.pieOtros, base.formulario.pieOtros)
  assert.deepEqual(otro.formulario.tributosAdicionales, base.formulario.tributosAdicionales)
  assert.equal(otro.formulario.totalManual, base.formulario.totalManual)
})

test('un IVA INCIERTO del renglón no se convierte en 0 %: se rechaza para resolverlo', () => {
  const sinIva = renglon({ fiscalLinea: { ...renglon().fiscalLinea, iva: { alicuota: null, base: null, importe: null, origen: 'INCIERTO' } } })
  assert.throws(() => crear(fuente(respuesta({ renglones: [sinIva] }))), /no informó la alícuota de IVA del renglón 1/)
})

test('un resultadoFiscal sin neto gravado, sin IVA o sin total se rechaza: SES no lo completa', () => {
  assert.throws(() => crear(fuente(respuesta({ resultadoFiscal: resultado({ netos: { gravado: null, noGravado: null, exento: null, sumaNetosRenglones: '100.00', origen: 'INCIERTO' } }) }))), /neto gravado/)
  assert.throws(() => crear(fuente(respuesta({ resultadoFiscal: resultado({ ivaPorAlicuota: [] }) }))), /IVA por alícuota/)
  assert.throws(() => crear(fuente(respuesta({ resultadoFiscal: resultado({ total: { importe: null, origen: 'INCIERTO' } }) })), null), /no informa su total/)
  assert.throws(() => crear(fuente(respuesta({ resultadoFiscal: resultado({ ivaPorAlicuota: [{ alicuota: '21', base: '100.00', importe: null, origen: 'INCIERTO', evidencia: '' }] }) }))), /importe del IVA/)
})

test('lo que la IA no discriminó queda declarado (sinInformar) y el cero documental se conserva como evidencia', () => {
  const dto = crear(fuente(respuesta({ resultadoFiscal: resultado({ percepciones: [{ clase: 'PERCEPCION_IIBB', etiqueta: 'IIBB', importe: '0.00', origen: 'OBSERVADO', evidencia: 'pie' }] }) })))
  const meta = dto.metadataDocumental.fiscalCompletoLaboratorio2
  assert.deepEqual(meta.sinInformar, ['netos.noGravado', 'netos.exento', 'impuestosInternos.iclItc', 'impuestosInternos.idc'])
  // Un componente opcional no informado y sin evidencia de la IA no genera advertencia ni pide confirmación; su estado y procedencia quedan en la metadata.
  assert.equal(dto.advertencias.some((a) => a.codigo === 'FISCAL_NO_INFORMADO' || a.codigo === 'FISCAL_COMPONENTE_SIN_RESOLVER'), false)
  assert.equal(meta.componentesOpcionales.iclItc.estado, 'NO_INFORMADO')
  assert.equal(motivoBloqueoReview(dto), null)
  assert.equal(meta.percepcionesCero.length, 1)
  assert.equal(dto.formulario.tributosAdicionales.length, 0) // un cero documental no es un tributo a registrar
  assert.deepEqual(meta.resultadoFiscal.representacionesRepetidas, resultado().representacionesRepetidas) // evidencia, sin sumar
})

test('una percepción con importe es un tributo sin identidad SES que decide el operador; null queda pendiente y no se agrega', () => {
  const conPercepcion = resultado({ percepciones: [{ clase: 'OTRO_TRIBUTO', etiqueta: 'Percepción X', importe: '5.00', origen: 'OBSERVADO', evidencia: '' }, { clase: 'PERCEPCION_IIBB', etiqueta: 'Sin importe', importe: null, origen: 'INCIERTO', evidencia: '' }], total: { importe: '136.00', origen: 'OBSERVADO' } })
  const dto = crear(fuente(respuesta({ resultadoFiscal: conPercepcion })), '136.00')
  assert.deepEqual(tributosPendientesDto(dto).map((t) => [t.claveConcepto, t.importe]), [['labo2:fiscal-percepcion-0', 5]])
  assert.equal(dto.advertencias.some((a) => a.codigo === 'PERCEPCION_SIN_IMPORTE'), true)
  assert.match(motivoBloqueoReview(dto), /tributo/i)
  let d = decisionesIniciales()
  d = elegirTributoDecision(d, 'labo2:fiscal-percepcion-0', '9'); d = elegirRolDecision(d, 'labo2:fiscal-percepcion-0', '2')
  assert.equal(motivoBloqueoReview(aplicarDecisionesReviewLabo2(dto, d)), null)
})

test('los importes INFERIDOS se informan y las incertidumbres de la IA se conservan', () => {
  const inferido = renglon({ fiscalLinea: { ...renglon().fiscalLinea, iva: { alicuota: '21', base: '100.00', importe: '21.00', origen: 'INFERIDO' } } })
  const dto = crear(fuente(respuesta({ renglones: [inferido] })))
  assert.match(dto.advertencias.find((a) => a.codigo === 'FISCAL_IMPORTES_INFERIDOS').mensaje, /IVA del renglón 1/)
  const vista = construirVistaReview({ dto, fuente: fuente(respuesta({ renglones: [inferido] })) })
  assert.deepEqual(vista.resultadoFiscalIa.incertidumbres, ['No se discrimina ICL ni IDC.'])
  assert.equal(vista.renglones[0].fiscalLinea.iva.origen, 'INFERIDO')
})

test('la alícuota del maestro SES sólo se compara: la de la IA se transporta y la diferencia se advierte', () => {
  const f = fuente(); f.entrada.conocidoPorSes.articulosPorRenglon[0].maestro.alicuotaIva = '10.5'
  const dto = crear(f)
  assert.equal(dto.formulario.items[0].alicuota_iva, 21)
  assert.equal(dto.advertencias.some((a) => a.codigo === 'ALICUOTA_DIFIERE_MAESTRO'), true)
})

test('un ICL/IDC informado para un artículo que no es combustible no se descarta: se rechaza', () => {
  const raro = renglon({ fiscalLinea: { ...renglon().fiscalLinea, iclItc: importeFiscal('3.00') } })
  assert.throws(() => crear(fuente(respuesta({ renglones: [raro] }))), /no es un combustible/)
})

test('una diferencia con el total impreso queda visible y bloquea Review sólo si supera la tolerancia', () => {
  const chica = crear(fuente(respuesta({ resultadoFiscal: resultado({ total: { importe: '131.01', origen: 'OBSERVADO' } }) })), '131.01')
  assert.equal(chica.metadataDocumental.diferenciaTotalDocumental, '0.01')
  assert.equal(chica.advertencias.some((a) => a.codigo === 'DIFERENCIA_TOTAL_DOCUMENTAL'), true)
  assert.equal(motivoBloqueoReview(chica), null)
  const grande = crear(fuente(respuesta({ resultadoFiscal: resultado({ total: { importe: '140.00', origen: 'OBSERVADO' } }) })), '140.00')
  assert.match(motivoBloqueoReview(grande), /no cierra/)
})

test('la verificación fiscal informa sin corregir y Review la describe', () => {
  const r = respuesta({ resultadoFiscal: resultado({ total: { importe: '150.00', origen: 'OBSERVADO' } }) })
  const v = verificarResultadoFiscal({ json: r })
  assert.deepEqual(v.hallazgos.map((h) => h.codigo), ['FISCAL_TOTAL_NO_CIERRA', 'FISCAL_DIFERENCIA_INFORMADA'])
  assert.equal(r.resultadoFiscal.total.importe, '150.00')
  assert.match(describirHallazgoSes(v.hallazgos[0]), /no cierra con el total impreso 150,00/)
  const f = fuente(r); f.verificacionSes.fiscalCompleto = v
  assert.equal(construirVistaReview({ dto: crear(f, '150.00'), fuente: f }).verificacionSes.hallazgos[0].codigo, 'FISCAL_TOTAL_NO_CIERRA')
  assert.equal(esFuenteCompacta2(f), true)
})

// ── Las cuatro respuestas reales del experimento ────────────────────────────────────────────────────────────────────────────────────
const BASE = path.join(homedir(), '.ses-compras', 'experimentos', 'laboratorio-2-fiscal-completo')
const DOCS = { lincoln: '2378f4bc-b86a-456a-86bf-a19bdc4d64f3', lopez: 'ec34a269-e398-402d-a46b-63c823795abd', rojo: 'c9441811-6894-45a3-b357-570ed1204eec', trafigura: 'd2479e39-43bd-458f-859c-63dede2833dd' }
const EJECUCIONES = { lincoln: '2026-11-19T03-09-49-643Z', lopez: '2026-11-19T03-10-34-822Z', rojo: '2026-11-19T03-11-50-858Z', trafigura: '2026-11-19T03-05-14-757Z' }
const ESPERADO = {
  lincoln: { items: 6, iva: [[21, 143724.53, 30182.15]], pie: { icl: 0, idc: 0, imp_interno: 10987.67 }, tributos: [4311.74], total: 189206.09 },
  lopez: { items: 18, iva: [[21, 331930.36, 69705.38]], pie: { icl: 0, idc: 0, imp_interno: 0 }, tributos: [], total: 401635.74 },
  rojo: { items: 9, iva: [[21, 129057.91, 27102.16], [10.5, 0, 0]], pie: { icl: 0, idc: 0, imp_interno: 0 }, tributos: [], total: 156160.07 },
  trafigura: { items: 4, iva: [[21, 60835453.04, 12775445.14]], pie: { icl: 12767672.69, idc: 1280783.38, imp_interno: 14048456.07 }, tributos: [2546052.91], total: 90205407.17 },
}
const TIPOS = { trafigura: { 1: 'CONCEPTO' } }
// Hallazgos de la verificación del pie por apariciones (analizarPieFiscal confirmado, el mismo de COMPACTA_2). Son INFORMATIVOS en Fiscal completo: el pie final lo
// entrega la IA en resultadoFiscal y ningún importe del DTO sale de esas apariciones. En Trafigura el pie de apariciones lleva el ITC global de los renglones 2 y 3
// como INDETERMINADO (lo resuelve resultadoFiscal) y repite el ICL/IDC de los renglones, y esa verificación lo lee como posible duplicación y como un pie que
// no concilia; la verificación del resultado fiscal (fiscalCompleto), que es la que cuenta, no tiene hallazgos y el total cierra con 0,01.
const HALLAZGOS_PIE_APARICIONES = {
  lincoln: [], lopez: [], rojo: [],
  trafigura: ['CONCILIACION_PIE', 'DUPLICACION_POSIBLE', 'DUPLICACION_POSIBLE', 'DUPLICACION_POSIBLE', 'DUPLICACION_POSIBLE'],
}

const construirReal = (nombre) => {
  const dir = path.join(BASE, nombre, EJECUCIONES[nombre])
  const entradaReal = JSON.parse(readFileSync(path.join(dir, 'entrada.json'), 'utf8'))
  const respuestaReal = JSON.parse(readFileSync(path.join(dir, 'respuesta-cruda.txt'), 'utf8'))
  const contexto = {
    matching: entradaReal.observadoEnDocumento.renglones.map((r) => ({ numeroLinea: r.numeroLinea, tipoLinea: (TIPOS[nombre] ?? {})[r.numeroLinea] ?? 'ARTICULO' })),
    evidencia: { renglones: entradaReal.observadoEnDocumento.renglones.map(({ codigoImpreso, ...r }) => r) },
  }
  const f = restablecerClasificacionRenglones({
    fuente: { caso: nombre, ejecucionId: EJECUCIONES[nombre], metricas: { modelo: 'gpt-6.1-terra', razonamiento: 'low' }, contrato: { familia: 'FISCAL_EXPERIMENTAL_1' }, entrada: entradaReal, respuesta: respuestaReal,
      verificacionSes: { estructura: { valida: true, errores: [], cobertura: { completa: true } }, pieFiscal: analizarPieFiscal({ json: respuestaReal }), fiscalCompleto: verificarResultadoFiscal({ json: respuestaReal }) } },
    contexto,
  })
  const fichas = Object.fromEntries(f.entrada.conocidoPorSes.articulosPorRenglon.filter((a) => a.articuloSesId != null).map((a) => [a.articuloSesId, {
    articulos_id: a.articuloSesId, descripcion: a.maestro?.descripcion ?? 'x', cod_ses: String(a.articuloSesId), es_combustible: a.maestro?.esCombustible ?? false, alicuota_iva: a.maestro?.alicuotaIva ?? null, precio_costo: 1, relacion_existe: true, pack_compra: '1.000000',
  }]))
  const total = respuestaReal.resultadoFiscal.total.importe
  const dto = crearDtoNuevoComprobanteDesdeLaboratorio2({
    fuente: f, documento: { id: DOCS[nombre], comprobante: { letra: 'A', fechaEmision: '2026-09-01', total } }, proveedor: { id: 1, razon_social: 'P', cuit: '30-0-0' }, articulosPorId: fichas,
    tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, tributos: TRIBUTOS, tributosRoles: ROLES, ahora: new Date('2026-11-19'),
  })
  return { dto, fuente: f, total }
}

const controlIndependiente = (dto) => {
  const { items, tributosAdicionales, pieOtros } = dto.formulario
  const body = items.map((i) => ({ hfsql_articulos_id: i.hfsql_articulos_id, cantidad: i.cantidad, precio_costo: i.precio_costo, ajuste_precision_neto: i.ajuste_precision_neto, iva_tipo_id: i.iva_tipo_id, alicuota_iva: i.alicuota_iva, es_combustible: i.es_combustible, icl_unit: i.icl_unit, idc_unit: i.idc_unit, imp_interno_monto: i.imp_interno_monto }))
  return calcularComprobanteCompras({ items: body, tributos: tributosIngresoContingencia({ tributosAdicionales }), pieOtros: { icl: pieOtros.icl, idc: pieOtros.idc, imp_interno: pieOtros.imp_interno, iibb: 0, munic: 0 } })
}

for (const nombre of Object.keys(ESPERADO)) {
  const hay = existsSync(path.join(BASE, nombre, EJECUCIONES[nombre], 'respuesta-cruda.txt')) && readdirSync(BASE).includes(nombre)
  test(`respuesta real de ${nombre}: el DTO transporta lo que entregó la IA y el total impreso cierra`, { skip: hay ? false : 'no está la respuesta guardada del experimento' }, () => {
    const { dto, fuente: f, total } = construirReal(nombre)
    const e = ESPERADO[nombre]
    assert.equal(dto.formulario.items.length, e.items)
    assert.deepEqual(dto.formulario.ivaFilas.map((x) => [x.alicuota, x.base_imponible, x.importe_iva]), e.iva)
    assert.deepEqual({ icl: dto.formulario.pieOtros.icl, idc: dto.formulario.pieOtros.idc, imp_interno: dto.formulario.pieOtros.imp_interno }, e.pie)
    assert.deepEqual(tributosPendientesDto(dto).map((t) => t.importe), e.tributos)
    assert.equal(dto.formulario.totalManual, e.total)
    const diferencia = Number(dto.metadataDocumental.diferenciaTotalDocumental)
    assert.ok(Math.abs(diferencia) <= 0.05, `diferencia ${diferencia}`)
    // Tras elegir el tributo del operador, Review no bloquea y el control independiente del backend cierra con el total impreso (±0,05).
    let d = decisionesIniciales()
    for (const t of tributosPendientesDto(dto)) { d = elegirTributoDecision(d, t.claveConcepto, '9'); d = elegirRolDecision(d, t.claveConcepto, '2') }
    const aplicado = aplicarDecisionesReviewLabo2(dto, d)
    assert.equal(motivoBloqueoReview(aplicado), null)
    assert.ok(Math.abs(Number(controlIndependiente(aplicado).totalReconstruido) - Number(total)) <= 0.05)
    const vista = construirVistaReview({ dto: aplicado, fuente: f })
    assert.ok(vista.resultadoFiscalIa != null && vista.renglones.every((r) => r.fiscalLinea != null))
    // La verificación del resultado fiscal no tiene hallazgos; los del pie por apariciones son los documentados arriba y no cambian ningún importe ni bloquean.
    assert.deepEqual(f.verificacionSes.fiscalCompleto.hallazgos, [])
    assert.deepEqual(vista.verificacionSes.hallazgos.map((h) => h.codigo).sort(), HALLAZGOS_PIE_APARICIONES[nombre])
    assert.ok(vista.verificacionSes.hallazgos.every((h) => !h.codigo.startsWith('FISCAL_')))
    assert.equal(motivoBloqueoReview(aplicado), null)
  })
}

test('Trafigura: el flete conserva CONCEPTO (-99) con el IVA de la IA y el ICL/IDC va una sola vez', { skip: existsSync(path.join(BASE, 'trafigura', EJECUCIONES.trafigura)) ? false : 'no está la respuesta guardada del experimento' }, () => {
  const { dto } = construirReal('trafigura')
  const flete = dto.formulario.items.find((i) => i.hfsql_articulos_id === -99)
  assert.equal(flete.alicuota_iva, 21)
  assert.equal(flete.icl_unit, 0)
  assert.equal(dto.metadataDocumental.fiscalCompletoLaboratorio2.lineas[0].fiscalLinea.iva.importe, '580572.05')
  assert.equal(dto.metadataDocumental.fiscalCompletoLaboratorio2.resultadoFiscal.representacionesRepetidas.length, 2)
})
