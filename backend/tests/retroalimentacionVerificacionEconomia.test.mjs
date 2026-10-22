import assert from 'node:assert/strict'
import test from 'node:test'

import {
  MOTIVOS_SIN_RETROALIMENTACION,
  VERSION_RETROALIMENTACION_ECONOMIA,
  construirRetroalimentacionEconomiaV3,
} from '../src/services/retroalimentacionVerificacionEconomiaService.js'
import { CANTIDAD_CONFIRMADA, caso, col, op, precio, respuestaEconomia, verificar } from './helpers/verificacionEconomiaEtapa.mjs'

// Review V3 — Paso 2. La retroalimentación se construye sobre verificaciones SES REALES de la etapa
// ECONOMIA (respuestas de IA simuladas, sin llamadas a OpenAI).

const CLAVES_CONTRATO = ['version', 'etapa', 'intentoAnterior', 'veredicto', 'habilitaReintento', 'motivoSinRetroalimentacion', 'retroalimentacion']
const CLAVES_RETROALIMENTACION = ['hipotesisAnterior', 'diagnosticos', 'evaluacionPorRenglon', 'conciliacion', 'restricciones']

const intento = async (cambios = {}, opciones = {}) => {
  const respuesta = respuestaEconomia(cambios)
  const resultado = await verificar({ respuesta, ...opciones })
  return { respuesta, resultado, contrato: construirRetroalimentacionEconomiaV3({ intentoAnterior: 1, respuesta, resultado }) }
}
const sinRetroalimentacion = (contrato, clasificacion, motivo = MOTIVOS_SIN_RETROALIMENTACION.VEREDICTO_NO_CORREGIBLE) => {
  assert.deepEqual(Object.keys(contrato), CLAVES_CONTRATO)
  assert.equal(contrato.habilitaReintento, false)
  assert.equal(contrato.retroalimentacion, null)
  assert.equal(contrato.motivoSinRetroalimentacion, motivo)
  assert.equal(contrato.veredicto.clasificacion, clasificacion)
}

test('1. hipótesis rechazada y corregible → retroalimentación habilitante con hipótesis, diagnóstico y restricciones', async () => {
  const { contrato } = await intento({ precioCosto: precio(col(3)) })
  assert.deepEqual(Object.keys(contrato), CLAVES_CONTRATO)
  assert.deepEqual([contrato.version, contrato.etapa, contrato.intentoAnterior, contrato.habilitaReintento, contrato.motivoSinRetroalimentacion],
    [VERSION_RETROALIMENTACION_ECONOMIA, 'ECONOMIA', 1, true, null])
  assert.deepEqual(contrato.veredicto, { clasificacion: 'RECHAZADA_CORREGIBLE', motivo: null })
  assert.deepEqual(Object.keys(contrato.retroalimentacion), CLAVES_RETROALIMENTACION)
  assert.deepEqual(contrato.retroalimentacion.hipotesisAnterior, {
    precioCosto: { estado: 'PROPUESTA', tokens: [{ tipo: 'COLUMNA', ordenColumna: 3, magnitud: 'UNITARIO_DOCUMENTAL' }] },
    impInterno: { estado: 'COLUMNA', ordenColumna: 4, magnitud: 'UNITARIO_DOCUMENTAL' },
    icl: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
    idc: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
    renglonesNoArticulo: [],
  })
  assert.deepEqual(contrato.retroalimentacion.diagnosticos, [{
    origen: 'PENDIENTE', codigo: 'AJUSTE_PRECISION_NO_EXPLICADO', categoria: 'CORREGIBLE', motivoEvaluador: null,
    renglones: [1], columnas: [], mensaje: 'El costo calculado no explica el neto del renglón 1',
  }])
  assert.deepEqual(contrato.retroalimentacion.restricciones.map(({ codigo }) => codigo),
    ['DECISIONES_OPERADOR_INMUTABLES', 'SOLO_HIPOTESIS_MODIFICABLE', 'SIN_DATOS_INVENTADOS', 'SIN_FORZAR_CONCILIACION'])
  // Con un renglón sin explicar, SES no llega a conciliar: no se inventa una conciliación.
  assert.equal(contrato.retroalimentacion.conciliacion, null)
})

test('2. fórmula inválida → diagnóstico de gramática y la hipótesis tal como la propuso la IA, sin cálculos', async () => {
  const { contrato } = await intento({ precioCosto: precio(col(3), op('-')) })
  assert.equal(contrato.habilitaReintento, true)
  assert.deepEqual(contrato.retroalimentacion.diagnosticos.map(({ codigo, categoria }) => [codigo, categoria]),
    [['REGLA_INVALIDA', 'CORREGIBLE'], ['CONTRADICE_TRIBUTO_CONFIRMADO', 'CORREGIBLE']])
  assert.deepEqual(contrato.retroalimentacion.hipotesisAnterior.precioCosto.tokens,
    [{ tipo: 'COLUMNA', ordenColumna: 3, magnitud: 'UNITARIO_DOCUMENTAL' }, { tipo: 'OPERADOR', valor: '-' }])
  // Con incoherencias SES no calcula la economía (estado NO_APLICABLE): nada que proyectar.
  assert.deepEqual(contrato.retroalimentacion.evaluacionPorRenglon, [])
  assert.equal(contrato.retroalimentacion.conciliacion, null)
})

test('3. conciliación global fuera de tolerancia → valores calculados, documentales, tolerancias y comprobaciones', async () => {
  const documento = await caso.documento()
  documento.totalesExtraidos.netoGravado = '6100.00'
  const { contrato, resultado } = await intento({}, { documento })
  assert.equal(contrato.habilitaReintento, true)
  const conciliacion = contrato.retroalimentacion.conciliacion
  assert.deepEqual([conciliacion.estado, conciliacion.motivo], ['NO_CONCILIADA', 'DIFERENCIA_DOCUMENTAL'])
  assert.deepEqual([conciliacion.netoCalculado, conciliacion.netoDocumental], ['6000.000000', '6100.000000'])
  assert.equal(conciliacion.comprobaciones.neto, false)
  assert.equal(conciliacion.toleranciaNeto, resultado.calculos.conciliacionEconomica.toleranciaNeto)
  assert.deepEqual(contrato.retroalimentacion.diagnosticos.map(({ codigo, motivoEvaluador }) => [codigo, motivoEvaluador]),
    [['CONCILIACION_NO_CIERRA', 'DIFERENCIA_DOCUMENTAL']])
})

test('4. evaluación económica por renglón: valores calculados por SES, sin valores confirmados', async () => {
  const documento = await caso.documento()
  documento.totalesExtraidos.netoGravado = '6100.00'
  const { contrato } = await intento({}, { documento })
  assert.deepEqual(contrato.retroalimentacion.evaluacionPorRenglon, [{
    numeroLinea: 1,
    estado: 'PROPUESTA',
    motivo: null,
    resolucionEconomica: {
      precioCosto: { estado: 'PROPUESTA', motivo: null, valorUnitarioDocumental: '1000.000000', valorUnitarioSesPropuesto: '1000.000000' },
      impInterno: { estado: 'PROPUESTA', motivo: null, origen: 'REGLA_PROVEEDOR', valorDocumental: '200.000000', magnitudDocumental: 'UNITARIO_DOCUMENTAL', valorUnitarioSesPropuesto: '200.000000' },
      ajustePrecisionNeto: { estado: 'PROPUESTA', motivo: null, netoDocumental: '6000.000000', valorPropuesto: '0.000000' },
    },
  }])
  // Un renglón que SES no pudo evaluar conserva su motivo determinístico, sin valores inventados.
  const division = (await intento({ precioCosto: precio(col(3), op('/'), { tipo: 'CONSTANTE', valor: '0' }) })).contrato
  const renglon = division.retroalimentacion.evaluacionPorRenglon[0]
  assert.deepEqual([renglon.estado, renglon.motivo], ['AMBIGUA', 'DIVISION_POR_CERO'])
  assert.equal(renglon.resolucionEconomica?.precioCosto?.valorUnitarioSesPropuesto ?? null, null)
})

test('5. decisiones confirmadas protegidas: se declaran inmutables y no se duplican en la retroalimentación', async () => {
  const { contrato } = await intento({ impInterno: { estado: 'COLUMNA', ordenColumna: 4, magnitud: 'TOTAL_LINEA' } })
  assert.equal(contrato.habilitaReintento, true)
  const contradiccion = contrato.retroalimentacion.diagnosticos.find(({ codigo }) => codigo === 'CONTRADICE_TRIBUTO_CONFIRMADO')
  assert.deepEqual(contradiccion.columnas, [4])
  assert.match(contradiccion.mensaje, /que confirmaste/)
  assert.ok(contrato.retroalimentacion.restricciones.some(({ codigo, texto }) => codigo === 'DECISIONES_OPERADOR_INMUTABLES' && /inmutables/.test(texto)))
  // La hipótesis es la de la IA (TOTAL_LINEA), no la decisión confirmada.
  assert.equal(contrato.retroalimentacion.hipotesisAnterior.impInterno.magnitud, 'TOTAL_LINEA')
  // Ni las columnas confirmadas ni las cantidades SES del operador viajan en el feedback (ya están en la evidencia).
  const json = JSON.stringify(contrato)
  for (const prohibido of ['"semantica"', '"destino"', '"cantidadSes"', 'TRIBUTO_LINEA', 'NETO_LINEA', CANTIDAD_CONFIRMADA.lineas[0].cantidadSes]) {
    assert.ok(!json.includes(prohibido), prohibido)
  }
})

test('6. economía aceptada (incluso con ambigüedades narrativas) → sin retroalimentación habilitante', async () => {
  sinRetroalimentacion((await intento()).contrato, 'ACEPTADA_DETERMINISTICAMENTE')
  const baidist = (await intento({ estado: 'PARCIAL', requiereOperador: true, ambiguedades: [{ numeroLinea: null, descripcion: 'x0 en cantidad' }] })).contrato
  sinRetroalimentacion(baidist, 'ACEPTADA_DETERMINISTICAMENTE')
})

test('7. falta de datos maestros → sin retroalimentación habilitante', async () => {
  sinRetroalimentacion((await intento({}, { maestros: [] })).contrato, 'REQUIERE_DATOS_O_OPERADOR')
  // Mixto: un error corregible no habilita reintento si hay un bloqueo no corregible.
  sinRetroalimentacion((await intento({ precioCosto: precio(col(9)) }, { cantidad: { ...CANTIDAD_CONFIRMADA, lineas: [] } })).contrato, 'REQUIERE_DATOS_O_OPERADOR')
})

test('8. diagnóstico desconocido → sin retroalimentación habilitante', async () => {
  const { respuesta, resultado } = await intento({ precioCosto: precio(col(3)) })
  resultado.pendientes.push({ ambito: 'ECONOMIA', codigo: 'DIAGNOSTICO_FUTURO', mensaje: 'x', renglones: [], columnas: [] })
  const contrato = construirRetroalimentacionEconomiaV3({ intentoAnterior: 1, respuesta, resultado })
  sinRetroalimentacion(contrato, 'NO_EVALUABLE')
  assert.equal(contrato.veredicto.motivo, 'DIAGNOSTICO_NO_CLASIFICABLE')
})

test('9. resultado incompleto, respuesta no disponible o intento inválido → sin retroalimentación', async () => {
  const { respuesta, resultado } = await intento({ precioCosto: precio(col(3)) })
  sinRetroalimentacion(construirRetroalimentacionEconomiaV3({ intentoAnterior: 1, respuesta, resultado: null }), 'NO_EVALUABLE')
  const sinCalculos = { ...structuredClone(resultado), calculos: null }
  const incompleto = construirRetroalimentacionEconomiaV3({ intentoAnterior: 1, respuesta, resultado: sinCalculos })
  sinRetroalimentacion(incompleto, 'NO_EVALUABLE')
  assert.equal(incompleto.veredicto.motivo, 'RESULTADO_INCOMPLETO')
  // Veredicto corregible pero sin la hipótesis anterior válida: no hay nada que retroalimentar.
  sinRetroalimentacion(construirRetroalimentacionEconomiaV3({ intentoAnterior: 1, respuesta: { estado: 'RESUELTO' }, resultado }),
    'RECHAZADA_CORREGIBLE', MOTIVOS_SIN_RETROALIMENTACION.HIPOTESIS_NO_DISPONIBLE)
  for (const intentoAnterior of [0, -1, 1.5, '1', null, undefined]) {
    const contrato = construirRetroalimentacionEconomiaV3({ intentoAnterior, respuesta, resultado })
    sinRetroalimentacion(contrato, 'RECHAZADA_CORREGIBLE', MOTIVOS_SIN_RETROALIMENTACION.INTENTO_ANTERIOR_INVALIDO)
    assert.equal(contrato.intentoAnterior, null)
  }
})

test('10. sin filtración: ni la fórmula esperada, ni confirmados, ni perfiles, explicaciones o datos internos', async () => {
  const respuestaBase = respuestaEconomia({
    precioCosto: precio(col(3)),
    explicacion: 'Podría ser PRECIO[UNITARIO_DOCUMENTAL] - IMP INT[UNITARIO_DOCUMENTAL].',
    ambiguedades: [{ numeroLinea: 1, descripcion: 'Confianza baja; quizá precio menos impuesto interno.' }],
  })
  const resultado = await verificar({ respuesta: respuestaBase })
  // Campos ajenos que un llamador podría arrastrar: el constructor no debe copiarlos.
  const respuesta = { ...respuestaBase, perfil_json: { reglas: 'PERFIL' }, renglonesNoArticulo: [] }
  const contaminado = structuredClone(resultado)
  contaminado.interpretacionEconomicaConfirmada = { reglas: { PRECIO_COSTO: 'CONFIRMADA_HISTORICA' } }
  contaminado.reglasVigentes = { PRECIO_COSTO: 'REGLA_VIGENTE' }
  contaminado.metadatos = { modelo: 'gpt-x', prompt: 'PROMPT_COMPLETO' }
  const propuestaLinea = contaminado.calculos.propuestasEconomicas[0]
  propuestaLinea.resolucionEconomica.precioCosto.valorUnitarioSesConfirmado = '987.654321'
  propuestaLinea.resolucionEconomica.precioCosto.origen = 'HISTORICO'
  propuestaLinea.resolucionEconomica.extra = { secreto: 'INTERNO' }
  propuestaLinea.huella = 'HUELLA_INTERNA'
  contaminado.pendientes[0].pista = 'RESPUESTA_ESPERADA'

  const contrato = construirRetroalimentacionEconomiaV3({ intentoAnterior: 1, respuesta, resultado: contaminado })
  assert.equal(contrato.habilitaReintento, true)
  const json = JSON.stringify(contrato)
  const prohibidos = [
    // Fórmula esperada del caso (precio menos impuesto interno) en cualquier representación.
    'IMP INT', '[UNITARIO_DOCUMENTAL] -', '{"tipo":"OPERADOR","valor":"-"}',
    // Confirmados, perfiles, reglas vigentes, metadatos y prompts.
    'CONFIRMADA_HISTORICA', 'REGLA_VIGENTE', 'PERFIL', 'perfil_json', 'PROMPT_COMPLETO', 'gpt-x', '987.654321', 'HISTORICO',
    'INTERNO', 'HUELLA_INTERNA', 'RESPUESTA_ESPERADA', 'Confirmado', 'valorConfirmado',
    // Texto libre del modelo y propuesta proyectada por SES con encabezados.
    'Confianza', 'Podría', 'explicacion', 'ambiguedades', 'reglasEconomicas', 'encabezado',
  ]
  for (const prohibido of prohibidos) assert.ok(!json.includes(prohibido), prohibido)
})

test('11. no muta las entradas', async () => {
  const documento = await caso.documento()
  documento.totalesExtraidos.netoGravado = '6100.00'
  const casos = [await intento({}, { documento }), await intento({ precioCosto: precio(col(3), op('-')) }), await intento()]
  const congelar = (valor) => {
    if (valor && typeof valor === 'object') { Object.values(valor).forEach(congelar); Object.freeze(valor) }
    return valor
  }
  for (const { respuesta, resultado } of casos) {
    const antes = structuredClone({ respuesta, resultado })
    const argumentos = congelar({ intentoAnterior: 1, respuesta, resultado })
    const contrato = construirRetroalimentacionEconomiaV3(argumentos)
    assert.deepEqual({ respuesta, resultado }, antes)
    if (contrato.retroalimentacion !== null) {
      // La salida es independiente: modificarla no altera las entradas congeladas.
      contrato.retroalimentacion.hipotesisAnterior.precioCosto.tokens.push({ tipo: 'OPERADOR', valor: '+' })
      contrato.retroalimentacion.restricciones[0].texto = 'x'
      assert.deepEqual({ respuesta, resultado }, antes)
    }
  }
  // Las restricciones exportadas tampoco se alteran al modificar un contrato.
  const nuevo = (await intento({ precioCosto: precio(col(3)) })).contrato
  assert.notEqual(nuevo.retroalimentacion.restricciones[0].texto, 'x')
})

test('12. preserva exactamente los decimales calculados por SES (cadenas, sin recálculo)', async () => {
  const documento = await caso.documento()
  documento.totalesExtraidos.netoGravado = '6100.00'
  const { contrato, resultado } = await intento({}, { documento })
  const original = resultado.calculos.conciliacionEconomica
  const proyectada = contrato.retroalimentacion.conciliacion
  for (const clave of ['netoCalculado', 'netoDocumental', 'ivaCalculado', 'ivaDocumental', 'totalCalculado', 'totalDocumental',
    'tributosLineaCalculados', 'tributosGlobalesNoDistribuidos', 'toleranciaNeto', 'toleranciaTotal', 'toleranciaTotalImpreso']) {
    assert.equal(typeof proyectada[clave], 'string', clave)
    assert.equal(proyectada[clave], original[clave], clave)
  }
  assert.deepEqual(proyectada.comprobaciones, original.comprobaciones)
  const precioOriginal = resultado.calculos.propuestasEconomicas[0].resolucionEconomica.precioCosto.valorUnitarioSesPropuesto
  assert.equal(contrato.retroalimentacion.evaluacionPorRenglon[0].resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, precioOriginal)
  assert.match(precioOriginal, /^\d+\.\d{6}$/)
})

test('13. contrato estable, determinístico y serializable a JSON', async () => {
  const documento = await caso.documento()
  documento.totalesExtraidos.netoGravado = '6100.00'
  const { respuesta, resultado, contrato } = await intento({}, { documento })
  assert.deepEqual(JSON.parse(JSON.stringify(contrato)), contrato)
  assert.equal(JSON.stringify(construirRetroalimentacionEconomiaV3({ intentoAnterior: 1, respuesta, resultado })), JSON.stringify(contrato))
  assert.deepEqual(Object.keys(contrato.retroalimentacion.conciliacion), [
    'estado', 'motivo', 'comprobaciones', 'netoCalculado', 'netoDocumental', 'ivaCalculado', 'ivaDocumental',
    'tributosLineaCalculados', 'tributosLineaDocumentales', 'tributosGlobalesObservados', 'tributosGlobalesNoDistribuidos',
    'totalCalculado', 'totalDocumental', 'totalComprobante', 'conceptosGlobalesExcluidosDeLineas',
    'totalEsperadoLineas', 'sumaTotalesImpresos', 'diferenciaTotalesImpresos',
    'toleranciaNeto', 'toleranciaIva', 'toleranciaTributos', 'toleranciaTotal', 'toleranciaTotalImpreso',
    'toleranciaAcumulada', 'toleranciaDerivadaAplicada',
  ])
  // Conciliación con datos insuficientes: misma forma, valores ausentes en null (no inventados).
  const { resultado: insuficiente } = await intento({}, { maestros: [] })
  const forzado = structuredClone(insuficiente)
  forzado.calculos.conciliacionEconomica = { estado: 'NO_CONCILIADA', motivo: 'DIFERENCIA_DOCUMENTAL' }
  const parcial = construirRetroalimentacionEconomiaV3({ intentoAnterior: 2, respuesta, resultado: forzado })
  assert.equal(parcial.intentoAnterior, 2)
  assert.deepEqual(Object.keys(parcial.retroalimentacion.conciliacion), Object.keys(contrato.retroalimentacion.conciliacion))
  assert.equal(parcial.retroalimentacion.conciliacion.netoCalculado, null)
  assert.equal(parcial.retroalimentacion.conciliacion.comprobaciones, null)
  // La forma sin retroalimentación es igual de estable.
  const aceptada = construirRetroalimentacionEconomiaV3({ intentoAnterior: 1, respuesta: respuestaEconomia(), resultado: await verificar() })
  assert.deepEqual(JSON.parse(JSON.stringify(aceptada)), aceptada)
  assert.deepEqual(Object.keys(aceptada), CLAVES_CONTRATO)
})
