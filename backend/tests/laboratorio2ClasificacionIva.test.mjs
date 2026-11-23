import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { tributosIngresoContingencia } from '../../frontend/src/components/comprobantes/nuevoComprobanteContingencia.js'
import {
  alicuotasIvaDisponibles, aplicarDecisionesReviewLabo2, clasificadoComoIva, construirVistaReview, decisionesIniciales, elegirIvaDecision,
  elegirRolDecision, elegirTributoDecision, motivoBloqueoReview, quitarIvaDecision, tributosPendientesDto,
} from '../../frontend/src/components/labo2/labo2ReviewEstado.js'
import { resolucionesPieConfirmadas } from '../../frontend/src/components/labo2/revisionLabo2Persistencia.js'
import { analizarPieFiscal } from '../src/domain/laboratorioIa/contratoCompacta2.js'
import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../../frontend/src/services/adaptadorLaboratorio2Comprobante.js'
import { calcularComprobanteCompras } from '../src/services/calculoComprobanteComprasService.js'
import { CLASIFICACION_DIFERENCIA_TOTAL, clasificarDiferenciaTotal } from '../src/services/controlDiferenciaTotalComprasService.js'

// Clasificación explícita de un importe documental pendiente como IVA del comprobante (Review de Laboratorio 2 → NuevoComprobante), con
// la ejecución real guardada de Rojo A 0002-00087250 (sólo lectura; se omite si no está en este equipo) y el cálculo REAL del backend.
// Sin OpenAI, sin base y sin red.

const TIPO = { id: 3, descrip_abrev: 'FacCmp_A', cbte_fiscal: true }
const TIPOS_IVA = [0, 2.5, 5, 10.5, 21, 27].map((alicuota, i) => ({ ivaTiposID: i + 1, alicuota: String(alicuota) }))
const TRIBUTOS = [{ tributosSubTablaID: 9, tributosTablaID: 1, tributoNombre: 'Percepción IIBB', tributoNombreAbrev: 'PIIBB', tributoAfipId: null, tributoTablaDescripcion: 'IIBB' }]
const ROLES = [{ tributosRolesID: 1, nombre: 'Impuesto' }, { tributosRolesID: 2, nombre: 'Percepción' }]
const RESIDUAL = 'labo2:residual-pie'
const TOTAL = '156160.07'

// Ejecuciones reales de Rojo fijadas por identificador: la prueba no depende de cuál sea la última ejecución guardada del documento.
//  - COMPACTA_1: el IVA llegó sin identificar (importe residual del pie) y lo clasificó el operador.
//  - COMPACTA_2: Terra identificó el IVA 21 % en el pie estructurado (el sello ocultaba parte del importe).
const EJECUCION_ROJO_COMPACTA_1 = '0d148109-2bb5-40f2-b831-476673a6e0d4'
const EJECUCION_ROJO_COMPACTA_2 = '8f02c80a-f652-4863-af79-a61c189d461c'

const cargarEjecucionRojo = async (ejecucionId, version) => {
  const archivo = path.join(homedir(), '.ses-compras', 'laboratorio-ia', 'laboratorio-2', '603a6243-4c30-469d-a321-0f06fa0dbe7f', 'c9441811-6894-45a3-b357-570ed1204eec', `${ejecucionId}.json`)
  try {
    const registro = JSON.parse(await readFile(archivo, 'utf8'))
    const valida = registro.estado === 'COMPLETADA' && registro.estructura?.valida === true && registro.metricas?.modeloUtilizado === 'gpt-6.1-terra'
    return valida && registro.respuestaOriginal?.json?.version === version ? registro : null
  } catch { return null }
}
const rojoCompacta1 = () => cargarEjecucionRojo(EJECUCION_ROJO_COMPACTA_1, 'LABORATORIO_2_RESPUESTA_COMPACTA_1')
const rojoCompacta2 = () => cargarEjecucionRojo(EJECUCION_ROJO_COMPACTA_2, 'LABORATORIO_2_RESPUESTA_COMPACTA_2')

const dtoRojo = (registro) => {
  const fuente = { caso: 'Rojo A 0002-00087250', ejecucionId: registro.ejecucionId, metricas: { modelo: 'gpt-6.1-terra', razonamiento: 'low' }, entrada: registro.entrada, respuesta: registro.respuestaOriginal.json, ...(registro.respuestaOriginal.json.version === 'LABORATORIO_2_RESPUESTA_COMPACTA_2' ? { verificacionSes: { pieFiscal: analizarPieFiscal({ json: registro.respuestaOriginal.json }) } } : {}) }
  const fichas = Object.fromEntries(fuente.entrada.conocidoPorSes.articulosPorRenglon.filter((a) => a.articuloSesId != null).map((a) => [a.articuloSesId, {
    articulos_id: a.articuloSesId, descripcion: `Artículo SES ${a.articuloSesId}`, cod_ses: String(a.articuloSesId), es_combustible: false, precio_costo: 1, relacion_existe: false,
  }]))
  return crearDtoNuevoComprobanteDesdeLaboratorio2({
    fuente,
    documento: { id: 'c9441811-6894-45a3-b357-570ed1204eec', comprobante: { letra: 'A', fechaEmision: '2026-09-08', total: TOTAL } },
    proveedor: { id: 2677, razon_social: 'Rojo Jorge A. Distribuciones', cuit: '23-14382076-9' },
    articulosPorId: fichas, tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, tributos: TRIBUTOS, tributosRoles: ROLES, ahora: new Date('2026-11-17'),
  })
}

// Lo que NuevoComprobante envía al backend y lo que éste recalcula (pie fiscal confirmado y comprobación independiente desde las líneas).
const calculos = (dto) => {
  const { items, ivaFilas, tributosAdicionales, pieOtros, totalManual } = dto.formulario
  const itemsBody = items.map((i) => ({
    hfsql_articulos_id: i.hfsql_articulos_id, cantidad: i.cantidad, precio_costo: i.precio_costo, ajuste_precision_neto: i.ajuste_precision_neto,
    iva_tipo_id: i.iva_tipo_id, alicuota_iva: i.alicuota_iva, es_combustible: i.es_combustible, icl_unit: i.icl_unit, idc_unit: i.idc_unit, imp_interno_monto: i.imp_interno_monto,
  }))
  const tributos = tributosIngresoContingencia({ tributosAdicionales })
  const pie = { icl: pieOtros.icl, idc: pieOtros.idc, imp_interno: pieOtros.imp_interno, iibb: 0, munic: 0 }
  const subtotal = itemsBody.reduce((suma, i) => suma + Number(i.cantidad) * Number(i.precio_costo), 0)
  const registro = calcularComprobanteCompras({
    items: itemsBody, tributos, ivaDetalleManual: ivaFilas.map((f) => ({ iva_tipo_id: f.iva_tipo_id, alicuota: f.alicuota, base_imponible: f.base_imponible, importe_iva: f.importe_iva })),
    pieOtros: pie, subtotalInformado: subtotal, totalInformado: totalManual, usarPieFiscalConfirmado: true,
  })
  const control = calcularComprobanteCompras({ items: itemsBody, tributos, pieOtros: pie })
  return { registro, control, clasificacion: clasificarDiferenciaTotal({ totalDocumental: TOTAL, totalCalculado: control.totalReconstruido }) }
}

test('Rojo 87250 (COMPACTA_1): el IVA residual como tributo se duplica en el control del backend y queda BLOQUEADO (la falla observada)', async (t) => {
  const registro = await rojoCompacta1()
  if (registro == null) { t.skip('no hay una ejecución guardada de Rojo en este equipo'); return }
  const dto = dtoRojo(registro)
  const pendientes = tributosPendientesDto(dto)
  assert.equal(pendientes.length, 1)
  assert.equal(pendientes[0].claveConcepto, RESIDUAL)
  assert.equal(Number(pendientes[0].importe), 27102.16)
  let decisiones = elegirTributoDecision(decisionesIniciales(), RESIDUAL, '9')
  decisiones = elegirRolDecision(decisiones, RESIDUAL, '1')
  const comoTributo = aplicarDecisionesReviewLabo2(dto, decisiones)
  const { clasificacion, control } = calculos(comoTributo)
  assert.equal(clasificacion.clasificacion, CLASIFICACION_DIFERENCIA_TOTAL.BLOQUEADA)
  assert.equal(Number(control.totalReconstruido).toFixed(2), '183262.23', 'IVA de las líneas 27.102,16 + tributo 27.102,16')
})

test('Rojo 87250 (COMPACTA_1): clasificado explícitamente como IVA 21 % el importe entra al detalle de IVA, no es tributo y todo concilia en $0,00', async (t) => {
  const registro = await rojoCompacta1()
  if (registro == null) { t.skip('no hay una ejecución guardada de Rojo en este equipo'); return }
  const dto = dtoRojo(registro)
  assert.deepEqual(alicuotasIvaDisponibles(dto).map((a) => a.alicuota), [21], 'sólo las alícuotas de los artículos del comprobante')
  // Sin decisión del operador nada cambia: no se deduce que el residual sea IVA.
  assert.deepEqual(aplicarDecisionesReviewLabo2(dto, decisionesIniciales()), aplicarDecisionesReviewLabo2(dto), 'sin decisión, igual que antes')
  assert.notEqual(motivoBloqueoReview(dto, decisionesIniciales()), null, 'sigue pendiente hasta que el operador lo clasifica')
  assert.equal(aplicarDecisionesReviewLabo2(dto, decisionesIniciales()).formulario.ivaFilas[0].importe_iva, 0)

  const decisiones = elegirIvaDecision(decisionesIniciales(), RESIDUAL, '21')
  assert.equal(clasificadoComoIva(decisiones, RESIDUAL), true)
  const aplicado = aplicarDecisionesReviewLabo2(dto, decisiones)
  assert.equal(motivoBloqueoReview(dto, decisiones), null)
  // No queda como otro tributo, ni como pendiente ni como advertencia.
  assert.deepEqual(aplicado.formulario.tributosAdicionales, [])
  assert.deepEqual(aplicado.metadataDocumental.pendientesContingencia.pie, [])
  assert.equal(aplicado.advertencias.some((a) => a.codigo === 'TRIBUTO_REQUIERE_OPERADOR'), false)
  assert.equal(tributosIngresoContingencia({ tributosAdicionales: aplicado.formulario.tributosAdicionales }).length, 0)
  // El importe documental entra al detalle de IVA 21 %.
  assert.equal(aplicado.formulario.ivaFilas.length, 1)
  assert.equal(aplicado.formulario.ivaFilas[0].alicuota, 21)
  assert.equal(aplicado.formulario.ivaFilas[0].importe_iva, 27102.16)
  assert.equal(aplicado.formulario.ivaFilas[0].base_imponible, 129057.91)
  // Review: neto, IVA, total y diferencia.
  const vista = construirVistaReview({ dto: aplicado, fuente: { entrada: registro.entrada, respuesta: registro.respuestaOriginal.json } })
  assert.equal(vista.pie.ivaFilas[0].importe, 27102.16)
  assert.equal(vista.pie.totalDocumental, 156160.07)
  assert.equal(registro.respuestaOriginal.json.renglones.reduce((suma, r) => suma + Number(r.netoLinea), 0).toFixed(2), '129057.91')
  // Backend: el registro (pie confirmado) y la comprobación independiente (desde las líneas) concilian, sin duplicar el IVA.
  const { registro: calculoRegistro, control, clasificacion } = calculos(aplicado)
  assert.equal(Number(calculoRegistro.total).toFixed(2), TOTAL)
  assert.equal(Number(calculoRegistro.totalIva).toFixed(2), '27102.16')
  assert.equal(calculoRegistro.tributosCalculados.length, 0)
  assert.equal(Number(control.totalIva).toFixed(2), '27102.16', 'el IVA se reconstruye desde las líneas una sola vez')
  assert.equal(control.tributosCalculados.length, 0)
  assert.equal(clasificacion.clasificacion, CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA)
  assert.ok(Number(clasificacion.diferenciaAbsoluta) <= 0.05, `diferencia ${clasificacion.diferenciaAbsoluta}`)
  console.log('control independiente:', control.totalReconstruido, '| diferencia:', clasificacion.diferenciaAbsoluta)
})

test('Rojo 87250 (COMPACTA_2): el IVA identificado por Terra entra a ivaFilas sin tributo adicional ni pendientes y todo concilia en $0,00', async (t) => {
  const registro = await rojoCompacta2()
  if (registro == null) { t.skip('no hay una ejecución COMPACTA_2 guardada de Rojo en este equipo'); return }
  const dto = dtoRojo(registro)
  assert.deepEqual(tributosPendientesDto(dto), [], 'nada pendiente de clasificar: el pie ya lo identificó')
  assert.deepEqual(dto.formulario.tributosAdicionales, [], 'el IVA no se duplica como tributo')
  assert.equal(motivoBloqueoReview(dto, decisionesIniciales()), null)
  // El pie de Rojo también menciona una alícuota 10,5 % sin importe: la fila queda en cero y no suma IVA.
  const fila21 = dto.formulario.ivaFilas.filter((fila) => fila.alicuota === 21)
  assert.equal(fila21.length, 1)
  assert.equal(fila21[0].importe_iva, 27102.16)
  assert.equal(fila21[0].base_imponible, 129057.91)
  assert.equal(dto.formulario.ivaFilas.filter((fila) => fila.alicuota !== 21).every((fila) => Number(fila.importe_iva) === 0), true)
  const { registro: calculoRegistro, control, clasificacion } = calculos(aplicarDecisionesReviewLabo2(dto, decisionesIniciales()))
  assert.equal(Number(calculoRegistro.total).toFixed(2), TOTAL)
  assert.equal(Number(calculoRegistro.totalIva).toFixed(2), '27102.16')
  assert.equal(calculoRegistro.tributosCalculados.length, 0)
  assert.equal(Number(control.totalIva).toFixed(2), '27102.16', 'el IVA se reconstruye desde las líneas una sola vez')
  assert.equal(clasificacion.clasificacion, CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA)
  assert.ok(Number(clasificacion.diferenciaAbsoluta) <= 0.05, `diferencia ${clasificacion.diferenciaAbsoluta}`)
})

// ───────── lógica pura sobre un DTO sintético (no depende de archivos del equipo) ─────────
const ivaFila = (alicuota, importe, tipo = '5') => ({ _uid: `iva-${alicuota}`, iva_tipo_id: tipo, alicuota, base_imponible: 1000, importe_iva: importe, _importeEditado: true })
const dtoSintetico = ({ tributosAdicionales, ivaFilas = [ivaFila(21, 0)], items }) => ({
  formulario: {
    items: items ?? [{ alicuota_iva: 21, iva_tipo_id: '5', importe_linea: 1000 }],
    ivaFilas,
    tributosAdicionales,
  },
  metadataDocumental: { catalogoTributario: { tributos: TRIBUTOS, roles: ROLES }, pendientesContingencia: { items: [], renglones: [], pie: tributosAdicionales.map((t) => ({ claveConcepto: t.claveConcepto })) } },
  advertencias: [{ codigo: 'TRIBUTO_REQUIERE_OPERADOR', mensaje: 'x' }],
})
const pendiente = (claveConcepto, importe) => ({ claveConcepto, tributoSesId: null, tributosRolesID: null, rolNombre: '', tributoNombre: '', importe })

test('clasificar como IVA y como tributo son excluyentes: elegir una forma descarta la otra', () => {
  let d = elegirTributoDecision(decisionesIniciales(), 'a', '9')
  d = elegirRolDecision(d, 'a', '2')
  d = elegirIvaDecision(d, 'a', '21')
  assert.equal('a' in d.tributos, false, 'IVA descarta tributo y rol')
  assert.equal(d.iva.a.alicuota, '21')
  d = elegirTributoDecision(d, 'a', '9')
  assert.equal(clasificadoComoIva(d, 'a'), false, 'volver a tributo descarta el IVA')
  assert.equal(d.tributos.a.tributoSesId, '9')
  assert.deepEqual(elegirIvaDecision(elegirIvaDecision(decisionesIniciales(), 'a', '21'), 'a', '').iva, {})
  assert.deepEqual(quitarIvaDecision(elegirIvaDecision(decisionesIniciales(), 'a', '21'), 'a').iva, {})
})

test('sólo se acepta una alícuota que tienen los artículos; una inexistente no clasifica nada', () => {
  const dto = dtoSintetico({ tributosAdicionales: [pendiente(RESIDUAL, 210)] })
  const aplicado = aplicarDecisionesReviewLabo2(dto, elegirIvaDecision(decisionesIniciales(), RESIDUAL, '10.5'))
  assert.equal(aplicado.formulario.tributosAdicionales.length, 1, 'sigue pendiente')
  assert.equal(aplicado.formulario.ivaFilas[0].importe_iva, 0)
  assert.notEqual(motivoBloqueoReview(dto, elegirIvaDecision(decisionesIniciales(), RESIDUAL, '10.5')), null)
})

test('con otra alícuota presente en los artículos se agrega la fila con su tipo de IVA y la base de sus renglones', () => {
  const items = [{ alicuota_iva: 21, iva_tipo_id: '5', importe_linea: 1000 }, { alicuota_iva: 10.5, iva_tipo_id: '4', importe_linea: 400 }]
  const dto = dtoSintetico({ tributosAdicionales: [pendiente(RESIDUAL, 42)], items })
  assert.deepEqual(alicuotasIvaDisponibles(dto).map((a) => [a.alicuota, a.ivaTipoId, a.base.toNumber()]), [[10.5, '4', 400], [21, '5', 1000]])
  const aplicado = aplicarDecisionesReviewLabo2(dto, elegirIvaDecision(decisionesIniciales(), RESIDUAL, '10.5'))
  assert.deepEqual(aplicado.formulario.ivaFilas.map((f) => [f.alicuota, f.iva_tipo_id, f.base_imponible, f.importe_iva]), [[21, '5', 1000, 0], [10.5, '4', 400, 42]])
})

test('los tributos que no son IVA conservan exactamente el comportamiento anterior', () => {
  const dto = dtoSintetico({ tributosAdicionales: [pendiente('totalesExtraidos.tributosTotalesExtraidos:0', 50)] })
  const sinCambio = aplicarDecisionesReviewLabo2(dto, decisionesIniciales())
  assert.equal(sinCambio.formulario.tributosAdicionales.length, 1)
  assert.equal(sinCambio.formulario.ivaFilas, dto.formulario.ivaFilas)
  let d = elegirTributoDecision(decisionesIniciales(), 'totalesExtraidos.tributosTotalesExtraidos:0', '9')
  d = elegirRolDecision(d, 'totalesExtraidos.tributosTotalesExtraidos:0', '2')
  const aplicado = aplicarDecisionesReviewLabo2(dto, d)
  assert.equal(aplicado.formulario.tributosAdicionales[0].tributoSesId, 9)
  assert.equal(aplicado.formulario.ivaFilas[0].importe_iva, 0, 'un tributo no toca el IVA')
  assert.equal(motivoBloqueoReview(dto, d), null)
  // Sólo se reclasifica un importe pendiente: uno ya identificado no se mueve al IVA aunque exista una decisión.
  const identificado = { ...pendiente('k', 50), tributoSesId: 9, tributosRolesID: 2 }
  const dtoIdentificado = dtoSintetico({ tributosAdicionales: [identificado] })
  const aplicadoIdentificado = aplicarDecisionesReviewLabo2(dtoIdentificado, elegirIvaDecision(decisionesIniciales(), 'k', '21'))
  assert.equal(aplicadoIdentificado.formulario.tributosAdicionales.length, 1)
  assert.equal(aplicadoIdentificado.formulario.ivaFilas[0].importe_iva, 0)
})

test('lo clasificado como IVA nunca viaja como resolución tributaria del pie ni se persiste en el documento', () => {
  const dto = dtoSintetico({ tributosAdicionales: [pendiente('totalesExtraidos.tributosTotalesExtraidos:0', 50)] })
  const aplicado = aplicarDecisionesReviewLabo2(dto, elegirIvaDecision(decisionesIniciales(), 'totalesExtraidos.tributosTotalesExtraidos:0', '21'))
  const datos = { totalesExtraidos: { total: '1260.00', tributosTotalesExtraidos: [{ descripcionObservada: 'X', importe: '50.00' }] } }
  const { resoluciones } = resolucionesPieConfirmadas({ datos, tributosAdicionales: aplicado.formulario.tributosAdicionales })
  assert.deepEqual(resoluciones.map((r) => r.tipoResolucion), ['ESTRUCTURAL'], 'sólo el total; ningún TRIBUTO_SES para lo clasificado como IVA')
})
