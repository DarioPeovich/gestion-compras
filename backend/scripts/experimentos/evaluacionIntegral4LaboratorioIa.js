import { validarRespuestaLaboratorioIa } from '../../src/domain/laboratorioIa/contratoInterpretacionIntegral.js'
import { ejecutarDerivacionesLaboratorioIa } from '../../src/domain/laboratorioIa/ejecutorDerivaciones.js'
import { verificarInterpretacionLaboratorioIa } from '../../src/domain/laboratorioIa/verificadorInterpretacionIntegral.js'
import { extraerCatalogoDerivaciones, jsonCanonico } from './catalogoDerivacionesIntegral3.js'
import { prepararCondicionesJs } from './condicionesJsLaboratorioIa.js'
import { proyectarAIntegral3, validarRespuestaIntegral4 } from './contratoIntegral4LaboratorioIa.js'
import { clasificarSeleccion } from './evaluacionCondicionesDerivaciones.js'

// Laboratorio IA — evaluación del experimento INTEGRAL_4 (fórmulas y condiciones JavaScript descubiertas en la misma
// inferencia). AISLADO y en memoria, salvo el proceso hijo que ejecuta las condiciones. No consulta a la IA, no corrige
// resultados y no resuelve contradicciones: sólo registra.
//
// Reutiliza lo existente sobre la respuesta proyectada a INTEGRAL_3 (sin los campos nuevos):
//  - contrato: esquema INTEGRAL_4 y, además, el de INTEGRAL_3 sobre la proyección;
//  - conciliación documental: el verificador del laboratorio;
//  - diferencias matemáticas: el ejecutor de derivaciones (valor reconstruido frente al declarado por la IA);
//  - selección: el catálogo, el adaptador y la clasificación del paso 2 (clasificarSeleccion), con las condiciones
//    JavaScript en lugar de la gramática. Para cada renglón y componente: condiciones verdaderas, falsas o con error,
//    fórmula seleccionada, ausencia de fórmula aplicable, contradicciones y resultado de la ejecución.
// Los criterios de éxito del experimento no se fijan aquí: se informan los hechos.

export const VERSION_EVALUACION_INTEGRAL_4 = 'LABORATORIO_IA_EVALUACION_INTEGRAL_4_1'

const contar = (lista, clave) => lista.reduce((cuenta, item) => ({ ...cuenta, [item[clave]]: (cuenta[item[clave]] ?? 0) + 1 }), {})

export const evaluarRespuestaIntegral4 = ({ entrada, respuesta }) => {
  const antes = jsonCanonico({ entrada: entrada ?? null, respuesta: respuesta ?? null })
  const esquema = respuesta == null ? { valida: false, errores: ['la respuesta no es JSON'] } : validarRespuestaIntegral4(respuesta)
  const base = { version: VERSION_EVALUACION_INTEGRAL_4, contrato: { integral4: esquema, integral3: null } }
  if (!esquema.valida) return { ...base, evaluada: false }

  const proyectada = proyectarAIntegral3(respuesta)
  const integral3 = validarRespuestaLaboratorioIa(proyectada)
  base.contrato.integral3 = integral3
  if (!integral3.valida) return { ...base, evaluada: false }

  // Conciliación documental y diferencias matemáticas: los mismos módulos que el experimento original.
  const verificacion = verificarInterpretacionLaboratorioIa({ entrada: structuredClone(entrada), respuesta: structuredClone(proyectada) })
  const matematica = ejecutarDerivacionesLaboratorioIa({ entrada, respuesta: proyectada })
  const ejecuciones = [...matematica.renglones.flatMap(({ derivaciones }) => derivaciones), ...matematica.pie.derivaciones]

  const extraido = extraerCatalogoDerivaciones(proyectada)
  if (!extraido.valido) return { ...base, evaluada: false, catalogo: { errores: extraido.errores } }
  const { catalogo } = extraido

  // Condiciones JavaScript y selección.
  const preparado = prepararCondicionesJs({ catalogo, respuesta })
  const casos = clasificarSeleccion({ preparado, catalogo, entrada, respuestaOriginal: proyectada })
  const correctas = casos.filter(({ clasificacion }) => clasificacion === 'SELECCION_CORRECTA')

  return {
    ...base,
    evaluada: true,
    interpretacion: { estado: respuesta.estado, renglones: respuesta.renglones.length },
    conciliacion: {
      estado: verificacion.estado,
      resumen: verificacion.resumen,
      global: verificacion.global.map(({ codigo, resultado, detalle, esperado, informado, diferencia }) => ({ codigo, resultado, detalle, esperado, informado, diferencia })),
    },
    matematica: {
      resumen: matematica.resumen,
      noExactas: ejecuciones.filter(({ estado }) => ['DIFERENCIA', 'NO_REPRODUCIBLE'].includes(estado))
        .map(({ clave, estado, valorDeclarado, valorReconstruido, errores }) => ({ clave, estado, valorDeclarado, valorReconstruido, error: errores?.[0]?.mensaje ?? null })),
    },
    catalogo: { total: catalogo.total, huella: catalogo.huella, porTipo: contar(catalogo.derivaciones.map(({ derivacion }) => derivacion), 'tipo') },
    condiciones: {
      declaradas: preparado.declaradas.length,
      ejecutables: preparado.validacion.condiciones.size,
      sinCondicion: preparado.abstenciones,
      rechazadas: preparado.validacion.rechazadas,
      evaluaciones: contar(preparado.registro, 'estado'),
      errores: preparado.registro.filter(({ estado }) => estado === 'ERROR')
        .map(({ objetivo, derivacionId, error }) => ({ renglon: objetivo.numeroLinea ?? 'PIE', derivacionId, error })),
      // Lo que la IA razonó (narrativas) junto a lo que SES ejecuta (JavaScript), para compararlos.
      detalle: preparado.declaradas.map(({ id, narrativas, condicionJs, datosCondicion, explicacion }) => ({
        derivacionId: id,
        narrativas: narrativas.map(({ tipo, descripcion }) => `${tipo}: ${descripcion}`),
        condicionJs,
        datos: datosCondicion.map(({ identificador, origen, tipo }) => `${identificador}:${origen}:${tipo}`),
        explicacion,
      })),
    },
    seleccion: {
      evaluados: casos.length,
      conDerivacionOriginal: casos.filter(({ historica }) => historica != null).length,
      ...Object.fromEntries(['SELECCION_CORRECTA', 'SELECCION_INCORRECTA', 'CONTRADICCION', 'PENDIENTE', 'APLICACION_INDEBIDA', 'SIN_APLICACION_CORRECTA']
        .map((clasificacion) => [clasificacion, casos.filter((caso) => caso.clasificacion === clasificacion).length])),
      valoresReproducidos: correctas.filter(({ valorReproducido }) => valorReproducido).length,
    },
    casos,
    entradasIntactas: antes === jsonCanonico({ entrada: entrada ?? null, respuesta: respuesta ?? null }),
  }
}

export const informeIntegral4 = (evaluacion, { respuesta = null } = {}) => {
  if (!evaluacion.evaluada) {
    return [
      '# Evaluación del experimento INTEGRAL_4', '', `- Respuesta: ${respuesta ?? '(en memoria)'}`, '- **No se pudo evaluar: la respuesta no cumple el contrato.**', '',
      ...(evaluacion.contrato.integral4?.errores ?? []).map((error) => `- INTEGRAL_4: ${error}`),
      ...(evaluacion.contrato.integral3?.errores ?? []).map((error) => `- Proyección INTEGRAL_3: ${error}`),
      ...(evaluacion.catalogo?.errores ?? []).map((error) => `- Catálogo: ${error}`), '',
    ].join('\n')
  }
  const { condiciones, seleccion, matematica, conciliacion } = evaluacion
  const problemas = evaluacion.casos.filter(({ clasificacion, valorReproducido }) => !['SELECCION_CORRECTA', 'SIN_APLICACION_CORRECTA'].includes(clasificacion) || valorReproducido === false)
  const detallePorId = new Map(condiciones.detalle.map((item) => [item.derivacionId, item]))
  return [
    '# Evaluación del experimento INTEGRAL_4 — fórmulas y condiciones JavaScript',
    '',
    `- Respuesta: ${respuesta ?? '(en memoria)'}`,
    `- Interpretación: ${evaluacion.interpretacion.estado}, ${evaluacion.interpretacion.renglones} renglones · derivaciones: ${evaluacion.catalogo.total} (${Object.entries(evaluacion.catalogo.porTipo).map(([tipo, n]) => `${tipo} ${n}`).join(', ')})`,
    `- Huella del catálogo de esta respuesta: \`${evaluacion.catalogo.huella}\``,
    '',
    '## Conciliación documental (verificador del laboratorio)',
    '',
    `- Estado: ${conciliacion.estado} · ${Object.entries(conciliacion.resumen).map(([clave, valor]) => `${clave} ${valor}`).join(' · ')}`,
    ...conciliacion.global.filter(({ resultado }) => resultado !== 'OK').map(({ codigo, resultado, detalle, diferencia }) => `  - ${codigo} ${resultado}: ${detalle}${diferencia == null ? '' : ` (diferencia ${diferencia})`}`),
    '',
    '## Diferencias matemáticas (ejecutor de derivaciones)',
    '',
    `- ${Object.entries(matematica.resumen).map(([clave, valor]) => `${clave} ${valor}`).join(' · ')}`,
    ...matematica.noExactas.map(({ clave, estado, valorDeclarado, valorReconstruido, error }) => `  - ${clave}: ${estado} · declarado ${valorDeclarado ?? '—'} · reconstruido ${valorReconstruido ?? '—'}${error ? ` · ${error}` : ''}`),
    '',
    '## Condiciones JavaScript',
    '',
    `- Declaradas: ${condiciones.declaradas} · ejecutables: ${condiciones.ejecutables} · sin condición (con explicación): ${condiciones.sinCondicion.length} · rechazadas: ${condiciones.rechazadas.length}`,
    `- Evaluaciones: ${Object.entries(condiciones.evaluaciones).map(([estado, n]) => `${estado} ${n}`).join(' · ') || 'ninguna'}`,
    ...condiciones.rechazadas.map(({ derivacionId, errores }) => `  - Rechazada \`${derivacionId}\`: ${errores.join(' | ')}`),
    ...condiciones.sinCondicion.map(({ derivacionId, explicacion }) => `  - Sin condición \`${derivacionId}\`: ${explicacion}`),
    ...condiciones.errores.slice(0, 40).map(({ renglon, derivacionId, error }) => `  - Error en R${renglon} con \`${derivacionId}\`: ${error}`),
    '',
    '## Selección',
    '',
    ...Object.entries(seleccion).map(([clave, valor]) => `- ${clave}: ${valor}`),
    '',
    '### Casos que no son una selección correcta ni una ausencia correcta',
    '',
    ...(problemas.length === 0 ? ['Ninguno.'] : problemas.flatMap((caso) => {
      const propia = detallePorId.get(caso.historica)
      return [
        `- ${caso.ambito} ${caso.destino}: **${caso.clasificacion}**${caso.valorReproducido === false ? ' (valor no reproducido)' : ''} · original ${caso.historica ?? '—'} · aplicada ${caso.derivacionAplicada ?? '—'}${caso.valor == null ? '' : ` = ${caso.valor}`} · ${caso.motivo ?? ''}`,
        ...(propia == null ? [] : [`  - condición original: \`${propia.condicionJs ?? 'null'}\` · narrativas: ${propia.narrativas.join(' / ') || '—'}`]),
      ]
    })),
    '',
  ].join('\n')
}
