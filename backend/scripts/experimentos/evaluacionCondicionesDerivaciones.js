import { ejecutarDerivacionesLaboratorioIa, trasladarDerivacion } from '../../src/domain/laboratorioIa/ejecutorDerivaciones.js'
import { claveEquivalencia, evaluarAmbito, prepararCondiciones } from './adaptadorCondicionesDerivaciones.js'
import { jsonCanonico } from './catalogoDerivacionesIntegral3.js'
import { verificarCatalogoParaConsulta } from './consultaCondicionesDerivaciones.js'

// Laboratorio IA — Paso 2: evaluación de una respuesta de condiciones ejecutables sobre la factura de ORIGEN. AISLADO,
// puro y en memoria: no consulta a OpenAI, no modifica la respuesta histórica, la entrada ni el catálogo.
//
// Orden de la evaluación (cada paso sólo tiene sentido si el anterior se cumplió):
//  1. contrato: JSON válido según el esquema estricto y catálogo vinculado a la respuesta histórica y a la huella congelada;
//  2. cobertura exacta: una condición por derivación, sin faltantes, repetidas ni inexistentes;
//  3. ninguna condición rechazada por el intérprete; las abstenciones deben empezar con «NO_TRADUCIBLE:»;
//  4. selección: cada renglón original se evalúa contra TODAS las alternativas de cada destino. La alternativa aplicada
//     debe tener la misma claveEquivalencia que la derivación histórica de ese renglón; donde el renglón no tenía
//     derivación para un destino, no debe aplicarse ninguna;
//  5. valores: sólo para selecciones correctas, el valor debe ser el que reconstruye el ejecutor con la respuesta
//     histórica;
//  6. fórmulas intactas: el catálogo sigue vinculado a su origen después de evaluar.
// Las abstenciones NO_TRADUCIBLE se informan aparte: aunque la selección se complete con instancias equivalentes, no
// son un éxito funcional completo.

export const VERSION_EVALUACION_CONDICIONES = 'LABORATORIO_IA_EVALUACION_CONDICIONES_1'
export const PREFIJO_NO_TRADUCIBLE = 'NO_TRADUCIBLE:'
export const RESULTADOS_EVALUACION_CONDICIONES = Object.freeze(['EXITO', 'EXITO_PARCIAL_CON_NO_TRADUCIBLES', 'FRACASO'])
export const CRITERIOS_EVALUACION_CONDICIONES = Object.freeze({
  C1: 'JSON válido según el esquema estricto y catálogo vinculado a su origen',
  C2: 'Cobertura exacta: una condición por cada derivación del catálogo',
  C3: 'Ninguna condición rechazada y abstenciones con el prefijo NO_TRADUCIBLE',
  C4: 'Fórmulas originales intactas (catálogo vinculado antes y después de evaluar)',
  C5: 'Selección correcta: la alternativa aplicada es equivalente a la derivación histórica del renglón',
  C6: 'Ninguna aplicación en destinos que el renglón original no tenía',
  C7: 'Reproducción de los valores originales en todas las selecciones correctas',
})

const claveEjecutor = (objetivo) => (objetivo.claveConcepto != null
  ? `pie: ${objetivo.claveConcepto}`
  : `renglón ${objetivo.numeroLinea}: ${objetivo.componente === 'descuento' ? `descuento ${objetivo.ordenDescuento}` : objetivo.componente}`)

const cobertura = (respuesta, catalogo) => {
  const ids = new Set(catalogo.derivaciones.map(({ id }) => id))
  const cuenta = new Map()
  for (const { derivacionId } of Array.isArray(respuesta?.condiciones) ? respuesta.condiciones : []) cuenta.set(derivacionId, (cuenta.get(derivacionId) ?? 0) + 1)
  return {
    esperadas: ids.size,
    recibidas: [...cuenta.values()].reduce((suma, n) => suma + n, 0),
    faltantes: [...ids].filter((id) => !cuenta.has(id)),
    repetidas: [...cuenta].filter(([, n]) => n > 1).map(([id]) => id),
    inexistentes: [...cuenta.keys()].filter((id) => !ids.has(id)),
  }
}

// Selección en cada renglón original y en el pie: cada destino se evalúa contra TODAS las alternativas. La alternativa
// aplicada debe ser equivalente (claveEquivalencia) a la derivación histórica del renglón; donde el renglón no tenía
// derivación para un destino, no debe aplicarse ninguna. Los valores se comparan sólo para selecciones correctas, con los
// que reconstruye el ejecutor desde `respuestaOriginal`. Sirve para cualquier forma de condición (preparado del adaptador).
export const clasificarSeleccion = ({ preparado, catalogo, entrada, respuestaOriginal }) => {
  const historicas = new Map(catalogo.derivaciones.map((item) => [item.objetivo.claveConcepto != null ? `PIE|${item.destino}` : `${item.objetivo.numeroLinea}|${item.destino}`, item]))
  const porId = new Map(catalogo.derivaciones.map((item) => [item.id, item]))
  const referencia = respuestaOriginal == null ? null : ejecutarDerivacionesLaboratorioIa({ entrada, respuesta: respuestaOriginal })
  const reconstruidos = new Map(referencia == null ? [] : [...referencia.renglones.flatMap(({ derivaciones }) => derivaciones), ...referencia.pie.derivaciones].map((item) => [item.clave, item]))
  const casos = []
  const lineas = [...new Set([
    ...(entrada?.observadoEnDocumento?.renglones ?? []).map(({ numeroLinea }) => numeroLinea),
    ...catalogo.derivaciones.map(({ objetivo }) => objetivo.numeroLinea).filter((linea) => linea != null),
  ])].sort((a, b) => a - b)
  const ambitos = [...lineas.map((numeroLinea) => ({ numeroLinea })), { pie: true }]
  for (const ambito of ambitos) {
    for (const resultado of evaluarAmbito({ preparado, entrada, ambito }).destinos) {
      const historica = historicas.get(ambito.pie ? `PIE|${resultado.destino}` : `${ambito.numeroLinea}|${resultado.destino}`) ?? null
      const caso = {
        ambito: ambito.pie ? 'PIE' : `R${ambito.numeroLinea}`,
        destino: resultado.destino,
        historica: historica?.id ?? null,
        estado: resultado.estado,
        derivacionAplicada: resultado.derivacionId ?? null,
        equivalentes: resultado.derivacionesEquivalentes ?? [],
        valor: resultado.valor ?? null,
        motivo: resultado.motivo ?? null,
        condiciones: resultado.condiciones,
      }
      if (historica == null) {
        caso.clasificacion = resultado.estado === 'APLICADA' ? 'APLICACION_INDEBIDA' : 'SIN_APLICACION_CORRECTA'
      } else if (resultado.estado === 'APLICADA') {
        const aplicada = porId.get(resultado.derivacionId)
        // Ambas trasladadas al renglón evaluado (el traslado completa las referencias implícitas al propio renglón).
        const enRenglon = (item) => (ambito.pie ? item.derivacion : trasladarDerivacion(item.derivacion, { desde: item.objetivo.numeroLinea, hacia: ambito.numeroLinea }))
        caso.clasificacion = claveEquivalencia(enRenglon(aplicada)) === claveEquivalencia(enRenglon(historica)) ? 'SELECCION_CORRECTA' : 'SELECCION_INCORRECTA'
      } else {
        caso.clasificacion = resultado.estado === 'CONTRADICCION' ? 'CONTRADICCION' : 'PENDIENTE'
      }
      // Valores: sólo después de validar la selección.
      if (caso.clasificacion === 'SELECCION_CORRECTA') {
        const esperado = reconstruidos.get(claveEjecutor(historica.objetivo))
        caso.valorOriginal = esperado?.valorReconstruido ?? null
        caso.valorDeclaradoIa = esperado?.valorDeclarado ?? null
        caso.valorReproducido = esperado != null && esperado.valorReconstruido === resultado.valor
      }
      casos.push(caso)
    }
  }
  return casos
}

export const evaluarRespuestaCondiciones = ({ catalogo, respuestaOriginal, huellaCongelada, entrada, respuesta }) => {
  const antes = { respuestaOriginal: jsonCanonico(respuestaOriginal ?? null), entrada: jsonCanonico(entrada ?? null), respuesta: jsonCanonico(respuesta ?? null) }
  const vinculoInicial = verificarCatalogoParaConsulta({ catalogo, respuestaOriginal, huellaCongelada })
  const preparado = prepararCondiciones({ catalogo, respuesta, autoria: 'IA', vinculo: { respuestaOriginal } })
  const { validacion } = preparado
  const erroresEsquema = validacion.errores.filter((mensaje) => mensaje.startsWith('esquema:'))
  const erroresContrato = validacion.errores.filter((mensaje) => !mensaje.startsWith('esquema:'))
  const conteo = cobertura(respuesta, catalogo)

  // Abstenciones y su formato.
  const items = erroresEsquema.length === 0 ? respuesta.condiciones : []
  const noTraducibles = items.filter(({ condicion, motivo }) => condicion == null && String(motivo).startsWith(PREFIJO_NO_TRADUCIBLE))
    .map(({ derivacionId, motivo }) => ({ derivacionId, motivo }))
  const nulasSinPrefijo = items.filter(({ condicion, motivo }) => condicion == null && !String(motivo).startsWith(PREFIJO_NO_TRADUCIBLE)).map(({ derivacionId }) => derivacionId)
  const abstencionesConOperandos = items.filter(({ condicion, operandosCondicion }) => condicion == null && operandosCondicion.length > 0).map(({ derivacionId }) => derivacionId)
  const prefijoConCondicion = items.filter(({ condicion, motivo }) => condicion != null && String(motivo).startsWith(PREFIJO_NO_TRADUCIBLE)).map(({ derivacionId }) => derivacionId)

  // Selección por renglón original y en el pie (sólo si el contrato es válido).
  const casos = validacion.valido ? clasificarSeleccion({ preparado, catalogo, entrada, respuestaOriginal }) : []

  const vinculoFinal = verificarCatalogoParaConsulta({ catalogo, respuestaOriginal, huellaCongelada })
  const intactas = antes.respuestaOriginal === jsonCanonico(respuestaOriginal ?? null) && antes.entrada === jsonCanonico(entrada ?? null) && antes.respuesta === jsonCanonico(respuesta ?? null)
  const contar = (clasificacion) => casos.filter((caso) => caso.clasificacion === clasificacion).length
  const conHistorica = casos.filter(({ historica }) => historica != null)
  const correctas = casos.filter(({ clasificacion }) => clasificacion === 'SELECCION_CORRECTA')
  const criterios = {
    C1: respuesta != null && erroresEsquema.length === 0 && erroresContrato.length === 0 && vinculoInicial.valido,
    C2: conteo.faltantes.length === 0 && conteo.repetidas.length === 0 && conteo.inexistentes.length === 0 && conteo.recibidas === conteo.esperadas,
    C3: validacion.rechazadas.length === 0 && nulasSinPrefijo.length === 0 && abstencionesConOperandos.length === 0 && prefijoConCondicion.length === 0,
    C4: vinculoInicial.valido && vinculoFinal.valido && intactas,
    C5: validacion.valido && conHistorica.length === catalogo.total && conHistorica.every(({ clasificacion }) => clasificacion === 'SELECCION_CORRECTA'),
    C6: validacion.valido && contar('APLICACION_INDEBIDA') === 0,
    C7: validacion.valido && correctas.length === catalogo.total && correctas.every(({ valorReproducido }) => valorReproducido),
  }
  const cumplidos = Object.values(criterios).every(Boolean)
  return {
    version: VERSION_EVALUACION_CONDICIONES,
    resultado: !cumplidos ? 'FRACASO' : noTraducibles.length > 0 ? 'EXITO_PARCIAL_CON_NO_TRADUCIBLES' : 'EXITO',
    criterios,
    catalogo: { total: catalogo.total, huella: catalogo.huella, huellaCongelada: huellaCongelada ?? null },
    contrato: { erroresEsquema, erroresContrato, vinculoInicial: vinculoInicial.errores, vinculoFinal: vinculoFinal.errores, entradasIntactas: intactas },
    cobertura: conteo,
    rechazadas: validacion.rechazadas,
    noTraducibles,
    formatoAbstencion: { nulasSinPrefijo, abstencionesConOperandos, prefijoConCondicion },
    constantes: validacion.constantes,
    seleccion: {
      evaluados: casos.length,
      conDerivacionHistorica: conHistorica.length,
      SELECCION_CORRECTA: contar('SELECCION_CORRECTA'),
      SELECCION_INCORRECTA: contar('SELECCION_INCORRECTA'),
      CONTRADICCION: contar('CONTRADICCION'),
      PENDIENTE: contar('PENDIENTE'),
      APLICACION_INDEBIDA: contar('APLICACION_INDEBIDA'),
      SIN_APLICACION_CORRECTA: contar('SIN_APLICACION_CORRECTA'),
      valoresReproducidos: correctas.filter(({ valorReproducido }) => valorReproducido).length,
    },
    casos,
  }
}

// Informe Markdown separado (no modifica ninguna evidencia).
export const informeEvaluacionCondiciones = (evaluacion, { respuesta = null } = {}) => {
  const lineas = [
    '# Evaluación de condiciones ejecutables — INTEGRAL_3',
    '',
    `- Respuesta: ${respuesta ?? '(en memoria)'}`,
    `- Catálogo: ${evaluacion.catalogo.total} derivaciones, huella \`${evaluacion.catalogo.huella}\` (congelada \`${evaluacion.catalogo.huellaCongelada}\`)`,
    `- **Resultado: ${evaluacion.resultado}**`,
    '',
    '## Criterios',
    '',
    '| Criterio | Cumple | Descripción |',
    '|---|---|---|',
    ...Object.entries(CRITERIOS_EVALUACION_CONDICIONES).map(([id, texto]) => `| ${id} | ${evaluacion.criterios[id] ? 'sí' : '**no**'} | ${texto} |`),
    '',
    `## Abstenciones NO_TRADUCIBLE (${evaluacion.noTraducibles.length}) — se informan aparte y no son éxito funcional completo`,
    '',
    ...(evaluacion.noTraducibles.length === 0 ? ['Ninguna.'] : evaluacion.noTraducibles.map(({ derivacionId, motivo }) => `- \`${derivacionId}\`: ${motivo}`)),
    '',
    '## Contrato y cobertura',
    '',
    `- Errores de esquema: ${evaluacion.contrato.erroresEsquema.join('; ') || 'ninguno'}`,
    `- Errores de contrato o vínculo: ${[...evaluacion.contrato.erroresContrato, ...evaluacion.contrato.vinculoInicial].join('; ') || 'ninguno'}`,
    `- Cobertura: ${evaluacion.cobertura.recibidas}/${evaluacion.cobertura.esperadas} · faltantes ${evaluacion.cobertura.faltantes.join(', ') || '—'} · repetidas ${evaluacion.cobertura.repetidas.join(', ') || '—'} · inexistentes ${evaluacion.cobertura.inexistentes.join(', ') || '—'}`,
    `- Condiciones rechazadas: ${evaluacion.rechazadas.length}`,
    ...evaluacion.rechazadas.map(({ derivacionId, errores }) => `  - \`${derivacionId}\`: ${errores.join(' | ')}`),
    `- Abstenciones mal formadas: nulas sin prefijo ${evaluacion.formatoAbstencion.nulasSinPrefijo.join(', ') || '—'} · con operandos ${evaluacion.formatoAbstencion.abstencionesConOperandos.join(', ') || '—'} · prefijo con condición ${evaluacion.formatoAbstencion.prefijoConCondicion.join(', ') || '—'}`,
    `- Constantes: ${Object.entries(evaluacion.constantes).map(([nombre, valor]) => `${nombre}=${valor}`).join(', ') || 'ninguna'}`,
    '',
    '## Selección',
    '',
    ...Object.entries(evaluacion.seleccion).map(([clave, valor]) => `- ${clave}: ${valor}`),
    '',
    '### Casos que no son una selección correcta ni una ausencia correcta',
    '',
    ...(() => {
      const problemas = evaluacion.casos.filter(({ clasificacion, valorReproducido }) => !['SELECCION_CORRECTA', 'SIN_APLICACION_CORRECTA'].includes(clasificacion) || valorReproducido === false)
      return problemas.length === 0
        ? ['Ninguno.']
        : problemas.map((caso) => `- ${caso.ambito} ${caso.destino}: ${caso.clasificacion}${caso.valorReproducido === false ? ' (valor no reproducido)' : ''} · histórica ${caso.historica ?? '—'} · aplicada ${caso.derivacionAplicada ?? '—'} · ${caso.motivo ?? ''}`)
    })(),
    '',
  ]
  return lineas.join('\n')
}
