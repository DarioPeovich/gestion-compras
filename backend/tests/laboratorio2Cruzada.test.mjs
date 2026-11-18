import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { HUELLA_ESQUEMA_COMPACTA_2, ESQUEMA_RESPUESTA_COMPACTA_2 } from '../src/domain/laboratorioIa/contratoCompacta2.js'
import { HUELLA_INSTRUCCIONES_PROMPT_7_LIBRE, INSTRUCCIONES_PROMPT_7_LIBRE } from '../src/domain/laboratorioIa/promptsLaboratorio2Libre.js'
import { HUELLA_INSTRUCCIONES_PROMPT_7 } from '../src/domain/laboratorioIa/promptsLaboratorio2PieFiscal.js'
import {
  ORIGEN_MODALIDAD_HABITUAL, construirEntradaCruzada, construirEntradaLibre, prepararCasoCruzado,
} from '../src/services/laboratorio2LibreExperimento.js'

// Prueba cruzada «sábana corta»: el mismo prompt libre y el mismo contrato en ambos proveedores; sólo cambia el contexto comercial de la
// entrada. Todo local: sin OpenAI.

const CONTEXTO_HABITUAL = {
  modalidadHabitual: 'UNIDADES_FISICAS',
  procedencia: 'Declaración del operador en esta prueba; no figura en compras_proveedores.semantica_cantidad_default (null) ni se persiste.',
  observacion: 'El proveedor factura por unidades físicas, aunque las descripciones incluyan presentaciones comerciales de varias unidades.',
}

test('el prompt libre, PROMPT_7 y COMPACTA_2 originales no cambian', () => {
  assert.ok(HUELLA_INSTRUCCIONES_PROMPT_7_LIBRE.startsWith('b9a50c30fd625c0b'))
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_7, 'b1316e1e2192af8cc84b420c4f5d889fe12969715ce4d8478f7ef50170146914')
  assert.equal(HUELLA_ESQUEMA_COMPACTA_2, 'a7d66e73136275121519d844a1208bead9dd80591428011195eac8ff05b29fd8')
  // El prompt no dice nada de proveedores ni de la modalidad habitual de ninguno: el contexto viaja sólo en la entrada.
  assert.doesNotMatch(INSTRUCCIONES_PROMPT_7_LIBRE, /Lincoln|Mayorista|L[oó]pez|Pepsi|Coca/i)
  assert.doesNotMatch(INSTRUCCIONES_PROMPT_7_LIBRE, /modalidadHabitualProveedor/)
})

const sintetica = () => ({
  version: 'LABORATORIO_IA_ENTRADA_2',
  observadoEnDocumento: { comprobante: {}, renglones: [{ numeroLinea: 1 }, { numeroLinea: 2 }], pie: { totales: {}, iva: [], conceptos: [], apariciones: [] } },
  conocidoPorSes: { articulosPorRenglon: [{ numeroLinea: 1, articuloSesId: 7 }, { numeroLinea: 2, articuloSesId: 8 }] },
  confirmadoPorOperador: {
    origen: 'PANTALLA_LABORATORIO_2', documentoId: 'd1', modoFacturacionGeneral: 'PACKS',
    renglones: [
      { numeroLinea: 1, articuloSesId: 7, modoFacturacion: 'PACK', unidadesPorPackConfirmadas: '6.000000', packCompraConfirmadoRevision: '6.000000' },
      { numeroLinea: 2, articuloSesId: 8, modoFacturacion: 'PACK', unidadesPorPackConfirmadas: '1.000000', packCompraConfirmadoRevision: '1.000000' },
    ],
  },
})

test('con modalidad habitual confirmada: es la sugerencia, con su procedencia, y la modalidad del documento sigue sin confirmar', () => {
  const original = sintetica()
  const copia = structuredClone(original)
  const entrada = construirEntradaCruzada({ entrada: original, datos: {}, contexto: CONTEXTO_HABITUAL })
  assert.deepEqual(original, copia, 'no muta la entrada original')
  const s = entrada.sugerenciasSES
  assert.equal(s.origen, ORIGEN_MODALIDAD_HABITUAL)
  assert.equal(s.confirmadaPorOperador, false, 'la modalidad de ESTE documento no está confirmada')
  assert.deepEqual(s.modalidadHabitualProveedor, { valor: 'UNIDADES_FISICAS', confirmadaPorOperador: true, procedencia: CONTEXTO_HABITUAL.procedencia, observacion: CONTEXTO_HABITUAL.observacion })
  assert.deepEqual(s.renglones, [{ numeroLinea: 1, modalidadSugerida: 'UNIDAD', unidadesPorPackSugeridas: null }, { numeroLinea: 2, modalidadSugerida: 'UNIDAD', unidadesPorPackSugeridas: null }])
  // La confirmación por documento sigue vacía y el matching y el PackCompra siguen intactos.
  assert.equal(entrada.confirmadoPorOperador.renglones.every((r) => r.modoFacturacion === null && r.unidadesPorPackConfirmadas === null), true)
  assert.deepEqual(entrada.confirmadoPorOperador.renglones.map((r) => [r.articuloSesId, r.packCompraConfirmadoRevision]), [[7, '6.000000'], [8, '1.000000']])
  // El contexto no incluye ninguna instrucción ni operación: sólo hechos y su procedencia.
  assert.doesNotMatch(JSON.stringify(s), /multipl|dividi|obligatori|ignor|debe /i)
})

test('sin modalidad habitual confirmada: se conserva la sugerencia derivada del PackCompra y se declara que no hay otra', () => {
  const libre = construirEntradaLibre({ entrada: sintetica(), datos: {} })
  const cruzada = construirEntradaCruzada({ entrada: sintetica(), datos: {}, contexto: { modalidadHabitual: null } })
  assert.deepEqual({ ...cruzada.sugerenciasSES }, { ...libre.sugerenciasSES, modalidadHabitualProveedor: null })
  assert.equal(cruzada.sugerenciasSES.origen, 'DERIVADA_DEL_PACKCOMPRA_POR_SES')
  assert.equal(cruzada.sugerenciasSES.modalidadHabitualProveedor, null, 'no se inventa una modalidad habitual')
  const { sugerenciasSES: _a, ...restoCruzada } = cruzada
  const { sugerenciasSES: _b, ...restoLibre } = libre
  assert.deepEqual(restoCruzada, restoLibre)
  assert.throws(() => construirEntradaCruzada({ entrada: sintetica(), datos: {}, contexto: { modalidadHabitual: 'OTRA' } }), /desconocida/)
})

// ───────── entradas reales: sólo cambió el contexto comercial previsto ─────────
const raiz = path.join(homedir(), '.ses-compras')
const leerJson = async (ruta) => JSON.parse(await readFile(ruta, 'utf8'))
const entradaLibreEnviada = (caso, marca) => leerJson(path.join(raiz, 'experimentos', 'laboratorio-2-libre', caso, marca, 'entrada.json'))
const casos = [
  ['Lincoln', 'lincoln', '2026-11-17T20-29-59-186Z', { modalidadHabitual: null }, async () => leerJson(path.join(raiz, 'experimentos', 'laboratorio-2-pie-fiscal-lincoln', '2026-11-17T19-23-29-813Z', 'entrada.json'))],
  ['Mayorista López', 'lopez', '2026-11-17T20-30-43-999Z', CONTEXTO_HABITUAL, async () => {
    const dir = path.join(raiz, 'laboratorio-ia', 'laboratorio-2', '603a6243-4c30-469d-a321-0f06fa0dbe7f', 'ec34a269-e398-402d-a46b-63c823795abd')
    return (await leerJson(path.join(dir, (await readdir(dir)).find((x) => x.startsWith('6aef6743'))))).entrada
  }],
]
for (const [nombre, caso, marca, contexto, cargarOriginal] of casos) {
  test(`${nombre}: respecto de la entrada del experimento libre sólo cambia sugerenciasSES (todo lo demás es idéntico)`, async (t) => {
    let original; let libreEnviada
    try { original = await cargarOriginal(); libreEnviada = await entradaLibreEnviada(caso, marca) } catch { t.skip('las entradas guardadas no están en este equipo'); return }
    const cruzada = construirEntradaCruzada({ entrada: original, datos: {}, contexto })
    const { sugerenciasSES: sc, ...restoCruzada } = cruzada
    const { sugerenciasSES: sl, ...restoLibre } = libreEnviada
    // Se compara contra lo que efectivamente se envió en la Etapa B del experimento libre (la parte del pie incluye claseOcr del documento, que
    // aquí no se reconstruye: se excluye ese único campo informativo).
    const sinClases = (e) => ({ ...e, observadoEnDocumento: { ...e.observadoEnDocumento, pie: { ...e.observadoEnDocumento.pie, apariciones: e.observadoEnDocumento.pie.apariciones.map(({ claseOcr: _c, ...a }) => a) } } })
    assert.deepEqual(sinClases(restoCruzada), sinClases(restoLibre))
    assert.notDeepEqual(sc, sl)
    if (contexto.modalidadHabitual == null) {
      assert.deepEqual(sc, { ...sl, modalidadHabitualProveedor: null }, 'Lincoln: sólo se explicita que no hay modalidad habitual confirmada')
    } else {
      assert.equal(sc.origen, ORIGEN_MODALIDAD_HABITUAL)
      assert.equal(sc.renglones.length, 18)
      assert.equal(sc.renglones.every((r) => r.modalidadSugerida === 'UNIDAD' && r.unidadesPorPackSugeridas === null), true)
      assert.equal(sc.confirmadaPorOperador, false)
      assert.deepEqual(cruzada.confirmadoPorOperador.renglones.map((r) => r.packCompraConfirmadoRevision), original.confirmadoPorOperador.renglones.map((r) => r.packCompraConfirmadoRevision), 'PackCompra confirmados intactos')
    }
  })
}

test('la solicitud cruzada usa el prompt libre y COMPACTA_2 sin cambios; el PDF no se copia a lo revisable', () => {
  const pdf = { bytes: Buffer.from('%PDF-1.4 prueba'), sha256: 'a'.repeat(64), tamanoBytes: 15 }
  const prueba = prepararCasoCruzado({ entrada: sintetica(), datos: {}, pdf, contexto: CONTEXTO_HABITUAL })
  assert.equal(prueba.solicitud.instructions, INSTRUCCIONES_PROMPT_7_LIBRE)
  assert.deepEqual(prueba.solicitud.text.format.schema, ESQUEMA_RESPUESTA_COMPACTA_2)
  assert.deepEqual([prueba.solicitud.model, prueba.solicitud.reasoning, prueba.solicitud.store], ['gpt-6.1-terra', { effort: 'low' }, false])
  assert.equal(prueba.huellas.instruccionesSha256, HUELLA_INSTRUCCIONES_PROMPT_7_LIBRE)
  assert.equal(prueba.huellas.esquemaSha256, HUELLA_ESQUEMA_COMPACTA_2)
  assert.doesNotMatch(JSON.stringify(prueba.solicitudRevisable), /JVBERi|base64,/)
  const texto = prueba.solicitud.input[0].content.find(({ type }) => type === 'input_text').text
  assert.match(texto, /"modalidadHabitualProveedor":\{"valor":"UNIDADES_FISICAS"/)
})
