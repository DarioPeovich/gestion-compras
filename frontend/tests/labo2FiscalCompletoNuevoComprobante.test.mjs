import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { analizarPieFiscal } from '../../backend/src/domain/laboratorioIa/contratoCompacta2.js'
import { verificarResultadoFiscal } from '../../backend/src/domain/laboratorioIa/contratoFiscalCompleto.js'
import { restablecerClasificacionRenglones } from '../../backend/src/services/laboratorio2HidratacionService.js'
import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../src/services/adaptadorLaboratorio2Comprobante.js'
import {
  aplicarDecisionesReviewLabo2, decisionesIniciales, elegirRolDecision, elegirTributoDecision, motivoBloqueoReview, tributosPendientesDto,
} from '../src/components/labo2/labo2ReviewEstado.js'
import { prepararDatosInicialesNuevoComprobante } from '../src/components/comprobantes/nuevoComprobantePrecarga.js'
import {
  COMPOSICION_IMPUESTO_INTERNO, calcularDiferenciaVisual, calcularImportesLineaVisual, calcularIvaAgrupadoVisual, calcularTotalFiscalVisual, sincronizarIvaFiscalVisual, sincronizarTributosFiscalesVisual,
} from '../src/components/comprobantes/nuevoComprobanteCalculosVisuales.js'
import { CLASIFICACION_DIFERENCIA_TOTAL, clasificarDiferenciaTotal } from '../src/components/comprobantes/nuevoComprobanteDiferenciaTotal.js'

// Etapa 2 de FISCAL_EXPERIMENTAL_1: del DTO final de Review al cálculo de NuevoComprobante. Se reproduce, con las funciones puras reales de
// NuevoComprobante (precarga, importes de línea, sincronización del IVA y de los tributos del pie, total fiscal y control de diferencia), la
// secuencia de su pantalla. No monta React, no registra nada y no llama a OpenAI. Usa las respuestas del experimento (fuera del repositorio).

const BASE = path.join(homedir(), '.ses-compras', 'experimentos', 'laboratorio-2-fiscal-completo')
const EJECUCIONES = { lincoln: '2026-11-19T03-09-49-643Z', lopez: '2026-11-19T03-10-34-822Z', rojo: '2026-11-19T03-11-50-858Z', trafigura: '2026-11-19T03-05-14-757Z' }
const DOCS = { lincoln: '2378f4bc-b86a-456a-86bf-a19bdc4d64f3', lopez: 'ec34a269-e398-402d-a46b-63c823795abd', rojo: 'c9441811-6894-45a3-b357-570ed1204eec', trafigura: 'd2479e39-43bd-458f-859c-63dede2833dd' }
const TIPOS = { trafigura: { 1: 'CONCEPTO' } }
const TIPOS_TODOS = [{ id: 3, descrip_abrev: 'FacCmp_A', cbte_fiscal: true }]
const TIPOS_IVA = [0, 2.5, 5, 10.5, 21, 27].map((alicuota, i) => ({ ivaTiposID: i + 1, alicuota: String(alicuota) }))
const CATEGORIAS = { Factura: { filtroTipo: (t) => t.descrip_abrev.startsWith('FacCmp_') } }
const TRIBUTOS = [{ tributosSubTablaID: 9, tributosTablaID: 1, tributoNombre: 'Percepción IIBB', tributoNombreAbrev: 'PIIBB', tributoAfipId: null, tributoTablaDescripcion: 'IIBB' }]
const ROLES = [{ tributosRolesID: 2, nombre: 'Percepción' }]
const n = (valor) => Number(valor ?? 0)
const suma = (lista, f) => lista.reduce((total, x) => total + n(f(x)), 0)

const dtoFinal = (nombre) => {
  const dir = path.join(BASE, nombre, EJECUCIONES[nombre])
  const entrada = JSON.parse(readFileSync(path.join(dir, 'entrada.json'), 'utf8'))
  const respuesta = JSON.parse(readFileSync(path.join(dir, 'respuesta-cruda.txt'), 'utf8'))
  const contexto = {
    matching: entrada.observadoEnDocumento.renglones.map((r) => ({ numeroLinea: r.numeroLinea, tipoLinea: (TIPOS[nombre] ?? {})[r.numeroLinea] ?? 'ARTICULO' })),
    evidencia: { renglones: entrada.observadoEnDocumento.renglones.map(({ codigoImpreso, ...r }) => r) },
  }
  const fuente = restablecerClasificacionRenglones({
    fuente: { caso: nombre, ejecucionId: EJECUCIONES[nombre], metricas: { modelo: 'gpt-6.1-terra', razonamiento: 'low' }, contrato: { familia: 'FISCAL_EXPERIMENTAL_1' }, entrada, respuesta,
      verificacionSes: { estructura: { valida: true, errores: [], cobertura: { completa: true } }, pieFiscal: analizarPieFiscal({ json: respuesta }), fiscalCompleto: verificarResultadoFiscal({ json: respuesta }) } },
    contexto,
  })
  const fichas = Object.fromEntries(fuente.entrada.conocidoPorSes.articulosPorRenglon.filter((a) => a.articuloSesId != null).map((a) => [a.articuloSesId, {
    articulos_id: a.articuloSesId, descripcion: a.maestro?.descripcion ?? 'x', cod_ses: String(a.articuloSesId), es_combustible: a.maestro?.esCombustible ?? false, alicuota_iva: a.maestro?.alicuotaIva ?? null, precio_costo: 1, relacion_existe: true, pack_compra: '1.000000',
  }]))
  const dto = crearDtoNuevoComprobanteDesdeLaboratorio2({
    fuente, documento: { id: DOCS[nombre], comprobante: { letra: 'A', fechaEmision: '2026-09-01', total: respuesta.resultadoFiscal.total.importe } }, proveedor: { id: 1, razon_social: 'P', cuit: '30-0-0' },
    articulosPorId: fichas, tiposComprobante: TIPOS_TODOS, tiposIva: TIPOS_IVA, tributos: TRIBUTOS, tributosRoles: ROLES, ahora: new Date('2026-11-19'),
  })
  let decisiones = decisionesIniciales()
  for (const t of tributosPendientesDto(dto)) { decisiones = elegirTributoDecision(decisiones, t.claveConcepto, '9'); decisiones = elegirRolDecision(decisiones, t.claveConcepto, '2') }
  return { respuesta, dto, aplicado: aplicarDecisionesReviewLabo2(dto, decisiones) }
}

// Secuencia de NuevoComprobante con un DTO de contingencia.
const simular = (datosIniciales) => {
  const p = prepararDatosInicialesNuevoComprobante({ datosIniciales, categorias: CATEGORIAS, tiposTodos: TIPOS_TODOS, tiposIva: TIPOS_IVA })
  const items = p.items.map((item) => ({ ...item, ...calcularImportesLineaVisual(item) }))
  const ivaFilas = sincronizarIvaFiscalVisual({
    filasFiscales: p.ivaFilas, filasCalculadas: calcularIvaAgrupadoVisual(items), baseIntervenida: p.pieFiscalOrigen.iva === true, importeIntervenido: p.pieFiscalOrigen.iva === true,
  })
  const combustible = items.some((i) => i.es_combustible === true)
  const noCombustible = suma(items.filter((i) => i.es_combustible !== true), (i) => i.importe_imp_interno)
  const pieOtros = sincronizarTributosFiscalesVisual({
    pieFiscal: { icl: 0, idc: 0, imp_interno: 0, iibb: 0, munic: 0, ...p.pieOtros },
    calculados: { icl: suma(items, (i) => i.importe_icl), idc: suma(items, (i) => i.importe_idc), imp_interno: suma(items, (i) => i.importe_imp_interno) },
    intervenidos: { icl: p.pieFiscalOrigen.icl === true, idc: p.pieFiscalOrigen.idc === true, imp_interno: p.pieFiscalOrigen.imp_interno === true },
    composicion: combustible && noCombustible > 0 ? COMPOSICION_IMPUESTO_INTERNO.MIXTO : combustible ? COMPOSICION_IMPUESTO_INTERNO.COMBUSTIBLE : COMPOSICION_IMPUESTO_INTERNO.NO_COMBUSTIBLE,
    impuestoInternoNoCombustibleCalculado: noCombustible,
  })
  const totalCalculado = calcularTotalFiscalVisual({ filasIva: ivaFilas, pieOtros, tributosAdicionales: p.tributosAdicionales, exclusionesPorIdSes: false })
  return { p, items, ivaFilas, pieOtros, totalCalculado, diferencia: calcularDiferenciaVisual(p.totalManual, totalCalculado), control: clasificarDiferenciaTotal({ totalDocumental: p.totalManual, totalCalculado }) }
}

for (const nombre of Object.keys(EJECUCIONES)) {
  test(`NuevoComprobante recibe el DTO de ${nombre} sin alterar lo que entregó Terra y su total visual cierra con el documental`, { skip: existsSync(path.join(BASE, nombre, EJECUCIONES[nombre], 'respuesta-cruda.txt')) ? false : 'no está la respuesta guardada del experimento' }, () => {
    const { respuesta, dto, aplicado } = dtoFinal(nombre)
    const rf = respuesta.resultadoFiscal
    assert.equal(motivoBloqueoReview(aplicado), null)
    const s = simular(aplicado)

    // Renglones: cantidad, costo y neto de Terra llegan intactos a cada ítem (el neto = cantidad × costo + ajuste de precisión).
    assert.equal(s.items.length, respuesta.renglones.length)
    for (const renglon of respuesta.renglones) {
      const item = s.items.find((i) => i._uid.startsWith(`labo2-${renglon.numeroLinea}-`))
      assert.ok(item != null, `renglón ${renglon.numeroLinea}`)
      assert.ok(Math.abs(n(item.importe_linea) - n(renglon.netoLinea)) < 1e-6, `neto del renglón ${renglon.numeroLinea}`)
      if (renglon.cantidadFisica != null) {
        assert.equal(item.cantidad, n(renglon.cantidadFisica))
        assert.equal(item.precio_costo, n(renglon.costoUnitarioFisico))
      }
      assert.equal(item.alicuota_iva, n(renglon.fiscalLinea.iva.alicuota))
    }
    // CONCEPTO: el renglón sin artículo SES conserva el artículo especial -99.
    assert.deepEqual(s.items.filter((i) => i.hfsql_articulos_id === -99).map((i) => i._uid.split('-')[1]), respuesta.renglones.filter((r) => r.articuloSesId == null).map((r) => String(r.numeroLinea)))

    // Pie: el IVA por alícuota, los impuestos internos y el total documental son los de resultadoFiscal, sin recalcular ni duplicar.
    assert.deepEqual(s.ivaFilas.map((f) => [n(f.alicuota), n(f.base_imponible), n(f.importe_iva)]), rf.ivaPorAlicuota.map((f) => [n(f.alicuota), n(f.base), n(f.importe)]))
    assert.equal(s.pieOtros.icl, n(rf.impuestosInternos.iclItc.importe))
    assert.equal(s.pieOtros.idc, n(rf.impuestosInternos.idc.importe))
    assert.equal(s.pieOtros.iibb, 0)
    assert.equal(s.p.totalManual, n(rf.total.importe))
    // Impuestos internos del pie: con combustible los deriva NuevoComprobante (ICL + IDC); sin combustible es el importe de Terra.
    const interno = n(rf.impuestosInternos.iclItc.importe) + n(rf.impuestosInternos.idc.importe) + n(rf.impuestosInternos.otros.importe)
    assert.ok(Math.abs(n(s.pieOtros.imp_interno) - interno) < 0.005, `imp_interno ${s.pieOtros.imp_interno} vs ${interno}`)

    // Percepciones: sólo las que tienen importe, sin alterar el importe y con la selección del operador; los ceros documentales no son tributos.
    const conImporte = rf.percepciones.filter((p) => p.importe != null && n(p.importe) > 0).map((p) => n(p.importe))
    assert.deepEqual(s.p.tributosAdicionales.map((t) => t.importe), conImporte)
    assert.ok(s.p.tributosAdicionales.every((t) => t.tributoSesId === 9 && t.tributosRolesID === 2))
    assert.equal(dto.metadataDocumental.fiscalCompletoLaboratorio2.percepcionesCero.length, rf.percepciones.filter((p) => p.importe != null && n(p.importe) === 0).length)

    // Total económico que calcularía NuevoComprobante vs. documental: dentro del redondeo y con la diferencia visible y declarada por Terra.
    assert.equal(s.control.clasificacion, CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA)
    assert.ok(Math.abs(n(s.diferencia)) <= 0.05)
    assert.equal(Math.abs(n(s.diferencia)).toFixed(2), Math.abs(n(rf.conciliacion.diferenciaConTotal)).toFixed(2))
    // El IVA que NuevoComprobante calcula línea a línea sólo difiere del documental por redondeo sub-centavo de cada renglón.
    assert.ok(Math.abs(suma(s.items, (i) => i.importe_iva) - suma(s.ivaFilas, (f) => f.importe_iva)) < 0.05)
  })
}
