import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { verificarResultadoFiscal } from '../../backend/src/domain/laboratorioIa/contratoFiscalCompleto.js'
import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../src/services/adaptadorLaboratorio2Comprobante.js'
import { prepararDatosInicialesNuevoComprobante } from '../src/components/comprobantes/nuevoComprobantePrecarga.js'
import {
  aplicarDecisionesReviewLabo2, construirVistaReview, decisionesIniciales, elegirRolDecision, elegirTributoDecision, motivoBloqueoReview, tributosPendientesDto,
} from '../src/components/labo2/labo2ReviewEstado.js'

// Renglón documental que es una percepción (Nanni, renglón 12: «Percepción IVA RG 5329/2023», $3.101,24) clasificado por SES como CONCEPTO,
// sin cantidad ni artículo. Debe pasar a Review / NuevoComprobante como concepto fiscal (no ítem), contado una sola vez, con el tributo SES a
// elección del operador. Sin red ni OpenAI.

const TIPO = { id: 3, descrip_abrev: 'FacCmp_A', cbte_fiscal: true }
const TIPOS_IVA = [0, 10.5, 21].map((alicuota, i) => ({ ivaTiposID: i + 1, alicuota: String(alicuota) }))
const TRIBUTOS = [{ tributosSubTablaID: 9, tributosTablaID: 1, tributoNombre: 'Percepción IVA', tributoNombreAbrev: 'PIVA', tributoAfipId: null, tributoTablaDescripcion: 'IVA' }]
const ROLES = [{ tributosRolesID: 2, nombre: 'Percepción' }]
const CATEGORIAS = { Factura: { filtroTipo: () => true } }
const FICHAS = { 1: { articulos_id: 1, descripcion: 'Artículo SES', cod_ses: 'S-1', es_combustible: false, precio_costo: 80, relacion_existe: false } }
const cero = { importe: '0', origen: 'INFERIDO' }

const renglonArticulo = () => ({
  numeroLinea: 1, articuloSesId: 1, cantidadFisica: '2', costoUnitarioFisico: '50', netoLinea: '100.00', impuestoInterno: '0.00',
  importesDocumentales: [], explicacion: 'x', incertidumbres: [],
  fiscalLinea: { iva: { alicuota: '21', base: '100.00', importe: '21.00', origen: 'OBSERVADO' }, iclItc: cero, idc: cero, otroImpuestoInterno: { importe: '0.00', origen: 'OBSERVADO' }, evidencia: 'x' },
})
const renglonPercepcion = (n = 2) => ({
  numeroLinea: n, articuloSesId: null, cantidadFisica: null, costoUnitarioFisico: null, netoLinea: null, impuestoInterno: '0',
  importesDocumentales: [{ concepto: 'Percepción IVA', columna: 'Neto', valor: '3101.24' }, { concepto: 'Percepción IVA', columna: 'Final', valor: '3101.24' }],
  explicacion: 'Es una percepción de IVA, no un artículo ni un neto de mercadería; se registra una sola vez en el resultado fiscal.', incertidumbres: [],
  fiscalLinea: { iva: { alicuota: null, base: null, importe: null, origen: 'INCIERTO' }, iclItc: cero, idc: cero, otroImpuestoInterno: cero, evidencia: 'Percepción IVA, no IVA débito.' },
})
const observadoPercepcion = (n = 2) => ({
  numeroLinea: n, descripcionImpresa: 'IVA RG 5329 2023', unidadImpresa: null, cantidadImpresa: null, clasificacion: 'CONCEPTO', codigoImpreso: 'Percepción IVA',
  celdas: [
    { ordenColumna: 1, valorImpreso: 'Percepción IVA', valorNumerico: null },
    { ordenColumna: 5, valorImpreso: '$ 3.101,24', valorNumerico: '3101.24' },
    { ordenColumna: 7, valorImpreso: '0,00%', valorNumerico: '0.00' },
    { ordenColumna: 8, valorImpreso: '$ 3.101,24', valorNumerico: '3101.24' },
  ],
})
const resultado = ({ percepciones } = {}) => ({
  netos: { gravado: '100.00', noGravado: null, exento: null, sumaNetosRenglones: '100.00', origen: 'OBSERVADO' },
  ivaPorAlicuota: [{ alicuota: '21', base: '100.00', importe: '21.00', origen: 'OBSERVADO', evidencia: 'pie' }],
  impuestosInternos: { iclItc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, idc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, otros: { importe: '0.00', importeEnRenglones: '0.00', origen: 'OBSERVADO' } },
  percepciones: percepciones ?? [{ clase: 'PERCEPCION_IVA', etiqueta: 'Percepción IVA RG 5329 2023 / Regímenes Espec. 3,00%', importe: '3101.24', origen: 'OBSERVADO', evidencia: 'detalle y pie' }],
  total: { importe: '3222.24', origen: 'OBSERVADO' },
  representacionesRepetidas: [{ concepto: 'Percepción IVA', importe: '3101.24', etiquetas: ['en detalle', 'en pie'] }],
  conciliacion: { totalComponentes: '3222.24', diferenciaConTotal: '0.00', diferenciasDocumentales: [] },
  incertidumbres: [],
})
const fuenteSintetica = ({ percepciones } = {}) => {
  const respuesta = { version: 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1', renglones: [renglonArticulo(), renglonPercepcion()], observaciones: [], pieFiscal: { totalImpreso: '3222.24', origenTotal: 'OBSERVADO', conceptos: [], incertidumbres: [] }, resultadoFiscal: resultado({ percepciones }) }
  return {
    caso: 'Nanni sintética', ejecucionId: 'n1', metricas: { modelo: 'gpt-6.1-terra', razonamiento: 'low' }, contrato: { familia: 'FISCAL_OBJETIVOS_1' },
    entrada: {
      observadoEnDocumento: {
        comprobante: { tipo: 'FACTURA A', puntoVenta: '0026', numero: '00073210' },
        renglones: [{ numeroLinea: 1, codigoImpreso: 'A', descripcionImpresa: 'Artículo impreso', cantidadImpresa: '2', clasificacion: 'ARTICULO' }, observadoPercepcion()],
        pie: {
          totales: { netoGravado: null, netoNoGravado: null, exento: null, iva: null, total: '3222.24' }, iva: [],
          conceptos: [{ claveConcepto: 'totalesExtraidos.tributosTotalesExtraidos:0', codigoImpreso: null, descripcionImpresa: 'Imp. Internos:', importe: '0.00' }],
          apariciones: [{ orden: 8, etiquetaImpresa: 'Regímenes Espec. 3,00%', valorImpreso: '$ 3.101,24', valorNumerico: '3101.24', claseOcr: null, importeExtraido: true }],
        },
      },
      conocidoPorSes: { articulosPorRenglon: [{ numeroLinea: 1, articuloSesId: 1, maestro: { alicuotaIva: '21', esCombustible: false } }, { numeroLinea: 2, articuloSesId: null, origenAsociacion: null, maestro: null }] },
      confirmadoPorOperador: { renglones: [{ numeroLinea: 1, articuloSesId: 1, packCompraConfirmadoRevision: '1.000000', modoFacturacion: null, unidadesPorPackConfirmadas: null }] },
    },
    respuesta,
    verificacionSes: { estructura: { valida: true, errores: [], cobertura: { completa: true } }, pieFiscal: { hallazgos: [], conciliacion: null }, fiscalCompleto: verificarResultadoFiscal({ json: respuesta }) },
  }
}
const dtoDe = (fuente, total = '3222.24', fichas = FICHAS) => crearDtoNuevoComprobanteDesdeLaboratorio2({
  fuente, documento: { id: 'd1', comprobante: { letra: 'A', fechaEmision: '2026-09-09', total } }, proveedor: { id: 2689, razon_social: 'Nanni', cuit: '30-0-0' },
  articulosPorId: fichas, tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, tributos: TRIBUTOS, tributosRoles: ROLES, ahora: new Date('2026-11-22'),
})
const resolver = (dto) => {
  let decisiones = decisionesIniciales()
  for (const pendiente of tributosPendientesDto(dto)) decisiones = elegirRolDecision(elegirTributoDecision(decisiones, pendiente.claveConcepto, '9'), pendiente.claveConcepto, '2')
  return decisiones
}

test('percepción como renglón CONCEPTO sin cantidad ni artículo: no es ítem, conserva 3101.24 y el operador elige el tributo', () => {
  const dto = dtoDe(fuenteSintetica())
  assert.equal(dto.formulario.items.length, 1)
  assert.equal(dto.formulario.items[0].hfsql_articulos_id, 1)
  assert.deepEqual(dto.metadataDocumental.conceptosFiscalesLaboratorio2.map((c) => [c.numeroLinea, c.descripcion, c.importe]), [[2, 'IVA RG 5329 2023', '3101.24']])
  assert.deepEqual(tributosPendientesDto(dto).map((t) => t.importe), [3101.24])
  assert.match(motivoBloqueoReview(dto, decisionesIniciales()), /tributo/)
  assert.equal(motivoBloqueoReview(dto, resolver(dto)), null)
  assert.equal(dto.advertencias.some((a) => a.codigo === 'DIFERENCIA_TOTAL_DOCUMENTAL'), false)
})

test('la percepción se contabiliza exactamente una vez (detalle + pie + resultado de la IA): un solo tributo y el total cierra', () => {
  const dto = dtoDe(fuenteSintetica())
  assert.equal(dto.formulario.tributosAdicionales.length, 1)
  assert.equal(dto.formulario.totalManual, 3222.24)
  assert.equal(dto.metadataDocumental.diferenciaTotalDocumental, '0.00')
  const aplicado = aplicarDecisionesReviewLabo2(dto, resolver(dto))
  const precarga = prepararDatosInicialesNuevoComprobante({ datosIniciales: aplicado, categorias: CATEGORIAS, tiposTodos: [TIPO], tiposIva: TIPOS_IVA })
  assert.equal(precarga.items.length, 1)
  assert.deepEqual(precarga.tributosAdicionales.map((t) => [t.importe, t.tributoSesId, t.tributosRolesID]), [[3101.24, 9, 2]])
  assert.equal(precarga.totalManual, 3222.24)
})

test('la vista de Review muestra el renglón como fiscal, sin artículo, Pack ni valores económicos', () => {
  const fuente = fuenteSintetica()
  const vista = construirVistaReview({ dto: dtoDe(fuente), fuente })
  const fiscal = vista.renglones.find((r) => r.numeroLinea === 2)
  assert.deepEqual([fiscal.esFiscal, fiscal.esConcepto, fiscal.importeFiscal, fiscal.articulo, fiscal.packCompra, fiscal.cantidadFisica, fiscal.netoLinea], [true, true, '3101.24', null, null, null, null])
})

test('sin evidencia no se reclasifica en silencio: sin percepción de la IA, sin importe en el renglón o con cantidad se informa el problema', () => {
  assert.throws(() => dtoDe(fuenteSintetica({ percepciones: [] })), /no coincide con ninguna percepción que informó la IA/)
  assert.throws(() => dtoDe(fuenteSintetica({ percepciones: [{ clase: 'PERCEPCION_IVA', etiqueta: 'Otra', importe: '99.99', origen: 'OBSERVADO', evidencia: '' }] })), /no coincide con ninguna percepción/)
  const sinCelda = fuenteSintetica()
  sinCelda.entrada.observadoEnDocumento.renglones[1].celdas = sinCelda.entrada.observadoEnDocumento.renglones[1].celdas.map((c) => ({ ...c, valorNumerico: null }))
  assert.throws(() => dtoDe(sinCelda), /cantidad del renglón 2/) // no se reclasifica: sigue como concepto comercial y se rechaza por falta de cantidad
  const conCantidad = fuenteSintetica()
  conCantidad.entrada.observadoEnDocumento.renglones[1].cantidadImpresa = '1'
  assert.throws(() => dtoDe(conCantidad), /neto del renglón 2/)
})

test('una percepción de la IA respalda un solo renglón: dos renglones con el mismo importe son ambiguos y se rechazan', () => {
  const fuente = fuenteSintetica()
  fuente.respuesta.renglones.push(renglonPercepcion(3))
  fuente.entrada.observadoEnDocumento.renglones.push(observadoPercepcion(3))
  fuente.entrada.conocidoPorSes.articulosPorRenglon.push({ numeroLinea: 3, articuloSesId: null, maestro: null })
  assert.throws(() => dtoDe(fuente), /renglón 3 .*no coincide con ninguna percepción que informó la IA \(o ya respalda a otro renglón\)/)
})

test('un concepto comercial normal (con cantidad y neto propios) sigue siendo un ítem -99 y no se reclasifica', () => {
  const fuente = fuenteSintetica({ percepciones: [] })
  fuente.entrada.observadoEnDocumento.renglones[1] = { ...observadoPercepcion(), descripcionImpresa: 'Flete', cantidadImpresa: '1', celdas: [] }
  fuente.respuesta.renglones[1] = {
    ...renglonPercepcion(), cantidadFisica: '1', costoUnitarioFisico: '300', netoLinea: '300.00', importesDocumentales: [{ concepto: 'Flete', columna: 'Neto', valor: '300.00' }],
    fiscalLinea: { iva: { alicuota: '21', base: '300.00', importe: '63.00', origen: 'OBSERVADO' }, iclItc: cero, idc: cero, otroImpuestoInterno: cero, evidencia: 'flete' },
  }
  fuente.respuesta.resultadoFiscal = { ...resultado({ percepciones: [] }), total: { importe: '484.00', origen: 'OBSERVADO' } }
  fuente.respuesta.resultadoFiscal.netos = { ...fuente.respuesta.resultadoFiscal.netos, gravado: '400.00' }
  fuente.respuesta.resultadoFiscal.ivaPorAlicuota = [{ alicuota: '21', base: '400.00', importe: '84.00', origen: 'OBSERVADO', evidencia: 'pie' }]
  fuente.verificacionSes.fiscalCompleto = verificarResultadoFiscal({ json: fuente.respuesta })
  const dto = dtoDe(fuente, '484.00')
  assert.equal(dto.formulario.items.length, 2)
  assert.equal(dto.formulario.items[1].hfsql_articulos_id, -99)
  assert.deepEqual(dto.metadataDocumental.conceptosFiscalesLaboratorio2, [])
})

// ── IVA sin operaciones gravadas: importe 0 y base null ──────────────────────────────────────────────────────────────────────────
const conIva = (filas, mutar = () => {}) => {
  const fuente = fuenteSintetica()
  fuente.respuesta.resultadoFiscal.ivaPorAlicuota = filas
  mutar(fuente)
  fuente.verificacionSes.fiscalCompleto = verificarResultadoFiscal({ json: fuente.respuesta })
  return fuente
}
const iva21 = { alicuota: '21', base: '100.00', importe: '21.00', origen: 'OBSERVADO', evidencia: 'pie' }
const iva105Cero = (extra = {}) => ({ alicuota: '10.5', base: null, importe: '0.00', origen: 'OBSERVADO', evidencia: 'IVA 10.5 impreso en cero', ...extra })

test('IVA 10,5 % con importe 0,00 y base null: no genera fila, no inventa base y deja intacto el IVA 21 %', () => {
  const dto = dtoDe(conIva([iva21, iva105Cero()]))
  assert.deepEqual(dto.formulario.ivaFilas.map((f) => [f.alicuota, f.base_imponible, f.importe_iva]), [[21, 100, 21]])
  assert.deepEqual(dto.metadataDocumental.fiscalCompletoLaboratorio2.resultadoFiscal.ivaPorAlicuota[1], iva105Cero()) // la fila original sigue íntegra
  assert.equal(dto.formulario.tributosAdicionales.length, 1)
})

test('no toda base null se acepta: IVA positivo sin base, importe ausente o base null en una alícuota con importe se siguen rechazando', () => {
  assert.throws(() => dtoDe(conIva([iva21, iva105Cero({ importe: '5.00' })])), /no informa la base del IVA 2/)
  assert.throws(() => dtoDe(conIva([iva21, iva105Cero({ importe: null })])), /no informa (la base|el importe) del IVA 2/)
  assert.throws(() => dtoDe(conIva([{ ...iva21, base: null }])), /no informa la base del IVA 1/)
  assert.throws(() => dtoDe(conIva([iva21, iva105Cero({ alicuota: null })])), /alícuota del IVA 2/)
})

test('un IVA en cero sin base con evidencia contradictoria (otra fila o un renglón con base/IVA positivos de esa alícuota) se rechaza', () => {
  assert.throws(() => dtoDe(conIva([iva21, iva105Cero(), { alicuota: '10.5', base: '50.00', importe: '5.25', origen: 'OBSERVADO', evidencia: '' }])), /otra evidencia de la IA informa una base o un importe positivos/)
  const renglonAl105 = (fuente) => { fuente.respuesta.renglones[0].fiscalLinea.iva = { alicuota: '10.5', base: '100.00', importe: '10.50', origen: 'OBSERVADO' } }
  assert.throws(() => dtoDe(conIva([iva21, iva105Cero()], renglonAl105)), /otra evidencia de la IA informa/)
})

// ── Ejecución guardada real de Nanni (sólo lectura; se omite si el archivo local no está) ────────────────────────────────────────
const ARCHIVO = join(homedir(), '.ses-compras', 'laboratorio-ia', 'laboratorio-2', '603a6243-4c30-469d-a321-0f06fa0dbe7f', '6c0d78b9-de31-402e-b8ba-934dfe5e73af', 'e9587626-67c4-4732-8ac6-fb552dad0b19.json')

test('Nanni A 0026-00073210 (ejecución guardada PROMPT_8): el renglón 12 pasa como percepción única de $3.101,24 y el total cierra', (t) => {
  if (!existsSync(ARCHIVO)) { t.skip('sin la ejecución guardada de Nanni'); return }
  const registro = JSON.parse(readFileSync(ARCHIVO, 'utf8'))
  const json = registro.respuestaOriginal.json // tal como se guardó: IVA 10,5 % en cero y con base null (se lee, no se modifica)
  assert.equal(json.resultadoFiscal.ivaPorAlicuota.some((f) => f.base == null && f.importe === '0.00'), true)
  const entrada = structuredClone(registro.entrada)
  // La ejecución guardada no trae clasificación: se restablece desde SES (renglón 12 = CONCEPTO), igual que restablecerClasificacionRenglones.
  entrada.observadoEnDocumento.renglones = entrada.observadoEnDocumento.renglones.map((r) => ({ ...r, clasificacion: r.numeroLinea === 12 ? 'CONCEPTO' : 'ARTICULO' }))
  const fuente = {
    caso: 'Nanni', ejecucionId: registro.ejecucionId, metricas: registro.metricas, contrato: { familia: 'FISCAL_OBJETIVOS_1' }, entrada, respuesta: json,
    verificacionSes: { estructura: registro.estructura, fiscalCompleto: verificarResultadoFiscal({ json }) },
  }
  const fichas = Object.fromEntries(entrada.conocidoPorSes.articulosPorRenglon.filter((a) => a.articuloSesId != null).map((a) => [a.articuloSesId, {
    articulos_id: a.articuloSesId, descripcion: a.maestro?.descripcion ?? `Artículo ${a.articuloSesId}`, cod_ses: String(a.articuloSesId), es_combustible: false, precio_costo: 1, relacion_existe: false,
  }]))
  const dto = dtoDe(fuente, registro.documento.comprobante.total, fichas)
  assert.equal(dto.formulario.items.length, 11)
  assert.deepEqual(dto.metadataDocumental.conceptosFiscalesLaboratorio2.map((c) => [c.numeroLinea, c.importe]), [[12, '3101.24']])
  assert.deepEqual(tributosPendientesDto(dto).map((t) => t.importe), [3101.24])
  // Sólo el IVA 21 % pasa a las filas del DTO (con su base e importe tal como los informó la IA); el 10,5 % en cero sin base no genera fila ni base inventada.
  assert.deepEqual(dto.formulario.ivaFilas.map((f) => [f.alicuota, f.base_imponible, f.importe_iva]), [[21, 103374.53, 21708.65]])
  assert.equal(dto.metadataDocumental.fiscalCompletoLaboratorio2.resultadoFiscal.ivaPorAlicuota.find((f) => f.alicuota === '10.5').base, null)
  assert.equal(dto.formulario.totalManual, 128184.41)
  assert.equal(motivoBloqueoReview(dto, resolver(dto)), null)
  const precarga = prepararDatosInicialesNuevoComprobante({ datosIniciales: aplicarDecisionesReviewLabo2(dto, resolver(dto)), categorias: CATEGORIAS, tiposTodos: [TIPO], tiposIva: TIPOS_IVA })
  assert.deepEqual(precarga.tributosAdicionales.map((x) => x.importe), [3101.24])
})
