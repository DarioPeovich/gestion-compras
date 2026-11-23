import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  CLASES_PIE_FISCAL, ESQUEMA_RESPUESTA_COMPACTA_2, HUELLA_ESQUEMA_COMPACTA_2, ORIGENES_IMPORTE, RELACIONES_CON_RENGLONES, TRATAMIENTOS_PIE,
  VERSION_RESPUESTA_COMPACTA_2, analizarPieFiscal, enriquecerEntradaCompacta2, huellaEsquemaCompacta2, revisarEstructuraCompacta2,
} from '../src/domain/laboratorioIa/contratoCompacta2.js'
import {
  AMPLIACION_PROMPT_7, HUELLA_INSTRUCCIONES_PROMPT_7, INSTRUCCIONES_PROMPT_7,
} from '../src/domain/laboratorioIa/promptsLaboratorio2PieFiscal.js'
import { INSTRUCCIONES_PROMPT_6 } from '../src/domain/laboratorioIa/promptsLaboratorio2.js'
import { estimarCostoCompacta2, prepararPruebaCompacta2 } from '../src/services/laboratorio2Compacta2Prueba.js'
import {
  HUELLA_ESQUEMA_LABORATORIO_2, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_6, huellasPromptYEsquema,
} from '../src/services/laboratorio2Service.js'
import { ESQUEMA_RESPUESTA } from '../scripts/experimentos/laboratorio2Lincoln254179.mjs'

// LABORATORIO_2_RESPUESTA_COMPACTA_2 (pie fiscal estructurado) + LABORATORIO_2_PROMPT_7. Todo local: sin OpenAI, sin base y sin escribir.

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')

// ───────── contrato ─────────
test('COMPACTA_1 y PROMPT_6 quedan intactos: huellas originales y renglones idénticos en COMPACTA_2', () => {
  // COMPACTA_1 sigue siendo el contrato de las versiones anteriores (el prompt activo del servicio ya responde con COMPACTA_2).
  assert.equal(huellasPromptYEsquema('LABORATORIO_2_PROMPT_6').esquemaSha256, HUELLA_ESQUEMA_LABORATORIO_2)
  assert.equal(sha256(INSTRUCCIONES_PROMPT_6), HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_6)
  assert.deepEqual(ESQUEMA_RESPUESTA_COMPACTA_2.properties.renglones, ESQUEMA_RESPUESTA.properties.renglones, 'la interpretación por renglón no cambia')
  assert.deepEqual(ESQUEMA_RESPUESTA_COMPACTA_2.properties.observaciones, ESQUEMA_RESPUESTA.properties.observaciones)
  assert.deepEqual(Object.keys(ESQUEMA_RESPUESTA_COMPACTA_2.properties), ['version', 'renglones', 'pieFiscal', 'observaciones'])
  assert.deepEqual(ESQUEMA_RESPUESTA_COMPACTA_2.properties.version.enum, [VERSION_RESPUESTA_COMPACTA_2])
  assert.notEqual(VERSION_RESPUESTA_COMPACTA_2, ESQUEMA_RESPUESTA.properties.version.enum[0])
})

test('el esquema tiene huella congelada y es válido para Structured Outputs estrictos (todo requerido, sin propiedades extra)', () => {
  assert.equal(huellaEsquemaCompacta2(), HUELLA_ESQUEMA_COMPACTA_2)
  const recorrer = (nodo, ruta = '#') => {
    if (Array.isArray(nodo)) return nodo.forEach((hijo, i) => recorrer(hijo, `${ruta}[${i}]`))
    if (nodo == null || typeof nodo !== 'object') return
    if (nodo.type === 'object') {
      assert.equal(nodo.additionalProperties, false, ruta)
      assert.deepEqual([...nodo.required].sort(), Object.keys(nodo.properties).sort(), `${ruta}: todas las propiedades requeridas`)
    }
    assert.equal(Object.hasOwn(nodo, 'uniqueItems'), false, `${ruta}: sin palabras clave no admitidas`)
    for (const [clave, hijo] of Object.entries(nodo)) recorrer(hijo, `${ruta}.${clave}`)
  }
  recorrer(ESQUEMA_RESPUESTA_COMPACTA_2)
  const concepto = ESQUEMA_RESPUESTA_COMPACTA_2.properties.pieFiscal.properties.conceptos.items.properties
  assert.deepEqual(concepto.clase.enum, [...CLASES_PIE_FISCAL])
  assert.deepEqual(concepto.origenImporte.enum, [...ORIGENES_IMPORTE])
  assert.deepEqual(concepto.tratamiento.enum, [...TRATAMIENTOS_PIE])
  assert.deepEqual(concepto.relacionConRenglones.enum, [...RELACIONES_CON_RENGLONES])
  assert.deepEqual([...ORIGENES_IMPORTE], ['OBSERVADO', 'INFERIDO', 'INCIERTO'], 'se distingue observado, inferido e incierto')
  for (const clase of ['IVA', 'IMPUESTO_INTERNO', 'ICL_ITC', 'IDC', 'PERCEPCION_IVA', 'PERCEPCION_IIBB', 'OTRO_TRIBUTO', 'INFORMATIVO', 'NO_IDENTIFICADO']) assert.ok(CLASES_PIE_FISCAL.includes(clase), clase)
})

// ───────── prompt ─────────
test('PROMPT_7 = PROMPT_6 íntegro + la sección del pie; sin reglas por proveedor, fórmulas ni valores de ejemplo', () => {
  assert.ok(INSTRUCCIONES_PROMPT_7.startsWith(INSTRUCCIONES_PROMPT_6), 'PROMPT_6 queda íntegro al comienzo')
  assert.ok(INSTRUCCIONES_PROMPT_7.endsWith(AMPLIACION_PROMPT_7))
  assert.equal(sha256(INSTRUCCIONES_PROMPT_7), HUELLA_INSTRUCCIONES_PROMPT_7)
  assert.notEqual(HUELLA_INSTRUCCIONES_PROMPT_7, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_6)
  for (const fragmento of [
    'LABORATORIO_2_RESPUESTA_COMPACTA_2', 'La interpretación de cada renglón no cambia en nada', 'importeExtraido', 'claseOcr', 'prevalece lo que muestra el PDF',
    'Una aparición sin importe extraído NO significa que el documento no tenga importe', 'OBSERVADO', 'INFERIDO', 'INCIERTO', 'Nunca uses 0 para un importe desconocido',
    'INCLUIDO_EN_RENGLONES', 'ADICIONAL_A_RENGLONES', 'No ajustes ningún importe para que cierre', 'Un importe que es el IVA no se clasifica como otro tributo',
    'ITC e ICL son denominaciones del mismo componente', 'ordenAparicion null',
  ]) assert.ok(AMPLIACION_PROMPT_7.includes(fragmento), fragmento)
  for (const clase of CLASES_PIE_FISCAL) assert.ok(AMPLIACION_PROMPT_7.includes(clase), clase)
  assert.doesNotMatch(AMPLIACION_PROMPT_7, /Trafigura|Puma|Lincoln|Baidist|Maxiconsumo|Mayorista|L[oó]pez|Giuseppe|Nanni|Rojo|Coca|Pepsi|Baggio|Speed/i)
  assert.doesNotMatch(AMPLIACION_PROMPT_7, /\d[.,]\d|formula:|condicionJs|=>|eval\(/, 'sin valores de ejemplo ni fórmulas')
})

// ───────── entrada: evidencia del OCR ─────────
const entradaSintetica = () => ({
  version: 'LABORATORIO_IA_ENTRADA_2',
  observadoEnDocumento: { pie: { totales: { total: '100.00' }, iva: [], conceptos: [], apariciones: [
    { orden: 1, etiquetaImpresa: 'SUBTOTAL', valorImpreso: '80.00', valorNumerico: '80.00' },
    { orden: 2, etiquetaImpresa: 'I.V.A. 21.00 %', valorImpreso: null, valorNumerico: null },
    { orden: 3, etiquetaImpresa: 'TOTAL', valorImpreso: '100.00', valorNumerico: '100.00' },
  ] } },
  conocidoPorSes: { articulosPorRenglon: [] },
})

test('la evidencia conserva la clasificación del OCR y marca los conceptos cuyo importe no pudo extraerse, sin alterar lo demás', () => {
  const entrada = entradaSintetica()
  const original = structuredClone(entrada)
  const datos = { conceptosPieObservados: [{ orden: 1, semantica: 'NETO_GRAVADO' }, { orden: 2, semantica: 'IVA_TOTAL' }, { orden: 3, semantica: null }] }
  const enriquecida = enriquecerEntradaCompacta2({ entrada, datos })
  assert.deepEqual(entrada, original, 'no muta la entrada')
  assert.deepEqual(enriquecida.observadoEnDocumento.pie.apariciones.map((a) => [a.orden, a.claseOcr, a.importeExtraido]), [[1, 'NETO_GRAVADO', true], [2, 'IVA_TOTAL', false], [3, null, true]])
  for (const [i, aparicion] of enriquecida.observadoEnDocumento.pie.apariciones.entries()) {
    const { claseOcr: _c, importeExtraido: _i, ...resto } = aparicion
    assert.deepEqual(resto, original.observadoEnDocumento.pie.apariciones[i], 'los campos originales no cambian')
  }
  // Un OCR sin clasificación no inventa clases.
  const sinClases = enriquecerEntradaCompacta2({ entrada, datos: { conceptosPieObservados: [] } })
  assert.equal(sinClases.observadoEnDocumento.pie.apariciones.every((a) => a.claseOcr === null), true)
  assert.equal(enriquecerEntradaCompacta2({ entrada: { version: 'x' }, datos: {} }).version, 'x', 'una entrada sin pie no se toca')
})

// ───────── verificación SES sobre respuestas ─────────
const renglon = (numeroLinea, articuloSesId, netoLinea, impuestoInterno = '0') => ({
  numeroLinea, articuloSesId, cantidadFisica: '1', costoUnitarioFisico: netoLinea, netoLinea, impuestoInterno, importesDocumentales: [], explicacion: 'x', incertidumbres: [],
})
const concepto = (orden, etiqueta, clase, importe, extra = {}) => ({
  ordenAparicion: orden, etiqueta, clase, alicuota: null, base: null, importe, origenImporte: importe == null ? 'INCIERTO' : 'OBSERVADO',
  tratamiento: ['IVA', 'IMPUESTO_INTERNO', 'ICL_ITC', 'IDC', 'PERCEPCION_IVA', 'PERCEPCION_IIBB', 'OTRO_TRIBUTO'].includes(clase) ? 'REGISTRAR' : 'NO_REGISTRAR',
  relacionConRenglones: 'SIN_RELACION', importeEnRenglones: null, evidencia: 'Figura en el pie.', ...extra,
})
const respuestaBase = (conceptos, { renglones = [renglon(1, 11, '80.00')], total = '96.80', origenTotal = 'OBSERVADO' } = {}) => ({
  version: VERSION_RESPUESTA_COMPACTA_2,
  renglones,
  pieFiscal: { totalImpreso: total, origenTotal, conceptos, incertidumbres: [] },
  observaciones: [],
})
const entradaConRenglones = (articulos) => ({
  ...entradaSintetica(),
  conocidoPorSes: { articulosPorRenglon: articulos.map((articuloSesId, i) => ({ numeroLinea: i + 1, articuloSesId })) },
})
const pieSintetico = () => [
  concepto(1, 'SUBTOTAL', 'NETO_GRAVADO', '80.00', { alicuota: '21.00' }),
  concepto(2, 'I.V.A. 21.00 %', 'IVA', '16.80', { alicuota: '21.00', base: '80.00' }),
  concepto(3, 'TOTAL', 'TOTAL', '96.80'),
]

test('una respuesta coherente es válida y el pie concilia sin hallazgos', () => {
  const respuesta = respuestaBase(pieSintetico())
  const revision = revisarEstructuraCompacta2({ json: respuesta, entrada: entradaConRenglones([11]) })
  assert.deepEqual(revision.errores, [])
  assert.equal(revision.valida, true)
  assert.equal(revision.referencias.completa, true)
  const analisis = analizarPieFiscal({ json: respuesta })
  assert.equal(analisis.sinHallazgos, true, JSON.stringify(analisis.hallazgos))
  assert.deepEqual(analisis.conciliacion, { total: '96.80', componentes: '96.80', diferencia: '0.00', cierra: true })
})

test('la revisión detecta estructura inválida, renglones faltantes, referencias inexistentes o repetidas y orígenes incoherentes', () => {
  const entrada = entradaConRenglones([11])
  const revisar = (json) => revisarEstructuraCompacta2({ json, entrada })
  assert.equal(revisar(null).valida, false)
  assert.equal(revisar({ ...respuestaBase(pieSintetico()), version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1' }).valida, false, 'otra versión')
  const sinPie = respuestaBase(pieSintetico()); delete sinPie.pieFiscal
  assert.equal(revisar(sinPie).valida, false, 'falta pieFiscal')
  assert.equal(revisar(respuestaBase(pieSintetico(), { renglones: [] })).valida, false, 'faltan renglones')
  const inexistente = respuestaBase([...pieSintetico().slice(0, 2), concepto(9, 'X', 'INFORMATIVO', null)])
  assert.deepEqual(revisar(inexistente).referencias.inexistentes, [9])
  const repetido = respuestaBase([...pieSintetico(), concepto(2, 'I.V.A.', 'IVA', '16.80')])
  assert.deepEqual(revisar(repetido).referencias.repetidos, [2])
  const faltaAparicion = respuestaBase(pieSintetico().slice(0, 2))
  assert.deepEqual(revisar(faltaAparicion).referencias.sinConcepto, [3])
  const incierto = respuestaBase([...pieSintetico().slice(0, 2), concepto(3, 'TOTAL', 'TOTAL', '96.80', { origenImporte: 'INCIERTO' })])
  assert.match(revisar(incierto).errores.join('|'), /INCIERTO debe ser null/)
  const sinImporte = respuestaBase([pieSintetico()[0], concepto(2, 'I.V.A. 21.00 %', 'IVA', null, { origenImporte: 'OBSERVADO' }), pieSintetico()[2]])
  assert.match(revisar(sinImporte).errores.join('|'), /no puede ser null/)
  const inferidoSinEvidencia = respuestaBase([pieSintetico()[0], { ...pieSintetico()[1], origenImporte: 'INFERIDO', evidencia: '  ' }, pieSintetico()[2]])
  assert.match(revisar(inferidoSinEvidencia).errores.join('|'), /INFERIDO exige su evidencia/)
})

test('importes observados, inferidos e inciertos: lo incierto no cuenta ni cierra el pie y se informa', () => {
  const inferido = respuestaBase([pieSintetico()[0], { ...pieSintetico()[1], origenImporte: 'INFERIDO', evidencia: 'Total impreso menos el neto.' }, pieSintetico()[2]])
  assert.equal(revisarEstructuraCompacta2({ json: inferido, entrada: entradaConRenglones([11]) }).valida, true)
  assert.equal(analizarPieFiscal({ json: inferido }).sinHallazgos, true)
  const incierto = respuestaBase([pieSintetico()[0], concepto(2, 'I.V.A. 21.00 %', 'IVA', null, { alicuota: '21.00' }), pieSintetico()[2]])
  const analisis = analizarPieFiscal({ json: incierto })
  assert.deepEqual(analisis.hallazgos.map((h) => h.codigo), ['IMPORTE_NO_DETERMINADO'])
  assert.equal(analisis.conciliacion, null, 'sin todos los componentes no se pretende conciliar')
})

test('duplicación del IVA como otro tributo: el pie deja de conciliar y se detecta', () => {
  const duplicado = respuestaBase([...pieSintetico(), concepto(4, 'OTRO', 'OTRO_TRIBUTO', '16.80')].map((c, i) => ({ ...c, ordenAparicion: i === 3 ? null : c.ordenAparicion })))
  const analisis = analizarPieFiscal({ json: duplicado })
  assert.deepEqual(analisis.hallazgos.map((h) => h.codigo), ['CONCILIACION_PIE'])
  assert.equal(analisis.conciliacion.diferencia, '-16.80')
})

test('duplicación entre los impuestos de los renglones y el pie: se detecta; lo declarado incluido o adicional no es un hallazgo', () => {
  const renglones = [renglon(1, 11, '80.00', '6.00')]
  const pie = (extra) => [pieSintetico()[0], pieSintetico()[1], concepto(null, 'IMPUESTO INTERNO', 'IMPUESTO_INTERNO', '6.00', extra), pieSintetico()[2]]
  const sinDeclarar = respuestaBase(pie({}), { renglones })
  assert.ok(analizarPieFiscal({ json: sinDeclarar }).hallazgos.some((h) => h.codigo === 'DUPLICACION_POSIBLE'), 'el importe coincide con la suma de los renglones y no se declaró la relación')
  const declaradoIncluidoYRegistrar = respuestaBase(pie({ relacionConRenglones: 'INCLUIDO_EN_RENGLONES', importeEnRenglones: '6.00' }), { renglones })
  // La base del pie reproduce los netos de los renglones: lo incluido en los renglones se cuenta UNA vez (no es una duplicación) y, si el total
  // impreso no lo contiene, se informa la discrepancia en lugar de ocultarla.
  const decidido = analizarPieFiscal({ json: declaradoIncluidoYRegistrar })
  assert.equal(decidido.hallazgos.some((h) => h.codigo === 'DUPLICACION_POSIBLE'), false, 'incluido en los renglones, se cuenta una sola vez')
  assert.equal(decidido.criterios.impuestosInternos, 'ADICIONALES_AL_NETO')
  assert.equal(decidido.conciliacion.componentes, '102.80')
  assert.ok(decidido.hallazgos.some((h) => h.codigo === 'CONCILIACION_PIE'))
  // Sin base en el pie no se puede decidir cómo se cuenta: la posible duplicación se conserva.
  const sinBase = respuestaBase([pieSintetico()[1], concepto(null, 'IMPUESTO INTERNO', 'IMPUESTO_INTERNO', '6.00', { relacionConRenglones: 'INCLUIDO_EN_RENGLONES', importeEnRenglones: '6.00' }), pieSintetico()[2]], { renglones })
  assert.ok(analizarPieFiscal({ json: sinBase }).hallazgos.some((h) => h.codigo === 'DUPLICACION_POSIBLE'), 'incluido en los renglones y marcado para registrar, sin base que lo decida')
  const incluidoNoRegistrar = respuestaBase(pie({ relacionConRenglones: 'INCLUIDO_EN_RENGLONES', importeEnRenglones: '6.00', tratamiento: 'NO_REGISTRAR' }), { renglones })
  assert.equal(analizarPieFiscal({ json: incluidoNoRegistrar }).hallazgos.some((h) => h.codigo === 'DUPLICACION_POSIBLE'), false)
  const adicional = respuestaBase(pie({ relacionConRenglones: 'ADICIONAL_A_RENGLONES' }), { renglones })
  assert.equal(analizarPieFiscal({ json: adicional }).hallazgos.some((h) => h.codigo === 'DUPLICACION_POSIBLE'), false)
  const indeterminada = respuestaBase(pie({ relacionConRenglones: 'INDETERMINADO' }), { renglones })
  assert.ok(analizarPieFiscal({ json: indeterminada }).hallazgos.some((h) => h.codigo === 'RELACION_INDETERMINADA'))
})

test('un IVA cuya base por alícuota no reproduce su importe se informa; SES no lo corrige', () => {
  const incoherente = respuestaBase([pieSintetico()[0], { ...pieSintetico()[1], importe: '35.00' }, { ...pieSintetico()[2], importe: '115.00' }], { total: '115.00' })
  const hallazgos = analizarPieFiscal({ json: incoherente }).hallazgos
  assert.ok(hallazgos.some((h) => h.codigo === 'IVA_INCOHERENTE' && h.importeEsperado === '16.80'))
  assert.equal(incoherente.pieFiscal.conceptos[1].importe, '35.00', 'la respuesta original no se modifica')
})

// ───────── preparación de la prueba aislada (sin red) ─────────
test('la solicitud usa PROMPT_7 y el esquema COMPACTA_2 con Terra Low, sin almacenar, y sólo se prepara', () => {
  const pdf = { bytes: Buffer.from('%PDF-1.4 prueba'), sha256: 'a'.repeat(64), tamanoBytes: 15 }
  const prueba = prepararPruebaCompacta2({ entrada: entradaSintetica(), datos: { conceptosPieObservados: [{ orden: 2, semantica: 'IVA_TOTAL' }] }, pdf })
  const { solicitud, huellas } = prueba
  assert.deepEqual([solicitud.model, solicitud.reasoning, solicitud.store, solicitud.max_output_tokens], ['gpt-6.1-terra', { effort: 'low' }, false, 32000])
  assert.equal(solicitud.instructions, INSTRUCCIONES_PROMPT_7)
  assert.equal(solicitud.text.format.strict, true)
  assert.equal(solicitud.text.format.name, 'laboratorio_2_respuesta_compacta_2')
  assert.deepEqual(solicitud.text.format.schema, ESQUEMA_RESPUESTA_COMPACTA_2)
  const [archivo, texto] = solicitud.input[0].content
  assert.deepEqual([archivo.type, archivo.detail, texto.type], ['input_file', 'high', 'input_text'])
  assert.match(texto.text, /"claseOcr":"IVA_TOTAL"/)
  assert.match(texto.text, /"importeExtraido":false/)
  assert.equal(huellas.instruccionesSha256, HUELLA_INSTRUCCIONES_PROMPT_7)
  assert.equal(huellas.esquemaSha256, HUELLA_ESQUEMA_COMPACTA_2)
  assert.match(huellas.solicitud, /^[0-9a-f]{64}$/)
  assert.doesNotMatch(JSON.stringify(prueba.solicitudRevisable), /JVBERi|base64,/, 'el PDF no se copia a lo revisable')
})

test('estimación previa de costo con la tarifa configurada de Terra: es una cota orientativa y no usa red', () => {
  const solicitud = prepararPruebaCompacta2({
    entrada: entradaSintetica(), datos: {}, pdf: { bytes: Buffer.from('%PDF-'), sha256: 'b'.repeat(64), tamanoBytes: 5 },
  }).solicitud
  const estimacion = estimarCostoCompacta2({ solicitud, referencia: { entrada: 11830, salida: 1387 }, precios: () => ({ entrada: 1, salida: 5 }) })
  assert.ok(estimacion.costoUsd.minimo > 0.0188 && estimacion.costoUsd.maximo > estimacion.costoUsd.minimo)
  assert.ok(estimacion.costoUsd.maximo < 0.05, `máximo ${estimacion.costoUsd.maximo}`)
  assert.equal(estimarCostoCompacta2({ solicitud, referencia: { entrada: 11830, salida: 1387 }, precios: () => null }).costoUsd, null, 'sin tarifa no se inventa costo')
})

// ───────── Rojo A 0002-00087250 (ejecución guardada: sólo lectura; se omite si no está en este equipo) ─────────
const cargarRojo = async () => {
  const dir = path.join(homedir(), '.ses-compras', 'laboratorio-ia', 'laboratorio-2', '603a6243-4c30-469d-a321-0f06fa0dbe7f', 'c9441811-6894-45a3-b357-570ed1204eec')
  let archivos
  try { archivos = (await readdir(dir)).filter((nombre) => /^[0-9a-f-]{36}\.json$/.test(nombre)) } catch { return null }
  const registros = []
  for (const nombre of archivos) {
    try {
      const registro = JSON.parse(await readFile(path.join(dir, nombre), 'utf8'))
      // Sólo la familia COMPACTA_2 habitual (PROMPT_7_VOCABULARIO): una ejecución más reciente de otra familia (p. ej. FISCAL_EXPERIMENTAL_1) no es la referencia de esta prueba.
      const esCompacta2 = registro.versiones?.instrucciones === 'LABORATORIO_2_PROMPT_7_VOCABULARIO' && registro.versiones?.esquema === 'LABORATORIO_2_RESPUESTA_COMPACTA_2'
      if (registro.estado === 'COMPLETADA' && registro.metricas?.modeloUtilizado === 'gpt-6.1-terra' && esCompacta2) registros.push(registro)
    } catch { /* siguiente */ }
  }
  registros.sort((a, b) => String(b.creadaEn).localeCompare(String(a.creadaEn)))
  return registros[0] ?? null
}

test('Rojo 87250: la entrada real conserva los 9 renglones y las apariciones del pie (incluida la del IVA sin importe) y la respuesta esperada concilia', async (t) => {
  const registro = await cargarRojo()
  if (registro == null) { t.skip('no hay una ejecución guardada de Rojo en este equipo'); return }
  const entrada = registro.entrada
  const pdf = { bytes: Buffer.from('%PDF-1.4 sustituto para la preparación'), sha256: registro.versiones.pdfSha256, tamanoBytes: 0 }
  const { solicitud, entrada: enriquecida } = prepararPruebaCompacta2({ entrada, datos: {}, pdf })
  const apariciones = enriquecida.observadoEnDocumento.pie.apariciones
  const iva = apariciones.find((a) => /I\.V\.A\.\s*21/i.test(a.etiquetaImpresa))
  assert.equal(iva.valorImpreso, null)
  assert.equal(iva.importeExtraido, false, 'el concepto cuyo importe el OCR no pudo extraer queda marcado como evidencia')
  assert.equal(solicitud.input[0].content[1].text.includes('I.V.A. 21.00 %'), true)

  // Respuesta esperada (construida a mano, NO es una respuesta de la IA): los 9 renglones guardados + el pie que Terra describió en texto.
  const renglones = registro.respuestaOriginal.json.renglones
  assert.equal(renglones.length, 9)
  const subtotal = apariciones.filter((a) => a.etiquetaImpresa === 'SUBTOTAL')
  const conceptos = apariciones.map((a) => {
    if (a.etiquetaImpresa === 'SUBTOTAL' && a.valorNumerico === subtotal[0].valorNumerico) return concepto(a.orden, a.etiquetaImpresa, 'NETO_GRAVADO', a.valorNumerico, { alicuota: '21.00' })
    if (a.etiquetaImpresa === 'SUBTOTAL') return concepto(a.orden, a.etiquetaImpresa, 'NETO_GRAVADO', a.valorNumerico, { alicuota: '10.50' })
    if (/I\.V\.A\.\s*21/i.test(a.etiquetaImpresa)) return concepto(a.orden, a.etiquetaImpresa, 'IVA', '27102.16', { alicuota: '21.00', base: '129057.91', evidencia: 'Importe impreso en el PDF; el OCR no lo extrajo.' })
    if (/I\.V\.A\./i.test(a.etiquetaImpresa)) return concepto(a.orden, a.etiquetaImpresa, 'IVA', a.valorNumerico, { alicuota: '10.50', base: '0.00' })
    if (a.etiquetaImpresa === 'TOTAL') return concepto(a.orden, a.etiquetaImpresa, 'TOTAL', a.valorNumerico)
    return concepto(a.orden, a.etiquetaImpresa, 'INFORMATIVO', a.valorNumerico)
  })
  const respuesta = { ...respuestaBase(conceptos, { renglones, total: '156160.07' }), observaciones: registro.respuestaOriginal.json.observaciones }
  const revision = revisarEstructuraCompacta2({ json: respuesta, entrada })
  assert.deepEqual(revision.errores, [])
  assert.equal(revision.valida, true)
  assert.equal(revision.referencias.completa, true)
  assert.equal(revision.cobertura.completa, true, 'los nueve renglones económicos se conservan')
  assert.equal(renglones.reduce((suma, r) => suma + Number(r.netoLinea), 0).toFixed(2), '129057.91')
  const analisis = analizarPieFiscal({ json: respuesta })
  assert.equal(analisis.sinHallazgos, true, JSON.stringify(analisis.hallazgos))
  assert.deepEqual(analisis.conciliacion, { total: '156160.07', componentes: '156160.07', diferencia: '0.00', cierra: true })
  // Si el IVA se hubiera tomado además como otro tributo (la duplicación observada), el pie dejaría de conciliar.
  const duplicado = structuredClone(respuesta)
  duplicado.pieFiscal.conceptos.push(concepto(null, 'Importe sin concepto', 'OTRO_TRIBUTO', '27102.16'))
  const hallazgos = analizarPieFiscal({ json: duplicado }).hallazgos
  assert.deepEqual(hallazgos.map((h) => h.codigo), ['CONCILIACION_PIE'])
  assert.equal(hallazgos[0].diferencia, '-27102.16')
})
