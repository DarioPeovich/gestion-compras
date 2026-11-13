import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { auditarSolicitudB, compararAB, construirEntradaB, construirSolicitudB, ejecutarAB, huellaSolicitudB, solicitudRevisable } from '../scripts/experimentos/abTerraLunaLincoln.mjs'
import {
  PDF_SHA256_BAIDIST, PROMPT_3_SHA256, RAIZ_RESULTADOS_BAIDIST, RUTA_LUNA_BAIDIST, RUTA_PDF_BAIDIST, RUTA_REFERENCIA_A_BAIDIST, cargarLunaBaidist,
  cargarReferenciaABaidist, leerPdfBaidist, prepararBaidist, verificarCorrespondenciaBaidist,
} from '../scripts/experimentos/abTerraLunaBaidist.mjs'

// Sin red, sin OpenAI, sin bases de datos: fixtures sintéticos en carpetas temporales y cliente simulado.
const campo = (valor, estado = 'LEGIBLE') => ({ estado, valor: estado === 'LEGIBLE' ? valor : null, evidencia: null })
const LINEAS = [
  { codigo: '290', desc: 'SERVICIOS LOGISTICOS', cant: '1', clase: 'CONCEPTO', articulo: null },
  { codigo: '10111276', desc: 'LUCKY STRIKE KS 20', cant: '10', clase: 'ARTICULO', articulo: 7703 },
  { codigo: '10189530', desc: 'LUCKY PARIS 20', cant: '10', clase: 'ARTICULO', articulo: 7705 },
  { codigo: '10111348', desc: 'CAMEL BOX 20', cant: '10', clase: 'ARTICULO', articulo: 7693 },
  { codigo: '10136456', desc: 'LUCKY ORIGEN RED BOX 20', cant: '20', clase: 'ARTICULO', articulo: 12629 },
  { codigo: '10200488', desc: 'LUCKY ORIGEN CONVERTIBLE KS 20', descImpresa: 'LUCKY ORIGEN CONVERTIBLE KS\n20', cant: '10', clase: 'ARTICULO', articulo: 12972 },
]
const PRECIOS = ['2081.64', '4707.49', '6132.60', '5610.06', '3472.40', '3187.38']
const TOTALES = ['2518.78', '49260.76', '64188.34', '58714.90', '72647.07', '33338.02']

const respuestaLinea = (n, cambios = {}) => ({
  numeroLinea: n, articuloSesId: LINEAS[n - 1].articulo, cantidadFisica: LINEAS[n - 1].cant, costoUnitarioFisico: '2081.64', netoLinea: '2081.64', impuestoInterno: '0.00',
  importesDocumentales: [{ concepto: 'precio unitario', columna: 'PRECIO', valor: PRECIOS[n - 1] }, { concepto: 'total del renglón', columna: 'TOTAL', valor: TOTALES[n - 1] }],
  explicacion: 'x', incertidumbres: [], ...cambios,
})
const referenciaA = () => ({
  estado: 'COMPLETADA',
  metricas: { modeloUtilizado: 'gpt-6.1-terra', razonamientoUtilizado: 'low', duracionMs: 24357, tokens: { entrada: 9576, salida: 1768, razonamiento: 406, total: 11344 }, costoEstimadoUsd: 0.0184 },
  documento: { pdf: { sha256: PDF_SHA256_BAIDIST } },
  versiones: { pdfSha256: PDF_SHA256_BAIDIST, instruccionesSha256: PROMPT_3_SHA256 },
  matching: LINEAS.map((l, i) => ({ l, n: i + 1 })).filter(({ l }) => l.articulo != null).map(({ n }) => ({ numeroLinea: n, articuloSesId: LINEAS[n - 1].articulo, packCompraConfirmadoRevision: '1.000000' })),
  entrada: {
    version: 'LABORATORIO_IA_ENTRADA_2',
    observadoEnDocumento: {
      comprobante: { total: '280667.88' },
      renglones: LINEAS.map((l, i) => ({
        numeroLinea: i + 1, codigoImpreso: l.codigo, descripcionImpresa: l.descImpresa ?? l.desc, cantidadImpresa: l.cant, unidadImpresa: null,
        celdas: [{ ordenColumna: 1, valorImpreso: l.codigo }, { ordenColumna: 5, valorImpreso: PRECIOS[i], valorNumerico: PRECIOS[i] }, { ordenColumna: 9, valorImpreso: TOTALES[i], valorNumerico: TOTALES[i] }],
      })),
      pie: { totales: [{ valorImpreso: '280667.88' }], iva: [{ importe: '12762.83' }], conceptos: [], apariciones: [] },
    },
    conocidoPorSes: { articulosPorRenglon: LINEAS.map((l, i) => (l.articulo == null ? { numeroLinea: i + 1, articuloSesId: null, origenAsociacion: null, maestro: null } : { numeroLinea: i + 1, articuloSesId: l.articulo, origenAsociacion: 'CORRECCION_OPERADOR', maestro: { procedencia: 'MAESTRO_SES', disponible: true, descripcion: `ART ${i + 1}`, alicuotaIva: '21' } })) },
    confirmadoPorOperador: { origen: 'PANTALLA_LABORATORIO_2', documentoId: 'doc', renglones: LINEAS.map((l, i) => ({ l, n: i + 1 })).filter(({ l }) => l.articulo != null).map(({ n }) => ({ numeroLinea: n, articuloSesId: LINEAS[n - 1].articulo, modoFacturacion: null, unidadesPorPackConfirmadas: null, packCompraConfirmadoRevision: '1.000000' })) },
  },
  respuestaOriginal: { json: { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', renglones: LINEAS.map((_, i) => respuestaLinea(i + 1)), observaciones: [] } },
})
const lunaJson = () => ({
  proveedor: { razonSocial: campo('BAI - EXPORT SA'), cuit: campo('30-71531068-2') },
  comprobante: { tipo: campo('FACTURA A'), puntoVenta: campo('0013'), numero: campo('00044198') },
  renglones: LINEAS.map((l, i) => ({ orden: i + 1, codigo: campo(l.codigo), descripcion: campo(l.desc), cantidad: campo(l.cant), unidad: campo(null, 'AUSENTE'), clasificacion: l.clase })),
})
const escribirLuna = (modificar = (j) => j) => {
  const dir = mkdtempSync(join(tmpdir(), 'luna-b-'))
  writeFileSync(join(dir, 'metricas.json'), JSON.stringify({ estado: 'COMPLETADA', modeloUtilizado: 'gpt-6-luna', sha256: PDF_SHA256_BAIDIST, costoEstimadoUsd: 0.000976 }))
  writeFileSync(join(dir, 'extraccion.json'), JSON.stringify(modificar(lunaJson())))
  return dir
}
const escribirA = (a) => { const dir = mkdtempSync(join(tmpdir(), 'refa-b-')); const ruta = join(dir, 'a.json'); writeFileSync(ruta, JSON.stringify(a)); return ruta }
const pdfFalso = () => ({ sha256: PDF_SHA256_BAIDIST, tamanoBytes: 12, bytes: Buffer.from('%PDF-1.4 fake') })
const armar = async ({ modificarLuna, modificarA = (a) => a } = {}) => {
  const a = modificarA(referenciaA())
  return { a, ref: await cargarReferenciaABaidist(escribirA(a)), luna: await cargarLunaBaidist(escribirLuna(modificarLuna)) }
}
const clienteSimulado = (response) => { const llamadas = []; return { llamadas, responses: { create: async (s) => { llamadas.push(s); return response } } } }

test('identidad del PDF de Baidist: se rechaza otro archivo', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pdf-b-'))
  const ruta = join(dir, 'otro.pdf')
  writeFileSync(ruta, '%PDF-1.4 otro')
  await assert.rejects(leerPdfBaidist(ruta), /no es el de Baidist/)
})

test('los 6 renglones coinciden con A (orden, código, descripción con salto de línea, cantidad, clasificación)', async () => {
  const { ref, luna } = await armar()
  const c = verificarCorrespondenciaBaidist({ luna, referenciaA: ref })
  assert.equal(c.ok, true, c.errores.join('; '))
  assert.deepEqual(c.detalle.map((d) => d.clasificacion), ['CONCEPTO', 'ARTICULO', 'ARTICULO', 'ARTICULO', 'ARTICULO', 'ARTICULO'])
})

test('discrepancias de identidad o de clasificación detienen la preparación', async () => {
  const casos = [
    [{ modificarLuna: (j) => { j.renglones[2].codigo.valor = '999'; return j } }, /código 999/],
    [{ modificarLuna: (j) => { j.renglones[3].descripcion.valor = 'OTRA COSA'; return j } }, /descripción "OTRA COSA"/],
    [{ modificarLuna: (j) => { j.renglones[4].cantidad.valor = '200'; return j } }, /cantidad 200/],
    [{ modificarLuna: (j) => { j.renglones[0].clasificacion = 'ARTICULO'; return j } }, /ARTICULO sin artículo SES/],
    [{ modificarLuna: (j) => { j.renglones[1].clasificacion = 'CONCEPTO'; return j } }, /CONCEPTO con artículo SES/],
    [{ modificarLuna: (j) => { j.renglones[1].clasificacion = 'INCIERTA'; return j } }, /clasificación INCIERTA/],
    [{ modificarA: (a) => { a.entrada.conocidoPorSes.articulosPorRenglon[0].articuloSesId = 555; return a } }, /CONCEPTO con artículo SES/],
  ]
  for (const [opciones, patron] of casos) {
    const { ref, luna } = await armar(opciones)
    const c = verificarCorrespondenciaBaidist({ luna, referenciaA: ref })
    assert.equal(c.ok, false, String(patron))
    assert.ok(c.errores.some((e) => patron.test(e)), `${patron}: ${c.errores.join('; ')}`)
  }
})

test('fuentes inválidas: referencia A que no es Terra low con PROMPT_3 o Luna de otro PDF se rechazan al cargar', async () => {
  const a = referenciaA()
  a.metricas.modeloUtilizado = 'gpt-6-astra'
  await assert.rejects(cargarReferenciaABaidist(escribirA(a)), /no es Terra low/)
  const b = referenciaA()
  b.versiones.instruccionesSha256 = 'x'
  await assert.rejects(cargarReferenciaABaidist(escribirA(b)), /PROMPT_3/)
  const dir = escribirLuna()
  writeFileSync(join(dir, 'metricas.json'), JSON.stringify({ estado: 'COMPLETADA', modeloUtilizado: 'gpt-6-luna', sha256: 'f'.repeat(64) }))
  await assert.rejects(cargarLunaBaidist(dir), /otro PDF/)
})

test('el CONCEPTO conserva su clasificación y no recibe artículo SES ni PackCompra; los 5 artículos y PackCompra se copian de A', async () => {
  const { a, ref, luna } = await armar()
  const entrada = construirEntradaB({ luna, referenciaA: ref })
  const servicio = entrada.observadoEnDocumento.renglones[0]
  assert.equal(servicio.clasificacion, 'CONCEPTO')
  assert.equal(servicio.descripcionImpresa, 'SERVICIOS LOGISTICOS')
  assert.deepEqual(entrada.conocidoPorSes.articulosPorRenglon[0], { numeroLinea: 1, articuloSesId: null, origenAsociacion: null, maestro: null })
  assert.equal(entrada.confirmadoPorOperador.renglones.some((r) => r.numeroLinea === 1), false)
  assert.deepEqual(entrada.conocidoPorSes, a.entrada.conocidoPorSes)
  assert.deepEqual(entrada.confirmadoPorOperador, a.entrada.confirmadoPorOperador)
  assert.equal(entrada.confirmadoPorOperador.renglones.length, 5)
  assert.deepEqual(entrada.observadoEnDocumento.renglones.map((r) => r.clasificacion), ['CONCEPTO', 'ARTICULO', 'ARTICULO', 'ARTICULO', 'ARTICULO', 'ARTICULO'])
})

test('la solicitud B: Terra low, un mensaje con el PDF, sin OCR V2 económico ni valores de A; fugas en instrucciones o texto se rechazan', async () => {
  const { ref, luna } = await armar()
  const s = construirSolicitudB({ entrada: construirEntradaB({ luna, referenciaA: ref }), pdf: pdfFalso() })
  assert.equal(s.model, 'gpt-6.1-terra')
  assert.deepEqual(s.reasoning, { effort: 'low' })
  assert.equal(s.store, false)
  assert.equal(s.input.length, 1)
  assert.equal(s.input[0].content[0].type, 'input_file')
  const texto = s.input[0].content[1].text
  for (const prohibido of [...PRECIOS, ...TOTALES, '280667.88', '12762.83', '"celdas"', 'ordenColumna', 'valorImpreso', 'valorNumerico', 'precio unitario', 'importesDocumentales']) assert.equal(texto.includes(prohibido), false, prohibido)
  assert.deepEqual(auditarSolicitudB({ solicitud: s, referenciaA: ref }), { ok: true, errores: [] })

  const enInstrucciones = structuredClone(s)
  enInstrucciones.instructions += ' P.UNIT 4707.49'
  assert.equal(auditarSolicitudB({ solicitud: enInstrucciones, referenciaA: ref }).ok, false)
  const enTexto = structuredClone(s)
  enTexto.input[0].content[1].text += ' 4707.49'
  assert.equal(auditarSolicitudB({ solicitud: enTexto, referenciaA: ref }).ok, false)
})

test('ejecución simulada: una sola llamada, comparación, sin sobrescribir; error de API sin reintento', async () => {
  const { ref, luna } = await armar()
  const pdf = pdfFalso()
  const entrada = construirEntradaB({ luna, referenciaA: ref })
  const solicitud = construirSolicitudB({ entrada, pdf })
  const preparado = { solicitud, revisable: solicitudRevisable(solicitud, pdf), huella: huellaSolicitudB(solicitud, pdf), entrada, referenciaA: ref, luna, pdf }
  const raiz = mkdtempSync(join(tmpdir(), 'ab-b-'))
  const json = { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', renglones: LINEAS.map((_, i) => respuestaLinea(i + 1)), observaciones: [] }
  const cliente = clienteSimulado({ id: 'r', status: 'completed', model: 'gpt-6.1-terra', reasoning: { effort: 'low' }, output_text: JSON.stringify(json), usage: { input_tokens: 9000, output_tokens: 1800, output_tokens_details: { reasoning_tokens: 400 } } })
  const { directorio, metricas, comparacion } = await ejecutarAB({ preparado, cliente, tarifa: { entrada: 1, salida: 5 }, raiz })
  assert.equal(cliente.llamadas.length, 1)
  assert.equal(metricas.estado, 'COMPLETADA')
  assert.equal(metricas.estructura.valida, true)
  assert.equal(metricas.estructura.cobertura.completa, true)
  assert.equal(comparacion.lineas.length, 6)
  assert.equal(comparacion.lineas[0].campos.articuloSesId.estado, 'IGUAL', 'null = null para el CONCEPTO')
  assert.equal(comparacion.equivalenciaEconomicaDeclarada, false)
  assert.deepEqual(readdirSync(directorio).sort(), ['comparacion.json', 'comparacion.txt', 'metricas.json', 'respuesta-cruda.txt', 'respuesta.json', 'solicitud.json'])
  const fijo = () => new Date('2026-11-11T12:00:00Z')
  await ejecutarAB({ preparado, cliente: clienteSimulado({ status: 'incomplete', model: 'gpt-6.1-terra', output_text: '{' }), tarifa: null, raiz, ahora: fijo })
  await assert.rejects(ejecutarAB({ preparado, cliente: clienteSimulado(null), tarifa: null, raiz, ahora: fijo }), /EEXIST/)
  const caido = { llamadas: [], responses: { create: async () => { caido.llamadas.push(1); throw Object.assign(new Error('429'), { status: 429 }) } } }
  const r = await ejecutarAB({ preparado, cliente: caido, tarifa: null, raiz, ahora: () => new Date('2026-11-11T13:00:00Z') })
  assert.equal(r.metricas.estado, 'FALLIDA')
  assert.equal(caido.llamadas.length, 1)
})

test('comparación: el servicio sin artículo se compara null = null; concepto distinto en el mismo importe es DIFERENTE', () => {
  const A = { renglones: [respuestaLinea(1), respuestaLinea(2)], observaciones: [] }
  const B = { renglones: [respuestaLinea(1, { articuloSesId: 999 }), respuestaLinea(2, { importesDocumentales: [{ concepto: 'bonificación', columna: 'PRECIO', valor: PRECIOS[1] }, { concepto: 'total del renglón', columna: 'TOTAL', valor: TOTALES[1] }] })], observaciones: [] }
  const c = compararAB({ respuestaA: A, respuestaB: B })
  assert.equal(c.lineas[0].campos.articuloSesId.estado, 'DIFERENTE', 'inventar un artículo para el concepto se detecta')
  assert.equal(c.lineas[1].campos.importesDocumentales.estado, 'DIFERENTE')
  assert.equal(c.veredictoCamposEvaluables, 'DIFIERE')
})

test('aislamiento: no modifica el experimento de Lincoln ni escribe fuera de su carpeta de resultados', () => {
  const fuente = readFileSync(new URL('../scripts/experimentos/abTerraLunaBaidist.mjs', import.meta.url), 'utf8')
  const importaciones = fuente.split('\n').filter((l) => /^import /.test(l)).join('\n')
  assert.doesNotMatch(importaciones, /prisma|windev|hfsql|extractorDocumentoCompras|laboratorio2Service|laboratorioIaInterpretacionService|laboratorioIaPresentacionesService|documentStorage|Router|express/i)
  assert.doesNotMatch(fuente, /SES_DOCUMENT_STORAGE_ROOT|fetch\(/)
  assert.doesNotMatch(fuente, /writeFile\([^)]*(RUTA_REFERENCIA_A_BAIDIST|RUTA_LUNA_BAIDIST|RUTA_PDF_BAIDIST)/)
  assert.ok(!RAIZ_RESULTADOS_BAIDIST.includes('gestionCompras'))
  assert.match(RAIZ_RESULTADOS_BAIDIST, /ab-terra-luna-baidist$/)
})

const hayEvidenciaReal = existsSync(RUTA_PDF_BAIDIST) && existsSync(RUTA_REFERENCIA_A_BAIDIST) && existsSync(join(RUTA_LUNA_BAIDIST, 'extraccion.json'))
test('evidencia real de Baidist: PDF, Luna y referencia A se verifican y la solicitud B queda limpia', { skip: !hayEvidenciaReal }, async () => {
  const p = await prepararBaidist()
  assert.equal(p.pdf.sha256, PDF_SHA256_BAIDIST)
  assert.equal(p.correspondencia.detalle.length, 6)
  assert.equal(p.entrada.conocidoPorSes.articulosPorRenglon.filter((a) => a.articuloSesId != null).length, 5)
  assert.equal(p.entrada.confirmadoPorOperador.renglones.length, 5)
  assert.equal(p.entrada.observadoEnDocumento.renglones[0].clasificacion, 'CONCEPTO')
  assert.equal(p.auditoria.ok, true)
  assert.equal(p.referenciaA.metricas.costoEstimadoUsd, 0.0184)
  assert.match(p.huella, /^[0-9a-f]{64}$/)
})
