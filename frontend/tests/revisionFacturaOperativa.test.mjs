import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { aplicarCorrecciones, validarCorrecciones } from '../../backend/src/domain/laboratorioIa/correccionesRevisionLaboratorio2.js'
import { CATALOGOS, ESCENARIOS, contextoDe, crearEstadoSimulado, fichaDe, revisionDocumentoDe } from '../simulador/escenario.mjs'
import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../src/services/adaptadorLaboratorio2Comprobante.js'
import { prepararDatosInicialesNuevoComprobante } from '../src/components/comprobantes/nuevoComprobantePrecarga.js'
import { calcularIvaGravadoDesdeItemsVisual, calcularNetoSinIvaDeItemsVisual, calcularTotalFiscalVisual } from '../src/components/comprobantes/nuevoComprobanteCalculosVisuales.js'
import { elegirCantidadDecision, elegirRolDecision, elegirTributoDecision, decisionesIniciales, aplicarDecisionesReviewLabo2 } from '../src/components/labo2/labo2ReviewEstado.js'
import {
  construirCuerpoConfirmacionEjecucion, construirPayloadConfirmacionLabo2, motivoIngresoBloqueado, totalImpresoDelDocumento,
} from '../src/components/labo2/revisionLabo2Persistencia.js'
import {
  advertenciasRevision, bloqueosRevision, columnasDinamicas, construirCorreccion, construirFilasRevision, detalleTecnico, hayDiscrepancias, interpretacionTributo, normalizarDecimal, resumenPie,
} from '../src/components/facturasIa/revisionFacturaEstado.js'
import { construirEvidenciaVista } from '../src/components/facturasIa/evidenciaDocumentalVista.js'
import { VIGENCIA, exigirEjecucionUtilizable, huellaAsociaciones, vigenciaDeError } from '../src/components/facturasIa/preparacionFacturaEstado.js'

// Revisión de factura (circuito operativo) con datos ficticios: servicio REAL de Laboratorio 2 (vigencia, correcciones, verificación, confirmación) y
// adaptador REAL de NuevoComprobante. Sin red, bases, WinDev ni OpenAI.
const MERCADERIA = ESCENARIOS.mercaderia
const COMBUSTIBLE = ESCENARIOS.combustible

const armar = (opciones) => crearEstadoSimulado({ directorio: mkdtempSync(join(tmpdir(), 'revision-factura-')), ...opciones })
const dtoDe = (fuente, escenario) => crearDtoNuevoComprobanteDesdeLaboratorio2({
  fuente, documento: contextoDe(escenario).documento, proveedor: CATALOGOS.proveedor,
  articulosPorId: Object.fromEntries(fuente.entrada.conocidoPorSes.articulosPorRenglon.map((a) => [a.articuloSesId, fichaDe(a.articuloSesId)])),
  tiposComprobante: CATALOGOS.tiposComprobante, tiposIva: CATALOGOS.tiposIva, tributos: CATALOGOS.tributos, tributosRoles: CATALOGOS.roles,
})
const resueltas = (dto) => {
  const clave = dto.formulario.tributosAdicionales[0].claveConcepto
  let decisiones = elegirCantidadDecision(decisionesIniciales(), 3, 'PACKS', '48')
  decisiones = elegirTributoDecision(decisiones, clave, '11')
  return elegirRolDecision(decisiones, clave, '1')
}
const abrir = async (escenario = MERCADERIA, cuerpo) => {
  const t = await armar()
  const fuente = await t.revision(escenario.id, cuerpo)
  return { t, fuente, dto: dtoDe(fuente, escenario) }
}
const fila = (fuente, dto, n, decisiones = decisionesIniciales()) => construirFilasRevision({ fuente, dto, decisiones }).find((f) => f.numeroLinea === n)

test('la Revisión usa la ejecución SIN_PACK vigente y nunca una anterior de otra familia', async () => {
  const t = await armar({ procesados: false })
  await assert.rejects(() => t.revision(MERCADERIA.id), (error) => error.status === 404 || error.status === 409)
  const primera = await t.procesar(MERCADERIA.id)
  const segunda = await t.procesar(MERCADERIA.id)
  const fuente = await t.revision(MERCADERIA.id)
  assert.equal(fuente.contrato.familia, 'FISCAL_AUTONOMA_SIN_PACK_1')
  assert.ok([primera.ejecucionId, segunda.ejecucionId].includes(fuente.ejecucionId))
  assert.equal((await t.hidratacion(MERCADERIA.id)).contrato.familia, 'FISCAL_AUTONOMA_SIN_PACK_1')
})

test('cambiar una asociación invalida la ejecución; sin cambios (o con el mismo artículo) sigue vigente aunque no haya PackCompra', async () => {
  const t = await armar()
  await t.revision(MERCADERIA.id)
  t.asociaciones.get(MERCADERIA.id).set(1, 102)
  await assert.rejects(() => t.revision(MERCADERIA.id), { code: 'LABO2_EJECUCION_DESACTUALIZADA' })
  t.asociaciones.get(MERCADERIA.id).set(1, 101)
  assert.ok((await t.revision(MERCADERIA.id)).ejecucionId)
  t.asociaciones.get(MERCADERIA.id).set(1, 102)
  await t.procesar(MERCADERIA.id)
  assert.ok((await t.revision(MERCADERIA.id)).ejecucionId, 'el nuevo procesamiento vuelve a habilitar la revisión')
})

test('columnas dinámicas, discrepancias por renglón y advertencias: bloquean sólo la cantidad ambigua y los tributos sin asignar', async () => {
  const { fuente, dto } = await abrir()
  const filas = construirFilasRevision({ fuente, dto, decisiones: decisionesIniciales() })
  assert.deepEqual(filas.map((f) => f.numeroLinea), [1, 2, 3, 4, 5])
  assert.deepEqual(columnasDinamicas(filas), { bonificacion: true, otroImpuestoInterno: true, iclItc: false, idc: false })
  assert.equal(filas[2].pendiente, true)
  assert.equal(filas[2].costoUnitarioFisico, null)
  // El IVA impreso del renglón 5 no coincide, pero el IVA que calcula SES coincide con el del pie: sólo detalle técnico.
  const advertencias = advertenciasRevision({ fuente, dto, decisiones: decisionesIniciales() })
  assert.deepEqual(filas[4].discrepancias, [])
  assert.equal(filas[4].verificaciones.length, 1)
  assert.deepEqual(advertencias, [])
  assert.equal(hayDiscrepancias(filas, advertencias), false)
  const tecnicas = detalleTecnico({ fuente, dto, decisiones: decisionesIniciales() })
  assert.ok(tecnicas.some((texto) => /IVA del renglón 5/.test(texto)))
  assert.ok(tecnicas.some((texto) => /IVA por renglón/.test(texto)))
  const pie = resumenPie({ fuente, dto, decisiones: decisionesIniciales() })
  assert.deepEqual(pie.filas.map((f) => f.concepto), ['Neto gravado', 'IVA 21 %', 'Impuestos internos', 'PERC. IVA 3%'])
  assert.equal(pie.filas.some((f) => f.destacar || f.mensaje), false)
  assert.equal(pie.total.mensaje, null)
  assert.deepEqual(pie.filas.map((f) => [f.importe, f.documental]), [[57600, false], [12096, false], [900, false], [1728, true]], 'lo calculado por SES; la percepción, el importe documental')
  assert.deepEqual([pie.total.impreso, pie.total.destacar], [72324, false])
  const bloqueos = bloqueosRevision({ dto, decisiones: decisionesIniciales(), totalDocumento: MERCADERIA.total })
  assert.equal(bloqueos.length, 2)
  assert.match(bloqueos[0], /cantidad del renglón 3/)
  assert.deepEqual(bloqueosRevision({ dto, decisiones: resueltas(dto), totalDocumento: MERCADERIA.total }), [], 'las discrepancias económicas no bloquean')
  assert.equal(interpretacionTributo(fuente, dto.formulario.tributosAdicionales[0].claveConcepto).clase, 'Percepción de IVA')
})

test('la alternativa elegida adopta los valores de Terra sin recalcular', async () => {
  const { fuente, dto } = await abrir()
  const decisiones = elegirCantidadDecision(decisionesIniciales(), 3, 'PACKS', '48')
  const f = fila(fuente, dto, 3, decisiones)
  assert.deepEqual([f.cantidadFisica, f.costoUnitarioFisico, f.netoLinea], ['48', '200', '9600.00'])
  assert.equal(aplicarDecisionesReviewLabo2(dto, decisiones).formulario.items[2].precio_costo, 200)
})

test('corregir la cantidad conserva el neto y recalcula el costo; la ejecución original no cambia y el pie no se ajusta', async () => {
  const { t, fuente, dto } = await abrir()
  const { correcciones } = construirCorreccion({}, fila(fuente, dto, 1), { cantidadFisica: '24' })
  assert.deepEqual(correcciones, { 1: { cantidadFisica: '24' } })
  const corregida = await t.revision(MERCADERIA.id, { correcciones })
  const nuevo = dtoDe(corregida, MERCADERIA)
  const f = fila(corregida, nuevo, 1)
  assert.deepEqual([f.cantidadFisica, f.costoUnitarioFisico, f.netoLinea], ['24', '1000', '24000.00'])
  assert.deepEqual(f.corregidos, ['cantidadFisica', 'costoUnitarioFisico'])
  assert.deepEqual([nuevo.formulario.items[0].cantidad, nuevo.formulario.items[0].precio_costo, nuevo.formulario.items[0].importe_linea], [24, 1000, 24000])
  assert.deepEqual(nuevo.formulario.ivaFilas, dto.formulario.ivaFilas)
  assert.equal(nuevo.formulario.totalManual, dto.formulario.totalManual)
  assert.equal(corregida.respuestaOriginal.renglones[0].cantidadFisica, '12')
  assert.equal((await t.revision(MERCADERIA.id)).respuesta.renglones[0].cantidadFisica, '12', 'sin confirmar no se guarda nada')
})

test('corregir costo, IVA e impuesto interno cambia sólo el renglón y queda a la vista la diferencia con el pie', async () => {
  const { t, fuente, dto } = await abrir()
  let { correcciones } = construirCorreccion({}, fila(fuente, dto, 2), { costoUnitarioFisico: '1.600,00', otroImpuestoInterno: '950' })
  let corregida = await t.revision(MERCADERIA.id, { correcciones })
  let f = fila(corregida, dtoDe(corregida, MERCADERIA), 2)
  assert.deepEqual([f.netoLinea, f.importeIva, f.otroImpuestoInterno], ['19200.00', '4032.00', '950.00'])
  const resumen = resumenPie({ fuente: corregida, dto: dtoDe(corregida, MERCADERIA), decisiones: decisionesIniciales() })
  assert.deepEqual([resumen.filas[0].factura, resumen.filas[0].diferencia, resumen.filas[0].destacar], [57600, 1200, true])
  assert.equal(resumen.filas[0].importe, 58800, 'el resumen refleja la corrección')
  assert.match(resumen.filas[0].mensaje, /Neto gravado: SES calcula 58\.800,00 y la factura indica 57\.600,00/)
  // Al dejar de coincidir el IVA calculado con el del pie, la diferencia de IVA por renglón vuelve a advertirse.
  assert.ok(fila(corregida, dtoDe(corregida, MERCADERIA), 5).discrepancias.some((texto) => /IVA del renglón/.test(texto)))
  const mensajes = advertenciasRevision({ fuente: corregida, dto: dtoDe(corregida, MERCADERIA), decisiones: decisionesIniciales() }).map((a) => a.mensaje)
  assert.equal(mensajes.some((texto) => /La IA|FISCAL_|Hallazgo/.test(texto)), false, 'sin terminología técnica')
  assert.ok(advertenciasRevision({ fuente: corregida, dto: dtoDe(corregida, MERCADERIA), decisiones: decisionesIniciales() }).some((a) => a.discrepancia), 'los verificadores existentes la informan')

  // Cambiar después la cantidad conserva el neto ya corregido.
  correcciones = construirCorreccion(correcciones, f, { cantidadFisica: '24' }).correcciones
  corregida = await t.revision(MERCADERIA.id, { correcciones })
  f = fila(corregida, dtoDe(corregida, MERCADERIA), 2)
  assert.deepEqual([f.cantidadFisica, f.netoLinea, f.costoUnitarioFisico], ['24', '19200.00', '800'])

  // El IVA incoherente del renglón 5 se resuelve eligiendo la alícuota (se recalcula el importe del renglón).
  const iva = await t.revision(MERCADERIA.id, { correcciones: { 5: { alicuotaIva: '21' } } })
  assert.deepEqual(fila(iva, dtoDe(iva, MERCADERIA), 5).discrepancias, [])
})

test('combustible: columnas ICL / IDC, corrección de ICL y total que no cierra como advertencia que no bloquea', async () => {
  const { t, fuente, dto } = await abrir(COMBUSTIBLE)
  const filas = construirFilasRevision({ fuente, dto, decisiones: decisionesIniciales() })
  assert.deepEqual(columnasDinamicas(filas), { bonificacion: false, otroImpuestoInterno: false, iclItc: true, idc: true })
  const pie = resumenPie({ fuente, dto, decisiones: decisionesIniciales() })
  assert.deepEqual(pie.filas.map((f) => [f.concepto, f.factura, f.calculado]), [['Neto gravado', 920000, 920000], ['IVA 21 %', 193200, 193200], ['ICL', 150000, 150000], ['IDC', 9000, 9000]], 'ICL e IDC no se cuentan dos veces')
  assert.deepEqual([pie.total.impreso, pie.total.calculado, pie.total.diferencia, pie.total.destacar], [1272250, 1272200, -50, true])
  assert.match(pie.total.mensaje, /total impreso difiere en 50,00/)
  const advertencias = advertenciasRevision({ fuente, dto, decisiones: decisionesIniciales() })
  assert.ok(advertencias.some((a) => a.codigo === 'DIFERENCIA_TOTAL_DOCUMENTAL' && a.discrepancia))
  assert.equal(advertencias.length, 1, 'dos controles del mismo total se muestran una vez')
  assert.equal(detalleTecnico({ fuente, dto, decisiones: decisionesIniciales() }).length, 2)
  assert.deepEqual(bloqueosRevision({ dto, decisiones: decisionesIniciales(), totalDocumento: COMBUSTIBLE.total }), [])
  const corregida = await t.revision(COMBUSTIBLE.id, { correcciones: { 1: { iclItc: '150100' } } })
  assert.equal(dtoDe(corregida, COMBUSTIBLE).formulario.items[0].icl_unit, 150.1)
})

test('correcciones inválidas se rechazan sin cambiar nada', async () => {
  const t = await armar()
  for (const correcciones of [{ 1: { cantidadFisica: '0' } }, { 1: { neto: '1' } }, { 1: { netoLinea: '5' } }, { 0: {} }, { 1: { cantidadFisica: '-1' } }]) {
    assert.ok(validarCorrecciones(correcciones).error, JSON.stringify(correcciones))
  }
  await assert.rejects(() => t.revision(MERCADERIA.id, { correcciones: { 99: { cantidadFisica: '1' } } }), { code: 'CORRECCION_INVALIDA' })
  await assert.rejects(() => t.revision(MERCADERIA.id, { correcciones: { 3: { costoUnitarioFisico: '10' } } }), { code: 'CORRECCION_INVALIDA' }, 'cantidad ambigua sin indicar')
  assert.match(aplicarCorrecciones({ json: { renglones: [{ numeroLinea: 1, tipoRenglon: 'CONCEPTO_COMERCIAL' }] }, correcciones: { 1: { alicuotaIva: '21' } } }).error, /no es un artículo/)
  assert.equal(normalizarDecimal('2.059,57'), '2059.57')
  assert.equal(normalizarDecimal('abc'), null)
})

test('confirmación conjunta: liga decisiones y correcciones a la ejecución, y el ingreso se hidrata con lo confirmado', async () => {
  const { t, fuente, dto } = await abrir()
  assert.ok(motivoIngresoBloqueado(await t.hidratacion(MERCADERIA.id)), 'sin confirmar no hay ingreso')
  const correcciones = { 3: { cantidadFisica: '24' }, 1: { cantidadFisica: '24' } }
  const corregida = await t.revision(MERCADERIA.id, { correcciones })
  const nuevo = dtoDe(corregida, MERCADERIA)
  const clave = nuevo.formulario.tributosAdicionales[0].claveConcepto
  const decisiones = elegirRolDecision(elegirTributoDecision(decisionesIniciales(), clave, '11'), clave, '1')
  const cuerpo = construirCuerpoConfirmacionEjecucion({ decisiones, proveedorId: 7 })
  await t.confirmar(MERCADERIA.id, fuente.ejecucionId, { ...cuerpo, correcciones })

  const ingreso = await t.hidratacion(MERCADERIA.id)
  assert.equal(motivoIngresoBloqueado(ingreso), null)
  assert.deepEqual([ingreso.respuesta.renglones[2].cantidadFisica, ingreso.respuesta.renglones[2].costoUnitarioFisico], ['24', '400'])
  assert.equal(dtoDe(ingreso, MERCADERIA).formulario.items[0].cantidad, 24)
  assert.deepEqual((await t.revision(MERCADERIA.id)).correcciones, correcciones, 'reabrir la revisión recupera lo confirmado')

  // Una confirmación posterior sin «correcciones» (pantalla histórica) no las pierde.
  await t.confirmar(MERCADERIA.id, fuente.ejecucionId, cuerpo)
  assert.deepEqual((await t.hidratacion(MERCADERIA.id)).confirmacionReview.correcciones, correcciones)

  const documento = revisionDocumentoDe(MERCADERIA)
  assert.equal(totalImpresoDelDocumento(documento.datos), MERCADERIA.total)
  const { payload } = construirPayloadConfirmacionLabo2({ revision: documento, dto: aplicarDecisionesReviewLabo2(nuevo, decisiones), fuente: corregida, confirmaciones: { tipo: true, proveedor: true, total: true } })
  assert.equal(payload.articulosConfirmados.length, 5)
})

test('el servidor sigue exigiendo elegir una cantidad ambigua al confirmar', async () => {
  const { t, fuente } = await abrir()
  await assert.rejects(() => t.confirmar(MERCADERIA.id, fuente.ejecucionId, { decisiones: decisionesIniciales(), proveedorId: 7, correcciones: {} }), { code: 'LABO2_CANTIDAD_SIN_ELEGIR' })
})

test('Preparación: sólo una ejecución completa, guardada y válida habilita la Revisión; la vigencia depende de las asociaciones', () => {
  const buena = { estado: 'COMPLETADA', guardada: true, estructura: { valida: true, cobertura: { completa: true } } }
  assert.equal(exigirEjecucionUtilizable(buena), buena)
  for (const mala of [{ ...buena, guardada: false }, { ...buena, estado: 'FALLIDA' }, { ...buena, estructura: { valida: false } }, { ...buena, estructura: { valida: true, cobertura: { completa: false } } }, null]) {
    assert.throws(() => exigirEjecucionUtilizable(mala))
  }
  assert.equal(vigenciaDeError({ status: 409, code: 'LABO2_EJECUCION_DESACTUALIZADA' }), VIGENCIA.SIN_EJECUCION)
  assert.equal(vigenciaDeError({ status: 500, code: 'X' }), VIGENCIA.DESCONOCIDA)
  assert.equal(vigenciaDeError(new TypeError('sin red')), VIGENCIA.DESCONOCIDA)
  const registros = { 1: { numeroLinea: 1, articuloSesId: 101 } }
  assert.equal(huellaAsociaciones(registros), huellaAsociaciones({ 1: { numeroLinea: 1, articuloSesId: 101, otro: 'x' } }))
  assert.notEqual(huellaAsociaciones(registros), huellaAsociaciones({ 1: { numeroLinea: 1, articuloSesId: 102 } }))
})

test('datos extraídos: encabezado, columnas propias de cada factura, texto tal como se leyó, pie en orden y la numeración del panel operativo', async () => {
  for (const escenario of [MERCADERIA, COMBUSTIBLE]) {
    const contexto = contextoDe(escenario)
    const vista = construirEvidenciaVista(contexto.documento, contexto.evidencia)
    const { fuente, dto } = await abrir(escenario)
    assert.deepEqual(vista.columnas.map((c) => c.titulo), escenario.documental.columnas)
    assert.deepEqual(vista.filas.map((f) => f.celdas.map((c) => c.texto)), escenario.documental.filas)
    assert.deepEqual(vista.pie.map((c) => [c.etiqueta, c.valor]), escenario.documental.pie)
    assert.deepEqual(vista.filas.map((f) => f.numeroLinea), construirFilasRevision({ fuente, dto, decisiones: decisionesIniciales() }).map((f) => f.numeroLinea))
    assert.equal(vista.encabezado.find((d) => d.etiqueta === 'Comprobante').valor, `Factura A ${escenario.puntoVenta}-${escenario.numero}`)
    assert.equal(vista.encabezado.find((d) => d.etiqueta === 'Fecha de emisión').valor, '20/11/2026')
  }
})

test('datos extraídos: no cambian con las correcciones, rellenan columnas sin título y sin tabla no hay vista', async () => {
  const contexto = contextoDe(MERCADERIA)
  const antes = construirEvidenciaVista(contexto.documento, contexto.evidencia)
  const t = await armar()
  await t.revision(MERCADERIA.id, { correcciones: { 1: { cantidadFisica: '24' } } })
  assert.deepEqual(construirEvidenciaVista(contexto.documento, contextoDe(MERCADERIA).evidencia), antes)
  const vista = construirEvidenciaVista(null, { columnas: [{ ordenColumna: 2, encabezadoImpreso: null }, { ordenColumna: 1, encabezadoImpreso: 'COD' }], renglones: [{ numeroLinea: 1, celdas: [{ ordenColumna: 1, valorImpreso: '00123', valorNumerico: null }] }] })
  assert.deepEqual(vista.columnas.map((c) => c.titulo), ['COD', 'Columna 2'])
  assert.deepEqual(vista.filas[0].celdas.map((c) => c.texto), ['00123', null])
  assert.deepEqual(vista.pie, [])
  for (const sinTabla of [null, { columnas: [], renglones: [{ numeroLinea: 1 }] }, { columnas: [{ ordenColumna: 1 }], renglones: [] }]) {
    assert.equal(construirEvidenciaVista(null, sinTabla), null)
  }
})

test('el panel documental es el mismo en Preparación y Revisión, abre en datos extraídos y no usa interpretación ni correcciones', async () => {
  const leer = (nombre) => readFile(new URL(`../src/components/facturasIa/${nombre}`, import.meta.url), 'utf8')
  for (const pagina of ['PreparacionFacturaPage.jsx', 'RevisionFacturaPage.jsx']) assert.match(await leer(pagina), /<DocumentoFacturaPanel [^>]*evidencia=/)
  const panel = await leer('DocumentoFacturaPanel.jsx')
  assert.ok(panel.includes("(vista != null || cargando ? 'datos' : 'original')"))
  assert.ok(panel.includes('invisible'), 'el visor queda montado al alternar')
  for (const archivo of ['DocumentoFacturaPanel.jsx', 'EvidenciaDocumental.jsx', 'evidenciaDocumentalVista.js']) {
    assert.equal(/respuesta|correcciones|fuente\b|<input|<select|onChange/.test((await leer(archivo)).replace(/\/\/.*$/gm, '')), false, archivo)
  }
})

test('rutas nuevas declaradas, históricas preservadas, sin PackCompra en la Revisión y NuevoComprobante sin tocar', async () => {
  const leer = (ruta) => readFile(new URL(`../src/${ruta}`, import.meta.url), 'utf8')
  const router = await leer('router/AppRouter.jsx')
  for (const ruta of ['preparacion-factura', 'revision-factura', 'ingreso-factura', 'labo-2', 'labo-2/review', 'labo-2/ingreso']) {
    assert.ok(router.includes(`path="/documentos-compras/:documentoId/${ruta}"`), ruta)
  }
  for (const archivo of ['RevisionFacturaPage.jsx', 'RevisionRenglones.jsx', 'TributosRevision.jsx', 'useRevisionFactura.js', 'revisionFacturaEstado.js', 'IngresoFacturaPage.jsx']) {
    const texto = await leer(`components/facturasIa/${archivo}`)
    assert.equal(/packCompra/i.test(texto), false, archivo)
    assert.equal(/Labo2Page|Labo2ReviewPage/.test(texto.replace(/\/\/.*$/gm, '')), false, `${archivo} no importa las pantallas históricas`)
  }
  assert.equal((await leer('components/facturasIa/useRevisionFactura.js')).includes('registrar'.concat('Comprobante')), false)
})

// ── Totales fiscales: exentos y no gravados ─────────────────────────────────────────────────────────────────────────────────────────
const pieNuevoComprobante = (dto) => {
  const precarga = prepararDatosInicialesNuevoComprobante({ datosIniciales: dto, categorias: { Factura: { filtroTipo: () => true, llevaItems: true } }, tiposTodos: CATALOGOS.tiposComprobante, tiposIva: CATALOGOS.tiposIva })
  const netos = [precarga.netosFiscales.noGravado, precarga.netosFiscales.exento]
  return {
    gravado: precarga.ivaFilas.reduce((t, f) => t + Number(f.base_imponible), 0), netos, filas: precarga.ivaFilas.map((f) => Number(f.alicuota)),
    total: Number(calcularTotalFiscalVisual({ filasIva: precarga.ivaFilas, pieOtros: precarga.pieOtros, tributosAdicionales: precarga.tributosAdicionales, exclusionesPorIdSes: false, netosSinIva: netos })),
  }
}
const CASOS_NETOS = [
  ['exento', { gravado: 1000, netos: [0, 300], filas: [21], total: 1510 }],
  ['noGravado', { gravado: 1000, netos: [250, 0], filas: [21], total: 1460 }],
  ['mixto', { gravado: 1500, netos: [100, 300], filas: [21, 10.5], total: 2242.5 }],
  ['totalExento', { gravado: 0, netos: [0, 800], filas: [], total: 800 }],
  ['mercaderia', { gravado: 57600, netos: [0, 0], filas: [21], total: 72324 }],
]
for (const [clave, esperado] of CASOS_NETOS) {
  test(`netos fiscales (${clave}): Review y NuevoComprobante coinciden, sin duplicar y con el total de la factura`, async () => {
    const escenario = ESCENARIOS[clave]
    const { fuente, dto } = await abrir(escenario)
    // El operador asigna tributo y rol a las percepciones (sin ellos NuevoComprobante no las suma).
    const tributoElegido = (acumulado, tributo) => elegirRolDecision(elegirTributoDecision(acumulado, tributo.claveConcepto, '11'), tributo.claveConcepto, '1')
    const base = clave === 'mercaderia' ? resueltas(dto) : decisionesIniciales()
    const decisiones = dto.formulario.tributosAdicionales.reduce(tributoElegido, base)
    const aplicado = aplicarDecisionesReviewLabo2(dto, decisiones)
    assert.deepEqual(pieNuevoComprobante(aplicado), esperado)
    assert.equal(dto.metadataDocumental.diferenciaTotalDocumental, '0.00')
    const pie = resumenPie({ fuente, dto, decisiones })
    const importeDe = (concepto) => pie.filas.find((f) => f.concepto === concepto)?.importe ?? 0
    assert.deepEqual([importeDe('Neto gravado'), importeDe('Neto no gravado'), importeDe('Exento')], [esperado.gravado, ...esperado.netos])
    assert.deepEqual(pie.avisos, [])
    assert.equal(pie.filas.some((f) => f.destacar), false)
    assert.deepEqual(advertenciasRevision({ fuente, dto, decisiones }).filter((a) => a.discrepancia).map((a) => a.mensaje), [], 'sin avisos falsos')
  })
}

const variar = async (escenario, mutar) => {
  const t = await armar()
  const original = await t.revision(escenario.id)
  const fuente = structuredClone(original)
  mutar(fuente.respuesta)
  return { fuente, dto: dtoDe(fuente, escenario) }
}

test('una base al 0 % que el pie identifica como gravada no se descarta', async () => {
  const { fuente, dto } = await variar(ESCENARIOS.exento, (json) => {
    json.resultadoFiscal.netos = { ...json.resultadoFiscal.netos, gravado: '1300.00', exento: null }
    json.resultadoFiscal.ivaPorAlicuota.push({ alicuota: '0', base: '300.00', importe: '0.00', origen: 'OBSERVADO', evidencia: 'pie' })
  })
  assert.deepEqual(pieNuevoComprobante(dto), { gravado: 1300, netos: [0, 0], filas: [21, 0], total: 1510 })
  assert.equal(resumenPie({ fuente, dto, decisiones: decisionesIniciales() }).filas[0].importe, 1300)
})

test('una base al 0 % sin identificar no se cuenta como gravada ni como exenta: se avisa y queda la diferencia', async () => {
  const { fuente, dto } = await variar(ESCENARIOS.exento, (json) => {
    json.resultadoFiscal.netos = { ...json.resultadoFiscal.netos, exento: null }
    json.resultadoFiscal.ivaPorAlicuota.push({ alicuota: '0', base: '300.00', importe: '0.00', origen: 'OBSERVADO', evidencia: 'pie' })
  })
  assert.deepEqual(pieNuevoComprobante(dto), { gravado: 1000, netos: [0, 0], filas: [21], total: 1210 })
  const mensajes = advertenciasRevision({ fuente, dto, decisiones: decisionesIniciales() }).filter((a) => a.discrepancia).map((a) => a.mensaje)
  assert.ok(mensajes.some((m) => /base al 0 % de 300\.00/.test(m)), JSON.stringify(mensajes))
  assert.ok(mensajes.some((m) => /Los renglones sin IVA suman 300,00/.test(m)))
})

test('renglones sin IVA por más de lo declarado en el pie: se avisa', async () => {
  const { fuente, dto } = await variar(ESCENARIOS.exento, (json) => { json.resultadoFiscal.netos.exento = '200.00' })
  assert.equal(resumenPie({ fuente, dto, decisiones: decisionesIniciales() }).avisos.length, 1)
})

test('en el pie con netos, los renglones al 0 % no generan fila de IVA', () => {
  const items = [{ importe_linea: 100, importe_iva: 21, alicuota_iva: 21, iva_tipo_id: 3 }, { importe_linea: 50, importe_iva: 0, alicuota_iva: 0, iva_tipo_id: 1 }]
  assert.deepEqual(calcularIvaGravadoDesdeItemsVisual(items).map((f) => Number(f.alicuota)), [21])
  assert.equal(Number(calcularNetoSinIvaDeItemsVisual(items)), 50)
})
