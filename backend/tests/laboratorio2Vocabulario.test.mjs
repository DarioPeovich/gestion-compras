import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { ESQUEMA_RESPUESTA_COMPACTA_2, HUELLA_ESQUEMA_COMPACTA_2 } from '../src/domain/laboratorioIa/contratoCompacta2.js'
import { AMPLIACION_PROMPT_6, INSTRUCCIONES_PROMPT_3 } from '../src/domain/laboratorioIa/promptsLaboratorio2.js'
import { AMPLIACION_MODALIDAD_SUGERIDA, HUELLA_INSTRUCCIONES_PROMPT_7_LIBRE, INSTRUCCIONES_PROMPT_7_LIBRE } from '../src/domain/laboratorioIa/promptsLaboratorio2Libre.js'
import { AMPLIACION_PROMPT_7, HUELLA_INSTRUCCIONES_PROMPT_7 } from '../src/domain/laboratorioIa/promptsLaboratorio2PieFiscal.js'
import {
  AMPLIACION_VOCABULARIO_Y_MODALIDAD, HUELLA_INSTRUCCIONES_PROMPT_7_VOCABULARIO, INSTRUCCIONES_PROMPT_7_VOCABULARIO,
} from '../src/domain/laboratorioIa/promptsLaboratorio2Vocabulario.js'
import { construirEntradaCruzada, construirEntradaVocabulario, prepararCasoVocabulario } from '../src/services/laboratorio2LibreExperimento.js'

// Experimento de vocabulario inequívoco: LABORATORIO_2_PROMPT_7_VOCABULARIO (variante de la libre) + COMPACTA_2 sin cambios. Todo local: sin OpenAI.

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')
const CONTEXTO_HABITUAL = {
  modalidadHabitual: 'UNIDADES_FISICAS',
  procedencia: 'Declaración del operador en esta prueba; no figura en compras_proveedores.semantica_cantidad_default (null) ni se persiste.',
  observacion: 'El proveedor factura por unidades físicas, aunque las descripciones incluyan presentaciones comerciales de varias unidades.',
}

// ───────── los originales no cambian y la diferencia es exactamente la autorizada ─────────
test('los prompts y el contrato originales conservan sus huellas', () => {
  assert.ok(HUELLA_INSTRUCCIONES_PROMPT_7_LIBRE.startsWith('b9a50c30fd625c0b'))
  assert.equal(sha256(INSTRUCCIONES_PROMPT_7_LIBRE), HUELLA_INSTRUCCIONES_PROMPT_7_LIBRE)
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_7, 'b1316e1e2192af8cc84b420c4f5d889fe12969715ce4d8478f7ef50170146914')
  assert.equal(HUELLA_ESQUEMA_COMPACTA_2, 'a7d66e73136275121519d844a1208bead9dd80591428011195eac8ff05b29fd8')
  assert.equal(sha256(INSTRUCCIONES_PROMPT_7_VOCABULARIO), HUELLA_INSTRUCCIONES_PROMPT_7_VOCABULARIO)
  assert.notEqual(HUELLA_INSTRUCCIONES_PROMPT_7_VOCABULARIO, HUELLA_INSTRUCCIONES_PROMPT_7_LIBRE)
})

test('respecto de la variante libre cambia ÚNICAMENTE la sección de modalidad: el resto es idéntico carácter por carácter', () => {
  const inicio = INSTRUCCIONES_PROMPT_7_LIBRE.indexOf(AMPLIACION_MODALIDAD_SUGERIDA)
  assert.ok(inicio > 0)
  assert.equal(INSTRUCCIONES_PROMPT_7_LIBRE.indexOf(AMPLIACION_MODALIDAD_SUGERIDA, inicio + 1), -1, 'la sección existe una sola vez')
  const antes = INSTRUCCIONES_PROMPT_7_LIBRE.slice(0, inicio)
  const despues = INSTRUCCIONES_PROMPT_7_LIBRE.slice(inicio + AMPLIACION_MODALIDAD_SUGERIDA.length)
  assert.equal(INSTRUCCIONES_PROMPT_7_VOCABULARIO, `${antes}${AMPLIACION_VOCABULARIO_Y_MODALIDAD}${despues}`)
  // El resto incluye, literales, los criterios económicos por renglón (PROMPT_3), los impuestos internos (PROMPT_6) y el pie fiscal (PROMPT_7).
  assert.ok(antes.includes('cantidadFisica: cantidad en unidades físicas del artículo SES'))
  assert.ok(despues.startsWith(`

${AMPLIACION_PROMPT_6}`))
  assert.ok(despues.endsWith(AMPLIACION_PROMPT_7))
  assert.ok(INSTRUCCIONES_PROMPT_3.length > 0 && antes.length > 6000 && despues.length > 6000)
})

// ───────── vocabulario y contexto comercial ─────────
test('el vocabulario es inequívoco: unidad física individual, presentación comercial, unidad de venta y cantidad documental', () => {
  for (const fragmento of [
    'Unidad física individual: la unidad mínima en que SES lleva el stock del artículo SES confirmado',
    'cantidadFisica y costoUnitarioFisico se expresan siempre en unidades físicas individuales',
    'no siempre determina por sí sola su unidad de stock', // la descripción del maestro no determina siempre la unidad de stock
    'Presentación comercial: agrupación de varias unidades físicas individuales',
    'Una presentación de una sola unidad física equivale a la unidad física individual',
    'Que una descripción impresa o del maestro mencione una presentación no implica que la cantidad impresa esté expresada en esa presentación',
    'Unidad de venta de un renglón: la magnitud a la que se refieren la cantidad impresa y el precio unitario impreso de ese renglón',
    'es lo que hay que determinar con la evidencia: no es un dato dado',
    'Cantidad documental: la cantidad impresa en el renglón, expresada en la unidad de venta de ese renglón',
    'no declara cuál es la unidad de venta del renglón',
  ]) assert.ok(AMPLIACION_VOCABULARIO_Y_MODALIDAD.includes(fragmento), fragmento)
  assert.equal(AMPLIACION_VOCABULARIO_Y_MODALIDAD.includes('la descripción del maestro SES determina'), false, 'no se asume que la descripción del maestro determine la unidad de stock')
})

test('los valores de la modalidad quedan definidos sin posibilidad de leer UNIDAD como presentación comercial', () => {
  const s = AMPLIACION_VOCABULARIO_Y_MODALIDAD
  assert.equal(s.includes('modalidadSugerida: UNIDAD o PACK'), false, 'ya no se pide interpretar UNIDAD o PACK sin definirlos')
  assert.ok(s.includes('modalidadSugerida UNIDAD_FISICA significa que la unidad de venta del renglón sería la unidad física individual'))
  assert.ok(s.includes('PRESENTACION significa que sería una presentación comercial de unidadesFisicasPorPresentacionSugeridas unidades físicas individuales'))
  assert.ok(s.includes('modoFacturacion UNIDAD significa que la unidad de venta del renglón es la unidad física individual, y PACK que es una presentación comercial de unidadesPorPackConfirmadas unidades físicas individuales'))
  // «UNIDAD» suelta sólo aparece donde se la define como unidad física individual.
  const lineasConUnidad = s.split('\n').filter((linea) => /\bUNIDAD\b/.test(linea))
  assert.equal(lineasConUnidad.length, 1)
  assert.match(lineasConUnidad[0], /modoFacturacion UNIDAD significa que la unidad de venta del renglón es la unidad física individual/)
})

test('modalidadHabitualProveedor se explica como conocimiento comercial con procedencia y confirmación, sin ser una orden', () => {
  const s = AMPLIACION_VOCABULARIO_Y_MODALIDAD
  for (const fragmento of [
    'modalidadHabitualProveedor, cuando no es null, es conocimiento comercial que SES aporta sobre el proveedor del documento',
    'UNIDADES_FISICAS: en unidades físicas individuales; PRESENTACIONES: en presentaciones comerciales',
    'procedencia dice de dónde proviene y confirmadaPorOperador indica si el operador lo confirmó',
    'Es información contextual confiable para razonar: no es una conclusión sobre este documento ni una orden, y no te impide contrastarla con la evidencia documental',
    'si el documento la contradice, informá la discrepancia',
    'Cuando es null, SES no tiene una modalidad habitual confirmada de ese proveedor',
    'Una sugerencia no es una confirmación del operador ni una conclusión: es una hipótesis de trabajo que podés aceptar o cuestionar',
    'Aceptá la sugerencia sólo si esa evidencia la sostiene', 'apartate de ella', 'devolvé null en los valores que dependen de la cantidad física',
  ]) assert.ok(s.includes(fragmento), fragmento)
})

test('sin fórmulas, conversiones obligatorias ni reglas por proveedor o marca', () => {
  assert.doesNotMatch(AMPLIACION_VOCABULARIO_Y_MODALIDAD, /Trafigura|Puma|Lincoln|Baidist|Maxiconsumo|Mayorista|L[oó]pez|Giuseppe|Nanni|Rojo|Coca|Pepsi|Baggio|Speed|Brahma|Red Bull|Fanta|Sprite/i)
  assert.doesNotMatch(AMPLIACION_VOCABULARIO_Y_MODALIDAD, /\d[.,]\d|\d+\s*[x×]\s*\d|formula:|condicionJs|=>|eval\(/)
  assert.ok(AMPLIACION_VOCABULARIO_Y_MODALIDAD.includes('No multipliques ni dividas ninguna cantidad por packCompraConfirmadoRevision ni por unidadesFisicasPorPresentacionSugeridas por el solo hecho de que exista la sugerencia'))
  assert.ok(AMPLIACION_VOCABULARIO_Y_MODALIDAD.includes('No uses criterios propios de un proveedor ni de una marca'))
  assert.doesNotMatch(AMPLIACION_VOCABULARIO_Y_MODALIDAD, /siempre (multipl|dividi)|debés (multipl|dividi)|obligatori/i)
})

// ───────── entradas ─────────
const sintetica = (packs) => ({
  version: 'LABORATORIO_IA_ENTRADA_2',
  observadoEnDocumento: { comprobante: {}, renglones: packs.map((_, i) => ({ numeroLinea: i + 1 })), pie: { totales: {}, iva: [], conceptos: [], apariciones: [] } },
  conocidoPorSes: { articulosPorRenglon: packs.map((_, i) => ({ numeroLinea: i + 1, articuloSesId: 100 + i })) },
  confirmadoPorOperador: {
    origen: 'PANTALLA_LABORATORIO_2', documentoId: 'd1', modoFacturacionGeneral: 'PACKS',
    renglones: packs.map((p, i) => ({ numeroLinea: i + 1, articuloSesId: 100 + i, modoFacturacion: 'PACK', unidadesPorPackConfirmadas: p, packCompraConfirmadoRevision: p })),
  },
})

test('entrada: la única diferencia con la prueba cruzada es el nombre de los valores de la sugerencia (el orden del JSON no cambia)', () => {
  const base = sintetica(['18.000000', '1.000000'])
  const cruzada = construirEntradaCruzada({ entrada: base, datos: {}, contexto: { modalidadHabitual: null } })
  const voc = construirEntradaVocabulario({ entrada: base, datos: {}, contexto: { modalidadHabitual: null } })
  assert.deepEqual(Object.keys(voc), Object.keys(cruzada), 'mismo orden de claves de la entrada')
  assert.deepEqual(Object.keys(voc.sugerenciasSES), Object.keys(cruzada.sugerenciasSES), 'mismo orden de claves de la sugerencia')
  const { sugerenciasSES: sv, ...restoVoc } = voc
  const { sugerenciasSES: sc, ...restoCruzada } = cruzada
  assert.deepEqual(restoVoc, restoCruzada)
  assert.deepEqual({ ...sv, renglones: undefined }, { ...sc, renglones: undefined })
  assert.deepEqual(sv.renglones.map((r) => Object.keys(r)), [['numeroLinea', 'modalidadSugerida', 'unidadesFisicasPorPresentacionSugeridas'], ['numeroLinea', 'modalidadSugerida', 'unidadesFisicasPorPresentacionSugeridas']])
  assert.deepEqual(sv.renglones, [
    { numeroLinea: 1, modalidadSugerida: 'PRESENTACION', unidadesFisicasPorPresentacionSugeridas: '18.000000' },
    { numeroLinea: 2, modalidadSugerida: 'PRESENTACION', unidadesFisicasPorPresentacionSugeridas: '1.000000' },
  ])
  assert.equal(sv.modalidadHabitualProveedor, null)
})

test('con modalidad habitual confirmada la sugerencia es UNIDAD_FISICA, con procedencia y sin confirmar la modalidad del documento', () => {
  const voc = construirEntradaVocabulario({ entrada: sintetica(['1.000000', '1.000000']), datos: {}, contexto: CONTEXTO_HABITUAL })
  assert.equal(voc.sugerenciasSES.confirmadaPorOperador, false)
  assert.deepEqual(voc.sugerenciasSES.modalidadHabitualProveedor, { valor: 'UNIDADES_FISICAS', confirmadaPorOperador: true, procedencia: CONTEXTO_HABITUAL.procedencia, observacion: CONTEXTO_HABITUAL.observacion })
  assert.deepEqual(voc.sugerenciasSES.renglones.map((r) => [r.modalidadSugerida, r.unidadesFisicasPorPresentacionSugeridas]), [['UNIDAD_FISICA', null], ['UNIDAD_FISICA', null]])
  assert.equal(voc.confirmadoPorOperador.renglones.every((r) => r.modoFacturacion === null && r.unidadesPorPackConfirmadas === null), true)
})

const raiz = path.join(homedir(), '.ses-compras')
const leerJson = async (ruta) => JSON.parse(await readFile(ruta, 'utf8'))
const guardada = async (documentoId, prefijo) => {
  const dir = path.join(raiz, 'laboratorio-ia', 'laboratorio-2', '603a6243-4c30-469d-a321-0f06fa0dbe7f', documentoId)
  return leerJson(path.join(dir, (await readdir(dir)).find((x) => x.startsWith(prefijo))))
}
const casos = [
  ['Lincoln', async () => ({ base: await leerJson(path.join(raiz, 'experimentos', 'laboratorio-2-pie-fiscal-lincoln', '2026-11-17T19-23-29-813Z', 'entrada.json')), enviada: await leerJson(path.join(raiz, 'experimentos', 'laboratorio-2-cruzada', 'lincoln', '2026-11-17T21-03-10-128Z', 'entrada.json')) }), { modalidadHabitual: null }, 'PRESENTACION', [6, 6, 24, 12, 24, 24]],
  ['Mayorista López', async () => ({ base: (await guardada('ec34a269-e398-402d-a46b-63c823795abd', '6aef6743')).entrada, enviada: await leerJson(path.join(raiz, 'experimentos', 'laboratorio-2-cruzada', 'lopez', '2026-11-17T21-02-08-852Z', 'entrada.json')) }), CONTEXTO_HABITUAL, 'UNIDAD_FISICA', null],
  ['Rojo', async () => ({ base: (await guardada('c9441811-6894-45a3-b357-570ed1204eec', '0d148109')).entrada, enviada: null }), { modalidadHabitual: null }, 'PRESENTACION', [18, 18, 18, 1, 1, 1, 1, 6, 1]],
]
for (const [nombre, cargar, contexto, modalidad, packs] of casos) {
  test(`entrada real de ${nombre}: misma evidencia, matching y PackCompra; sólo cambia el vocabulario de la sugerencia`, async (t) => {
    let origen
    try { origen = await cargar() } catch { t.skip('las entradas guardadas no están en este equipo'); return }
    const voc = construirEntradaVocabulario({ entrada: origen.base, datos: {}, contexto })
    assert.deepEqual(voc.observadoEnDocumento.renglones, origen.base.observadoEnDocumento.renglones, 'evidencia documental idéntica')
    assert.deepEqual(voc.conocidoPorSes, origen.base.conocidoPorSes, 'maestro SES idéntico (no se modificó)')
    assert.deepEqual(voc.confirmadoPorOperador.renglones.map((r) => [r.articuloSesId, r.packCompraConfirmadoRevision]), origen.base.confirmadoPorOperador.renglones.map((r) => [r.articuloSesId, r.packCompraConfirmadoRevision]), 'matching y PackCompra intactos')
    assert.equal(voc.sugerenciasSES.renglones.every((r) => r.modalidadSugerida === modalidad), true)
    if (packs != null) assert.deepEqual(voc.sugerenciasSES.renglones.map((r) => Number(r.unidadesFisicasPorPresentacionSugeridas)), packs)
    assert.equal(voc.sugerenciasSES.confirmadaPorOperador, false)
    if (origen.enviada != null) {
      // Contra lo que efectivamente se envió en la prueba cruzada: sólo cambian los renglones de la sugerencia.
      const sinClases = (e) => ({ ...e, observadoEnDocumento: { ...e.observadoEnDocumento, pie: { ...e.observadoEnDocumento.pie, apariciones: e.observadoEnDocumento.pie.apariciones.map(({ claseOcr: _c, ...a }) => a) } } })
      const { sugerenciasSES: sv, ...restoVoc } = sinClases(voc)
      const { sugerenciasSES: se, ...restoEnviada } = sinClases(origen.enviada)
      assert.deepEqual(restoVoc, restoEnviada)
      assert.deepEqual({ ...sv, renglones: null }, { ...se, renglones: null })
      assert.deepEqual(sv.renglones.map((r) => r.numeroLinea), se.renglones.map((r) => r.numeroLinea))
    }
  })
}

test('la solicitud usa el prompt de vocabulario, COMPACTA_2 sin cambios y Terra Low, con el mismo prompt para los tres casos', () => {
  const pdf = { bytes: Buffer.from('%PDF-1.4 prueba'), sha256: 'a'.repeat(64), tamanoBytes: 15 }
  const a = prepararCasoVocabulario({ entrada: sintetica(['6.000000']), datos: {}, pdf, contexto: { modalidadHabitual: null } })
  const b = prepararCasoVocabulario({ entrada: sintetica(['1.000000']), datos: {}, pdf, contexto: CONTEXTO_HABITUAL })
  for (const prueba of [a, b]) {
    assert.deepEqual([prueba.solicitud.model, prueba.solicitud.reasoning, prueba.solicitud.store, prueba.solicitud.max_output_tokens], ['gpt-6.1-terra', { effort: 'low' }, false, 32000])
    assert.equal(prueba.solicitud.instructions, INSTRUCCIONES_PROMPT_7_VOCABULARIO)
    assert.deepEqual(prueba.solicitud.text.format.schema, ESQUEMA_RESPUESTA_COMPACTA_2)
    assert.equal(prueba.huellas.instruccionesSha256, HUELLA_INSTRUCCIONES_PROMPT_7_VOCABULARIO)
    assert.equal(prueba.huellas.esquemaSha256, HUELLA_ESQUEMA_COMPACTA_2)
    assert.doesNotMatch(JSON.stringify(prueba.solicitudRevisable), /JVBERi|base64,/)
  }
  assert.equal(a.solicitud.instructions, b.solicitud.instructions, 'el mismo prompt para todos los proveedores')
  assert.match(b.solicitud.input[0].content.find(({ type }) => type === 'input_text').text, /"modalidadSugerida":"UNIDAD_FISICA"/)
})
