import assert from 'node:assert/strict'
import test from 'node:test'

import { verificarResultadoFiscal } from '../../backend/src/domain/laboratorioIa/contratoFiscalCompleto.js'
import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../src/services/adaptadorLaboratorio2Comprobante.js'
import { motivoBloqueoReview } from '../src/components/labo2/labo2ReviewEstado.js'
import { prepararDatosInicialesNuevoComprobante } from '../src/components/comprobantes/nuevoComprobantePrecarga.js'
import {
  COMPOSICION_IMPUESTO_INTERNO, calcularImportesLineaVisual, calcularIvaAgrupadoVisual, calcularTotalFiscalVisual, sincronizarIvaFiscalVisual, sincronizarTributosFiscalesVisual,
} from '../src/components/comprobantes/nuevoComprobanteCalculosVisuales.js'
import { CLASIFICACION_DIFERENCIA_TOTAL, clasificarDiferenciaTotal } from '../src/components/comprobantes/nuevoComprobanteDiferenciaTotal.js'

// Contrato del pie de NuevoComprobante para los impuestos internos: `imp_interno` es el AGREGADO de todos los impuestos internos (ICL/ITC + IDC +
// otros no combustibles); `icl` e `idc` son sus aperturas informativas. El adaptador de FISCAL_EXPERIMENTAL_1 lo arma sólo con lo que entregó la IA.
// Casos sintéticos: combustible + no combustible (MIXTO), combustible puro y no combustible puro. Sin red ni OpenAI.

const TIPOS_TODOS = [{ id: 3, descrip_abrev: 'FacCmp_A', cbte_fiscal: true }]
const TIPOS_IVA = [0, 10.5, 21].map((alicuota, i) => ({ ivaTiposID: i + 1, alicuota: String(alicuota) }))
const CATEGORIAS = { Factura: { filtroTipo: (t) => t.descrip_abrev.startsWith('FacCmp_') } }
const n = (valor) => Number(valor ?? 0)
const suma = (lista, f) => lista.reduce((total, x) => total + n(f(x)), 0)
const importe = (valor, origen = valor == null ? 'INCIERTO' : 'OBSERVADO') => ({ importe: valor, origen })

const renglonCombustible = (netoLinea, icl, idc) => ({
  numeroLinea: 1, articuloSesId: 2, cantidadFisica: '10', costoUnitarioFisico: String(netoLinea / 10), netoLinea: netoLinea.toFixed(2), impuestoInterno: (icl + idc).toFixed(2), importesDocumentales: [], explicacion: 'x', incertidumbres: [],
  fiscalLinea: { iva: { alicuota: '21', base: netoLinea.toFixed(2), importe: (netoLinea * 0.21).toFixed(2), origen: 'OBSERVADO' }, iclItc: importe(icl.toFixed(2)), idc: importe(idc.toFixed(2)), otroImpuestoInterno: importe('0.00'), evidencia: '' },
})
const renglonComun = (numeroLinea, netoLinea, otros) => ({
  numeroLinea, articuloSesId: 1, cantidadFisica: '10', costoUnitarioFisico: String(netoLinea / 10), netoLinea: netoLinea.toFixed(2), impuestoInterno: otros == null ? null : otros.toFixed(2), importesDocumentales: [], explicacion: 'x', incertidumbres: [],
  fiscalLinea: { iva: { alicuota: '21', base: netoLinea.toFixed(2), importe: (netoLinea * 0.21).toFixed(2), origen: 'OBSERVADO' }, iclItc: importe(null), idc: importe(null), otroImpuestoInterno: importe(otros == null ? null : otros.toFixed(2)), evidencia: '' },
})

const armar = ({ renglones, icl, idc, otros, total }) => {
  const neto = suma(renglones, (r) => r.netoLinea)
  const iva = suma(renglones, (r) => r.fiscalLinea.iva.importe)
  const respuesta = {
    version: 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1', renglones, observaciones: [], pieFiscal: { totalImpreso: String(total), origenTotal: 'OBSERVADO', conceptos: [], incertidumbres: [] },
    resultadoFiscal: {
      netos: { gravado: neto.toFixed(2), noGravado: null, exento: null, sumaNetosRenglones: neto.toFixed(2), origen: 'OBSERVADO' },
      ivaPorAlicuota: [{ alicuota: '21', base: neto.toFixed(2), importe: iva.toFixed(2), origen: 'OBSERVADO', evidencia: '' }],
      impuestosInternos: {
        iclItc: { importe: icl, importeEnRenglones: icl, origen: icl == null ? 'INCIERTO' : 'OBSERVADO' },
        idc: { importe: idc, importeEnRenglones: idc, origen: idc == null ? 'INCIERTO' : 'OBSERVADO' },
        otros: { importe: otros, importeEnRenglones: otros, origen: otros == null ? 'INCIERTO' : 'OBSERVADO' },
      },
      percepciones: [], total: { importe: String(total), origen: 'OBSERVADO' }, representacionesRepetidas: [],
      conciliacion: { totalComponentes: String(total), diferenciaConTotal: '0.00', diferenciasDocumentales: [] }, incertidumbres: [],
    },
  }
  const articulos = [{ numeroLinea: 1, articuloSesId: renglones[0].articuloSesId, maestro: { alicuotaIva: '21', esCombustible: renglones[0].articuloSesId === 2 } }]
  const observados = renglones.map((r) => ({ numeroLinea: r.numeroLinea, codigoImpreso: 'A', descripcionImpresa: `Artículo ${r.numeroLinea}`, cantidadImpresa: '10', clasificacion: 'ARTICULO' }))
  const conocidos = renglones.map((r) => ({ numeroLinea: r.numeroLinea, articuloSesId: r.articuloSesId, maestro: { alicuotaIva: '21', esCombustible: r.articuloSesId === 2 } }))
  void articulos
  const fuente = {
    caso: 'Sintético', ejecucionId: 'f', metricas: { modelo: 'gpt-6.1-terra', razonamiento: 'low' }, contrato: { familia: 'FISCAL_EXPERIMENTAL_1' }, respuesta,
    verificacionSes: { fiscalCompleto: verificarResultadoFiscal({ json: respuesta }) },
    entrada: {
      observadoEnDocumento: { comprobante: { tipo: 'FACTURA A', puntoVenta: '0001', numero: '00000001' }, renglones: observados },
      conocidoPorSes: { articulosPorRenglon: conocidos },
      confirmadoPorOperador: { renglones: renglones.map((r) => ({ numeroLinea: r.numeroLinea, articuloSesId: r.articuloSesId, packCompraConfirmadoRevision: '1.000000', modoFacturacion: null, unidadesPorPackConfirmadas: null })) },
    },
  }
  const fichas = {
    1: { articulos_id: 1, descripcion: 'Común', cod_ses: 'S-1', es_combustible: false, precio_costo: 1, relacion_existe: false },
    2: { articulos_id: 2, descripcion: 'Combustible', cod_ses: 'S-2', es_combustible: true, precio_costo: 1, relacion_existe: false },
  }
  return crearDtoNuevoComprobanteDesdeLaboratorio2({
    fuente, documento: { id: 'doc', comprobante: { letra: 'A', fechaEmision: '2026-09-01', total: String(total) } }, proveedor: { id: 1, razon_social: 'P', cuit: '30-0-0' },
    articulosPorId: fichas, tiposComprobante: TIPOS_TODOS, tiposIva: TIPOS_IVA, tributos: [], tributosRoles: [], ahora: new Date('2026-11-19'),
  })
}

// Secuencia de NuevoComprobante (precarga, importes de línea, sincronización del pie y total fiscal).
const simular = (dto) => {
  const p = prepararDatosInicialesNuevoComprobante({ datosIniciales: dto, categorias: CATEGORIAS, tiposTodos: TIPOS_TODOS, tiposIva: TIPOS_IVA })
  const items = p.items.map((item) => ({ ...item, ...calcularImportesLineaVisual(item) }))
  const ivaFilas = sincronizarIvaFiscalVisual({
    filasFiscales: p.ivaFilas, filasCalculadas: calcularIvaAgrupadoVisual(items), baseIntervenida: p.pieFiscalOrigen.iva === true, importeIntervenido: p.pieFiscalOrigen.iva === true,
  })
  const combustible = items.some((i) => i.es_combustible === true)
  const noCombustible = suma(items.filter((i) => i.es_combustible !== true), (i) => i.importe_imp_interno)
  const composicion = combustible && noCombustible > 0 ? COMPOSICION_IMPUESTO_INTERNO.MIXTO : combustible ? COMPOSICION_IMPUESTO_INTERNO.COMBUSTIBLE : COMPOSICION_IMPUESTO_INTERNO.NO_COMBUSTIBLE
  const pieOtros = sincronizarTributosFiscalesVisual({
    pieFiscal: { icl: 0, idc: 0, imp_interno: 0, iibb: 0, munic: 0, ...p.pieOtros },
    calculados: { icl: suma(items, (i) => i.importe_icl), idc: suma(items, (i) => i.importe_idc), imp_interno: suma(items, (i) => i.importe_imp_interno) },
    intervenidos: { icl: p.pieFiscalOrigen.icl === true, idc: p.pieFiscalOrigen.idc === true, imp_interno: p.pieFiscalOrigen.imp_interno === true },
    composicion, impuestoInternoNoCombustibleCalculado: noCombustible,
  })
  const totalCalculado = calcularTotalFiscalVisual({ filasIva: ivaFilas, pieOtros, tributosAdicionales: p.tributosAdicionales, exclusionesPorIdSes: false })
  return { composicion, pieOtros, totalCalculado, control: clasificarDiferenciaTotal({ totalDocumental: p.totalManual, totalCalculado }) }
}

test('MIXTO: ICL 30, IDC 20 y otros internos 10 producen imp_interno = 60 y el total visual es 423', () => {
  const renglones = [renglonCombustible(150, 30, 20), renglonComun(2, 150, 10)]
  const dto = armar({ renglones, icl: '30.00', idc: '20.00', otros: '10.00', total: '423.00' })
  assert.deepEqual({ icl: dto.formulario.pieOtros.icl, idc: dto.formulario.pieOtros.idc, imp_interno: dto.formulario.pieOtros.imp_interno }, { icl: 30, idc: 20, imp_interno: 60 })
  assert.equal(motivoBloqueoReview(dto), null)
  assert.equal(dto.metadataDocumental.diferenciaTotalDocumental, '0.00')
  const s = simular(dto)
  assert.equal(s.composicion, COMPOSICION_IMPUESTO_INTERNO.MIXTO)
  assert.equal(n(s.pieOtros.imp_interno), 60)
  assert.equal(n(s.totalCalculado), 423)
  assert.equal(s.control.clasificacion, CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA)
})

test('combustible puro: el agregado es ICL + IDC una sola vez', () => {
  const dto = armar({ renglones: [renglonCombustible(300, 30, 20)], icl: '30.00', idc: '20.00', otros: '0.00', total: '413.00' })
  assert.equal(dto.formulario.pieOtros.imp_interno, 50)
  const s = simular(dto)
  assert.equal(s.composicion, COMPOSICION_IMPUESTO_INTERNO.COMBUSTIBLE)
  assert.equal(n(s.pieOtros.imp_interno), 50)
  assert.equal(n(s.totalCalculado), 413) // 300 + 63 + 50
  assert.equal(s.control.clasificacion, CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA)
})

test('no combustible puro: conserva sus impuestos internos', () => {
  const dto = armar({ renglones: [renglonComun(1, 300, 10)], icl: null, idc: null, otros: '10.00', total: '373.00' })
  assert.equal(dto.formulario.pieOtros.imp_interno, 10)
  const s = simular(dto)
  assert.equal(s.composicion, COMPOSICION_IMPUESTO_INTERNO.NO_COMBUSTIBLE)
  assert.equal(n(s.pieOtros.imp_interno), 10)
  assert.equal(n(s.totalCalculado), 373) // 300 + 63 + 10
  assert.equal(s.control.clasificacion, CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA)
})

test('un componente no informado no se convierte en cero en silencio: sigue declarado en sinInformar y sin tratamiento inventado', () => {
  const dto = armar({ renglones: [renglonComun(1, 300, null)], icl: null, idc: null, otros: null, total: '363.00' })
  assert.equal(dto.formulario.pieOtros.imp_interno, 0)
  assert.deepEqual(dto.metadataDocumental.fiscalCompletoLaboratorio2.sinInformar, ['netos.noGravado', 'netos.exento', 'impuestosInternos.iclItc', 'impuestosInternos.idc', 'impuestosInternos.otros'])
  assert.equal(dto.advertencias.some((a) => a.codigo === 'FISCAL_NO_INFORMADO'), false, 'sin evidencia de un impuesto opcional no hay advertencia')
  assert.equal(dto.metadataDocumental.fiscalCompletoLaboratorio2.componentesOpcionales.otros.estado, 'NO_INFORMADO')
  assert.equal(dto.metadataDocumental.fiscalCompletoLaboratorio2.resultadoFiscal.impuestosInternos.otros.origen, 'INCIERTO')
})

test('no se fuerza la conciliación: si el total impreso no coincide, la diferencia queda visible', () => {
  const dto = armar({ renglones: [renglonCombustible(150, 30, 20), renglonComun(2, 150, 10)], icl: '30.00', idc: '20.00', otros: '10.00', total: '430.00' })
  assert.equal(dto.formulario.pieOtros.imp_interno, 60)
  assert.equal(dto.metadataDocumental.diferenciaTotalDocumental, '7.00')
  assert.match(motivoBloqueoReview(dto), /no cierra/)
})
