import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  ESQUEMA_RESPUESTA_COMPACTA_2, HUELLA_ESQUEMA_COMPACTA_2, huellaEsquemaCompacta2,
} from '../src/domain/laboratorioIa/contratoCompacta2.js'
import {
  AMPLIACION_PROMPT_6, AMPLIACION_PROMPT_3, INSTRUCCIONES_PROMPT_3, INSTRUCCIONES_PROMPT_6,
} from '../src/domain/laboratorioIa/promptsLaboratorio2.js'
import {
  AMPLIACION_MODALIDAD_SUGERIDA, HUELLA_INSTRUCCIONES_PROMPT_7_LIBRE, INSTRUCCIONES_PROMPT_7_LIBRE,
} from '../src/domain/laboratorioIa/promptsLaboratorio2Libre.js'
import {
  AMPLIACION_PROMPT_7, HUELLA_INSTRUCCIONES_PROMPT_7, INSTRUCCIONES_PROMPT_7,
} from '../src/domain/laboratorioIa/promptsLaboratorio2PieFiscal.js'
import {
  ORIGEN_SUGERENCIA, compararRenglones, construirEntradaLibre, estimarCostoLibre, prepararCasoLibre,
} from '../src/services/laboratorio2LibreExperimento.js'
import { HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_6 } from '../src/services/laboratorio2Service.js'

// Variante experimental LABORATORIO_2_PROMPT_7_LIBRE (modalidad sugerida, no impuesta) con COMPACTA_2 sin cambios. Todo local: sin OpenAI.

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')

// ───────── los originales no cambian ─────────
test('PROMPT_6, PROMPT_7 y COMPACTA_2 originales conservan sus huellas', () => {
  assert.equal(sha256(INSTRUCCIONES_PROMPT_6), HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_6)
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_7, 'b1316e1e2192af8cc84b420c4f5d889fe12969715ce4d8478f7ef50170146914')
  assert.equal(sha256(INSTRUCCIONES_PROMPT_7), HUELLA_INSTRUCCIONES_PROMPT_7)
  assert.equal(HUELLA_ESQUEMA_COMPACTA_2, 'a7d66e73136275121519d844a1208bead9dd80591428011195eac8ff05b29fd8')
  assert.equal(huellaEsquemaCompacta2(), HUELLA_ESQUEMA_COMPACTA_2)
  assert.notEqual(HUELLA_INSTRUCCIONES_PROMPT_7_LIBRE, HUELLA_INSTRUCCIONES_PROMPT_7)
  assert.equal(sha256(INSTRUCCIONES_PROMPT_7_LIBRE), HUELLA_INSTRUCCIONES_PROMPT_7_LIBRE)
})

// ───────── variante del prompt ─────────
test('la variante conserva la interpretación económica y fiscal de PROMPT_7 y recupera el principio de PROMPT_3', () => {
  // Interpretación de impuestos internos (PROMPT_6), combustibles (PROMPT_3) y pie fiscal (PROMPT_7), literales.
  assert.ok(INSTRUCCIONES_PROMPT_7_LIBRE.includes(AMPLIACION_PROMPT_6))
  // La sección de combustibles (PROMPT_3) es la misma que la de PROMPT_7, con la única frase que PROMPT_6 reemplaza (impuestos internos).
  const sinFraseReemplazada = (texto) => texto.split('\n').filter((linea) => !/^5\. Si (no )?hay /.test(linea)).join('\n')
  assert.ok(sinFraseReemplazada(INSTRUCCIONES_PROMPT_7_LIBRE).includes(sinFraseReemplazada(AMPLIACION_PROMPT_3)))
  assert.ok(sinFraseReemplazada(INSTRUCCIONES_PROMPT_7).includes(sinFraseReemplazada(AMPLIACION_PROMPT_3)))
  const fraseNueva = '5. Si hay indicios de impuesto interno pero no evidencia suficiente para determinar su importe, declaralo desconocido (null) y explicalo en incertidumbres.'
  assert.ok(INSTRUCCIONES_PROMPT_7_LIBRE.includes(fraseNueva) && INSTRUCCIONES_PROMPT_7.includes(fraseNueva))
  assert.ok(INSTRUCCIONES_PROMPT_7_LIBRE.endsWith(AMPLIACION_PROMPT_7))
  assert.ok(INSTRUCCIONES_PROMPT_7_LIBRE.includes('- impuestoInterno: importe TOTAL del renglón (no unitario) del impuesto interno que el documento muestra para ese renglón. Si el documento no lo muestra, el valor se define en la sección final «Interpretación de impuestos internos».'))
  assert.ok(INSTRUCCIONES_PROMPT_7.includes(AMPLIACION_PROMPT_6) && INSTRUCCIONES_PROMPT_7.includes(AMPLIACION_PROMPT_7), 'PROMPT_7 contiene las mismas secciones')
  // Principio de PROMPT_3: la presentación comercial no determina por sí sola la magnitud de la cantidad documental.
  const principio = 'por sí sola no establece en qué magnitud está expresada la cantidad impresa'
  assert.ok(INSTRUCCIONES_PROMPT_3.includes(principio))
  assert.ok(INSTRUCCIONES_PROMPT_7_LIBRE.includes(principio))
  assert.equal(INSTRUCCIONES_PROMPT_7.includes(principio), false, 'PROMPT_7 (heredado de PROMPT_5) ya no lo tiene')
  assert.ok(INSTRUCCIONES_PROMPT_7_LIBRE.includes('Considerá las interpretaciones posibles de la cantidad'))
  assert.ok(INSTRUCCIONES_PROMPT_7_LIBRE.includes('Que el neto dividido por una cantidad produzca un costo unitario no valida esa cantidad'))
})

test('la variante no impone la modalidad: quita las reglas de PROMPT_5 y declara qué es confirmado y qué es sugerido', () => {
  for (const impuesto of [
    'Confirmación del operador del modo de facturación documental', 'el operador confirmó explícitamente cómo expresa esta factura',
    'no la cuestiones, no la reinterpretes y no la contrastes con la descripción impresa ni con los datos maestros',
    'Con modoFacturacion UNIDAD o PACK la magnitud de la cantidad impresa está confirmada', 'esa magnitud no se duda',
    'no devuelvas cantidadFisica ni costoUnitarioFisico en null por dudar entre unidades y packs', 'cantidadFisica es la cantidad impresa multiplicada por unidadesPorPackConfirmadas',
  ]) {
    assert.ok(INSTRUCCIONES_PROMPT_7.includes(impuesto), `PROMPT_7 lo contiene: ${impuesto}`)
    assert.equal(INSTRUCCIONES_PROMPT_7_LIBRE.includes(impuesto), false, `la variante ya no lo impone: ${impuesto}`)
  }
  for (const fragmento of [
    'articuloSesId y packCompraConfirmadoRevision de cada renglón son datos confirmados por el operador',
    'no determina por sí solo en qué magnitud está expresada la cantidad impresa',
    'Cuando son null, el operador NO confirmó la modalidad de ese renglón',
    'Una sugerencia no es una confirmación del operador ni una conclusión: es una hipótesis de trabajo que podés aceptar o cuestionar',
    'Aceptá la sugerencia sólo si esa evidencia la sostiene', 'apartate de ella', 'explicá en las incertidumbres del renglón cuál era la sugerencia',
    'devolvé null en los valores que dependen de la cantidad física', 'No multipliques ni dividas ninguna cantidad por packCompraConfirmadoRevision',
  ]) assert.ok(AMPLIACION_MODALIDAD_SUGERIDA.includes(fragmento), fragmento)
})

test('la variante no nombra proveedores ni marcas, no trae valores de ejemplo ni fórmulas', () => {
  assert.doesNotMatch(AMPLIACION_MODALIDAD_SUGERIDA, /Trafigura|Puma|Lincoln|Baidist|Maxiconsumo|Mayorista|L[oó]pez|Giuseppe|Nanni|Rojo|Coca|Pepsi|Baggio|Speed|Brahma|Red Bull|Fanta/i)
  assert.doesNotMatch(AMPLIACION_MODALIDAD_SUGERIDA, /\d[.,]\d|\d+\s*[x×]\s*\d|formula:|condicionJs|=>|eval\(/)
})

// ───────── entrada: sólo dos diferencias controladas ─────────
const entradaSintetica = () => ({
  version: 'LABORATORIO_IA_ENTRADA_2',
  observadoEnDocumento: {
    comprobante: { tipo: 'FACTURA', letra: 'A' },
    renglones: [{ numeroLinea: 1, cantidadImpresa: '0.006' }, { numeroLinea: 2, cantidadImpresa: '1.000' }],
    pie: { totales: { total: '100.00' }, iva: [], conceptos: [], apariciones: [{ orden: 1, etiquetaImpresa: 'TOTAL', valorImpreso: '100.00', valorNumerico: '100.00' }] },
  },
  conocidoPorSes: { articulosPorRenglon: [{ numeroLinea: 1, articuloSesId: 7 }, { numeroLinea: 2, articuloSesId: 8 }] },
  confirmadoPorOperador: {
    origen: 'PANTALLA_LABORATORIO_2', documentoId: 'd1', modoFacturacionGeneral: 'PACKS',
    renglones: [
      { numeroLinea: 1, articuloSesId: 7, modoFacturacion: 'PACK', unidadesPorPackConfirmadas: '24.000000', packCompraConfirmadoRevision: '24.000000' },
      { numeroLinea: 2, articuloSesId: 8, modoFacturacion: 'PACK', unidadesPorPackConfirmadas: '1.000000', packCompraConfirmadoRevision: '1.000000' },
    ],
  },
})

test('entrada del experimento: misma evidencia, matching y PackCompra; modalidad sin confirmar y sugerida con su origen', () => {
  const original = entradaSintetica()
  const copia = structuredClone(original)
  const libre = construirEntradaLibre({ entrada: original, datos: { conceptosPieObservados: [{ orden: 1, semantica: 'TOTAL_COMPROBANTE' }] } })
  assert.deepEqual(original, copia, 'no muta la entrada original')
  // Evidencia documental y SES: idénticas (el pie sólo suma campos informativos).
  assert.deepEqual(libre.observadoEnDocumento.renglones, copia.observadoEnDocumento.renglones)
  assert.deepEqual(libre.observadoEnDocumento.comprobante, copia.observadoEnDocumento.comprobante)
  assert.deepEqual(libre.conocidoPorSes, copia.conocidoPorSes)
  // Matching y PackCompra confirmados: se conservan.
  assert.deepEqual(libre.confirmadoPorOperador.renglones.map((r) => [r.numeroLinea, r.articuloSesId, r.packCompraConfirmadoRevision]), [[1, 7, '24.000000'], [2, 8, '1.000000']])
  // La modalidad deja de presentarse como confirmada.
  assert.equal(libre.confirmadoPorOperador.renglones.every((r) => r.modoFacturacion === null && r.unidadesPorPackConfirmadas === null), true)
  assert.equal(Object.hasOwn(libre.confirmadoPorOperador, 'modoFacturacionGeneral'), false)
  // …y se declara como sugerencia de SES, nunca como confirmación del operador.
  assert.equal(libre.sugerenciasSES.origen, ORIGEN_SUGERENCIA)
  assert.equal(libre.sugerenciasSES.confirmadaPorOperador, false)
  assert.deepEqual(libre.sugerenciasSES.renglones, [
    { numeroLinea: 1, modalidadSugerida: 'PACK', unidadesPorPackSugeridas: '24.000000' },
    { numeroLinea: 2, modalidadSugerida: 'PACK', unidadesPorPackSugeridas: '1.000000' },
  ])
  assert.deepEqual(Object.keys(libre).sort(), [...Object.keys(copia), 'sugerenciasSES'].sort())
})

test('la solicitud usa la variante, COMPACTA_2 sin cambios y Terra Low; el PDF no se copia a lo revisable', () => {
  const pdf = { bytes: Buffer.from('%PDF-1.4 prueba'), sha256: 'a'.repeat(64), tamanoBytes: 15 }
  const prueba = prepararCasoLibre({ entrada: entradaSintetica(), datos: {}, pdf })
  assert.deepEqual([prueba.solicitud.model, prueba.solicitud.reasoning, prueba.solicitud.store, prueba.solicitud.max_output_tokens], ['gpt-6.1-terra', { effort: 'low' }, false, 32000])
  assert.equal(prueba.solicitud.instructions, INSTRUCCIONES_PROMPT_7_LIBRE)
  assert.deepEqual(prueba.solicitud.text.format.schema, ESQUEMA_RESPUESTA_COMPACTA_2)
  assert.equal(prueba.solicitud.text.format.name, 'laboratorio_2_respuesta_compacta_2')
  assert.equal(prueba.huellas.instruccionesSha256, HUELLA_INSTRUCCIONES_PROMPT_7_LIBRE)
  assert.equal(prueba.huellas.esquemaSha256, HUELLA_ESQUEMA_COMPACTA_2)
  const texto = prueba.solicitud.input[0].content.find(({ type }) => type === 'input_text').text
  assert.match(texto, /"confirmadaPorOperador":false/)
  assert.match(texto, /"modoFacturacion":null/)
  assert.doesNotMatch(JSON.stringify(prueba.solicitudRevisable), /JVBERi|base64,/)
  assert.match(prueba.huellas.solicitud, /^[0-9a-f]{64}$/)
})

test('estimación de costo previa y comparación renglón por renglón', () => {
  const referencia = { tokens: { entrada: 10000, salida: 3000 }, instrucciones: 'x'.repeat(100), esquema: { a: 1 }, entradaTexto: 'y'.repeat(100), salidaDelta: [-500, 700] }
  const solicitud = { model: 'm', instructions: 'x'.repeat(4100), text: { format: { schema: { a: 1 } } }, input: [{ content: [{ type: 'input_text', text: 'y'.repeat(100) }] }] }
  const e = estimarCostoLibre({ solicitud, referencia, precios: () => ({ entrada: 1, salida: 5 }) })
  assert.equal(e.tokensEntrada, 11000)
  assert.deepEqual(e.salida, { minimo: 2500, maximo: 3700 })
  assert.equal(e.costoUsd.minimo, (11000 * 1 + 2500 * 5) / 1e6)
  assert.equal(estimarCostoLibre({ solicitud, referencia, precios: () => null }).costoUsd, null, 'sin tarifa no se inventa un costo')
  const base = { renglones: [{ numeroLinea: 1, cantidadFisica: '0.144', costoUnitarioFisico: '34183.125', netoLinea: '4922.37', impuestoInterno: '354.47' }] }
  const nueva = { renglones: [{ numeroLinea: 1, cantidadFisica: '6', costoUnitarioFisico: '820.395', netoLinea: '4922.37', impuestoInterno: '354.47' }] }
  const [fila] = compararRenglones(base, nueva)
  assert.equal(fila.igual, false)
  assert.deepEqual(Object.keys(fila.diferencias), ['cantidadFisica', 'costoUnitarioFisico'])
  assert.equal(compararRenglones(base, base)[0].igual, true)
})

// ───────── entradas originales reales (sólo lectura; se omiten si no están en este equipo) ─────────
const raiz = path.join(homedir(), '.ses-compras')
const entradaLincoln = () => readFile(path.join(raiz, 'experimentos', 'laboratorio-2-pie-fiscal-lincoln', '2026-11-17T19-23-29-813Z', 'entrada.json'), 'utf8').then(JSON.parse)
const entradaLopez = async () => {
  const dir = path.join(raiz, 'laboratorio-ia', 'laboratorio-2', '603a6243-4c30-469d-a321-0f06fa0dbe7f', 'ec34a269-e398-402d-a46b-63c823795abd')
  const nombre = (await readdir(dir)).find((x) => x.startsWith('6aef6743'))
  return JSON.parse(await readFile(path.join(dir, nombre), 'utf8')).entrada
}

for (const [clave, cargar, renglones, packs] of [['Lincoln', entradaLincoln, 6, [6, 6, 24, 12, 24, 24]], ['Mayorista López', entradaLopez, 18, Array(18).fill(1)]]) {
  test(`entrada original real de ${clave}: mismos datos, modalidad sugerida (no confirmada) derivada del PackCompra`, async (t) => {
    let entrada
    try { entrada = await cargar() } catch { t.skip('la entrada original no está en este equipo'); return }
    const libre = construirEntradaLibre({ entrada, datos: {} })
    assert.equal(libre.confirmadoPorOperador.renglones.length, renglones)
    assert.deepEqual(libre.confirmadoPorOperador.renglones.map((r) => Number(r.packCompraConfirmadoRevision)), packs, 'PackCompra confirmados intactos')
    assert.deepEqual(libre.confirmadoPorOperador.renglones.map((r) => r.articuloSesId), entrada.confirmadoPorOperador.renglones.map((r) => r.articuloSesId), 'matching intacto')
    assert.equal(libre.confirmadoPorOperador.renglones.every((r) => r.modoFacturacion === null && r.unidadesPorPackConfirmadas === null), true)
    assert.equal(libre.sugerenciasSES.confirmadaPorOperador, false)
    assert.deepEqual(libre.sugerenciasSES.renglones.map((r) => Number(r.unidadesPorPackSugeridas)), packs)
    assert.deepEqual(libre.observadoEnDocumento.renglones, entrada.observadoEnDocumento.renglones, 'evidencia documental idéntica')
    assert.deepEqual(libre.conocidoPorSes, entrada.conocidoPorSes, 'datos maestros idénticos')
  })
}
