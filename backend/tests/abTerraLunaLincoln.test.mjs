import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { INSTRUCCIONES_PROMPT_3 } from '../src/domain/laboratorioIa/promptsLaboratorio2.js'
import { ESQUEMA_RESPUESTA } from '../scripts/experimentos/laboratorio2Lincoln254179.mjs'
import {
  PDF_SHA256, RAIZ_RESULTADOS_AB, RUTA_LUNA, RUTA_PDF, RUTA_REFERENCIA_A, auditarSolicitudB, cargarLuna, cargarReferenciaA, compararAB,
  construirEntradaB, construirSolicitudB, ejecutarAB, huellaSolicitudB, leerPdf, prepararAB, solicitudRevisable, textoComparacion, verificarCorrespondencia,
} from '../scripts/experimentos/abTerraLunaLincoln.mjs'

// Sin red, sin OpenAI, sin bases de datos: fixtures sintéticos en carpetas temporales y cliente simulado.
const campo = (valor, estado = 'LEGIBLE') => ({ estado, valor: estado === 'LEGIBLE' ? valor : null, evidencia: null })
const DESCRIPCIONES = ['PEPSI X6', '7UP X6', 'CITRUS X6', 'LIMONETO X6', 'NARANJA X6', 'MANZANA X6', 'BRAHMA 4X6', 'PEPSI X12', '7UP X12', 'PEPSI 4X6', 'BLACK 4X6']
const CANTIDADES = ['1.000', '2.000', '1.000', '1.000', '1.000', '1.000', '1.000', '1.000', '1.000', '0.018', '0.006']
const PRECIOS = ['14801.17', '15256.10', '12201.96', '12201.96', '11514.00', '11514.00', '32609.82', '12577.74', '12966.07', '21554.59', '31228.56']
const TOTALES = ['15938.99', '31707.25', '15130.43', '15130.43', '0.00', '0.00', '44730.70', '14328.58', '14279.79', '18423.14', '5899.32']

const referenciaA = () => {
  const lineas = DESCRIPCIONES.map((d, i) => i + 1)
  return {
    estado: 'COMPLETADA',
    metricas: { modeloUtilizado: 'gpt-6.1-terra', razonamientoUtilizado: 'low', duracionMs: 31594, tokens: { entrada: 11300, salida: 2580, razonamiento: 576, total: 13880 }, costoEstimadoUsd: 0.0242 },
    documento: { pdf: { sha256: PDF_SHA256 } },
    versiones: { pdfSha256: PDF_SHA256 },
    matching: lineas.map((n) => ({ numeroLinea: n, articuloSesId: 1000 + n, packCompraConfirmadoRevision: n === 7 ? '24.000000' : '6.000000' })),
    entrada: {
      version: 'LABORATORIO_IA_ENTRADA_2',
      observadoEnDocumento: {
        comprobante: { total: '175568.63' },
        columnas: [{ ordenColumna: 4, encabezadoImpreso: 'P.UNIT', columnaEconomica: true }],
        renglones: lineas.map((n, i) => ({
          numeroLinea: n, codigoImpreso: `0${30000 + n}`, descripcionImpresa: DESCRIPCIONES[i], cantidadImpresa: CANTIDADES[i], unidadImpresa: null,
          celdas: [
            { ordenColumna: 1, valorImpreso: `0${30000 + n}`, valorNumerico: null },
            { ordenColumna: 2, valorImpreso: CANTIDADES[i], valorNumerico: CANTIDADES[i] },
            { ordenColumna: 4, valorImpreso: PRECIOS[i], valorNumerico: PRECIOS[i] },
            { ordenColumna: 7, valorImpreso: TOTALES[i], valorNumerico: TOTALES[i] },
          ],
        })),
        pie: { totales: [{ etiqueta: 'TOTAL', valorImpreso: '175568.63' }], iva: [{ importe: '28115.20' }], conceptos: [], apariciones: [] },
      },
      conocidoPorSes: { articulosPorRenglon: lineas.map((n) => ({ numeroLinea: n, articuloSesId: 1000 + n, origenAsociacion: 'CORRECCION_OPERADOR', maestro: { procedencia: 'MAESTRO_SES', disponible: true, descripcion: `ART ${n}`, alicuotaIva: '21' } })) },
      confirmadoPorOperador: { origen: 'PANTALLA_LABORATORIO_2', documentoId: 'doc', renglones: lineas.map((n) => ({ numeroLinea: n, articuloSesId: 1000 + n, modoFacturacion: null, unidadesPorPackConfirmadas: null, packCompraConfirmadoRevision: n === 7 ? '24.000000' : '6.000000' })) },
    },
    respuestaOriginal: { json: { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', renglones: lineas.map((n) => respuestaLinea(n)), observaciones: ['suma de netos 0.01 mayor al subtotal'] } },
  }
}
const respuestaLinea = (n, cambios = {}) => ({
  numeroLinea: n, articuloSesId: 1000 + n, cantidadFisica: '6', costoUnitarioFisico: '1998.158333', netoLinea: '11988.95', impuestoInterno: '1072.69',
  importesDocumentales: [{ concepto: 'precio', columna: 'P.UNIT', valor: PRECIOS[n - 1] }, { concepto: 'total', columna: 'PRECIO', valor: TOTALES[n - 1] }],
  explicacion: 'x', incertidumbres: [], ...cambios,
})
const lunaJson = (a) => ({
  proveedor: { razonSocial: campo('Lincoln Refrescos'), cuit: campo('30-53837538-8') },
  comprobante: { tipo: campo('FACTURA A'), puntoVenta: campo('0004'), numero: campo('00254179') },
  renglones: a.entrada.observadoEnDocumento.renglones.map((r) => ({ orden: r.numeroLinea, codigo: campo(r.codigoImpreso), descripcion: campo(r.descripcionImpresa), cantidad: campo(r.cantidadImpresa), unidad: campo(null, 'AUSENTE'), clasificacion: 'ARTICULO' })),
})
const escribirLuna = (a, modificar = (j) => j) => {
  const dir = mkdtempSync(join(tmpdir(), 'luna-'))
  writeFileSync(join(dir, 'metricas.json'), JSON.stringify({ estado: 'COMPLETADA', modeloUtilizado: 'gpt-6-luna', sha256: PDF_SHA256, costoEstimadoUsd: 0.001284 }))
  writeFileSync(join(dir, 'extraccion.json'), JSON.stringify(modificar(lunaJson(a))))
  return dir
}
const escribirA = (a) => { const dir = mkdtempSync(join(tmpdir(), 'refa-')); const ruta = join(dir, 'a.json'); writeFileSync(ruta, JSON.stringify(a)); return ruta }
const pdfFalso = () => ({ sha256: PDF_SHA256, tamanoBytes: 12, bytes: Buffer.from('%PDF-1.4 fake') })
const armar = async (modificarLuna) => {
  const a = referenciaA()
  const ref = await cargarReferenciaA(escribirA(a))
  const luna = await cargarLuna(escribirLuna(a, modificarLuna))
  return { a, ref, luna }
}
const clienteSimulado = (response, falla = null) => {
  const llamadas = []
  return { llamadas, responses: { create: async (s) => { llamadas.push(s); if (falla) throw falla; return response } } }
}
const respuestaB = (cambios = {}) => ({ version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', renglones: DESCRIPCIONES.map((_, i) => respuestaLinea(i + 1, cambios[i + 1] ?? {})), observaciones: [] })
const responseOk = (json) => ({
  id: 'resp_b', status: 'completed', model: 'gpt-6.1-terra', reasoning: { effort: 'low' }, output_text: JSON.stringify(json),
  usage: { input_tokens: 9000, output_tokens: 2500, total_tokens: 11500, output_tokens_details: { reasoning_tokens: 500 } },
})

test('identidad del PDF: se rechaza un archivo que no es el de Lincoln', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pdf-'))
  const ruta = join(dir, 'otro.pdf')
  writeFileSync(ruta, '%PDF-1.4 otro comprobante')
  await assert.rejects(leerPdf(ruta), /no es el de Lincoln/)
  writeFileSync(ruta, 'no es pdf')
  await assert.rejects(leerPdf(ruta), /no es un PDF/)
})

test('los 11 renglones de Luna corresponden a los de la referencia A (orden, código, descripción, cantidad)', async () => {
  const { ref, luna } = await armar()
  const c = verificarCorrespondencia({ luna, referenciaA: ref })
  assert.equal(c.ok, true, c.errores.join('; '))
  assert.equal(c.detalle.length, 11)
})

test('una discrepancia de identidad (código, descripción, cantidad u orden) detiene la preparación', async () => {
  for (const [mod, patron] of [
    [(j) => { j.renglones[2].codigo.valor = '999999'; return j }, /código 999999/],
    [(j) => { j.renglones[3].descripcion.valor = 'OTRA COSA'; return j }, /descripción "OTRA COSA"/],
    [(j) => { j.renglones[9].cantidad.valor = '18.000'; return j }, /cantidad 18\.000/],
  ]) {
    const { ref, luna } = await armar(mod)
    const c = verificarCorrespondencia({ luna, referenciaA: ref })
    assert.equal(c.ok, false)
    assert.ok(c.errores.some((e) => patron.test(e)), c.errores.join('; '))
  }
})

test('Luna inválida (otro PDF, renglones faltantes, orden alterado) se rechaza al cargar', async () => {
  const a = referenciaA()
  await assert.rejects(cargarLuna(escribirLuna(a, (j) => { [j.renglones[0], j.renglones[1]] = [j.renglones[1], j.renglones[0]]; return j })), /orden/)
  const dir = escribirLuna(a, (j) => { j.renglones.pop(); return j })
  await assert.rejects(cargarLuna(dir), /11 renglones/)
  const dir2 = escribirLuna(a)
  writeFileSync(join(dir2, 'metricas.json'), JSON.stringify({ estado: 'COMPLETADA', modeloUtilizado: 'gpt-6-luna', sha256: 'f'.repeat(64) }))
  await assert.rejects(cargarLuna(dir2), /otro PDF/)
})

test('la entrada B conserva artículos SES y PackCompra de A, sin cambios, renglón por renglón', async () => {
  const { a, ref, luna } = await armar()
  const entrada = construirEntradaB({ luna, referenciaA: ref })
  assert.deepEqual(entrada.conocidoPorSes, a.entrada.conocidoPorSes)
  assert.deepEqual(entrada.confirmadoPorOperador, a.entrada.confirmadoPorOperador)
  assert.equal(entrada.confirmadoPorOperador.renglones.length, 11)
  entrada.observadoEnDocumento.renglones.forEach((r, i) => {
    assert.equal(r.numeroLinea, i + 1)
    assert.equal(r.codigoImpreso, a.entrada.observadoEnDocumento.renglones[i].codigoImpreso)
    assert.equal(r.cantidadImpresa, CANTIDADES[i])
    assert.equal(entrada.conocidoPorSes.articulosPorRenglon[i].numeroLinea, r.numeroLinea)
  })
  assert.equal(entrada.observadoEnDocumento.renglones[9].cantidadImpresa, '0.018', 'cantidad literal, sin interpretar')
  assert.deepEqual(Object.keys(entrada.observadoEnDocumento), ['comprobante', 'renglones'])
})

test('la solicitud B no contiene OCR V2 económico ni valores de la referencia A', async () => {
  const { ref, luna } = await armar()
  const entrada = construirEntradaB({ luna, referenciaA: ref })
  const solicitud = construirSolicitudB({ entrada, pdf: pdfFalso() })
  const texto = solicitud.input[0].content[1].text
  assert.deepEqual(auditarSolicitudB({ solicitud, referenciaA: ref }), { ok: true, errores: [] })
  for (const prohibido of [...PRECIOS, ...TOTALES.filter((t) => t !== '0.00'), '175568.63', '28115.20', '"celdas"', 'ordenColumna', 'valorImpreso', 'valorNumerico', 'columnaEconomica', 'encabezadoImpreso', 'P.UNIT', 'importesDocumentales', 'netoLinea']) {
    assert.equal(texto.includes(prohibido), false, `no debe contener ${prohibido}`)
  }
  assert.match(texto, /ÚNICA fuente de evidencia económica/)

  // La auditoría detecta una fuga (precio de OCR V2 o estructura de celdas).
  const filtrada = structuredClone(solicitud)
  filtrada.input[0].content[1].text += ' precio 14801.17'
  assert.equal(auditarSolicitudB({ solicitud: filtrada, referenciaA: ref }).ok, false)
  const conCeldas = structuredClone(solicitud)
  conCeldas.input[0].content[1].text += ' {"celdas":[]}'
  assert.equal(auditarSolicitudB({ solicitud: conCeldas, referenciaA: ref }).ok, false)
})

test('la solicitud B: Terra low, contrato compacto y prompt de Laboratorio 2 sin cambios, un mensaje con el PDF, store false', async () => {
  const { ref, luna } = await armar()
  const s = construirSolicitudB({ entrada: construirEntradaB({ luna, referenciaA: ref }), pdf: pdfFalso() })
  assert.equal(s.model, 'gpt-6.1-terra')
  assert.deepEqual(s.reasoning, { effort: 'low' })
  assert.equal(s.store, false)
  assert.equal(s.instructions, INSTRUCCIONES_PROMPT_3)
  assert.equal(s.text.format.strict, true)
  assert.deepEqual(s.text.format.schema, ESQUEMA_RESPUESTA)
  assert.equal(s.input.length, 1)
  assert.equal(s.input[0].content[0].type, 'input_file')
  assert.match(s.input[0].content[0].file_data, /^data:application\/pdf;base64,/)
  assert.equal(huellaSolicitudB(s, pdfFalso()), huellaSolicitudB(structuredClone(s), pdfFalso()), 'huella determinista')
})

test('ejecución simulada: una sola llamada a Terra, métricas, comparación y carpeta nueva sin sobrescribir', async () => {
  const { ref, luna } = await armar()
  const pdf = pdfFalso()
  const entrada = construirEntradaB({ luna, referenciaA: ref })
  const solicitud = construirSolicitudB({ entrada, pdf })
  const preparado = { solicitud, revisable: solicitudRevisable(solicitud, pdf), huella: huellaSolicitudB(solicitud, pdf), entrada, referenciaA: ref, luna, pdf }
  const raiz = mkdtempSync(join(tmpdir(), 'ab-'))
  const cliente = clienteSimulado(responseOk(respuestaB()))
  const { directorio, metricas, comparacion } = await ejecutarAB({ preparado, cliente, tarifa: { entrada: 1, salida: 5 }, raiz })
  assert.equal(cliente.llamadas.length, 1)
  assert.equal(metricas.estado, 'COMPLETADA')
  assert.equal(metricas.modeloCoincide, true)
  assert.equal(metricas.costoEstimadoUsd, 0.0215)
  assert.equal(metricas.costoFacturadoUsd, null)
  assert.equal(metricas.costoTotalEstimadoUsd, 0.022784)
  assert.equal(metricas.referenciaA.tokens.entrada, 11300)
  assert.equal(metricas.estructura.valida, true)
  assert.equal(comparacion.equivalenciaEconomicaDeclarada, false)
  assert.deepEqual(readdirSync(directorio).sort(), ['comparacion.json', 'comparacion.txt', 'metricas.json', 'respuesta-cruda.txt', 'respuesta.json', 'solicitud.json'])
  assert.doesNotMatch(readFileSync(join(directorio, 'solicitud.json'), 'utf8'), /base64,[A-Za-z0-9+/]{8}/)

  const fijo = () => new Date('2026-11-11T12:00:00Z')
  await ejecutarAB({ preparado, cliente: clienteSimulado(responseOk(respuestaB())), tarifa: null, raiz, ahora: fijo })
  await assert.rejects(ejecutarAB({ preparado, cliente: clienteSimulado(responseOk(respuestaB())), tarifa: null, raiz, ahora: fijo }), /EEXIST/)
})

test('error de API o respuesta incompleta quedan registrados sin reintentar y sin comparación', async () => {
  const { ref, luna } = await armar()
  const pdf = pdfFalso()
  const entrada = construirEntradaB({ luna, referenciaA: ref })
  const solicitud = construirSolicitudB({ entrada, pdf })
  const preparado = { solicitud, revisable: solicitud, huella: 'h'.repeat(64), entrada, referenciaA: ref, luna, pdf }
  const raiz = mkdtempSync(join(tmpdir(), 'ab-'))
  const caido = clienteSimulado(null, Object.assign(new Error('429'), { status: 429 }))
  const r = await ejecutarAB({ preparado, cliente: caido, tarifa: null, raiz })
  assert.equal(r.metricas.estado, 'FALLIDA')
  assert.equal(caido.llamadas.length, 1)
  assert.equal(r.comparacion, null)
  const inc = await ejecutarAB({ preparado, cliente: clienteSimulado({ id: 'r', status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, model: 'gpt-6.1-terra', output_text: '{"ver' }), tarifa: null, raiz, ahora: () => new Date('2026-11-11T13:00:00Z') })
  assert.equal(inc.metricas.estado, 'INCOMPLETA')
  assert.equal(existsSync(join(inc.directorio, 'comparacion.json')), false)
})

test('comparación A/B: magnitudes con tolerancias explícitas y campos NO EVALUABLES', () => {
  const A = { version: 'x', renglones: [respuestaLinea(1), respuestaLinea(2), respuestaLinea(3)], observaciones: [] }
  const B = {
    version: 'x',
    renglones: [
      respuestaLinea(1, { cantidadFisica: '6.000', netoLinea: '11988.96', costoUnitarioFisico: '1998.158330' }), // dentro de tolerancia
      respuestaLinea(2, { cantidadFisica: '12', netoLinea: '11988.98', impuestoInterno: null, articuloSesId: 9 }), // neto +0.03, impuesto null, artículo distinto
      respuestaLinea(3, { importesDocumentales: [{ concepto: 'precio', columna: 'P.UNIT', valor: '1.00' }] }),
    ],
    observaciones: [],
  }
  const c = compararAB({ respuestaA: A, respuestaB: B })
  const l1 = c.lineas[0].campos
  assert.equal(l1.cantidadFisica.estado, 'IGUAL')
  assert.equal(l1.netoLinea.estado, 'IGUAL')
  assert.equal(l1.netoLinea.diferencia, '0.01')
  assert.equal(l1.costoUnitarioFisico.estado, 'IGUAL')
  const l2 = c.lineas[1].campos
  assert.equal(l2.articuloSesId.estado, 'DIFERENTE')
  assert.equal(l2.cantidadFisica.estado, 'DIFERENTE')
  assert.equal(l2.netoLinea.estado, 'DIFERENTE')
  assert.equal(l2.impuestoInterno.estado, 'DIFERENTE')
  assert.equal(c.lineas[2].campos.importesDocumentales.estado, 'DIFERENTE')
  for (const l of c.lineas) for (const k of ['cantidadDocumental', 'otrosImpuestos', 'conciliacionDocumental']) assert.equal(l.campos[k].estado, 'NO EVALUABLE')
  assert.deepEqual(c.resumen.lineasConDiferencias, [2, 3])
  assert.equal(c.veredictoCamposEvaluables, 'DIFIERE')
  assert.equal(c.equivalenciaEconomicaDeclarada, false)
  assert.match(textoComparacion(c), /equivalencia económica declarada: NO/)
})

test('comparación A/B: si todo coincide NO declara equivalencia económica; un renglón faltante es diferencia', () => {
  const A = { renglones: [respuestaLinea(1), respuestaLinea(2)], observaciones: [] }
  const igual = compararAB({ respuestaA: A, respuestaB: structuredClone(A) })
  assert.equal(igual.veredictoCamposEvaluables, 'COINCIDE')
  assert.equal(igual.equivalenciaEconomicaDeclarada, false)
  assert.match(igual.motivoSinEquivalencia, /NO EVALUABLES/)
  const faltante = compararAB({ respuestaA: A, respuestaB: { renglones: [respuestaLinea(1)], observaciones: [] } })
  assert.equal(faltante.veredictoCamposEvaluables, 'DIFIERE')
  assert.deepEqual(faltante.lineas[1].presente, { A: true, B: false })
  const ambosNull = compararAB({ respuestaA: { renglones: [respuestaLinea(1, { impuestoInterno: null })] }, respuestaB: { renglones: [respuestaLinea(1, { impuestoInterno: null })] } })
  assert.equal(ambosNull.lineas[0].campos.impuestoInterno.estado, 'IGUAL')
})

test('aislamiento: sin escrituras productivas ni dependencias de base, HFSQL, OCR o laboratorios; resultados fuera del repositorio', () => {
  const fuente = readFileSync(new URL('../scripts/experimentos/abTerraLunaLincoln.mjs', import.meta.url), 'utf8')
  const importaciones = fuente.split('\n').filter((l) => /^import /.test(l)).join('\n')
  assert.doesNotMatch(importaciones, /prisma|windev|hfsql|extractorDocumentoCompras|laboratorio2Service|laboratorioIaInterpretacionService|laboratorioIaPresentacionesService|documentStorage|Router|express/i)
  assert.doesNotMatch(fuente, /SES_DOCUMENT_STORAGE_ROOT|fetch\(|\.(create|update|delete|upsert)\(\{ *data/)
  assert.doesNotMatch(fuente, /writeFile\([^)]*(RUTA_REFERENCIA_A|RUTA_LUNA|RUTA_PDF)/)
  assert.ok(!RAIZ_RESULTADOS_AB.includes('gestionCompras'), 'los resultados van fuera del repositorio')
  assert.notEqual(RAIZ_RESULTADOS_AB, RUTA_LUNA)
  assert.match(RAIZ_RESULTADOS_AB, /ab-terra-luna-lincoln$/)
})

// Evidencia real local (sólo lectura). Se omite si no está disponible en esta máquina.
const hayEvidenciaReal = existsSync(RUTA_PDF) && existsSync(RUTA_REFERENCIA_A) && existsSync(join(RUTA_LUNA, 'extraccion.json'))
test('evidencia real de Lincoln: PDF, Luna y referencia A se verifican y la solicitud B queda limpia', { skip: !hayEvidenciaReal }, async () => {
  const p = await prepararAB()
  assert.equal(p.pdf.sha256, PDF_SHA256)
  assert.equal(p.correspondencia.detalle.length, 11)
  assert.equal(p.entrada.conocidoPorSes.articulosPorRenglon.length, 11)
  assert.equal(p.entrada.confirmadoPorOperador.renglones.length, 11)
  assert.equal(p.auditoria.ok, true)
  assert.equal(p.referenciaA.metricas.costoEstimadoUsd, 0.0242)
  assert.equal(p.referenciaA.metricas.tokens.entrada, 11300)
  assert.equal(p.entrada.observadoEnDocumento.renglones[9].cantidadImpresa, '0.018')
})

test('auditoría de fugas: un dato económico inyectado en instructions o en el texto de entrada se rechaza', async () => {
  const { ref, luna } = await armar()
  const base = construirSolicitudB({ entrada: construirEntradaB({ luna, referenciaA: ref }), pdf: pdfFalso() })
  assert.equal(auditarSolicitudB({ solicitud: base, referenciaA: ref }).ok, true)

  const enInstrucciones = structuredClone(base)
  enInstrucciones.instructions += '\nEjemplo: P.UNIT 14801.17'
  const r1 = auditarSolicitudB({ solicitud: enInstrucciones, referenciaA: ref })
  assert.equal(r1.ok, false)
  assert.ok(r1.errores.some((e) => /14801\.17/.test(e)), r1.errores.join('; '))

  const enTexto = structuredClone(base)
  enTexto.input[0].content[1].text += ' 14801.17'
  const r2 = auditarSolicitudB({ solicitud: enTexto, referenciaA: ref })
  assert.equal(r2.ok, false)
  assert.ok(r2.errores.some((e) => /14801\.17/.test(e)), r2.errores.join('; '))

  // También una estructura de celdas de OCR V2 en las instrucciones, y un valor de la respuesta de A (costo unitario) en cada parte.
  const celdasEnInstrucciones = structuredClone(base)
  celdasEnInstrucciones.instructions += ' {"ordenColumna":4,"valorImpreso":"x"}'
  assert.equal(auditarSolicitudB({ solicitud: celdasEnInstrucciones, referenciaA: ref }).ok, false)
  for (const parte of ['instrucciones', 'texto']) {
    const s = structuredClone(base)
    if (parte === 'instrucciones') s.instructions += ' 1998.158333'
    else s.input[0].content[1].text += ' 1998.158333'
    assert.equal(auditarSolicitudB({ solicitud: s, referenciaA: ref }).ok, false, `valor de A en ${parte}`)
  }
})

test('comparación semántica: mismo importe y columna pero distinto concepto (precio vs bonificación) es DIFERENTE', () => {
  const imp = (concepto) => [{ concepto, columna: 'P.UNIT', valor: '100.00' }]
  const A = { renglones: [respuestaLinea(1, { importesDocumentales: imp('precio') })], observaciones: [] }
  const B = { renglones: [respuestaLinea(1, { importesDocumentales: imp('bonificación') })], observaciones: [] }
  const c = compararAB({ respuestaA: A, respuestaB: B })
  const campo = c.lineas[0].campos.importesDocumentales
  assert.equal(campo.estado, 'DIFERENTE')
  assert.notEqual(c.veredictoCamposEvaluables, 'COINCIDE')
  assert.equal(c.veredictoCamposEvaluables, 'DIFIERE')
  assert.deepEqual(c.resumen.lineasConDiferencias, [1])
  assert.ok(campo.columnas.every((d) => d.estado === 'DIFERENTE'))

  // Mismo concepto con otra grafía (mayúsculas, acento, espacios) sigue siendo IGUAL; mismo concepto con otro importe, DIFERENTE.
  const igual = compararAB({ respuestaA: A, respuestaB: { renglones: [respuestaLinea(1, { importesDocumentales: imp('  PRECIO ') })] } })
  assert.equal(igual.lineas[0].campos.importesDocumentales.estado, 'IGUAL')
  const otroImporte = compararAB({ respuestaA: A, respuestaB: { renglones: [respuestaLinea(1, { importesDocumentales: [{ concepto: 'precio', columna: 'P.UNIT', valor: '100.01' }] })] } })
  assert.equal(otroImporte.lineas[0].campos.importesDocumentales.estado, 'DIFERENTE')
})

test('regresión de normalización: «servicio» vs «ervicio» es DIFERENTE; espacios múltiples en «precio unitario» siguen siendo IGUAL', () => {
  const imp = (concepto) => [{ concepto, columna: 'P.UNIT', valor: '100.00' }]
  const comparar = (a, b) => compararAB({ respuestaA: { renglones: [respuestaLinea(1, { importesDocumentales: imp(a) })] }, respuestaB: { renglones: [respuestaLinea(1, { importesDocumentales: imp(b) })] } }).lineas[0].campos.importesDocumentales.estado
  assert.equal(comparar('servicio', 'ervicio'), 'DIFERENTE')
  assert.equal(comparar('precio unitario', 'precio   unitario'), 'IGUAL')
  assert.equal(comparar('precio unitario', 'precio unitario'), 'IGUAL')
})
