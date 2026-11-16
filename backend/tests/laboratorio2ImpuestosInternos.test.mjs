import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { revisarEstructura } from '../scripts/experimentos/laboratorio2Lincoln254179.mjs'
import {
  AMPLIACION_PROMPT_5, AMPLIACION_PROMPT_6, INSTRUCCIONES_PROMPT_3, INSTRUCCIONES_PROMPT_5, INSTRUCCIONES_PROMPT_6,
  PROMPTS_LABORATORIO_2, PROMPT_ACTIVO_LABORATORIO_2,
} from '../src/domain/laboratorioIa/promptsLaboratorio2.js'
import { cargarFuenteDesdeEjecucionesGuardadas } from '../src/services/laboratorio2HidratacionService.js'
import {
  HUELLA_INSTRUCCIONES_LABORATORIO_2, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_3, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_5,
  HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_6, huellasPromptYEsquema,
} from '../src/services/laboratorio2Service.js'

// Laboratorio 2: interpretación de impuestos internos (PROMPT_6). Sin red ni IA: se verifica el texto del prompt, su versionado y que
// el circuito de hidratación y la revisión estructural acepten sus resultados (0, importe o null) sin que el backend los transforme.

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')
const lineas = (texto) => texto.split('\n')

test('PROMPT_6 es una versión nueva y activa; PROMPT_2, PROMPT_3 y PROMPT_5 conservan su texto y su huella', () => {
  assert.equal(PROMPT_ACTIVO_LABORATORIO_2, 'LABORATORIO_2_PROMPT_6')
  assert.deepEqual(Object.keys(PROMPTS_LABORATORIO_2), ['LABORATORIO_2_PROMPT_2', 'LABORATORIO_2_PROMPT_3', 'LABORATORIO_2_PROMPT_5', 'LABORATORIO_2_PROMPT_6'])
  assert.equal(PROMPTS_LABORATORIO_2.LABORATORIO_2_PROMPT_2.sha256, HUELLA_INSTRUCCIONES_LABORATORIO_2)
  assert.equal(PROMPTS_LABORATORIO_2.LABORATORIO_2_PROMPT_3.sha256, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_3)
  assert.equal(PROMPTS_LABORATORIO_2.LABORATORIO_2_PROMPT_5.sha256, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_5)
  assert.equal(HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_5, '04192674094cfca11a1bd5f9e610de9cc67061fa7596f10792c6481614e5955f', 'huella de PROMPT_5 sin cambios')
  assert.equal(PROMPTS_LABORATORIO_2.LABORATORIO_2_PROMPT_6.sha256, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_6)
  assert.equal(sha256(INSTRUCCIONES_PROMPT_6), HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_6)
  assert.equal(sha256(INSTRUCCIONES_PROMPT_5), HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_5)
  assert.notEqual(HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_6, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_5)
  assert.equal(huellasPromptYEsquema('LABORATORIO_2_PROMPT_6').instruccionesSha256, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_6)
  assert.ok(INSTRUCCIONES_PROMPT_6.endsWith(AMPLIACION_PROMPT_6))
  assert.ok(INSTRUCCIONES_PROMPT_5.endsWith(AMPLIACION_PROMPT_5), 'PROMPT_5 sigue terminando en su sección')
})

test('PROMPT_6 sólo cambia las dos frases de impuesto interno de PROMPT_5 y agrega su sección: cantidades, modos, costos, netos e IVA quedan iguales', () => {
  const antes = lineas(INSTRUCCIONES_PROMPT_5)
  const despues = lineas(INSTRUCCIONES_PROMPT_6.slice(0, INSTRUCCIONES_PROMPT_6.length - AMPLIACION_PROMPT_6.length - 2))
  assert.equal(despues.length, antes.length, 'mismo número de líneas antes de la sección nueva')
  const cambiadas = antes.map((linea, i) => [linea, despues[i]]).filter(([a, b]) => a !== b)
  assert.equal(cambiadas.length, 2, 'sólo dos líneas modificadas')
  for (const [anterior] of cambiadas) assert.match(anterior, /impuestoInterno|impuesto interno/i)
  // Las reglas de cantidades/modos/costos/netos de PROMPT_5 siguen textuales.
  for (const fragmento of [
    'Se obtiene de la cantidad impresa según modoFacturacion',
    'Con modoFacturacion UNIDAD o PACK la magnitud de la cantidad impresa está confirmada',
    '1. UNIDAD: la cantidad impresa representa unidades físicas',
    '2. PACK: la cantidad impresa representa packs',
    'costoUnitarioFisico es el neto del renglón',
    '- netoLinea: importe neto total del renglón',
    'Mantené el IVA y las percepciones separados del impuesto interno.',
  ]) assert.ok(INSTRUCCIONES_PROMPT_6.includes(fragmento), fragmento)
  assert.ok(INSTRUCCIONES_PROMPT_6.includes(AMPLIACION_PROMPT_5), 'la sección del modo documental queda íntegra')
})

test('los cuatro escenarios de impuestos internos están definidos: importe, 0 sin indicios, null con indicios y null ante contradicción', () => {
  const t = AMPLIACION_PROMPT_6
  // 1. Identificado y cuantificado → importe total del renglón.
  assert.match(t, /1\. Identificado y cuantificado:[^\n]*devolvé ese importe TOTAL del renglón/)
  // 2. Sin indicios → 0, con el significado acordado (ausencia identificada, no exención).
  assert.match(t, /2\. Sin indicios:[^\n]*no informa impuestos internos[^\n]*ni presenta indicios de que estén incluidos como concepto identificable[^\n]*devolvé 0\./)
  assert.match(t, /no hay impuesto interno identificado documentalmente; no afirma que el artículo esté exento ni que el tributo no corresponda/)
  // 3. Indicios sin importe determinable → null con explicación.
  assert.match(t, /3\. Indicios sin importe determinable:[^\n]*no podés determinar el importe[^\n]*devolvé null y explicá en incertidumbres/)
  // 4. Contradicción → conservar la incertidumbre e informar la discrepancia.
  assert.match(t, /4\. Contradicciones:[^\n]*no elijas el valor más cómodo[^\n]*devolvé null[^\n]*informá la discrepancia, con ambos valores, en incertidumbres/)
  // El 0 queda acotado a impuestoInterno sin indicios; el resto de los datos desconocidos siguen en null.
  assert.match(t, /sólo se aplica a impuestoInterno cuando no hay ningún indicio[^\n]*null significa desconocido y que nunca se usa 0/)
  assert.match(t, /El IVA, las percepciones y los demás tributos no son impuestos internos/)
})

test('PROMPT_6 es coherente: ya no quedan las frases que mandaban null por ausencia de impuesto interno', () => {
  assert.ok(!INSTRUCCIONES_PROMPT_6.includes('null si el documento no muestra ninguno'))
  assert.ok(!INSTRUCCIONES_PROMPT_6.includes('5. Si no hay evidencia suficiente del impuesto interno, declaralo desconocido (null)'))
  assert.ok(INSTRUCCIONES_PROMPT_6.includes('5. Si hay indicios de impuesto interno pero no evidencia suficiente para determinar su importe, declaralo desconocido (null)'))
  assert.ok(INSTRUCCIONES_PROMPT_6.includes('Si no hay indicios, rige la sección final «Interpretación de impuestos internos»'))
  // Las reglas de combustibles que sí distinguen componentes siguen vigentes (item 4: un componente sin total → null).
  assert.ok(INSTRUCCIONES_PROMPT_6.includes('4. Si informa sólo un componente y no permite determinar el otro ni el total, devolvé impuestoInterno null'))
  assert.ok(INSTRUCCIONES_PROMPT_6.includes('El importe de impuestoInterno debe corresponder al artículo (renglón), no sólo al pie fiscal global.'))
  // La nueva sección es general: sin proveedores, importes de ejemplo ni fórmulas.
  assert.doesNotMatch(AMPLIACION_PROMPT_6, /Trafigura|Puma|Lincoln|Baidist|Maxiconsumo|Mayorista|L[oó]pez|Giuseppe|Nanni|Coca|Pepsi/i)
  assert.doesNotMatch(AMPLIACION_PROMPT_6, /\d[.,]\d|formula:|condicionJs|=>|eval\(/)
  // PROMPT_3 no cambió.
  assert.ok(!INSTRUCCIONES_PROMPT_3.includes('Interpretación de impuestos internos'))
})

test('la respuesta con 0, con un importe o con null es estructuralmente válida y el backend no convierte null en cero', async () => {
  const entrada = { conocidoPorSes: { articulosPorRenglon: [{ numeroLinea: 1, articuloSesId: 7 }] } }
  const respuesta = (impuestoInterno) => ({
    version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1',
    renglones: [{
      numeroLinea: 1, articuloSesId: 7, cantidadFisica: '18', costoUnitarioFisico: '3115.61', netoLinea: '56081.01', impuestoInterno,
      importesDocumentales: [], explicacion: 'x', incertidumbres: [],
    }],
    observaciones: [],
  })
  for (const valor of ['0', '1250.50', null]) {
    const estructura = revisarEstructura({ json: respuesta(valor), entrada })
    assert.equal(estructura.valida, true, `impuestoInterno ${valor}`)
    assert.equal(estructura.cobertura.completa, true)
  }
  // Ningún código del servicio ni de la hidratación del backend transforma impuestoInterno: lo guardado es lo que respondió la IA.
  for (const ruta of ['../src/services/laboratorio2Service.js', '../src/services/laboratorio2HidratacionService.js']) {
    const fuente = await readFile(new URL(ruta, import.meta.url), 'utf8')
    assert.doesNotMatch(fuente, /impuestoInterno\s*(\?\?|\|\|)|impuestoInterno\s*==\s*null/, `${ruta} no completa impuestoInterno`)
  }
})

test('la hidratación hacia NuevoComprobante acepta ejecuciones con PROMPT_6 (y PROMPT_3 / PROMPT_5) y rechaza PROMPT_2', async () => {
  const documentoId = 'ec34a269-e398-402d-a46b-63c823795abd'
  const pdf = 'a'.repeat(64)
  const registro = (instrucciones, ejecucionId) => ({
    ejecucionId,
    estado: 'COMPLETADA',
    estructura: { valida: true, cobertura: { completa: true } },
    versiones: { instrucciones, esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', pdfSha256: pdf },
    respuestaOriginal: { json: { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', renglones: [] } },
    metricas: { modeloUtilizado: 'gpt-6.1-terra', razonamientoUtilizado: 'low' },
    entrada: { confirmadoPorOperador: { documentoId } },
    documento: { id: documentoId, proveedorImpreso: { razonSocial: 'Proveedor' } },
  })
  const cargar = (instrucciones) => cargarFuenteDesdeEjecucionesGuardadas({
    ejecuciones: { listar: async () => [registro(instrucciones, `ejecucion-${instrucciones}`)] }, empresaId: 'e', documentoId, pdfSha256: pdf,
  })
  for (const version of ['LABORATORIO_2_PROMPT_3', 'LABORATORIO_2_PROMPT_5', 'LABORATORIO_2_PROMPT_6']) {
    const fuente = await cargar(version)
    assert.equal(fuente.ejecucionId, `ejecucion-${version}`)
  }
  await assert.rejects(cargar('LABORATORIO_2_PROMPT_2'), (error) => error.code === 'LABO2_HIDRATACION_SIN_EJECUCION')
})
