import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DETENCIONES_CICLO_ECONOMIA,
  MAXIMO_INFERENCIAS_ECONOMIA_V3,
  construirRegistroCicloEconomiaV3,
  ejecutarCicloEconomiaV3,
} from '../src/services/cicloAutocorreccionEconomiaService.js'
import { InterpretacionContextualError } from '../src/services/errorInterpretacionContextual.js'
import { obtenerReviewV3EconomiaHabilitado } from '../src/config/openaiEtapasConfig.js'
import { crearGuardaConcurrenciaIA } from '../src/services/iaContextualOperacion.js'
import {
  INSTRUCCIONES_ETAPA,
  INSTRUCCIONES_SEGUNDO_INTENTO_ECONOMIA,
  crearServicioInterpretacionEtapas,
} from '../src/services/interpretacionEtapasReviewService.js'
import { crearRevisionDocumentoComprasService } from '../src/services/revisionDocumentoComprasService.js'
import { errorTiempoAgotado } from '../src/services/streamRespuestaOpenAI.js'
import {
  CANTIDAD_CONFIRMADA, DOC, caso, col, crearDb, op, payloadEconomia, precio, respuestaEconomia,
} from './helpers/verificacionEconomiaEtapa.mjs'

// Review V3 — Paso 3. Ciclo acotado de ECONOMIA con respuestas de IA SIMULADAS (ninguna llamada a
// OpenAI). Las verificaciones son las reales de SES.

const D = DETENCIONES_CICLO_ECONOMIA
const EMPRESA = '603a6243-4c30-469d-a321-0f06fa0dbe7f'
const CLAVES_V2 = ['etapa', 'estado', 'estadoIA', 'requiereOperadorIA', 'propuesta', 'calculos', 'explicaciones', 'ambiguedades', 'incoherencias', 'pendientes', 'contradicciones', 'metadatos']

// Respuestas de referencia sobre el caso «precio menos impuesto interno» (6 × (1200 − 200) = 6000).
const CORRECTA = () => respuestaEconomia()
const SOLO_PRECIO = () => respuestaEconomia({ precioCosto: precio(col(3)) }) // AJUSTE_PRECISION_NO_EXPLICADO
const SOLO_PRECIO_CONTRADICE = () => respuestaEconomia({ precioCosto: precio(col(3)), impInterno: { estado: 'COLUMNA', ordenColumna: 4, magnitud: 'TOTAL_LINEA' } })
const CORRECTA_CONTRADICE = () => respuestaEconomia({ impInterno: { estado: 'COLUMNA', ordenColumna: 4, magnitud: 'TOTAL_LINEA' } })
const NO_DETERMINABLE = () => respuestaEconomia({ precioCosto: { estado: 'NO_DETERMINABLE', tokens: [] } })

// `guion`: una entrada por llamada — respuesta, Error a lanzar o función (argumentos) → promesa.
const preparar = ({ guion, maestros = caso.maestros, guardaIA = crearGuardaConcurrenciaIA({ obtenerMaximo: () => 10 }), reloj = null, presupuestoMs = 900_000, v3 = () => true } = {}) => {
  const consultas = []
  const ciclos = []
  const registrosIA = []
  let tiempo = 0
  const servicio = crearRevisionDocumentoComprasService({
    empresaHabilitadaIA: () => true,
    registrarIA: (evento) => registrosIA.push(evento),
    cargarTiposIva: async () => [{ ivaTiposID: 5, alicuota: '21.00' }],
    guardaIA,
    reviewV3EconomiaHabilitado: v3,
    registrarCicloEconomiaV3: (evento) => ciclos.push(construirRegistroCicloEconomiaV3(evento)),
    configCicloEconomiaV3: () => ({ presupuestoMs, minimoSegundoIntentoMs: 120_000 }),
    ahora: () => tiempo,
    interpretacionEtapas: {
      consultarIA: async (argumentos) => {
        consultas.push(structuredClone(argumentos))
        const paso = guion[consultas.length - 1]
        if (reloj) tiempo += reloj[consultas.length - 1] ?? 0
        if (paso === undefined) throw new Error('llamada no prevista')
        if (paso instanceof Error) throw paso
        const respuesta = typeof paso === 'function' ? await paso(argumentos) : paso
        return {
          respuesta: structuredClone(respuesta),
          metadatos: { modelo: 'simulado', razonamiento: 'high', duracionMs: 10 * consultas.length, usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 } },
        }
      },
    },
  })
  const escrituras = []
  const interpretar = async ({ documento, payload = payloadEconomia(), usuarioId = 'u' } = {}) => {
    const db = crearDb(documento ?? await caso.documento(), maestros)
    try {
      return await servicio.interpretarEtapa({ db, id: DOC, payload, empresaId: EMPRESA, usuarioId, windevApiUrl: 'http://windev.test/' })
    } finally {
      escrituras.push(...db.escrituras)
    }
  }
  return { servicio, consultas, ciclos, registrosIA, interpretar, escrituras }
}
const ultimoCiclo = ({ ciclos }) => ciclos.at(-1)

test('1. primera aceptada: una sola llamada, resultado V2 verificado', async () => {
  const p = preparar({ guion: [CORRECTA()] })
  const resultado = await p.interpretar()
  assert.equal(p.consultas.length, 1)
  assert.deepEqual(Object.keys(p.consultas[0]), ['etapa', 'evidencia'], 'la primera llamada es la de V2')
  assert.equal(resultado.estado, 'VERIFICADA')
  assert.deepEqual([ultimoCiclo(p).detencion, ultimoCiclo(p).inferencias], [D.PRIMERA_ACEPTADA, 1])
})

test('2. ambigüedades narrativas pero conciliada: una sola llamada y estado V2 intacto', async () => {
  const p = preparar({ guion: [respuestaEconomia({ estado: 'PARCIAL', requiereOperador: true, ambiguedades: [{ numeroLinea: null, descripcion: 'x0 en la columna de cantidad' }] })] })
  const resultado = await p.interpretar()
  assert.equal(p.consultas.length, 1)
  assert.equal(resultado.estado, 'CON_PENDIENTES')
  assert.equal(ultimoCiclo(p).detencion, D.PRIMERA_ACEPTADA)
})

test('3. primera no corregible (falta maestro / IA no determina): una sola llamada', async () => {
  for (const [guion, maestros] of [[[CORRECTA()], []], [[NO_DETERMINABLE()], caso.maestros]]) {
    const p = preparar({ guion, maestros })
    await p.interpretar()
    assert.equal(p.consultas.length, 1)
    assert.equal(ultimoCiclo(p).detencion, D.PRIMERA_NO_CORREGIBLE)
    assert.equal(ultimoCiclo(p).intentos[0].clasificacion, 'REQUIERE_DATOS_O_OPERADOR')
  }
})

test('4. primera corregible y segunda aceptada: se selecciona la segunda', async () => {
  const p = preparar({ guion: [SOLO_PRECIO(), CORRECTA()] })
  const resultado = await p.interpretar()
  assert.equal(p.consultas.length, 2)
  assert.equal(resultado.estado, 'VERIFICADA')
  assert.equal(resultado.calculos.propuestasEconomicas[0].resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '1000.000000')
  const segunda = p.consultas[1]
  assert.deepEqual(segunda.evidencia, p.consultas[0].evidencia, 'misma evidencia original')
  assert.equal(segunda.retroalimentacion.version, 'REVIEW_V3_FEEDBACK_1')
  assert.equal(segunda.retroalimentacion.habilitaReintento, true)
  assert.deepEqual(segunda.retroalimentacion.retroalimentacion.hipotesisAnterior.precioCosto.tokens, [col(3)])
  assert.ok(segunda.plazoMaximoMs > 0 && segunda.plazoMaximoMs <= 900_000)
  assert.deepEqual([ultimoCiclo(p).detencion, ultimoCiclo(p).intentoSeleccionado], [D.SEGUNDA_ACEPTADA, 2])
})

test('5. mejora estricta: menos bloqueos SES y ninguno nuevo → se selecciona la segunda', async () => {
  const p = preparar({ guion: [SOLO_PRECIO_CONTRADICE(), SOLO_PRECIO()] })
  const resultado = await p.interpretar()
  assert.deepEqual(resultado.contradicciones, [])
  assert.deepEqual(resultado.pendientes.map(({ codigo }) => codigo), ['AJUSTE_PRECISION_NO_EXPLICADO'])
  assert.deepEqual([ultimoCiclo(p).detencion, ultimoCiclo(p).intentoSeleccionado], [D.SEGUNDA_MEJORA_ESTRICTA, 2])
})

test('6. hipótesis repetida (aunque cambien explicación y ambigüedades) → se conserva la primera', async () => {
  const p = preparar({ guion: [SOLO_PRECIO(), respuestaEconomia({ precioCosto: precio(col(3)), explicacion: 'Otra explicación', ambiguedades: [{ numeroLinea: 1, descripcion: 'duda' }] })] })
  const resultado = await p.interpretar()
  assert.equal(p.consultas.length, 2)
  assert.equal(resultado.explicaciones[0].texto, 'El precio impreso incluye el impuesto interno.', 'resultado del primer intento')
  assert.deepEqual([ultimoCiclo(p).detencion, ultimoCiclo(p).intentoSeleccionado], [D.HIPOTESIS_REPETIDA, 1])
})

test('7. segunda peor (no corregible o con más bloqueos) → se conserva la primera', async () => {
  for (const [segunda, esperado] of [[NO_DETERMINABLE(), D.SEGUNDA_PEOR], [SOLO_PRECIO_CONTRADICE(), D.SEGUNDA_PEOR]]) {
    const p = preparar({ guion: [SOLO_PRECIO(), segunda] })
    const resultado = await p.interpretar()
    assert.deepEqual(resultado.pendientes.map(({ codigo }) => codigo), ['AJUSTE_PRECISION_NO_EXPLICADO'])
    assert.deepEqual(resultado.contradicciones, [])
    assert.deepEqual([ultimoCiclo(p).detencion, ultimoCiclo(p).intentoSeleccionado], [esperado, 1])
  }
})

test('8. segunda incomparable (cambia un bloqueo por otro) → se conserva la primera', async () => {
  const p = preparar({ guion: [SOLO_PRECIO(), CORRECTA_CONTRADICE()] })
  const resultado = await p.interpretar()
  assert.deepEqual(resultado.pendientes.map(({ codigo }) => codigo), ['AJUSTE_PRECISION_NO_EXPLICADO'])
  assert.deepEqual([ultimoCiclo(p).detencion, ultimoCiclo(p).intentoSeleccionado], [D.SEGUNDA_INCOMPARABLE, 1])
})

test('9. error de API en la segunda: se conserva el primer resultado verificado, sin error HTTP', async () => {
  const p = preparar({ guion: [SOLO_PRECIO(), new InterpretacionContextualError('OPENAI_ERROR', 'falla', 502)] })
  const resultado = await p.interpretar()
  assert.equal(p.consultas.length, 2)
  assert.deepEqual(resultado.pendientes.map(({ codigo }) => codigo), ['AJUSTE_PRECISION_NO_EXPLICADO'])
  const ciclo = ultimoCiclo(p)
  assert.deepEqual([ciclo.detencion, ciclo.intentoSeleccionado, ciclo.intentos[1].error], [D.SEGUNDA_FALLIDA, 1, 'IA_NO_DISPONIBLE'])
  assert.ok(p.registrosIA.some((evento) => evento.resultado === 'error' && evento.codigoPublico === 'IA_NO_DISPONIBLE'), 'la falla queda registrada como en V2')
})

test('10. timeout en la segunda: se conserva la primera', async () => {
  const p = preparar({ guion: [SOLO_PRECIO(), errorTiempoAgotado('req_x')] })
  const resultado = await p.interpretar()
  assert.deepEqual(resultado.pendientes.map(({ codigo }) => codigo), ['AJUSTE_PRECISION_NO_EXPLICADO'])
  assert.deepEqual([ultimoCiclo(p).detencion, ultimoCiclo(p).intentos[1].error], [D.SEGUNDA_FALLIDA, 'IA_TIEMPO_AGOTADO'])
})

test('11. segunda respuesta inválida: se conserva la primera', async () => {
  const p = preparar({ guion: [SOLO_PRECIO(), { estado: 'RESUELTO' }] })
  const resultado = await p.interpretar()
  assert.deepEqual(resultado.pendientes.map(({ codigo }) => codigo), ['AJUSTE_PRECISION_NO_EXPLICADO'])
  assert.deepEqual([ultimoCiclo(p).detencion, ultimoCiclo(p).intentoSeleccionado], [D.SEGUNDA_INVALIDA, 1])
})

test('12. presupuesto: sin tiempo suficiente no hay segunda; con tiempo, su plazo se acota a lo que resta', async () => {
  const agotado = preparar({ guion: [SOLO_PRECIO(), CORRECTA()], reloj: [850_000] })
  await agotado.interpretar()
  assert.equal(agotado.consultas.length, 1)
  assert.equal(ultimoCiclo(agotado).detencion, D.PRESUPUESTO_AGOTADO)
  const justo = preparar({ guion: [SOLO_PRECIO(), CORRECTA()], reloj: [700_000] })
  await justo.interpretar()
  assert.equal(justo.consultas[1].plazoMaximoMs, 200_000)
})

test('13. máximo absoluto de dos inferencias, en cualquier secuencia', async () => {
  const secuencias = [
    [SOLO_PRECIO(), SOLO_PRECIO_CONTRADICE(), CORRECTA()],
    [SOLO_PRECIO_CONTRADICE(), SOLO_PRECIO(), CORRECTA()],
    [SOLO_PRECIO(), CORRECTA_CONTRADICE(), CORRECTA()],
    [SOLO_PRECIO(), SOLO_PRECIO(), SOLO_PRECIO()],
  ]
  for (const guion of secuencias) {
    const p = preparar({ guion })
    await p.interpretar()
    assert.ok(p.consultas.length <= MAXIMO_INFERENCIAS_ECONOMIA_V3)
    assert.ok(ultimoCiclo(p).inferencias <= 2)
  }
  // Directo sobre el ciclo: cada respuesta corregible y distinta; jamás una tercera llamada.
  let llamadas = 0
  const ciclo = await ejecutarCicloEconomiaV3({
    consultar: async () => { llamadas += 1; return { respuesta: respuestaEconomia({ precioCosto: precio(col(3), op('*'), { tipo: 'CONSTANTE', valor: String(llamadas) }) }), metadatos: null } },
    verificar: async () => ({
      etapa: 'ECONOMIA', estado: 'CON_PENDIENTES', incoherencias: [], contradicciones: [],
      pendientes: [{ ambito: 'ECONOMIA', codigo: 'AJUSTE_PRECISION_NO_EXPLICADO', mensaje: 'x', renglones: [1], columnas: [] }],
      calculos: { propuestasEconomicas: [], conciliacionEconomica: null },
    }),
    presupuestoMs: 900_000,
    minimoSegundoIntentoMs: 1,
  })
  assert.equal(llamadas, 2)
  assert.equal(ciclo.telemetria.inferencias, 2)
})

test('14. concurrencia: una sola guarda por documento durante todo el ciclo', async () => {
  const guardaIA = crearGuardaConcurrenciaIA({ obtenerMaximo: () => 10 })
  let liberarSegunda
  const segundaPendiente = new Promise((resolver) => { liberarSegunda = resolver })
  let avisarSegunda
  const segundaIniciada = new Promise((resolver) => { avisarSegunda = resolver })
  const p = preparar({ guardaIA, guion: [SOLO_PRECIO(), async () => { avisarSegunda(); await segundaPendiente; return CORRECTA() }] })
  const enCurso = p.interpretar()
  await segundaIniciada
  // Entre intentos (durante la segunda inferencia) la guarda sigue ocupada para el documento.
  assert.equal(guardaIA.activas(), 1)
  await assert.rejects(p.interpretar({ usuarioId: 'otro' }), (error) => error.code === 'IA_ANALISIS_EN_CURSO')
  assert.ok(p.registrosIA.some((evento) => evento.resultado === 'rechazado' && evento.codigoPublico === 'IA_ANALISIS_EN_CURSO'))
  liberarSegunda()
  assert.equal((await enCurso).estado, 'VERIFICADA')
  assert.equal(guardaIA.activas(), 0, 'la guarda se libera al terminar el ciclo')
  assert.equal(p.consultas.length, 2, 'la solicitud rechazada no consultó a la IA')
})

test('15. decisiones confirmadas protegidas: la segunda no puede contradecirlas y la evidencia no cambia', async () => {
  const p = preparar({ guion: [SOLO_PRECIO(), CORRECTA_CONTRADICE()] })
  const resultado = await p.interpretar()
  const [primera, segunda] = p.consultas
  assert.deepEqual(segunda.evidencia.decisionesOperador, primera.evidencia.decisionesOperador)
  assert.ok(segunda.retroalimentacion.retroalimentacion.restricciones.some(({ codigo }) => codigo === 'DECISIONES_OPERADOR_INMUTABLES'))
  // La segunda contradice el tributo confirmado: SES lo detecta y no se elige.
  assert.deepEqual(resultado.contradicciones, [])
  assert.equal(ultimoCiclo(p).intentos[1].clasificacion, 'RECHAZADA_CORREGIBLE')
  // La retroalimentación no lleva la fórmula esperada (precio − impuesto interno) ni decisiones duplicadas.
  const json = JSON.stringify(segunda.retroalimentacion)
  assert.ok(!json.includes('{"tipo":"OPERADOR","valor":"-"}'))
  assert.ok(!json.includes('"semantica"'))
})

test('16. sin persistencia ni aprendizaje: cero escrituras en todo el ciclo', async () => {
  for (const guion of [[SOLO_PRECIO(), CORRECTA()], [SOLO_PRECIO(), SOLO_PRECIO()], [CORRECTA()]]) {
    const p = preparar({ guion })
    await p.interpretar()
    assert.deepEqual(p.escrituras, [])
  }
})

test('17. contrato HTTP V2 sin cambios: mismas claves y metadatos públicos, sin datos del ciclo', async () => {
  const p = preparar({ guion: [SOLO_PRECIO(), CORRECTA()] })
  const resultado = await p.interpretar()
  assert.deepEqual(Object.keys(resultado), CLAVES_V2)
  assert.deepEqual(resultado.metadatos, { modelo: 'simulado', razonamiento: 'high', duracionMs: 20 })
  const json = JSON.stringify(resultado)
  for (const interno of ['telemetria', 'retroalimentacion', 'REVIEW_V3', 'detencion', 'intentoSeleccionado']) assert.ok(!json.includes(interno), interno)
  // El registro del ciclo es acotado: sin respuestas, hipótesis, evidencia ni prompts.
  const registro = JSON.stringify(ultimoCiclo(p))
  for (const prohibido of ['tokens', 'precioCosto', 'evidencia', 'explicacion', 'Producto']) assert.ok(!registro.includes(prohibido), prohibido)
  assert.deepEqual(ultimoCiclo(p).intentos.map(({ intento, motivoEjecucion, totalTokens }) => [intento, motivoEjecucion, totalTokens]),
    [[1, 'PRIMERA_INFERENCIA', 120], [2, 'RECHAZADA_CORREGIBLE', 120]])
})

test('18. COLUMNAS, CANTIDAD y PIE: una única llamada V2, sin retroalimentación ni ciclo', async () => {
  for (const etapa of ['COLUMNAS', 'CANTIDAD', 'PIE']) {
    const p = preparar({ guion: [{ estado: 'RESUELTO' }, CORRECTA()] })
    const payload = {
      etapa, proveedorId: 7, articulos: caso.articulos, clasificacionRenglones: [],
      columnas: etapa === 'COLUMNAS' ? null : payloadEconomia().columnas,
      cantidad: etapa === 'PIE' ? CANTIDAD_CONFIRMADA : null,
    }
    const resultado = await p.interpretar({ payload })
    assert.equal(p.consultas.length, 1, etapa)
    assert.deepEqual(Object.keys(p.consultas[0]), ['etapa', 'evidencia'], etapa)
    assert.equal(resultado.etapa, etapa)
    assert.equal(p.ciclos.length, 0, etapa)
  }
})

test('consultarIA: la segunda llamada agrega instrucciones y retroalimentación, acota el plazo y sólo vale para ECONOMIA', async () => {
  const llamadas = []
  const clientes = []
  const etapas = crearServicioInterpretacionEtapas({
    obtenerConfig: () => ({ apiKey: 'k', model: 'modelo-x', reasoningEffort: 'high', maxOutputTokens: 10, timeoutMs: 600_000, transporteTimeoutMs: 660_000 }),
    crearPlazo: (ms) => { llamadas.plazos = [...(llamadas.plazos ?? []), ms]; return { signal: undefined, vencido: () => false, cancelar: () => {} } },
    crearCliente: (config) => {
      clientes.push(config)
      return {
        responses: {
          create: (parametros) => {
            llamadas.push(parametros)
            const final = { status: 'completed', output_text: JSON.stringify(CORRECTA()) }
            return { withResponse: async () => ({ request_id: 'req_1', data: (async function* () { yield { type: 'response.completed', response: final } })() }) }
          },
        },
      }
    },
  })
  const evidencia = { etapa: 'ECONOMIA', evidenciaDocumental: {} }
  await etapas.consultarIA({ etapa: 'ECONOMIA', evidencia })
  assert.equal(llamadas[0].instructions, INSTRUCCIONES_ETAPA.ECONOMIA)
  assert.equal(llamadas[0].input[0].content[0].text, `Evidencia, datos maestros y decisiones del operador:\n${JSON.stringify(evidencia)}`)
  const retroalimentacion = { version: 'REVIEW_V3_FEEDBACK_1', habilitaReintento: true, retroalimentacion: { diagnosticos: [] } }
  await etapas.consultarIA({ etapa: 'ECONOMIA', evidencia, retroalimentacion, plazoMaximoMs: 200_000 })
  assert.equal(llamadas[1].instructions, `${INSTRUCCIONES_ETAPA.ECONOMIA}\n\n${INSTRUCCIONES_SEGUNDO_INTENTO_ECONOMIA}`)
  assert.ok(llamadas[1].input[0].content[0].text.endsWith(JSON.stringify(retroalimentacion)))
  assert.deepEqual([llamadas[1].store, llamadas[1].stream], [false, true])
  assert.deepEqual([clientes[1].timeoutMs, llamadas.plazos[1]], [200_000, 200_000])
  await etapas.consultarIA({ etapa: 'ECONOMIA', evidencia, retroalimentacion, plazoMaximoMs: 9_000_000 })
  assert.equal(clientes[2].timeoutMs, 600_000, 'el presupuesto nunca amplía el timeout de la etapa')
  for (const [etapa, retro] of [['COLUMNAS', retroalimentacion], ['ECONOMIA', { ...retroalimentacion, habilitaReintento: false }], ['ECONOMIA', { ...retroalimentacion, version: 'OTRA' }]]) {
    await assert.rejects(etapas.consultarIA({ etapa, evidencia, retroalimentacion: retro }), (error) => error.code === 'RETROALIMENTACION_INVALIDA')
  }
  assert.equal(llamadas.length, 3, 'una retroalimentación inválida no llega a OpenAI')
})

// ═════════════ Interruptor temporal SES_REVIEW_V3_ECONOMIA_HABILITADO ═════════════
// Las pruebas pasan un entorno propio: nunca modifican process.env.

const ENTORNOS = [
  ['ausente', {}, false],
  ['false', { SES_REVIEW_V3_ECONOMIA_HABILITADO: 'false' }, false],
  ['true', { SES_REVIEW_V3_ECONOMIA_HABILITADO: 'true' }, true],
  ...['TRUE', 'True', '1', 'yes', 'si', ' true', 'true ', '', 'undefined'].map((valor) => [`inválido «${valor}»`, { SES_REVIEW_V3_ECONOMIA_HABILITADO: valor }, false]),
]

test('interruptor: sólo el valor exacto «true» activa V3', () => {
  for (const [nombre, entorno, esperado] of ENTORNOS) assert.equal(obtenerReviewV3EconomiaHabilitado(entorno), esperado, nombre)
})

test('interruptor: ausente, false o inválido → V2 (una inferencia, sin retroalimentación ni ciclo); true → V3', async () => {
  for (const [nombre, entorno, v3] of ENTORNOS) {
    const p = preparar({ guion: [SOLO_PRECIO(), CORRECTA()], v3: () => obtenerReviewV3EconomiaHabilitado(entorno) })
    const resultado = await p.interpretar()
    assert.equal(p.consultas.length, v3 ? 2 : 1, nombre)
    assert.deepEqual(Object.keys(p.consultas[0]), ['etapa', 'evidencia'], nombre)
    assert.equal(p.ciclos.length, v3 ? 1 : 0, nombre)
    assert.equal(resultado.estado, v3 ? 'VERIFICADA' : 'CON_PENDIENTES', nombre)
    assert.deepEqual(Object.keys(resultado), CLAVES_V2, nombre)
  }
})

test('interruptor: con V3 activo, una sola inferencia si SES acepta la primera', async () => {
  const p = preparar({ guion: [CORRECTA(), CORRECTA()], v3: () => obtenerReviewV3EconomiaHabilitado({ SES_REVIEW_V3_ECONOMIA_HABILITADO: 'true' }) })
  await p.interpretar()
  assert.equal(p.consultas.length, 1)
})

test('interruptor: el resultado V2 apagado es idéntico al de la verificación V2 de esa respuesta', async () => {
  const apagado = await preparar({ guion: [SOLO_PRECIO()], v3: () => false }).interpretar()
  const encendidoRepetido = await preparar({ guion: [SOLO_PRECIO(), SOLO_PRECIO()] }).interpretar()
  assert.deepEqual(apagado, encendidoRepetido, 'misma respuesta, mismo resultado y mismas claves')
})

test('interruptor: COLUMNAS y CANTIDAD no cambian con V3 encendido o apagado', async () => {
  for (const v3 of [() => true, () => false]) {
    for (const etapa of ['COLUMNAS', 'CANTIDAD']) {
      const p = preparar({ guion: [{ estado: 'RESUELTO' }, CORRECTA()], v3 })
      await p.interpretar({ payload: { etapa, proveedorId: 7, articulos: caso.articulos, clasificacionRenglones: [], columnas: etapa === 'COLUMNAS' ? null : payloadEconomia().columnas, cantidad: null } })
      assert.equal(p.consultas.length, 1)
      assert.deepEqual(Object.keys(p.consultas[0]), ['etapa', 'evidencia'])
      assert.equal(p.ciclos.length, 0)
    }
  }
})

test('interruptor apagado: concurrencia, errores y plazos de V2', async () => {
  // Concurrencia: la inferencia ocupa la guarda del documento y la libera al terminar, como en V2.
  const guardaIA = crearGuardaConcurrenciaIA({ obtenerMaximo: () => 10 })
  let liberar
  const pendiente = new Promise((resolver) => { liberar = resolver })
  let avisar
  const iniciada = new Promise((resolver) => { avisar = resolver })
  const p = preparar({ guardaIA, v3: () => false, guion: [async () => { avisar(); await pendiente; return SOLO_PRECIO() }] })
  const enCurso = p.interpretar()
  await iniciada
  await assert.rejects(p.interpretar({ usuarioId: 'otro' }), (error) => error.code === 'IA_ANALISIS_EN_CURSO')
  liberar()
  await enCurso
  assert.equal(guardaIA.activas(), 0)
  // Errores: la falla de la única inferencia se propaga con su código público, sin reintento ni resultado.
  for (const [error, codigo] of [[errorTiempoAgotado('req_x'), 'IA_TIEMPO_AGOTADO'], [new InterpretacionContextualError('OPENAI_ERROR', 'falla', 502), 'IA_NO_DISPONIBLE']]) {
    const conError = preparar({ v3: () => false, guion: [error, CORRECTA()] })
    await assert.rejects(conError.interpretar(), (rechazo) => rechazo.code === codigo)
    assert.equal(conError.consultas.length, 1)
    assert.equal(conError.ciclos.length, 0)
  }
  // Plazos: la llamada no recibe plazo acotado ni retroalimentación (usa el timeout V2 de la etapa).
  assert.deepEqual(Object.keys(p.consultas[0]), ['etapa', 'evidencia'])
})
