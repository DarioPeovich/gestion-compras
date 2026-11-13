import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { auditarSolicitudB, compararAB, construirEntradaB, construirSolicitudB, huellaSolicitudB, solicitudRevisable } from '../scripts/experimentos/abTerraLunaLincoln.mjs'
import { PROMPT_3_SHA256 } from '../scripts/experimentos/abTerraLunaBaidist.mjs'
import {
  PDF_SHA256_TRAFIGURA, RAIZ_RESULTADOS_TRAFIGURA, RUTA_LUNA_TRAFIGURA, RUTA_PDF_TRAFIGURA, RUTA_REFERENCIA_A_TRAFIGURA, auditarSolicitudTrafigura,
  cargarLunaTrafigura, cargarReferenciaATrafigura, ejecutarTrafigura, encabezadosEconomicos, exigirHuellaConfirmada, leerPdfTrafigura, numeroImpreso, prepararTrafigura,
  verificarCorrespondenciaTrafigura,
} from '../scripts/experimentos/abTerraLunaTrafigura.mjs'

// Sin red, sin OpenAI, sin bases de datos: fixtures sintéticos en carpetas temporales y cliente simulado.
const sha = (t) => createHash('sha256').update(t).digest('hex')
const campo = (valor, estado = 'LEGIBLE') => ({ estado, valor: estado === 'LEGIBLE' ? valor : null, evidencia: null })
const LINEAS = [
  { desc: 'Flete Zona 5', luna: '45.772,000', a: '45772.000', unidad: 'KM', clase: 'CONCEPTO', articulo: null },
  { desc: 'ION Puma Diesel B10', luna: '7.005,000', a: '7005.000', unidad: 'LT', clase: 'ARTICULO', articulo: 6 },
  { desc: 'Puma Diesel Gr.2 (BD) B10', luna: '28.727,000', a: '28727.000', unidad: 'LT', clase: 'ARTICULO', articulo: 3 },
  { desc: 'Puma Super E15', luna: '10.040,000', a: '10040.000', unidad: 'LT', clase: 'ARTICULO', articulo: 1 },
]
// Valores económicos sintéticos (impresos en formato argentino y numéricos) que NUNCA deben viajar en la solicitud B.
const PRECIO_IMPRESO = ['60,400', '1.409,687', '1.283,095', '1.129,134']
const NETO_IMPRESO = ['2.764.628,80', '9.874.857,44', '36.859.461,45', '11.336.505,36']
const NETO_NUM = ['2764628.80', '9874857.44', '36859461.45', '11336505.36']
const ITC_NUM = ['0.00', '1854370.61', '7604640.17', '3308661.92']

const respuestaLinea = (n, cambios = {}) => ({
  numeroLinea: n, articuloSesId: LINEAS[n - 1].articulo, cantidadFisica: n === 1 ? null : LINEAS[n - 1].a.replace('.000', ''), costoUnitarioFisico: n === 1 ? null : '1409.687', netoLinea: NETO_NUM[n - 1], impuestoInterno: n === 1 ? null : '2065725.47',
  importesDocumentales: [
    { concepto: 'neto del renglón', columna: 'IMPORTE', valor: NETO_NUM[n - 1] },
    { concepto: 'ITC', columna: 'ITC', valor: ITC_NUM[n - 1] },
  ],
  explicacion: 'x', incertidumbres: [], ...cambios,
})
const referenciaA = () => ({
  estado: 'COMPLETADA',
  metricas: { modeloUtilizado: 'gpt-6.1-terra', razonamientoUtilizado: 'low', duracionMs: 23080, tokens: { entrada: 7493, salida: 1750, razonamiento: 650, total: 9243 }, costoEstimadoUsd: 0.0162 },
  documento: { comprobante: { puntoVenta: 1111, numero: 197635 }, proveedorImpreso: { razonSocial: 'Trafigura Argentina S.A.', cuit: '30700834979' }, pdf: { sha256: PDF_SHA256_TRAFIGURA } },
  versiones: { pdfSha256: PDF_SHA256_TRAFIGURA, instruccionesSha256: PROMPT_3_SHA256 },
  matching: LINEAS.map((l, i) => ({ l, n: i + 1 })).filter(({ l }) => l.articulo != null).map(({ n }) => ({ numeroLinea: n, articuloSesId: LINEAS[n - 1].articulo, packCompraConfirmadoRevision: '1.000000' })),
  entrada: {
    version: 'LABORATORIO_IA_ENTRADA_2',
    observadoEnDocumento: {
      comprobante: { total: '90205407.17' },
      columnas: [
        { ordenColumna: 1, encabezadoImpreso: 'DESCRIPCIÓN', columnaEconomica: false }, { ordenColumna: 2, encabezadoImpreso: 'CANT/UNI', columnaEconomica: false },
        { ordenColumna: 3, encabezadoImpreso: 'PRECIO/UNI', columnaEconomica: true }, { ordenColumna: 4, encabezadoImpreso: 'IMPORTE', columnaEconomica: true }, { ordenColumna: 5, encabezadoImpreso: '%IVA', columnaEconomica: true }, { ordenColumna: 6, encabezadoImpreso: 'IVA', columnaEconomica: true },
        { ordenColumna: 7, encabezadoImpreso: 'ITC', columnaEconomica: true }, { ordenColumna: 8, encabezadoImpreso: 'IDC', columnaEconomica: true },
      ],
      renglones: LINEAS.map((l, i) => ({
        numeroLinea: i + 1, codigoImpreso: null, descripcionImpresa: l.desc, cantidadImpresa: l.a, unidadImpresa: l.unidad,
        celdas: [
          { ordenColumna: 1, valorImpreso: l.desc, valorNumerico: null },
          { ordenColumna: 2, valorImpreso: `${l.luna} ${l.unidad}`, valorNumerico: l.a },
          { ordenColumna: 3, valorImpreso: PRECIO_IMPRESO[i], valorNumerico: PRECIO_IMPRESO[i].replace('.', '').replace(',', '.') },
          { ordenColumna: 4, valorImpreso: NETO_IMPRESO[i], valorNumerico: NETO_NUM[i] },
          { ordenColumna: 7, valorImpreso: ITC_NUM[i].replace('.', ','), valorNumerico: ITC_NUM[i] },
        ],
      })),
      pie: { totales: { total: '90205407.17', iva: '12775445.14' }, iva: [], conceptos: [], apariciones: [] },
    },
    conocidoPorSes: { articulosPorRenglon: LINEAS.map((l, i) => (l.articulo == null ? { numeroLinea: i + 1, articuloSesId: null, origenAsociacion: null, maestro: null } : { numeroLinea: i + 1, articuloSesId: l.articulo, origenAsociacion: 'CORRECCION_OPERADOR', maestro: { procedencia: 'MAESTRO_SES', disponible: true, descripcion: `ART ${i + 1}`, esCombustible: true, alicuotaIva: '21' } })) },
    confirmadoPorOperador: { origen: 'PANTALLA_LABORATORIO_2', documentoId: 'doc', renglones: LINEAS.map((l, i) => ({ l, n: i + 1 })).filter(({ l }) => l.articulo != null).map(({ n }) => ({ numeroLinea: n, articuloSesId: LINEAS[n - 1].articulo, modoFacturacion: null, unidadesPorPackConfirmadas: null, packCompraConfirmadoRevision: '1.000000' })) },
  },
  respuestaOriginal: { json: { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', renglones: LINEAS.map((_, i) => respuestaLinea(i + 1)), observaciones: [] } },
})
const lunaJson = () => ({
  proveedor: { razonSocial: campo('Trafigura Argentina S.A.'), cuit: campo('30700834979') },
  comprobante: { tipo: campo('Facturas A'), puntoVenta: campo('01111'), numero: campo('00197635') },
  renglones: LINEAS.map((l, i) => ({ orden: i + 1, codigo: campo(null, 'AUSENTE'), descripcion: campo(l.desc), cantidad: campo(l.luna), unidad: campo(l.unidad), clasificacion: l.clase })),
})
const escribirLuna = (modificar = (j) => j) => {
  const dir = mkdtempSync(join(tmpdir(), 'luna-t-'))
  const contenido = JSON.stringify(modificar(lunaJson()))
  writeFileSync(join(dir, 'metricas.json'), JSON.stringify({ estado: 'COMPLETADA', modeloUtilizado: 'gpt-6-luna', sha256: PDF_SHA256_TRAFIGURA, costoEstimadoUsd: 0.000885 }))
  writeFileSync(join(dir, 'extraccion.json'), contenido)
  return { dir, sha: sha(contenido) }
}
const escribirA = (a) => { const dir = mkdtempSync(join(tmpdir(), 'refa-t-')); const ruta = join(dir, 'a.json'); const contenido = JSON.stringify(a); writeFileSync(ruta, contenido); return { ruta, sha: sha(contenido) } }
const armar = async ({ modificarLuna, modificarA = (a) => a } = {}) => {
  const a = modificarA(referenciaA())
  const fa = escribirA(a)
  const fl = escribirLuna(modificarLuna)
  return { a, ref: await cargarReferenciaATrafigura(fa.ruta, { sha256Esperado: fa.sha }), luna: await cargarLunaTrafigura(fl.dir, { sha256Esperado: fl.sha }), fa, fl }
}
const pdfFalso = () => ({ sha256: PDF_SHA256_TRAFIGURA, tamanoBytes: 12, bytes: Buffer.from('%PDF-1.4 fake') })
const clienteSimulado = (response) => { const llamadas = []; return { llamadas, responses: { create: async (s) => { llamadas.push(s); return response } } } }
const preparar = async () => {
  const { ref, luna } = await armar()
  const pdf = pdfFalso()
  const entrada = construirEntradaB({ luna, referenciaA: ref })
  const solicitud = construirSolicitudB({ entrada, pdf })
  return { ref, luna, pdf, entrada, solicitud, preparado: { solicitud, revisable: solicitudRevisable(solicitud, pdf), huella: huellaSolicitudB(solicitud, pdf), entrada, referenciaA: ref, luna, pdf } }
}

test('1. identidad documental: PDF, extracción Luna y referencia A con SHA-256 fijo; cualquier cambio se rechaza', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pdf-t-'))
  const ruta = join(dir, 'otro.pdf')
  writeFileSync(ruta, '%PDF-1.4 otro')
  await assert.rejects(leerPdfTrafigura(ruta), /no es el de Trafigura/)
  const { fa, fl } = await armar()
  await assert.rejects(cargarLunaTrafigura(fl.dir, { sha256Esperado: 'f'.repeat(64) }), /Luna cambió/)
  await assert.rejects(cargarReferenciaATrafigura(fa.ruta, { sha256Esperado: 'f'.repeat(64) }), /referencia A cambió/)
  const o = escribirLuna()
  writeFileSync(join(o.dir, 'metricas.json'), JSON.stringify({ estado: 'COMPLETADA', modeloUtilizado: 'gpt-6-luna', sha256: 'f'.repeat(64) }))
  await assert.rejects(cargarLunaTrafigura(o.dir, { sha256Esperado: o.sha }), /otro PDF/)
  const noTerra = referenciaA(); noTerra.metricas.modeloUtilizado = 'gpt-6-astra'; const f2 = escribirA(noTerra)
  await assert.rejects(cargarReferenciaATrafigura(f2.ruta, { sha256Esperado: f2.sha }), /no es Terra low/)
})

test('2. los 4 renglones de Luna coinciden con A: orden, código ausente, descripción, cantidad (formato argentino), unidad y clasificación', async () => {
  const { ref, luna } = await armar()
  const c = verificarCorrespondenciaTrafigura({ luna, referenciaA: ref })
  assert.equal(c.ok, true, c.errores.join('; '))
  assert.deepEqual(c.detalle.map((d) => d.clasificacion), ['CONCEPTO', 'ARTICULO', 'ARTICULO', 'ARTICULO'])
  assert.equal(numeroImpreso('45.772,000', '45772.000').toFixed(3), '45772.000')
  assert.equal(numeroImpreso('45772.000', '45772.000').toFixed(3), '45772.000')
  assert.equal(numeroImpreso('45.772', '45772.000'), null, 'sin coma ni igualdad exacta no se interpreta')

  const casos = [
    [{ modificarLuna: (j) => { j.renglones[1].cantidad.valor = '7.050,000'; return j } }, /cantidad 7\.050,000/],
    [{ modificarLuna: (j) => { j.renglones[2].descripcion.valor = 'Otra'; return j } }, /descripción "Otra"/],
    [{ modificarLuna: (j) => { j.renglones[3].unidad.valor = 'KG'; return j } }, /unidad KG/],
    [{ modificarLuna: (j) => { j.renglones[1].codigo = campo('123'); return j } }, /código 123/],
    [{ modificarLuna: (j) => { j.proveedor.cuit.valor = '30111111111'; return j } }, /CUIT/],
    [{ modificarLuna: (j) => { j.comprobante.numero.valor = '00000001'; return j } }, /comprobante/],
    [{ modificarLuna: (j) => { j.renglones[0].clasificacion = 'ARTICULO'; return j } }, /ARTICULO sin artículo SES/],
  ]
  for (const [opciones, patron] of casos) {
    const r = await armar(opciones)
    const v = verificarCorrespondenciaTrafigura({ luna: r.luna, referenciaA: r.ref })
    assert.equal(v.ok, false, String(patron))
    assert.ok(v.errores.some((e) => patron.test(e)), `${patron}: ${v.errores.join('; ')}`)
  }
})

test('3-4. matching SES y PackCompra de A se copian sin cambios, renglón por renglón (3 artículos, 3 packs)', async () => {
  const { entrada } = await preparar()
  const a = referenciaA()
  assert.deepEqual(entrada.conocidoPorSes, a.entrada.conocidoPorSes)
  assert.deepEqual(entrada.confirmadoPorOperador, a.entrada.confirmadoPorOperador)
  assert.deepEqual(entrada.conocidoPorSes.articulosPorRenglon.map((r) => r.articuloSesId), [null, 6, 3, 1])
  assert.deepEqual(entrada.confirmadoPorOperador.renglones.map((r) => [r.numeroLinea, r.articuloSesId, r.packCompraConfirmadoRevision]), [[2, 6, '1.000000'], [3, 3, '1.000000'], [4, 1, '1.000000']])
})

test('5. el flete conserva CONCEPTO, sin artículo SES ni PackCompra, y la cantidad literal de Luna', async () => {
  const { entrada } = await preparar()
  const flete = entrada.observadoEnDocumento.renglones[0]
  assert.equal(flete.clasificacion, 'CONCEPTO')
  assert.equal(flete.descripcionImpresa, 'Flete Zona 5')
  assert.equal(flete.cantidadImpresa, '45.772,000', 'transcripción literal, sin interpretar')
  assert.equal(flete.unidadImpresa, 'KM')
  assert.equal(flete.codigoImpreso, null)
  assert.deepEqual(entrada.conocidoPorSes.articulosPorRenglon[0], { numeroLinea: 1, articuloSesId: null, origenAsociacion: null, maestro: null })
  assert.equal(entrada.confirmadoPorOperador.renglones.some((r) => r.numeroLinea === 1), false)
})

test('6-7. la solicitud B no contiene OCR V2 económico ni resultados de A; las fugas en instrucciones o texto se rechazan', async () => {
  const { ref, solicitud } = await preparar()
  assert.equal(solicitud.model, 'gpt-6.1-terra')
  assert.deepEqual(solicitud.reasoning, { effort: 'low' })
  assert.equal(solicitud.store, false)
  assert.equal(solicitud.input.length, 1)
  const texto = solicitud.input[0].content[1].text
  for (const prohibido of [...PRECIO_IMPRESO, ...NETO_IMPRESO, ...NETO_NUM, '90205407.17', '12775445.14', '1854370.61', '"celdas"', 'ordenColumna', 'valorImpreso', 'importesDocumentales', 'neto del renglón']) assert.equal(texto.includes(prohibido), false, prohibido)
  assert.deepEqual(auditarSolicitudTrafigura({ solicitud, referenciaA: ref }), { ok: true, errores: [] })

  const fugas = [
    ['instrucciones', (s) => { s.instructions += ' IMPORTE 9874857.44' }],
    ['texto', (s) => { s.input[0].content[1].text += ' 9874857.44' }],
    ['instrucciones (formato impreso, columna 3)', (s) => { s.instructions += ' PRECIO/UNI 1.409,687' }],
    ['texto (formato impreso, columna 4)', (s) => { s.input[0].content[1].text += ' 9.874.857,44' }],
    ['texto (valor de A: ITC)', (s) => { s.input[0].content[1].text += ' 7604640.17' }],
  ]
  for (const [donde, inyectar] of fugas) {
    const s = structuredClone(solicitud)
    inyectar(s)
    assert.equal(auditarSolicitudTrafigura({ solicitud: s, referenciaA: ref }).ok, false, `fuga en ${donde}`)
  }
  // La auditoría base de Lincoln sola NO ve las columnas 3 con formato argentino: el refuerzo de Trafigura sí.
  const s3 = structuredClone(solicitud)
  s3.input[0].content[1].text += ' 1.409,687'
  assert.equal(auditarSolicitudB({ solicitud: s3, referenciaA: ref }).ok, true)
  assert.equal(auditarSolicitudTrafigura({ solicitud: s3, referenciaA: ref }).ok, false)
})

test('8. una huella incorrecta no ejecuta nada: ni llamada ni carpeta de resultados', async () => {
  const { preparado } = await preparar()
  const raiz = mkdtempSync(join(tmpdir(), 'ab-t-'))
  const cliente = clienteSimulado({ status: 'completed' })
  for (const mala of [undefined, null, '', 'abc', preparado.huella.toUpperCase(), `${preparado.huella}0`]) {
    await assert.rejects(ejecutarTrafigura({ preparado, huellaConfirmada: mala, cliente, tarifa: null, raiz }), /no es la de la solicitud actual/)
  }
  assert.equal(cliente.llamadas.length, 0)
  assert.deepEqual(readdirSync(raiz), [])
  assert.doesNotThrow(() => exigirHuellaConfirmada(preparado.huella, preparado.huella))
  assert.throws(() => exigirHuellaConfirmada('x', preparado.huella))
})

test('9. comparación económica: tolerancias existentes, concepto distinto DIFERENTE, flete con nulos y campos NO EVALUABLES', () => {
  const A = { renglones: [respuestaLinea(1), respuestaLinea(2), respuestaLinea(3)], observaciones: [] }
  const B = {
    renglones: [
      respuestaLinea(1),
      respuestaLinea(2, { netoLinea: '9874857.45', impuestoInterno: '2065725.50', costoUnitarioFisico: '1409.687' }), // neto +0.01 (dentro), impuesto +0.03 (fuera)
      respuestaLinea(3, { importesDocumentales: [{ concepto: 'impuesto interno', columna: 'IMPORTE', valor: NETO_NUM[2] }, { concepto: 'ITC', columna: 'ITC', valor: ITC_NUM[2] }] }),
    ],
    observaciones: [],
  }
  const c = compararAB({ respuestaA: A, respuestaB: B })
  const [l1, l2, l3] = c.lineas.map((l) => l.campos)
  assert.equal(l1.articuloSesId.estado, 'IGUAL')
  assert.equal(l1.cantidadFisica.estado, 'IGUAL', 'null = null para el flete')
  assert.equal(l1.importesDocumentales.estado, 'IGUAL')
  assert.equal(l2.netoLinea.estado, 'IGUAL')
  assert.equal(l2.impuestoInterno.estado, 'DIFERENTE')
  assert.equal(l3.importesDocumentales.estado, 'DIFERENTE', 'mismo importe y columna pero concepto distinto')
  for (const l of [l1, l2, l3]) for (const k of ['cantidadDocumental', 'otrosImpuestos', 'conciliacionDocumental']) assert.equal(l[k].estado, 'NO EVALUABLE')
  assert.equal(c.veredictoCamposEvaluables, 'DIFIERE')
  assert.equal(c.equivalenciaEconomicaDeclarada, false)
})

test('10. persistencia aislada: una llamada, carpeta nueva, sin sobrescribir, sin tocar las fuentes', async () => {
  const { preparado, ref, luna } = await preparar()
  const raiz = mkdtempSync(join(tmpdir(), 'ab-t-'))
  const antes = [sha(JSON.stringify(ref)), sha(JSON.stringify(luna.extraccion))]
  const json = { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', renglones: LINEAS.map((_, i) => respuestaLinea(i + 1)), observaciones: [] }
  const cliente = clienteSimulado({ id: 'r', status: 'completed', model: 'gpt-6.1-terra', reasoning: { effort: 'low' }, output_text: JSON.stringify(json), usage: { input_tokens: 7500, output_tokens: 1800, output_tokens_details: { reasoning_tokens: 600 } } })
  const { directorio, metricas, comparacion } = await ejecutarTrafigura({ preparado, huellaConfirmada: preparado.huella, cliente, tarifa: { entrada: 1, salida: 5 }, raiz })
  assert.equal(cliente.llamadas.length, 1)
  assert.equal(directorio.startsWith(raiz), true)
  assert.equal(metricas.estado, 'COMPLETADA')
  assert.equal(metricas.estructura.valida, true)
  assert.equal(metricas.estructura.cobertura.completa, true)
  assert.equal(metricas.costoFacturadoUsd, null)
  assert.equal(comparacion.lineas.length, 4)
  assert.deepEqual(readdirSync(directorio).sort(), ['comparacion.json', 'comparacion.txt', 'metricas.json', 'respuesta-cruda.txt', 'respuesta.json', 'solicitud.json'])
  assert.doesNotMatch(readFileSync(join(directorio, 'solicitud.json'), 'utf8'), /base64,[A-Za-z0-9+/]{8}/)
  assert.deepEqual([sha(JSON.stringify(ref)), sha(JSON.stringify(luna.extraccion))], antes)

  const fijo = () => new Date('2026-11-11T12:00:00Z')
  await ejecutarTrafigura({ preparado, huellaConfirmada: preparado.huella, cliente: clienteSimulado({ status: 'incomplete', model: 'gpt-6.1-terra', output_text: '{' }), tarifa: null, raiz, ahora: fijo })
  await assert.rejects(ejecutarTrafigura({ preparado, huellaConfirmada: preparado.huella, cliente: clienteSimulado(null), tarifa: null, raiz, ahora: fijo }), /EEXIST/)
  const caido = { llamadas: 0, responses: { create: async () => { caido.llamadas += 1; throw Object.assign(new Error('429'), { status: 429 }) } } }
  const r = await ejecutarTrafigura({ preparado, huellaConfirmada: preparado.huella, cliente: caido, tarifa: null, raiz, ahora: () => new Date('2026-11-11T13:00:00Z') })
  assert.equal(r.metricas.estado, 'FALLIDA')
  assert.equal(caido.llamadas, 1, 'sin reintentos')
})

test('aislamiento: sin dependencias de base, HFSQL, OCR o servicios; resultados fuera del repositorio; sin fórmulas de combustibles', () => {
  const fuente = readFileSync(new URL('../scripts/experimentos/abTerraLunaTrafigura.mjs', import.meta.url), 'utf8')
  const importaciones = fuente.split('\n').filter((l) => /^import /.test(l)).join('\n')
  assert.doesNotMatch(importaciones, /prisma|windev|hfsql|extractorDocumentoCompras|laboratorio2Service|laboratorioIaInterpretacionService|laboratorioIaPresentacionesService|documentStorage|Router|express/i)
  assert.doesNotMatch(fuente, /SES_DOCUMENT_STORAGE_ROOT|fetch\(/)
  assert.doesNotMatch(fuente, /writeFile\([^)]*(RUTA_REFERENCIA_A_TRAFIGURA|RUTA_LUNA_TRAFIGURA|RUTA_PDF_TRAFIGURA)/)
  const codigo = fuente.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')
  assert.doesNotMatch(codigo, /\b(ITC|IDC|ICL)\b.*(\+|\*|\.plus|\.times)/, 'sin fórmulas de impuestos específicos')
  assert.ok(!RAIZ_RESULTADOS_TRAFIGURA.includes('gestionCompras'))
  assert.match(RAIZ_RESULTADOS_TRAFIGURA, /ab-terra-luna-trafigura$/)
})

const hayEvidenciaReal = existsSync(RUTA_PDF_TRAFIGURA) && existsSync(RUTA_REFERENCIA_A_TRAFIGURA) && existsSync(join(RUTA_LUNA_TRAFIGURA, 'extraccion.json'))
test('evidencia real de Trafigura: PDF, Luna y referencia A se verifican y la solicitud B queda limpia', { skip: !hayEvidenciaReal }, async () => {
  const p = await prepararTrafigura()
  assert.equal(p.pdf.sha256, PDF_SHA256_TRAFIGURA)
  assert.equal(p.correspondencia.detalle.length, 4)
  assert.deepEqual(p.entrada.conocidoPorSes.articulosPorRenglon.map((a) => a.articuloSesId), [null, 6, 3, 1])
  assert.equal(p.entrada.confirmadoPorOperador.renglones.length, 3)
  assert.equal(p.entrada.observadoEnDocumento.renglones[0].clasificacion, 'CONCEPTO')
  assert.equal(p.auditoria.ok, true)
  assert.equal(p.referenciaA.metricas.costoEstimadoUsd, 0.0162)
  const texto = p.solicitud.input[0].content[1].text
  for (const prohibido of ['9.874.857,44', '2.764.628,80', '9874857.44', '1.409,687', '1409.687', '90205407.17']) assert.equal(texto.includes(prohibido), false, prohibido)
  assert.match(p.huella, /^[0-9a-f]{64}$/)
})

test('regresión P1: un encabezado económico de OCR V2 aislado (sin importe) se rechaza en instrucciones y en texto', async () => {
  const { ref, solicitud } = await preparar()
  assert.deepEqual(encabezadosEconomicos(ref), ['PRECIO/UNI', 'IMPORTE', '%IVA', 'IVA', 'ITC', 'IDC'])
  const con = (donde, extra) => { const s = structuredClone(solicitud); if (donde === 'instrucciones') s.instructions += extra; else s.input[0].content[1].text += extra; return s }

  // Reproducción exacta del defecto: «PRECIO/UNI» solo. Antes devolvía ok:true.
  for (const donde of ['instrucciones', 'texto']) {
    const r = auditarSolicitudTrafigura({ solicitud: con(donde, ' PRECIO/UNI'), referenciaA: ref })
    assert.equal(r.ok, false, `PRECIO/UNI aislado en ${donde}`)
    assert.ok(r.errores.some((e) => /encabezado económico "PRECIO\/UNI"/.test(e)), r.errores.join('; '))
  }
  // La auditoría de Lincoln sola no lo veía.
  assert.equal(auditarSolicitudB({ solicitud: con('texto', ' PRECIO/UNI'), referenciaA: ref }).ok, true)

  // Todos los encabezados económicos presentes en la evidencia, aislados y en variantes de forma, en ambas partes.
  for (const encabezado of encabezadosEconomicos(ref)) {
    for (const variante of [encabezado, encabezado.toLowerCase(), `\n${encabezado}\n`, `"${encabezado}"`]) {
      for (const donde of ['instrucciones', 'texto']) {
        const r = auditarSolicitudTrafigura({ solicitud: con(donde, ` ${variante}`), referenciaA: ref })
        assert.equal(r.ok, false, `${encabezado} (${JSON.stringify(variante)}) en ${donde}`)
      }
    }
  }
})

test('la auditoría de encabezados no rechaza lo legítimo: cantidades literales de Luna, nombres de campo y las instrucciones aprobadas', async () => {
  const { ref, solicitud } = await preparar()
  const texto = solicitud.input[0].content[1].text
  for (const cantidad of ['45.772,000', '7.005,000', '28.727,000', '10.040,000']) assert.ok(texto.includes(cantidad), `la entrada B lleva ${cantidad}`)
  assert.ok(texto.includes('"cantidadImpresa"') && /alicuotaIva/.test(texto), 'campos como alicuotaIva o importes no cuentan como encabezados')
  assert.deepEqual(auditarSolicitudTrafigura({ solicitud, referenciaA: ref }), { ok: true, errores: [] })
  // Cantidades legítimas agregadas no disparan falsos positivos.
  const s = structuredClone(solicitud)
  s.input[0].content[1].text += ' 45.772,000 KM 7.005,000 LT'
  assert.equal(auditarSolicitudTrafigura({ solicitud: s, referenciaA: ref }).ok, true)
})

test('evidencia real: los 6 encabezados económicos de Trafigura se detectan aislados y la solicitud real sigue aprobando la auditoría', { skip: !hayEvidenciaReal }, async () => {
  const p = await prepararTrafigura()
  assert.deepEqual(encabezadosEconomicos(p.referenciaA), ['PRECIO/UNI', 'IMPORTE', '%IVA', 'IVA', 'ITC', 'IDC'])
  assert.deepEqual(auditarSolicitudTrafigura({ solicitud: p.solicitud, referenciaA: p.referenciaA }), { ok: true, errores: [] })
  for (const encabezado of encabezadosEconomicos(p.referenciaA)) {
    for (const donde of ['instrucciones', 'texto']) {
      const s = structuredClone(p.solicitud)
      if (donde === 'instrucciones') s.instructions += ` ${encabezado}`
      else s.input[0].content[1].text += ` ${encabezado}`
      assert.equal(auditarSolicitudTrafigura({ solicitud: s, referenciaA: p.referenciaA }).ok, false, `${encabezado} en ${donde}`)
    }
  }
  for (const cantidad of ['45.772,000', '7.005,000', '28.727,000', '10.040,000']) assert.ok(p.solicitud.input[0].content[1].text.includes(cantidad))
  assert.equal(p.huella, 'dcb1bc1db33b22c395b11bc6ec3cc6969937ae839d086852b1f51b9199e1c6a4', 'la solicitud real no cambió')
})
