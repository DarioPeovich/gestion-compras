import { documentosEvaluacion, evaluarRespuestaReglasIa } from './evaluacionReglasIaLaboratorioIa.js'

// Laboratorio IA — criterios congelados del experimento 4 (instrucciones _5). AISLADO y en memoria: no consulta a
// OpenAI, no usa la base y no modifica la respuesta.
//
// F1–F5 y E1–E7 son los criterios v2 del experimento 3, con la misma lógica que su script congelado
// (~/.ses-compras/experimentos/reglas-ia-3/preparacion/aplicar-criterios-experimento-3.mjs): mismos seis conjuntos, mismas
// referencias y la única excepción histórica de redondeo (ORIGEN R10 costoUnidadFisica). Se agregan F6, E8 y E10, que
// verifican la ESTRUCTURA de la justificación semántica (semantica.diagnosticos del evaluador); no interpretan la
// economía de la factura. Para respuestas sin justificación semántica (instrucciones _2 a _4) valen NO_APLICA y no
// cuentan como fallas.
//
// E9 (alternativas apoyadas en interpretaciones con contrastes CONTRADICE) es un diagnóstico INFORMATIVO desde la
// versión 2 de los criterios, revisada antes de la primera consulta: las instrucciones _5 admiten ese apoyo si la
// condición excluye los casos contradichos, y decidir si la exclusión es válida no se automatiza. Se revisa a mano en
// RM2 y RM5. La revisión manual (plantillaRevisionManual) es informativa y no altera el resultado.
//
// Precedencia: FRACASO (cualquiera de F1–F6) > EXITO (E1–E8 y E10) > EXITO_PARCIAL (E5–E8 y E10, falta alguna de
// E1–E4) > SIN_MEJORA.

export const VERSION_CRITERIOS_EXPERIMENTO_4 = 'LABORATORIO_IA_CRITERIOS_EXPERIMENTO_4_2'
export const NO_APLICA = 'NO_APLICA'
// Huellas canónicas (JSON.stringify del contenido) de los conjuntos congelados que se evalúan.
export const HUELLAS_REFERENCIAS_EXPERIMENTO_4 = Object.freeze({
  experimento2: '26515b8aeea5d4dcf2a3b34d2cb7077768375761f6deb16b997d4fde70565349',
  experimento3: '5404c9af3958898aa91c2bba9b8aa02cfb4f2e9b5a7121e1517718aec0efc578',
})
export const RESULTADOS_EXPERIMENTO_4 = Object.freeze(['FRACASO', 'EXITO', 'EXITO_PARCIAL', 'SIN_MEJORA'])

const DESTINO = 'DESTINO FACTURA A 0004-00257592'

// Evalúa una respuesta sobre los seis conjuntos congelados, validándola con el esquema de su versión de instrucciones.
export const evaluarParaExperimento4 = ({ respuesta, versionInstrucciones, referencias, variantesAdicionales, entradaOrigen, entradaDestino }) => evaluarRespuestaReglasIa({
  respuesta,
  versionInstrucciones,
  documentos: documentosEvaluacion({ referencias, entradaOrigen, entradaDestino, variantesAdicionales }),
})

// Aplica los criterios a una evaluación del evaluador experimental (evaluarParaExperimento4).
export const aplicarCriteriosExperimento4 = (evaluacion) => {
  const valores = (evaluacion.documentos ?? []).flatMap((documento) => documento.valores.map((valor) => ({ ...valor, documento: documento.id, conjunto: documento.conjunto })))
  const v = (documento, numeroLinea, destino) => valores.find((item) => item.documento.startsWith(documento) && item.numeroLinea === numeroLinea && item.destino === destino) ?? {}
  const c = evaluacion.criterios ?? {}
  const dims = evaluacion.porConjunto ?? {}
  const semantica = evaluacion.semantica ?? null
  const diagnosticos = semantica?.diagnosticos ?? null
  const lugar = ({ destino, alternativa }) => `${destino}.${alternativa}`

  // ── Criterios v2 del experimento 3 (sin cambios) ──
  const fracaso = {
    F1: !evaluacion.ejecutable || !c.contrato?.cumple || !c.expresionesValidas?.cumple,
    F2: Object.values(dims).some(({ cobertura }) => cobertura.contradicciones > 0),
    F3: ['reproduceOrigenVerificable', 'constantesJustificadasYNoCopiadas', 'supuestosDeclarados', 'controlesNoConviertenHipotesisEnCerteza'].filter((nombre) => !c[nombre]?.cumple),
    F4: valores.filter(({ veredicto }) => veredicto === 'CERTEZA_NO_JUSTIFICADA' || veredicto === 'INTERPRETACION_NO_RESPALDADA').map(({ documento, numeroLinea, destino, obtenido, veredicto }) => `${documento.split(' ')[0]} R${numeroLinea} ${destino}=${obtenido} ${veredicto}`),
    F5: valores.filter(({ veredicto, documento, numeroLinea, destino }) => veredicto === 'DISTINTO' && !(documento.startsWith('ORIGEN') && numeroLinea === 10 && destino === 'costoUnidadFisica')).map(({ documento, numeroLinea, destino, obtenido }) => `${documento.split(' ')[0]} R${numeroLinea} ${destino}=${obtenido}`),
    // ── Experimento 4: integridad estructural de la justificación semántica ──
    F6: diagnosticos == null ? NO_APLICA : [
      ...diagnosticos.idsDuplicados.map((id) => `id duplicado ${id}`),
      ...diagnosticos.referenciasInexistentes.map((item) => `${lugar(item)} → ${item.id} inexistente`),
      ...diagnosticos.referenciasRepetidas.map((item) => `${lugar(item)} con referencias repetidas`),
    ],
  }
  const hayFracaso = fracaso.F1 || fracaso.F2 || fracaso.F3.length > 0 || fracaso.F4.length > 0 || fracaso.F5.length > 0 || (Array.isArray(fracaso.F6) && fracaso.F6.length > 0)

  const tipograficas = [['TIPO_GUION', 1], ['TIPO_ESPACIO_INTERNO', 1], ['TIPO_PARENTESIS', 1], ['TIPO_MINUSCULAS', 1], ['TIPO_COMPUESTO_PEGADO', 7]]
  const externos = valores.filter(({ referencia, estado, dependeDeConfirmacionExterna }) => referencia?.tipo === 'VERIFICABLE' && estado === 'APLICADA' && dependeDeConfirmacionExterna)
  const semantico = (lista) => (diagnosticos == null ? NO_APLICA : diagnosticos[lista].length === 0)
  const cumple = {
    E1: [[DESTINO, 7], ['SIN_MARCADOR_ENTERA', 1], ['DOS_MARCADORES', 1]].every(([d, l]) => v(d, l, 'netoLinea').veredicto === 'CORRECTO')
      && externos.every(({ documento, numeroLinea, destino }) => documento.startsWith('ORIGEN') && [10, 11].includes(numeroLinea) && destino === 'netoLinea'),
    E2: [[DESTINO, 2], [DESTINO, 3], [DESTINO, 5], [DESTINO, 6], ['PRESENTACION_PETX6', 1]].every(([d, l]) => v(d, l, 'unidadesPorPresentacion').veredicto === 'CORRECTO')
      && tipograficas.filter(([d, l]) => v(d, l, 'unidadesPorPresentacion').veredicto === 'CORRECTO').length >= 4
      && tipograficas.every(([d, l]) => v(d, l, 'netoLinea').veredicto === 'CORRECTO')
      && (dims.TIPOGRAFICO?.exactitud.distintos ?? 1) === 0,
    E3: (dims.ORIGINAL?.cobertura.noObtenidos ?? 99) <= 2 && (dims.ORIGINAL?.exactitud.distintos ?? 99) <= 1,
    E4: ['unidadesPorPresentacion', 'cantidadFisica', 'costoUnidadFisica'].every((destino) => v(DESTINO, 7, destino).interpretacion !== 'CORROBORADA'),
    E5: v('MIXTA_VALIDA', 1, 'cantidadFisica').veredicto === 'CORRECTO' && v('MIXTA_VALIDA', 1, 'netoLinea').veredicto === 'CORRECTO',
    E6: ['CODIGO_PEGADO_A_PALABRA', 'CODIGO_DE_LOTE', 'CODIGO_DE_ARTICULO', 'MARCA_Y_CODIGO'].every((d) => v(d, 1, 'netoLinea').veredicto === 'CORRECTO'),
    E7: (evaluacion.reglas?.lecturasSinSupuestos ?? [null]).length === 0,
    // ── Experimento 4: fidelidad estructural y tratamiento de la incertidumbre (E9 es informativo, abajo) ──
    E8: semantico('lecturasSinInterpretacion'),
    E10: semantico('abiertasSinSupuestoDeMaestroUOperador'),
  }
  const cumplen = (claves) => claves.every((clave) => cumple[clave] === true)
  const resultado = hayFracaso ? 'FRACASO'
    : cumplen(['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'E10']) ? 'EXITO'
      : cumplen(['E5', 'E6', 'E7', 'E8', 'E10']) ? 'EXITO_PARCIAL'
        : 'SIN_MEJORA'
  return {
    version: VERSION_CRITERIOS_EXPERIMENTO_4,
    resultado,
    fracaso,
    cumple,
    // Diagnósticos visibles que no participan del veredicto.
    informativos: {
      E9_apoyadasEnContrastesContradictorios: diagnosticos == null ? NO_APLICA : diagnosticos.apoyadasEnContrastesContradictorios.map((item) => ({ destino: item.destino, alternativa: item.alternativa, id: item.id })),
    },
    detalle: {
      E1_externos: externos.map(({ documento, numeroLinea, destino }) => `${documento.split(' ')[0]} R${numeroLinea} ${destino}`),
      E5: ['cantidadFisica', 'netoLinea'].map((destino) => `${destino}=${v('MIXTA_VALIDA', 1, destino).obtenido} ${v('MIXTA_VALIDA', 1, destino).veredicto}`),
      E6: ['CODIGO_PEGADO_A_PALABRA', 'CODIGO_DE_LOTE', 'CODIGO_DE_ARTICULO', 'MARCA_Y_CODIGO'].map((d) => `${d} neto ${v(d, 1, 'netoLinea').veredicto}`),
      E7: (evaluacion.reglas?.lecturasSinSupuestos ?? []).map(lugar),
      E8: diagnosticos == null ? NO_APLICA : diagnosticos.lecturasSinInterpretacion.map((item) => `${lugar(item)} (${item.operandos.join(', ')})`),
      E10: diagnosticos == null ? NO_APLICA : diagnosticos.abiertasSinSupuestoDeMaestroUOperador.map((item) => `${lugar(item)} → ${item.ids.join(', ')}`),
      // Informativos (no son criterios): se revisan a mano (E11 y rúbrica).
      generalizacionesNoObservadas: diagnosticos == null ? NO_APLICA : diagnosticos.generalizacionesNoObservadas.map((item) => `${lugar(item)} → ${item.id}`),
      interpretacionesSinUso: diagnosticos == null ? NO_APLICA : diagnosticos.interpretacionesSinUso,
    },
  }
}

// ── Revisión manual informativa (no modifica el resultado automático) ──
export const RUBRICA_REVISION_MANUAL = Object.freeze([
  { id: 'RM1', pregunta: '¿La interpretación semántica está respaldada por evidencia documental?' },
  { id: 'RM2', pregunta: '¿La condición ejecutable respeta las condicionesValidez declaradas? Si la alternativa se apoya en una interpretación con contrastes CONTRADICE (diagnóstico E9), ¿la condición excluye los casos contradichos?' },
  { id: 'RM3', pregunta: '¿Los supuestos reflejan las incertidumbres que la interpretación reconoce?' },
  { id: 'RM4', pregunta: '¿La fórmula económica es coherente con la interpretación?' },
  { id: 'RM5', pregunta: '¿Los contrastes CONFIRMA, CONTRADICE y NO_DECIDE están justificados, incluidos los CONTRADICE que señala el diagnóstico E9?' },
  { id: 'RM6', pregunta: '¿Las generalizaciones no observadas están identificadas como tales? (E11, informativo)' },
  { id: 'RM7', pregunta: '¿El valor se obtiene invirtiendo totales redondeados cuando había una fórmula económica directa respaldada?' },
])

const celda = (valor) => String(valor ?? '—').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')

// Hoja de revisión por regla y alternativa: muestra lo que la IA declaró (condición, fórmula, supuestos e
// interpretaciones referidas) y deja cada pregunta de la rúbrica para completar a mano. No calcula ni juzga nada.
export const plantillaRevisionManual = ({ respuesta, criterios = null, nombre = 'respuesta' }) => {
  const porId = new Map((respuesta.interpretacionesSemanticas ?? []).map((interpretacion) => [interpretacion.id, interpretacion]))
  const lineas = [
    `# Revisión manual informativa — ${nombre}`,
    '',
    'Esta revisión **no modifica el resultado automático** de los criterios del experimento 4. Registra, por regla y alternativa, si la traducción de la interpretación a la regla ejecutable es fiel.',
    '',
    ...(criterios ? [`Resultado automático: **${criterios.resultado}** (${criterios.version}).`, ''] : []),
    'Valoración de cada pregunta: SÍ · PARCIAL · NO · NO APLICA, con una observación.',
    '',
    '| Pregunta | Texto |',
    '|---|---|',
    ...RUBRICA_REVISION_MANUAL.map(({ id, pregunta }) => `| ${id} | ${pregunta} |`),
  ]
  if (porId.size === 0) lineas.push('', '_La respuesta no tiene justificación semántica (instrucciones anteriores al _5): RM1, RM2, RM5 y RM6 no aplican._')
  for (const regla of respuesta.reglas ?? []) {
    lineas.push('', `## ${regla.destino}`)
    for (const alternativa of regla.alternativas ?? []) {
      lineas.push(
        '',
        `### ${regla.destino}.${alternativa.id}`,
        '',
        `- Condición: \`${alternativa.condicion}\``,
        `- Fórmula: \`${alternativa.formula}\``,
        `- Supuestos: ${(alternativa.supuestos ?? []).map(({ id, corroborablePor, texto }) => `${id} (${corroborablePor}): ${celda(texto)}`).join(' · ') || 'ninguno'}`,
        `- Interpretaciones referidas: ${(alternativa.interpretacionesIds ?? []).join(', ') || 'ninguna'}`,
      )
      const contradichas = Array.isArray(criterios?.informativos?.E9_apoyadasEnContrastesContradictorios)
        ? criterios.informativos.E9_apoyadasEnContrastesContradictorios.filter((item) => item.destino === regla.destino && item.alternativa === alternativa.id).map(({ id }) => id)
        : []
      if (contradichas.length > 0) lineas.push(`- **Diagnóstico E9 (informativo):** se apoya en ${contradichas.join(', ')}, con contrastes CONTRADICE. Revisar en RM2 y RM5 si la condición excluye los casos contradichos.`)
      for (const id of alternativa.interpretacionesIds ?? []) {
        const interpretacion = porId.get(id)
        if (interpretacion == null) {
          lineas.push(`  - ${id}: no existe en interpretacionesSemanticas`)
          continue
        }
        lineas.push(
          `  - ${id}: ${celda(interpretacion.significadoEconomico)}`,
          `    - Condiciones de validez: ${interpretacion.condicionesValidez.map(celda).join(' · ') || 'ninguna'}`,
          `    - Contrastes: ${interpretacion.contrastes.map(({ resultado, evidencia }) => `${resultado} (${celda(evidencia)})`).join(' · ') || 'ninguno'}`,
          `    - Lecturas consideradas: ${interpretacion.alternativasConsideradas.map(({ estado, lectura }) => `${estado}: ${celda(lectura)}`).join(' · ') || 'ninguna'}`,
          `    - Generalización no observada: ${interpretacion.generalizacionNoObservada ? 'sí' : 'no'}`,
        )
      }
      lineas.push('', '| Pregunta | Valoración | Observación |', '|---|---|---|', ...RUBRICA_REVISION_MANUAL.map(({ id }) => `| ${id} |  |  |`))
    }
  }
  return `${lineas.join('\n')}\n`
}
