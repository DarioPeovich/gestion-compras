import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { tributosIngresoContingencia } from '../../frontend/src/components/comprobantes/nuevoComprobanteContingencia.js'
import {
  aplicarDecisionesReviewLabo2, decisionesIniciales, elegirRolDecision, elegirTributoDecision, motivoBloqueoReview, tributosPendientesDto,
} from '../../frontend/src/components/labo2/labo2ReviewEstado.js'
import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../../frontend/src/services/adaptadorLaboratorio2Comprobante.js'
import { analizarPieFiscal } from '../src/domain/laboratorioIa/contratoCompacta2.js'
import { calcularComprobanteCompras } from '../src/services/calculoComprobanteComprasService.js'
import { restablecerClasificacionRenglones } from '../src/services/laboratorio2HidratacionService.js'

// Corrección transversal: Terra es la ÚNICA fuente de la interpretación económica y SES la traslada una sola vez a Review y NuevoComprobante.
// Estas pruebas no dependen de ningún proveedor: verifican invariantes sobre pies sintéticos y sobre las ejecuciones reales guardadas.
//  1. Sólo lo que Terra marca REGISTRAR suma (una vez por representación); NO_REGISTRAR es evidencia; INDETERMINADO queda pendiente.
//  2. El verificador y la hidratación leen la MISMA proyección fiscal y llegan al mismo total.
//  3. Nada se completa en silencio (ni desde las observaciones, ni desde el OCR, ni con una alícuota supuesta).
//  4. Una contradicción material entre lo interpretado y lo hidratado bloquea la continuación de Review.
// Sin OpenAI, sin base y sin escrituras.

const TIPO = { id: 3, descrip_abrev: 'FacCmp_A', cbte_fiscal: true }
const TIPOS_IVA = [0, 2.5, 5, 10.5, 21, 27].map((alicuota, i) => ({ ivaTiposID: i + 1, alicuota: String(alicuota) }))
const TRIBUTOS = [{ tributosSubTablaID: 9, tributosTablaID: 1, tributoNombre: 'Percepción IIBB', tributoNombreAbrev: 'PIIBB', tributoAfipId: null, tributoTablaDescripcion: 'IIBB' }]
const ROLES = [{ tributosRolesID: 2, nombre: 'Percepción' }]
const TOLERANCIA = 0.05

const concepto = (extra) => ({
  ordenAparicion: null, etiqueta: 'X', clase: 'INFORMATIVO', alicuota: null, base: null, importe: '0.00', origenImporte: 'OBSERVADO', tratamiento: 'NO_REGISTRAR',
  relacionConRenglones: 'SIN_RELACION', importeEnRenglones: null, evidencia: 'Impreso.', ...extra,
})
const combustible = (numeroLinea, articuloSesId, cantidad, costo, neto, icl, idc) => ({
  numeroLinea, articuloSesId, cantidadFisica: cantidad, costoUnitarioFisico: costo, netoLinea: neto, impuestoInterno: String(Number(icl) + Number(idc)),
  importesDocumentales: [{ concepto: 'ITC', columna: 'ITC', valor: icl }, { concepto: 'IDC', columna: 'IDC', valor: idc }], explicacion: '', incertidumbres: [],
})
const observado = (numeroLinea, extra = {}) => ({ numeroLinea, codigoImpreso: null, descripcionImpresa: `Renglón ${numeroLinea}`, unidadImpresa: null, cantidadImpresa: '1', celdas: [], clasificacion: 'ARTICULO', ...extra })

// Pie de dos renglones de combustible: neto 2000, IVA 420, ICL 300, IDC 150, percepción 30, total 2900. El IVA figura dos veces (resumen y
// detalle de impuestos), el ICL y el IDC están en los renglones y se suman aparte del neto.
const PIE_COMBUSTIBLE = () => [
  concepto({ ordenAparicion: 1, etiqueta: 'Neto gravado', clase: 'NETO_GRAVADO', alicuota: '21.00', importe: '2000.00' }),
  concepto({ ordenAparicion: 2, etiqueta: 'IVA (resumen)', clase: 'IVA', alicuota: '21.00', base: '2000.00', importe: '420.00', tratamiento: 'NO_REGISTRAR' }),
  concepto({ etiqueta: 'IVA', clase: 'IVA', alicuota: '21.00', base: '2000.00', importe: '420.00', tratamiento: 'REGISTRAR' }),
  concepto({ etiqueta: 'ITC', clase: 'ICL_ITC', importe: '300.00', tratamiento: 'REGISTRAR', relacionConRenglones: 'INCLUIDO_EN_RENGLONES', importeEnRenglones: '300.00' }),
  concepto({ etiqueta: 'IDC', clase: 'IDC', importe: '150.00', tratamiento: 'REGISTRAR', relacionConRenglones: 'INCLUIDO_EN_RENGLONES', importeEnRenglones: '150.00' }),
  concepto({ etiqueta: 'Percepción IIBB', clase: 'PERCEPCION_IIBB', importe: '30.00', tratamiento: 'REGISTRAR' }),
  concepto({ ordenAparicion: 3, etiqueta: 'Total', clase: 'TOTAL', importe: '2900.00' }),
]
const RENGLONES_COMBUSTIBLE = () => [combustible(1, 1, '100', '10.00', '1000.00', '100.00', '50.00'), combustible(2, 2, '200', '5.00', '1000.00', '200.00', '100.00')]
const FICHAS = Object.fromEntries([1, 2, 3].map((id) => [id, { articulos_id: id, descripcion: `Artículo ${id}`, cod_ses: String(id), es_combustible: id !== 3, alicuota_iva: '21', precio_costo: 1, relacion_existe: true, pack_compra: '1.000000' }]))

const fuenteDe = ({ renglones, conceptos, total, observados, observaciones = [], pieEntrada }) => {
  const respuesta = {
    version: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', renglones,
    pieFiscal: { totalImpreso: total, origenTotal: 'OBSERVADO', conceptos, incertidumbres: [] }, observaciones,
  }
  return {
    caso: 'Sintética', ejecucionId: 'e1', metricas: { modelo: 'gpt-6.1-terra', razonamiento: 'low' },
    entrada: {
      observadoEnDocumento: { comprobante: { tipo: 'FACTURA', letra: 'A', puntoVenta: 1, numero: 1 }, renglones: observados ?? renglones.map((renglon) => observado(renglon.numeroLinea)), ...(pieEntrada == null ? {} : { pie: pieEntrada }) },
      conocidoPorSes: { articulosPorRenglon: renglones.map((renglon) => ({ numeroLinea: renglon.numeroLinea, articuloSesId: renglon.articuloSesId, maestro: renglon.articuloSesId == null ? null : { alicuotaIva: '21', esCombustible: FICHAS[renglon.articuloSesId].es_combustible } })) },
      confirmadoPorOperador: { renglones: renglones.filter((renglon) => renglon.articuloSesId != null).map((renglon) => ({ numeroLinea: renglon.numeroLinea, articuloSesId: renglon.articuloSesId, packCompraConfirmadoRevision: '1.000000' })) },
    },
    respuesta,
    verificacionSes: { pieFiscal: analizarPieFiscal({ json: respuesta }) },
  }
}
const dtoDe = (fuente, total) => crearDtoNuevoComprobanteDesdeLaboratorio2({
  fuente, documento: { id: 'd1', comprobante: { letra: 'A', fechaEmision: '2026-11-01', total } }, proveedor: { id: 7, razon_social: 'P', cuit: '30-00000000-0' },
  articulosPorId: FICHAS, tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, tributos: TRIBUTOS, tributosRoles: ROLES, ahora: new Date('2026-11-18'),
})
const resolver = (dto) => {
  let decisiones = decisionesIniciales()
  for (const tributo of tributosPendientesDto(dto)) decisiones = elegirRolDecision(elegirTributoDecision(decisiones, tributo.claveConcepto, '9'), tributo.claveConcepto, '2')
  return { decisiones, dto: aplicarDecisionesReviewLabo2(dto, decisiones) }
}
// Lo que NuevoComprobante enviaría al backend: el registro (pie confirmado) y la comprobación independiente desde las líneas.
const calculos = (dto) => {
  const { items, ivaFilas, tributosAdicionales, pieOtros, totalManual } = dto.formulario
  const itemsBody = items.map((i) => ({
    hfsql_articulos_id: i.hfsql_articulos_id, cantidad: i.cantidad, precio_costo: i.precio_costo, ajuste_precision_neto: i.ajuste_precision_neto, iva_tipo_id: i.iva_tipo_id,
    alicuota_iva: i.alicuota_iva, es_combustible: i.es_combustible, icl_unit: i.icl_unit, idc_unit: i.idc_unit, imp_interno_monto: i.imp_interno_monto,
  }))
  const tributos = tributosIngresoContingencia({ tributosAdicionales })
  const pie = { icl: pieOtros.icl, idc: pieOtros.idc, imp_interno: pieOtros.imp_interno, iibb: 0, munic: 0 }
  const subtotal = itemsBody.reduce((suma, i) => suma + Number(i.cantidad) * Number(i.precio_costo), 0)
  const registro = calcularComprobanteCompras({
    items: itemsBody, tributos, ivaDetalleManual: ivaFilas.map((f) => ({ iva_tipo_id: f.iva_tipo_id, alicuota: f.alicuota, base_imponible: f.base_imponible, importe_iva: f.importe_iva })),
    pieOtros: pie, subtotalInformado: subtotal, totalInformado: totalManual, usarPieFiscalConfirmado: true,
  })
  return { registro, control: calcularComprobanteCompras({ items: itemsBody, tributos, pieOtros: pie }) }
}
const sumaIva = (dto) => dto.formulario.ivaFilas.reduce((suma, fila) => suma + Number(fila.importe_iva), 0)

// ───────── 1. tratamiento ─────────
test('combustible: el IVA repetido (resumen NO_REGISTRAR + detalle REGISTRAR) cuenta una vez y el ICL/IDC de los renglones no se duplica con el pie', () => {
  const fuente = fuenteDe({ renglones: RENGLONES_COMBUSTIBLE(), conceptos: PIE_COMBUSTIBLE(), total: '2900.00' })
  const analisis = fuente.verificacionSes.pieFiscal
  assert.deepEqual(analisis.hallazgos, [])
  assert.equal(analisis.conciliacion.componentes, '2900.00')
  assert.deepEqual(analisis.proyeccion.iva.map((fila) => fila.importe), ['420.00'], 'sólo el IVA marcado REGISTRAR, una vez')
  assert.deepEqual(analisis.proyeccion.sinSumar.map((item) => [item.clase, item.motivo]), [['IVA', 'NO_REGISTRAR']], 'lo NO_REGISTRAR queda como evidencia')
  assert.deepEqual(analisis.proyeccion.criterios, { impuestoInterno: null, icl: 'ADICIONALES_AL_NETO', idc: 'ADICIONALES_AL_NETO' })

  const dto = dtoDe(fuente, '2900.00')
  assert.deepEqual(dto.formulario.ivaFilas.map((fila) => [fila.alicuota, fila.base_imponible, fila.importe_iva]), [[21, 2000, 420]])
  assert.deepEqual([dto.formulario.pieOtros.icl, dto.formulario.pieOtros.idc, dto.formulario.pieOtros.imp_interno], [300, 150, 0], 'ICL/IDC de los renglones, una vez')
  assert.deepEqual(tributosPendientesDto(dto).map((tributo) => tributo.importe), [30], 'la percepción queda sin identidad SES hasta que el operador la elige')
  assert.ok(!dto.advertencias.some(({ codigo }) => codigo === 'DIFERENCIA_TOTAL_DOCUMENTAL'))
  assert.equal(dto.metadataDocumental.diferenciaTotalDocumental, '0.00')
  assert.deepEqual(dto.metadataDocumental.proyeccionFiscalLaboratorio2.sinSumar.map((item) => item.motivo), ['NO_REGISTRAR'])
  // Resuelta la percepción, el registro y la comprobación independiente concilian con el total impreso.
  const { dto: resuelto } = resolver(dto)
  const { registro, control } = calculos(resuelto)
  assert.equal(Number(registro.total).toFixed(2), '2900.00')
  assert.ok(Math.abs(Number(control.totalReconstruido) - 2900) <= TOLERANCIA, `control ${control.totalReconstruido}`)
})

test('un IVA REGISTRAR repetido (misma alícuota, base e importe) cuenta una sola vez y se informa', () => {
  const conceptos = [...PIE_COMBUSTIBLE(), concepto({ etiqueta: 'IVA otra vez', clase: 'IVA', alicuota: '21.00', base: '2000.00', importe: '420.00', tratamiento: 'REGISTRAR' })]
  const fuente = fuenteDe({ renglones: RENGLONES_COMBUSTIBLE(), conceptos, total: '2900.00' })
  assert.ok(fuente.verificacionSes.pieFiscal.hallazgos.some((h) => h.codigo === 'REPRESENTACION_REPETIDA'))
  assert.equal(fuente.verificacionSes.pieFiscal.conciliacion.cierra, true, 'el repetido no se suma')
  assert.equal(sumaIva(dtoDe(fuente, '2900.00')), 420)
})

test('lo que Terra deja INDETERMINADO y los renglones no explican queda pendiente: no se suma, no concluye el pie y se informa al operador', () => {
  const conceptos = [...PIE_COMBUSTIBLE(), concepto({ etiqueta: 'ITC global', clase: 'ICL_ITC', importe: '77.00', tratamiento: 'INDETERMINADO', relacionConRenglones: 'INDETERMINADO' })]
  const fuente = fuenteDe({ renglones: RENGLONES_COMBUSTIBLE(), conceptos, total: '2900.00' })
  const { proyeccion, conciliacion, hallazgos } = fuente.verificacionSes.pieFiscal
  assert.deepEqual(proyeccion.pendientes.map((item) => item.importe), ['77.00'])
  assert.equal(conciliacion, null, 'con una decisión pendiente el pie no concluye')
  assert.ok(hallazgos.some((h) => h.codigo === 'TRATAMIENTO_INDETERMINADO'))
  const dto = dtoDe(fuente, '2900.00')
  assert.equal(dto.formulario.pieOtros.icl, 300, 'el pendiente no se suma')
  assert.match(dto.advertencias.find(({ codigo }) => codigo === 'CONCEPTO_PIE_INDETERMINADO').mensaje, /77\.00/)
  assert.equal(dto.formulario.tributosAdicionales.length, 1, 'ni se agrega como tributo')
})

test('lo que Terra deja INDETERMINADO pero los renglones reproducen exactamente se verifica contra ellos y no queda pendiente (sin tocar la respuesta)', () => {
  const partido = [
    ...PIE_COMBUSTIBLE().filter((c) => c.clase !== 'ICL_ITC'),
    concepto({ etiqueta: 'ITC líneas 1', clase: 'ICL_ITC', importe: '100.00', tratamiento: 'INDETERMINADO', relacionConRenglones: 'INDETERMINADO' }),
    concepto({ etiqueta: 'ITC líneas 2', clase: 'ICL_ITC', importe: '200.00', tratamiento: 'REGISTRAR', relacionConRenglones: 'INCLUIDO_EN_RENGLONES' }),
  ]
  const fuente = fuenteDe({ renglones: RENGLONES_COMBUSTIBLE(), conceptos: partido, total: '2900.00' })
  const copia = structuredClone(fuente.respuesta)
  const { proyeccion, conciliacion } = fuente.verificacionSes.pieFiscal
  assert.deepEqual(proyeccion.pendientes, [])
  assert.equal(proyeccion.criterios.icl, 'ADICIONALES_AL_NETO')
  assert.equal(conciliacion.cierra, true)
  assert.deepEqual(fuente.respuesta, copia, 'la respuesta de Terra no se modifica')
  assert.equal(dtoDe(fuente, '2900.00').formulario.pieOtros.icl, 300)
})

test('un tributo que el pie suma por sí mismo (ADICIONAL_A_RENGLONES) se agrega a lo que ya llevan los renglones, una vez', () => {
  const conceptos = [...PIE_COMBUSTIBLE(), concepto({ etiqueta: 'ICL adicional', clase: 'ICL_ITC', importe: '10.00', tratamiento: 'REGISTRAR', relacionConRenglones: 'ADICIONAL_A_RENGLONES' })]
  const fuente = fuenteDe({ renglones: RENGLONES_COMBUSTIBLE(), conceptos, total: '2910.00' })
  assert.equal(fuente.verificacionSes.pieFiscal.proyeccion.delPie.icl, '10.00')
  assert.equal(fuente.verificacionSes.pieFiscal.conciliacion.componentes, '2910.00')
  assert.equal(dtoDe(fuente, '2910.00').formulario.pieOtros.icl, 310)
})

// ───────── 2. un solo traslado: el verificador y la hidratación coinciden ─────────
test('el total que concilia el verificador es el que arma la hidratación (neto + IVA + impuestos + tributos del pie)', () => {
  const fuente = fuenteDe({ renglones: RENGLONES_COMBUSTIBLE(), conceptos: PIE_COMBUSTIBLE(), total: '2900.00' })
  const dto = dtoDe(fuente, '2900.00')
  const { pieOtros, ivaFilas, tributosAdicionales } = dto.formulario
  const base = Number(ivaFilas[0].base_imponible)
  const hidratado = base + sumaIva(dto) + pieOtros.icl + pieOtros.idc + pieOtros.imp_interno + tributosAdicionales.reduce((suma, t) => suma + Number(t.importe), 0)
  assert.equal(hidratado.toFixed(2), fuente.verificacionSes.pieFiscal.conciliacion.componentes)
})

// ───────── 3. nada se completa en silencio ─────────
test('COMPACTA_2 sin la verificación fiscal de SES no se hidrata: no hay una segunda lectura del pie', () => {
  const fuente = fuenteDe({ renglones: RENGLONES_COMBUSTIBLE(), conceptos: PIE_COMBUSTIBLE(), total: '2900.00' })
  delete fuente.verificacionSes
  assert.throws(() => dtoDe(fuente, '2900.00'), /Falta la verificación fiscal de SES/)
})

test('las observaciones y el OCR no sustituyen al pie de Terra: sus números no cambian el DTO', () => {
  const base = fuenteDe({ renglones: RENGLONES_COMBUSTIBLE(), conceptos: PIE_COMBUSTIBLE(), total: '2900.00' })
  const engañoso = fuenteDe({
    renglones: RENGLONES_COMBUSTIBLE(), conceptos: PIE_COMBUSTIBLE(), total: '2900.00',
    observaciones: ['El pie suma 999 de subtotal impreso de 999, 999 de IVA y 999 de impuestos internos.'],
    pieEntrada: { totales: { netoGravado: '9999.00', iva: '9999.00', total: '9999.00' }, iva: [{ alicuota: '21', baseImponible: null, importe: '9999.00' }], conceptos: [] },
  })
  const a = dtoDe(base, '2900.00')
  const b = dtoDe(engañoso, '2900.00')
  assert.deepEqual(b.formulario.ivaFilas, a.formulario.ivaFilas)
  assert.deepEqual(b.formulario.pieOtros, a.formulario.pieOtros)
  assert.equal(b.formulario.totalManual, a.formulario.totalManual)
})

test('un IVA a registrar sin base ni alícuota se completa sólo con evidencia explícita y única; con varias alícuotas posibles no se supone', () => {
  const sinBaseNiAlicuota = PIE_COMBUSTIBLE().map((c) => (c.clase === 'IVA' ? { ...c, alicuota: null, base: null } : c))
  const unica = dtoDe(fuenteDe({ renglones: RENGLONES_COMBUSTIBLE(), conceptos: sinBaseNiAlicuota, total: '2900.00' }), '2900.00')
  assert.deepEqual(unica.formulario.ivaFilas.map((fila) => [fila.alicuota, fila.base_imponible, fila.importe_iva]), [[21, 2000, 420]])
  // Dos alícuotas entre los artículos: la del IVA sin alícuota no se adivina.
  const renglones = [...RENGLONES_COMBUSTIBLE()]
  const dosAlicuotas = fuenteDe({ renglones, conceptos: sinBaseNiAlicuota, total: '2900.00' })
  dosAlicuotas.entrada.conocidoPorSes.articulosPorRenglon[1].maestro.alicuotaIva = '10.5'
  assert.throws(() => dtoDe(dosAlicuotas, '2900.00'), /no informa su alícuota/)
})

// Un concepto comercial (sin artículo SES) cuyo renglón de la IA no informa su IVA.
const conceptoSinIva = (netoPie) => {
  const renglones = [
    { numeroLinea: 1, articuloSesId: 3, cantidadFisica: '10', costoUnitarioFisico: '100.00', netoLinea: '1000.00', impuestoInterno: null, importesDocumentales: [], explicacion: '', incertidumbres: [] },
    { numeroLinea: 2, articuloSesId: null, cantidadFisica: null, costoUnitarioFisico: null, netoLinea: '500.00', impuestoInterno: null, importesDocumentales: [{ concepto: 'Cantidad', columna: 'CANT', valor: '5' }], explicacion: '', incertidumbres: [] },
  ]
  const conceptos = [
    concepto({ ordenAparicion: 1, etiqueta: 'Neto gravado', clase: 'NETO_GRAVADO', alicuota: '21.00', importe: netoPie }),
    concepto({ ordenAparicion: 2, etiqueta: 'IVA', clase: 'IVA', alicuota: '21.00', base: netoPie, importe: '315.00', tratamiento: 'REGISTRAR' }),
    concepto({ ordenAparicion: 3, etiqueta: 'Total', clase: 'TOTAL', importe: '1815.00' }),
  ]
  const observados = [observado(1), observado(2, { clasificacion: 'CONCEPTO', cantidadImpresa: '5' })]
  return fuenteDe({ renglones, conceptos, total: '1815.00', observados })
}

test('un concepto sin IVA propio toma la alícuota única del pie sólo si su neto gravado reproduce los netos de todos los renglones, y lo advierte', () => {
  const dto = dtoDe(conceptoSinIva('1500.00'), '1815.00')
  const [articulo, concepto2] = dto.formulario.items
  assert.deepEqual([articulo.hfsql_articulos_id, concepto2.hfsql_articulos_id, concepto2.alicuota_iva], [3, -99, 21])
  assert.deepEqual(dto.metadataDocumental.proyeccionFiscalLaboratorio2.alicuotasDeConceptos, [{ numeroLinea: 2, alicuota: '21.00', origen: 'PIE_FISCAL_UNICA_ALICUOTA' }])
  assert.ok(dto.advertencias.some(({ codigo }) => codigo === 'ALICUOTA_CONCEPTO_DESDE_PIE'), 'no es silencioso')
  const { registro, control } = calculos(resolver(dto).dto)
  assert.equal(Number(registro.total).toFixed(2), '1815.00')
  assert.ok(Math.abs(Number(control.totalReconstruido) - 1815) <= TOLERANCIA)
})

test('si el pie no reproduce los netos de todos los renglones, el concepto sin IVA propio no recibe una alícuota supuesta: se rechaza', () => {
  assert.throws(() => dtoDe(conceptoSinIva('1400.00'), '1815.00'), /concepto del renglón 2 no informa su alícuota de IVA/)
})

// ───────── 4. Review no deja pasar una contradicción material ─────────
test('Review bloquea una diferencia material entre el total impreso y lo hidratado; hasta la tolerancia de redondeo sólo la informa', () => {
  const material = fuenteDe({ renglones: RENGLONES_COMBUSTIBLE(), conceptos: PIE_COMBUSTIBLE().filter((c) => c.clase !== 'PERCEPCION_IIBB'), total: '2900.00' })
  const dtoMaterial = dtoDe(material, '2900.00')
  assert.ok(dtoMaterial.advertencias.some(({ codigo }) => codigo === 'DIFERENCIA_TOTAL_DOCUMENTAL'), 'el pie no explica 30,00 del total')
  assert.match(motivoBloqueoReview(dtoMaterial, decisionesIniciales()), /no cierra con lo hidratado/)

  const redondeo = fuenteDe({ renglones: RENGLONES_COMBUSTIBLE(), conceptos: PIE_COMBUSTIBLE(), total: '2900.04' })
  const dtoRedondeo = dtoDe(redondeo, '2900.04')
  assert.equal(motivoBloqueoReview(resolver(dtoRedondeo).dto, resolver(dtoRedondeo).decisiones), null)
})

// ───────── Ejecuciones reales guardadas (sólo lectura; se omiten si no están en este equipo) ─────────
const RAIZ = path.join(homedir(), '.ses-compras', 'laboratorio-ia', 'laboratorio-2', '603a6243-4c30-469d-a321-0f06fa0dbe7f')
const leer = async (documento, ejecucion) => {
  const archivo = path.join(RAIZ, documento, `${ejecucion}.json`)
  return existsSync(archivo) ? JSON.parse(await readFile(archivo, 'utf8')) : null
}
const fuenteReal = (registro, conceptos = {}) => {
  const base = {
    caso: 'real', ejecucionId: registro.ejecucionId, metricas: { modelo: 'gpt-6.1-terra', razonamiento: 'low' },
    entrada: registro.entrada, respuesta: registro.respuestaOriginal.json, verificacionSes: { pieFiscal: analizarPieFiscal({ json: registro.respuestaOriginal.json }) },
  }
  // La clasificación ARTICULO / CONCEPTO que SES ya conoce de cada renglón (el documento), con la evidencia exacta de la ejecución.
  const contexto = {
    matching: registro.entrada.observadoEnDocumento.renglones.map((renglon) => ({ numeroLinea: renglon.numeroLinea, tipoLinea: conceptos[renglon.numeroLinea] ?? 'ARTICULO' })),
    evidencia: { renglones: registro.entrada.observadoEnDocumento.renglones.map(({ codigoImpreso, ...renglon }) => renglon) },
  }
  return restablecerClasificacionRenglones({ fuente: base, contexto })
}
const fichasReales = (fuente) => Object.fromEntries(fuente.entrada.conocidoPorSes.articulosPorRenglon.filter((item) => item.articuloSesId != null).map((item) => [item.articuloSesId, {
  articulos_id: item.articuloSesId, descripcion: item.maestro?.descripcion ?? `Artículo ${item.articuloSesId}`, cod_ses: String(item.articuloSesId), es_combustible: item.maestro?.esCombustible ?? false,
  alicuota_iva: item.maestro?.alicuotaIva ?? null, precio_costo: 1, relacion_existe: true, pack_compra: '1.000000',
}]))
const dtoReal = (fuente, total) => crearDtoNuevoComprobanteDesdeLaboratorio2({
  fuente, documento: { id: 'real', comprobante: { letra: 'A', fechaEmision: '2026-09-01', total } }, proveedor: { id: 1, razon_social: 'P', cuit: '30-00000000-0' },
  articulosPorId: fichasReales(fuente), tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, tributos: TRIBUTOS, tributosRoles: ROLES, ahora: new Date('2026-11-18'),
})

// Las mismas invariantes para cada ejecución guardada. `esperado` son los importes documentales de cada factura (datos, no reglas).
const REALES = [
  { nombre: 'Lincoln A 0004-00245643', documento: '2378f4bc-b86a-456a-86bf-a19bdc4d64f3', ejecucion: 'bbc0ebae-4530-4998-bff5-41047b4f315c', conceptos: {}, esperado: { total: '189206.09', iva: 30182.15, neto: 143724.53, interno: 10987.67, icl: 0, idc: 0, pendientes: [4311.74], concilia: true } },
  { nombre: 'Mayorista López', documento: 'ec34a269-e398-402d-a46b-63c823795abd', ejecucion: 'b196f8b4-e108-45e2-b308-77037e86e4fe', conceptos: {}, esperado: { total: '401635.74', iva: 69705.38, neto: 331930.36, interno: 0, icl: 0, idc: 0, pendientes: [], concilia: null } },
  { nombre: 'Rojo A 0002-00087250', documento: 'c9441811-6894-45a3-b357-570ed1204eec', ejecucion: '8f02c80a-f652-4863-af79-a61c189d461c', conceptos: {}, esperado: { total: '156160.07', iva: 27102.16, neto: 129057.91, interno: 0, icl: 0, idc: 0, pendientes: [], concilia: true } },
  { nombre: 'Trafigura A 01111-00197635', documento: 'd2479e39-43bd-458f-859c-63dede2833dd', ejecucion: 'ee6d9cb4-6b82-440d-b3cc-fb22afc69cce', conceptos: { 1: 'CONCEPTO' }, esperado: { total: '90205407.17', iva: 12775445.14, neto: 60835453.04, interno: 0, icl: 12767672.7, idc: 1280783.38, pendientes: [2546052.91], concilia: true, flete: true } },
]
for (const { nombre, documento, ejecucion, conceptos, esperado } of REALES) {
  test(`${nombre} (ejecución real guardada): un solo traslado coherente, sin duplicaciones y con diferencia cero una vez resueltas las decisiones`, async (t) => {
    const registro = await leer(documento, ejecucion)
    if (registro == null) return t.skip('ejecución guardada no disponible en esta máquina')
    const copia = structuredClone(registro.respuestaOriginal.json)
    const fuente = fuenteReal(registro, conceptos)
    const total = registro.respuestaOriginal.json.pieFiscal.totalImpreso
    assert.equal(total, esperado.total)
    const analisis = fuente.verificacionSes.pieFiscal
    assert.deepEqual(analisis.hallazgos, [], 'el verificador no encuentra discrepancias')
    assert.equal(analisis.conciliacion?.cierra ?? null, esperado.concilia, 'el verificador concilia con el total impreso (o no concluye)')

    const dto = dtoReal(fuente, total)
    assert.deepEqual(registro.respuestaOriginal.json, copia, 'la respuesta de Terra no se modifica')
    // Un solo IVA: el que Terra marcó REGISTRAR, una vez; y el neto del pie.
    assert.equal(Number(sumaIva(dto).toFixed(2)), esperado.iva)
    assert.equal(Number(dto.formulario.ivaFilas.find((fila) => Number(fila.importe_iva) > 0).base_imponible), esperado.neto)
    // ICL/IDC e internos: lo que Terra informó por renglón, sin acumular el pie encima.
    assert.deepEqual([dto.formulario.pieOtros.icl, dto.formulario.pieOtros.idc, dto.formulario.pieOtros.imp_interno], [esperado.icl, esperado.idc, esperado.interno])
    assert.deepEqual(tributosPendientesDto(dto).map((tributo) => tributo.importe), esperado.pendientes, 'sólo lo que requiere identidad SES del operador queda pendiente')
    assert.equal(dto.formulario.totalManual, Number(total))
    assert.ok(!dto.advertencias.some(({ codigo }) => codigo === 'DIFERENCIA_TOTAL_DOCUMENTAL'), 'sin diferencia entre el total impreso y lo hidratado')
    if (esperado.flete) {
      const [flete, ...articulos] = dto.formulario.items
      assert.equal(flete.hfsql_articulos_id, -99, 'el flete es un concepto, sin artículo de stock')
      assert.ok(articulos.every((item) => item.hfsql_articulos_id > 0))
    }
    // Resueltas las decisiones del operador, el registro y la comprobación independiente concilian con el total impreso.
    const { dto: resuelto, decisiones } = resolver(dto)
    assert.equal(motivoBloqueoReview(dto, decisiones), null)
    const { registro: calculoRegistro, control } = calculos(resuelto)
    assert.equal(Number(calculoRegistro.total).toFixed(2), total)
    assert.ok(Math.abs(Number(control.totalReconstruido) - Number(total)) <= TOLERANCIA, `diferencia ${Number(control.totalReconstruido) - Number(total)}`)
    assert.equal(Number(control.totalIva).toFixed(2), esperado.iva.toFixed(2), 'el IVA se reconstruye desde las líneas una sola vez')
  })
}
