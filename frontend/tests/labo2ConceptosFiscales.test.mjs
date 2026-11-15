import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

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

// Puente experimental Laboratorio 2 → Review → NuevoComprobante: conceptos fiscales del pie (p. ej. Percepción IVA) que no son ítems.

const TIPO = { id: 3, descrip_abrev: 'FacCmp_A', cbte_fiscal: true }
const TIPOS_IVA = [0, 10.5, 21].map((alicuota, i) => ({ ivaTiposID: i + 1, alicuota: String(alicuota) }))
const TRIBUTOS = [
  { tributosSubTablaID: 9, tributosTablaID: 1, tributoNombre: 'Percepción IVA', tributoNombreAbrev: 'PIVA', tributoAfipId: null, tributoTablaDescripcion: 'IVA' },
  { tributosSubTablaID: 10, tributosTablaID: 1, tributoNombre: 'Percepción IIBB', tributoNombreAbrev: 'PIIBB', tributoAfipId: null, tributoTablaDescripcion: 'IIBB' },
]
const ROLES = [{ tributosRolesID: 2, nombre: 'Percepción' }]
const CATEGORIAS = { Factura: { filtroTipo: () => true } }

const dtoDe = (fuente, total, fichas) => crearDtoNuevoComprobanteDesdeLaboratorio2({
  fuente,
  documento: { id: 'd1', comprobante: { letra: 'A', fechaEmision: '2026-09-09', total } },
  proveedor: { id: 2689, razon_social: 'Giuseppe de la Toscana S.A.', cuit: '30-71099825-2' },
  articulosPorId: fichas,
  tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, tributos: TRIBUTOS, tributosRoles: ROLES, ahora: new Date('2026-11-13'),
})
const fichasDe = (fuente) => Object.fromEntries((fuente.entrada.conocidoPorSes.articulosPorRenglon ?? []).filter((a) => a.articuloSesId != null).map((a) => [a.articuloSesId, {
  articulos_id: a.articuloSesId, descripcion: a.maestro?.descripcion ?? `Artículo ${a.articuloSesId}`, cod_ses: String(a.articuloSesId), es_combustible: false, precio_costo: 1, relacion_existe: false,
}]))
const resolver = (dto) => {
  let decisiones = decisionesIniciales()
  for (const pendiente of tributosPendientesDto(dto)) decisiones = elegirRolDecision(elegirTributoDecision(decisiones, pendiente.claveConcepto, '9'), pendiente.claveConcepto, '2')
  return decisiones
}

// ── Fuente sintética con la misma forma que Giuseppe (renglones de artículo + Percepción IVA sin clasificacion ni artículo) ──────────
const renglonArticulo = (n, neto) => ({ numeroLinea: n, articuloSesId: n, cantidadFisica: '2', costoUnitarioFisico: String(Number(neto) / 2), netoLinea: neto, impuestoInterno: '0.00', importesDocumentales: [], explicacion: '', incertidumbres: [] })
const renglonFiscal = (n, importes = [{ concepto: 'percepción de IVA', columna: 'Neto', valor: '3101.24' }, { concepto: 'percepción de IVA', columna: 'Final', valor: '3101.24' }]) => ({
  numeroLinea: n, articuloSesId: null, cantidadFisica: null, costoUnitarioFisico: null, netoLinea: null, impuestoInterno: null, importesDocumentales: importes, explicacion: 'Percepción de IVA, no una entrega de artículos.', incertidumbres: [],
})
const observadoArticulo = (n) => ({ numeroLinea: n, descripcionImpresa: `Artículo ${n}`, cantidadImpresa: '2', codigoImpreso: `C${n}` })
const observadoFiscal = (n, descripcion = 'Percepción IVA') => ({ numeroLinea: n, descripcionImpresa: descripcion, unidadImpresa: null, cantidadImpresa: null, codigoImpreso: null })

const fuenteSintetica = ({ posicionFiscal = 'final', pie } = {}) => {
  const articulos = [1, 2, 3]
  const orden = posicionFiscal === 'medio' ? [1, 'F', 2, 3] : [...articulos, 'F']
  const numerar = orden.map((x, i) => [x, i + 1])
  const observados = numerar.map(([x, n]) => (x === 'F' ? observadoFiscal(n) : observadoArticulo(n)))
  const economicos = numerar.map(([x, n]) => (x === 'F' ? renglonFiscal(n) : renglonArticulo(n, '100.00')))
  return {
    caso: 'Sintética', ejecucionId: 'e1', metricas: { modelo: 'gpt-6.1-terra', razonamiento: 'low' },
    entrada: {
      observadoEnDocumento: {
        comprobante: { tipo: 'FACTURA', letra: 'A', puntoVenta: 26, numero: 73210 }, renglones: observados,
        pie: pie === undefined ? {
          totales: { netoGravado: '300.00', netoNoGravado: null, exento: null, iva: null, total: '366.00' },
          iva: [{ alicuota: '21.00', baseImponible: '300.00', importe: '63.00' }, { alicuota: '10.50', baseImponible: null, importe: '0.00' }],
          conceptos: [
            { claveConcepto: 'pie:0', descripcionImpresa: 'Imp. Internos', importe: '0.00' },
            { claveConcepto: 'pie:1', descripcionImpresa: 'Regímenes Espec.', importe: '3101.24' },
          ],
        } : pie,
      },
      conocidoPorSes: { articulosPorRenglon: numerar.map(([x, n]) => ({ numeroLinea: n, articuloSesId: x === 'F' ? null : n, maestro: x === 'F' ? undefined : { alicuotaIva: '21', esCombustible: false } })) },
      confirmadoPorOperador: { renglones: numerar.filter(([x]) => x !== 'F').map(([, n]) => ({ numeroLinea: n, articuloSesId: n, packCompraConfirmadoRevision: '1.000000' })) },
    },
    respuesta: { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', renglones: economicos, observaciones: [] },
  }
}
// Total del pie sintético: 300 + 63 + 3101.24 = 3464.24; se informa 3464.23 para reproducir la diferencia de 0,01.
const pieConTotal = (total) => ({
  totales: { netoGravado: '300.00', netoNoGravado: null, exento: null, iva: null, total },
  iva: [{ alicuota: '21.00', baseImponible: '300.00', importe: '63.00' }],
  conceptos: [{ claveConcepto: 'pie:0', descripcionImpresa: 'Imp. Internos', importe: '0.00' }, { claveConcepto: 'pie:1', descripcionImpresa: 'Regímenes Espec.', importe: '3101.24' }],
})

test('sintética: el concepto fiscal no es ítem, conserva 3101.24 exacto y la diferencia de 0,01 queda visible sin absorberse', () => {
  const fuente = fuenteSintetica({ pie: pieConTotal('3464.23') })
  const dto = dtoDe(fuente, '3464.23', fichasDe(fuente))
  assert.equal(dto.formulario.items.length, 3)
  assert.ok(dto.formulario.items.every((item) => item.hfsql_articulos_id > 0))
  const pendientes = tributosPendientesDto(dto)
  assert.deepEqual(pendientes.map((t) => [t.claveConcepto, t.importe]), [['pie:1', 3101.24]])
  assert.equal(dto.formulario.totalManual, 3464.23)
  const diferencia = dto.advertencias.find(({ codigo }) => codigo === 'DIFERENCIA_TOTAL_DOCUMENTAL')
  assert.match(diferencia.mensaje, /-0\.01/)
  assert.ok(dto.advertencias.some(({ codigo }) => codigo === 'TRIBUTO_REQUIERE_OPERADOR'))
  assert.deepEqual(dto.metadataDocumental.conceptosFiscalesLaboratorio2, [{ numeroLinea: 4, claveConcepto: 'pie:1', descripcion: 'Percepción IVA', importe: '3101.24' }])
  assert.deepEqual(dto.metadataDocumental.pendientesContingencia.pie.map((p) => [p.descripcion, p.importe]), [['Percepción IVA', 3101.24]])
})

test('sintética: sin diferencia no hay advertencia de diferencia', () => {
  const fuente = fuenteSintetica({ pie: pieConTotal('3464.24') })
  const dto = dtoDe(fuente, '3464.24', fichasDe(fuente))
  assert.equal(dto.advertencias.some(({ codigo }) => codigo === 'DIFERENCIA_TOTAL_DOCUMENTAL'), false)
})

test('la vista no depende de posiciones: el concepto fiscal puede estar en el medio y cada ítem sigue en su renglón', () => {
  const fuente = fuenteSintetica({ posicionFiscal: 'medio', pie: pieConTotal('3464.24') })
  const dto = dtoDe(fuente, '3464.24', fichasDe(fuente))
  const vista = construirVistaReview({ dto, fuente })
  assert.equal(vista.renglones.length, 4)
  assert.deepEqual(vista.renglones.map((r) => [r.numeroLinea, r.esFiscal, r.articulo?.id ?? null]), [[1, false, 1], [2, true, null], [3, false, 3], [4, false, 4]])
  const fiscal = vista.renglones[1]
  assert.deepEqual([fiscal.cantidadFisica, fiscal.costoUnitarioFisico, fiscal.netoLinea, fiscal.impuestoInterno, fiscal.importeFiscal, fiscal.packCompra], [null, null, null, null, '3101.24', null])
  assert.deepEqual(fiscal.importesDocumentales.map((i) => i.valor), ['3101.24', '3101.24'])
})

test('varios conceptos fiscales conservan identidad e importe individuales', () => {
  const fuente = fuenteSintetica({ pie: pieConTotal('3464.24') })
  fuente.entrada.observadoEnDocumento.renglones.push(observadoFiscal(5, 'Percepción IIBB'))
  fuente.entrada.conocidoPorSes.articulosPorRenglon.push({ numeroLinea: 5, articuloSesId: null })
  fuente.respuesta.renglones.push(renglonFiscal(5, [{ concepto: 'percepción IIBB', columna: 'Final', valor: '250.50' }]))
  fuente.entrada.observadoEnDocumento.pie.conceptos.push({ claveConcepto: 'pie:2', descripcionImpresa: 'Perc. IIBB', importe: '250.50' })
  const dto = dtoDe(fuente, '3714.74', fichasDe(fuente))
  assert.deepEqual(tributosPendientesDto(dto).map((t) => [t.claveConcepto, t.importe]), [['pie:1', 3101.24], ['pie:2', 250.5]])
  assert.deepEqual(dto.metadataDocumental.conceptosFiscalesLaboratorio2.map((c) => [c.numeroLinea, c.descripcion, c.importe]), [[4, 'Percepción IVA', '3101.24'], [5, 'Percepción IIBB', '250.50']])
  assert.equal(dto.formulario.items.length, 3)
  const aplicado = aplicarDecisionesReviewLabo2(dto, resolver(dto))
  assert.equal(motivoBloqueoReview(dto, resolver(dto)), null)
  assert.deepEqual(aplicado.formulario.tributosAdicionales.map((t) => [t.claveConcepto, t.importe, t.tributoSesId]), [['pie:1', 3101.24, 9], ['pie:2', 250.5, 9]])
})

test('sin pie estructurado el concepto fiscal conserva su importe del renglón con identidad propia', () => {
  const fuente = fuenteSintetica({ pie: null })
  fuente.respuesta.observaciones = ['El pie suma 300.00 de subtotal, 0.00 de impuestos internos y 63.00 de IVA.']
  const dto = dtoDe(fuente, '3464.24', fichasDe(fuente))
  assert.deepEqual(tributosPendientesDto(dto).map((t) => [t.claveConcepto, t.importe]), [['labo2:renglon-4', 3101.24]])
})

test('estados incompletos o contradictorios se rechazan de manera controlada', () => {
  const fallar = (mutar, patron) => {
    const fuente = fuenteSintetica({ pie: pieConTotal('3464.24') })
    mutar(fuente)
    assert.throws(() => dtoDe(fuente, '3464.24', fichasDe(fuente)), patron)
  }
  const fiscal = (fuente) => fuente.respuesta.renglones[3]
  fallar((f) => { fiscal(f).importesDocumentales = [] }, /no informa su importe documental/)
  fallar((f) => { fiscal(f).importesDocumentales[1].valor = '3101.23' }, /contradictorios/)
  fallar((f) => { fiscal(f).importesDocumentales = [{ concepto: 'x', columna: 'Final', valor: '0' }] }, /importe positivo/)
  fallar((f) => { fiscal(f).importesDocumentales = [{ concepto: 'x', columna: 'Final', valor: '99.99' }] }, /no coincide con ningún concepto del pie/)
  fallar((f) => { fiscal(f).importesDocumentales = [{ concepto: 'x', columna: 'Final', valor: 'abc' }] }, /no es un decimal válido/)
  fallar((f) => { fiscal(f).netoLinea = '10.00' }, /no se puede clasificar/)
  fallar((f) => { f.entrada.observadoEnDocumento.renglones[3].clasificacion = 'ARTICULO' }, /es un artículo pero no tiene artículo SES/)
  fallar((f) => { f.respuesta.renglones[3].articuloSesId = 99 }, /no conserva su identidad/)
  // Dos renglones fiscales con el mismo importe no pueden compartir un único concepto del pie.
  fallar((f) => {
    f.entrada.observadoEnDocumento.renglones.push(observadoFiscal(5))
    f.entrada.conocidoPorSes.articulosPorRenglon.push({ numeroLinea: 5, articuloSesId: null })
    f.respuesta.renglones.push(renglonFiscal(5))
  }, /no coincide con ningún concepto del pie/)
})

test('el artículo con valores sigue exigiendo cantidad física decimal válida (sin cambios)', () => {
  const fuente = fuenteSintetica({ pie: pieConTotal('3464.24') })
  fuente.respuesta.renglones[0].cantidadFisica = null
  assert.throws(() => dtoDe(fuente, '3464.24', fichasDe(fuente)), /cantidad física del renglón 1 no es un decimal válido/)
})

test('la continuación a NuevoComprobante lleva los ítems y la percepción; la diferencia no se corrige', () => {
  const fuente = fuenteSintetica({ pie: pieConTotal('3464.23') })
  const dto = dtoDe(fuente, '3464.23', fichasDe(fuente))
  assert.match(motivoBloqueoReview(dto, decisionesIniciales()), /tributo/)
  const aplicado = aplicarDecisionesReviewLabo2(dto, resolver(dto))
  const precarga = prepararDatosInicialesNuevoComprobante({ datosIniciales: aplicado, categorias: CATEGORIAS, tiposTodos: [TIPO], tiposIva: TIPOS_IVA })
  assert.equal(precarga.items.length, 3)
  assert.deepEqual(precarga.tributosAdicionales.map((t) => [t.importe, t.tributoSesId, t.tributosRolesID]), [[3101.24, 9, 2]])
  assert.equal(precarga.totalManual, 3464.23)
  assert.equal(validarIngresoContingencia({ items: precarga.items, metadata: aplicado.metadataDocumental, pendientesRevisados: false, tributosAdicionales: precarga.tributosAdicionales, pieOtros: precarga.pieOtros }), null)
  assert.ok(aplicado.advertencias.some(({ codigo }) => codigo === 'DIFERENCIA_TOTAL_DOCUMENTAL'), 'la diferencia sigue visible tras resolver el tributo')
})

// ── Ejecución guardada real de Giuseppe (sólo lectura; se omite si los archivos locales no están) ────────────────────────────────
const EMPRESA = '603a6243-4c30-469d-a321-0f06fa0dbe7f'
const GIUSEPPE = 'af944676-4df9-4ef4-b614-a32d4e631213'
const EJECUCION = '670766df-8bc5-4bc9-804c-2450d88aaed2'
const ARCHIVO = join(homedir(), '.ses-compras', 'laboratorio-ia', 'laboratorio-2', EMPRESA, GIUSEPPE, `${EJECUCION}.json`)

test('Giuseppe A 0026-00073210 (ejecución guardada): Review abre, 12 renglones documentales, 11 ítems, percepción $3.101,24 y total $128.184,41', (t) => {
  if (!existsSync(ARCHIVO)) { t.skip('sin la ejecución guardada de Giuseppe'); return }
  const registro = JSON.parse(readFileSync(ARCHIVO, 'utf8'))
  const fuente = { caso: 'Giuseppe', ejecucionId: registro.ejecucionId, metricas: registro.metricas, entrada: registro.entrada, respuesta: registro.respuestaOriginal.json }
  const dto = dtoDe(fuente, registro.documento.comprobante.total, fichasDe(fuente))

  assert.equal(dto.formulario.items.length, 11)
  assert.deepEqual(dto.formulario.items.map((i) => i.hfsql_articulos_id), [5161, 4942, 7529, 7530, 4986, 7694, 7707, 12811, 13387, 13241, 13165])
  const vista = construirVistaReview({ dto, fuente })
  assert.equal(vista.renglones.length, 12)
  assert.equal(vista.renglones.filter((r) => !r.esFiscal).length, 11)
  const [perc] = vista.renglones.filter((r) => r.esFiscal)
  assert.deepEqual([perc.numeroLinea, perc.descripcionImpresa, perc.importeFiscal], [12, 'Percepción IVA', '3101.24'])
  assert.deepEqual([perc.cantidadFisica, perc.costoUnitarioFisico, perc.netoLinea, perc.impuestoInterno, perc.articulo, perc.packCompra], [null, null, null, null, null, null])
  // Los 11 artículos conservan cantidades, costos y neto interpretados.
  for (const fila of vista.renglones.filter((r) => !r.esFiscal)) {
    const original = fuente.respuesta.renglones.find((r) => r.numeroLinea === fila.numeroLinea)
    assert.deepEqual([fila.cantidadFisica, fila.costoUnitarioFisico, fila.netoLinea], [original.cantidadFisica, original.costoUnitarioFisico, original.netoLinea])
    assert.equal(fila.articulo.id, original.articuloSesId)
  }

  const pendientes = tributosPendientesDto(dto)
  assert.deepEqual(pendientes.map((p) => [p.claveConcepto, p.importe]), [['tributosGlobalesExtraidos:1', 3101.24]], 'no el residual de 3101.23')
  assert.match(motivoBloqueoReview(dto, decisionesIniciales()), /tributo/)
  assert.equal(dto.formulario.totalManual, 128184.41)
  const diferencia = dto.advertencias.find(({ codigo }) => codigo === 'DIFERENCIA_TOTAL_DOCUMENTAL')
  assert.match(diferencia.mensaje, /-0\.01/)
  assert.equal(vista.pie.totalDocumental, 128184.41)

  const decisiones = resolver(dto)
  assert.equal(motivoBloqueoReview(dto, decisiones), null)
  const aplicado = aplicarDecisionesReviewLabo2(dto, decisiones)
  const precarga = prepararDatosInicialesNuevoComprobante({ datosIniciales: aplicado, categorias: CATEGORIAS, tiposTodos: [TIPO], tiposIva: TIPOS_IVA })
  assert.equal(precarga.items.length, 11)
  assert.deepEqual(precarga.tributosAdicionales.map((x) => x.importe), [3101.24])
  assert.equal(precarga.totalManual, 128184.41)
  assert.ok(aplicado.advertencias.some(({ codigo }) => codigo === 'DIFERENCIA_TOTAL_DOCUMENTAL'))
  assert.equal(validarIngresoContingencia({ items: precarga.items, metadata: aplicado.metadataDocumental, pendientesRevisados: false, tributosAdicionales: precarga.tributosAdicionales, pieOtros: precarga.pieOtros }), null)
})
