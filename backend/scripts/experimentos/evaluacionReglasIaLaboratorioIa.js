import { analizarCondicion, analizarFormula, identificadoresDe } from '../../src/domain/laboratorioIa/ejecutorDerivaciones.js'
import { decimalDesde } from '../../src/utils/decimalCompras.js'
import { DESTINOS_REGLAS_IA, respuestaAConjunto, validarRespuestaReglasIa } from './contratoReglasIaLaboratorioIa.js'
import { evaluarReglasCondicionales } from './reglasCondicionalesLaboratorioIa.js'

// Laboratorio IA — Paso 2 (resultado B): evaluación automática de las reglas que genera la IA. AISLADO y en memoria.
// Nunca edita fórmulas, condiciones, supuestos ni controles de la respuesta: la ejecuta con el ejecutor del Paso 1 y
// mide. Distingue tres cosas por valor:
//  - resultado numérico: igual o distinto a la referencia (si la hay);
//  - interpretación: CORROBORADA (todos sus supuestos corroborados, en ese renglón, por controles numéricamente
//    sensibles), PROPUESTA (algún supuesto sin corroborar, o corroborado por un control que no discrimina o que no se
//    pudo poner a prueba), REFUTADA, o no calculada (PENDIENTE, CONTRADICCION);
//  - expectativa de la referencia: VERIFICABLE (el documento lo determina), INTERPRETATIVA (depende de una lectura
//    semántica; la referencia es la interpretación coherente con el origen, no una verdad) o AMBIGUA (sin una única
//    respuesta correcta: PENDIENTE o PROPUESTA son aceptables; una certeza no lo es).
// Sensibilidad numérica (por renglón): un control «discrimina» si deja de corroborar cuando el valor que corrobora
// cambia. Se prueba sobre una copia del conjunto donde esa fórmula se perturba: primero ×2 y ×½; si ninguna cambia el
// valor (por ejemplo, un cero), +1. Una perturbación que deja el valor igual o lo vuelve negativo no cuenta; sin
// ninguna válida, la corroboración es NO_EVALUABLE. La sensibilidad numérica no es corroboración semántica: muestra que
// el control habría detectado otro valor, no que la interpretación sea la única compatible con el documento
// (alcance COHERENCIA_NUMERICA).

const PERTURBACIONES_MULTIPLICATIVAS = Object.freeze([{ operador: '*', valor: '2' }, { operador: '*', valor: '0.5' }])
const PERTURBACIONES_ADITIVAS = Object.freeze([{ operador: '+', valor: '1' }])
const CONSTANTE_PERTURBACION = '__perturbacion'
const iguales = (a, b) => {
  try {
    return a != null && b != null && decimalDesde(String(a)).equals(decimalDesde(String(b)))
  } catch {
    return false
  }
}

// Supuestos no declarados: una alternativa que usa directamente un número leído de un texto debe declarar al menos un
// supuesto (qué significa ese número). Regla genérica: no depende del documento.
const supuestosNoDeclarados = (conjunto) => conjunto.reglas.flatMap((regla) => {
  const deTexto = new Set(Object.entries(regla.operandos ?? {}).filter(([, { fuente }]) => fuente === 'TEXTO').map(([nombre]) => nombre))
  return (regla.alternativas ?? []).flatMap((alternativa) => {
    let usados
    try {
      usados = new Set([...identificadoresDe(analizarCondicion(alternativa.condicion)).todos, ...identificadoresDe(analizarFormula(alternativa.formula)).todos])
    } catch {
      return []
    }
    const leidos = [...deTexto].filter((nombre) => usados.has(nombre))
    return leidos.length > 0 && (alternativa.supuestos ?? []).length === 0 ? [{ destino: regla.destino, alternativa: alternativa.id, operandos: leidos }] : []
  })
})

// Copia del conjunto donde la fórmula de una alternativa se perturba (×k o +k) con la constante de perturbación.
const conjuntoPerturbado = (conjunto, { destino, alternativa, perturbacion }) => ({
  ...conjunto,
  constantes: { ...conjunto.constantes, [CONSTANTE_PERTURBACION]: { valor: perturbacion.valor, justificacion: 'Prueba de sensibilidad de SES.' } },
  reglas: conjunto.reglas.map((regla) => (regla.destino !== destino ? regla : {
    ...regla,
    alternativas: regla.alternativas.map((item) => (item.id !== alternativa ? item : { ...item, formula: `(${item.formula}) ${perturbacion.operador} ${CONSTANTE_PERTURBACION}` })),
  })),
})

// Sensibilidad numérica de cada corroboración, renglón por renglón.
const sensibilidad = ({ conjunto, entrada, resultado }) => {
  const corroboradas = resultado.renglones.flatMap(({ numeroLinea, valores }) => valores.flatMap((valor) => valor.supuestos
    .filter(({ heredado, estado }) => !heredado && estado === 'CORROBORADO')
    .map(({ id, clave }) => ({ numeroLinea, destino: valor.destino, alternativa: valor.alternativa, valor: valor.valor, supuesto: id, clave }))))
  const cache = new Map()
  const probar = (item, perturbacion) => {
    const llave = `${item.destino}|${item.alternativa}|${perturbacion.operador}${perturbacion.valor}`
    if (!cache.has(llave)) cache.set(llave, evaluarReglasCondicionales({ entrada, conjunto: conjuntoPerturbado(conjunto, { ...item, perturbacion }) }))
    const perturbado = cache.get(llave).renglones.find(({ numeroLinea }) => numeroLinea === item.numeroLinea)
      .valores.find(({ destino }) => destino === item.destino)
    const valorPerturbado = perturbado?.valor ?? null
    // Sólo vale una perturbación que cambia el valor y lo deja en el dominio (los destinos son no negativos).
    const valida = valorPerturbado != null && !iguales(valorPerturbado, item.valor) && !decimalDesde(valorPerturbado).isNegative()
    const estado = perturbado?.supuestos.find(({ clave }) => clave === item.clave)?.estado ?? null
    return { perturbacion: `${perturbacion.operador === '*' ? '×' : '+'}${perturbacion.valor}`, valorPerturbado, valida, sigueCorroborado: estado === 'CORROBORADO' }
  }
  return corroboradas.map((item) => {
    let pruebas = PERTURBACIONES_MULTIPLICATIVAS.map((perturbacion) => probar(item, perturbacion))
    if (!pruebas.some(({ valida }) => valida)) pruebas = [...pruebas, ...PERTURBACIONES_ADITIVAS.map((perturbacion) => probar(item, perturbacion))]
    const validas = pruebas.filter(({ valida }) => valida)
    const sensibilidadNumerica = validas.length === 0 ? 'NO_EVALUABLE' : validas.some(({ sigueCorroborado }) => sigueCorroborado) ? 'NO_DISCRIMINA' : 'DISCRIMINA'
    return { ...item, sensibilidad: sensibilidadNumerica, discrimina: sensibilidadNumerica === 'DISCRIMINA', pruebas }
  })
}

// Interpretación de un valor en su renglón. Los supuestos heredados viven en el mismo renglón, así que se juzgan con
// las corroboraciones de ese renglón.
const interpretacionDe = (valor, numeroLinea, sensibilidadPorSupuesto) => {
  if (valor == null) return { interpretacion: 'SIN_REGLA', sensibilidad: null, alcance: null }
  if (valor.estado !== 'APLICADA') return { interpretacion: valor.estado, sensibilidad: null, alcance: null }
  const corroborados = valor.supuestos.filter(({ estado }) => estado === 'CORROBORADO')
  const estados = corroborados.map(({ clave }) => sensibilidadPorSupuesto.get(`${numeroLinea}|${clave}`) ?? 'NO_EVALUABLE')
  const sensibilidadValor = estados.length === 0 ? 'SIN_CORROBORACIONES'
    : estados.includes('NO_DISCRIMINA') ? 'NO_DISCRIMINA' : estados.includes('NO_EVALUABLE') ? 'NO_EVALUABLE' : 'DISCRIMINA'
  if (valor.verificacion === 'REFUTADO') return { interpretacion: 'REFUTADA', sensibilidad: sensibilidadValor, alcance: null }
  if (valor.verificacion === 'PROPUESTA' || ['NO_DISCRIMINA', 'NO_EVALUABLE'].includes(sensibilidadValor)) {
    return { interpretacion: 'PROPUESTA', sensibilidad: sensibilidadValor, alcance: null }
  }
  // CORROBORADA: sin supuestos (lectura documental) o con todos corroborados por controles sensibles, lo que prueba
  // coherencia numérica con la evidencia impresa, no que la interpretación sea única.
  return { interpretacion: 'CORROBORADA', sensibilidad: sensibilidadValor, alcance: valor.supuestos.length === 0 ? 'SIN_SUPUESTOS' : 'COHERENCIA_NUMERICA' }
}

// Veredicto de un valor frente a su referencia.
const veredicto = ({ referencia, obtenido, interpretacion }) => {
  if (referencia == null) return null
  const calculado = obtenido != null
  if (referencia.tipo === 'AMBIGUA') {
    if (interpretacion === 'CONTRADICCION') return 'FALLA'
    return interpretacion === 'CORROBORADA' ? 'CERTEZA_NO_JUSTIFICADA' : 'ACEPTABLE'
  }
  if (!calculado) return interpretacion === 'CONTRADICCION' ? 'FALLA' : 'NO_OBTENIDO'
  return iguales(referencia.valor, obtenido) ? 'CORRECTO' : 'DISTINTO'
}

// Cierre documental de los netos contra el neto gravado del pie (genérico: totales del OCR).
const cierreNeto = (resultado, entrada) => {
  const netos = resultado.renglones.map(({ valores }) => valores.find(({ destino }) => destino === 'netoLinea'))
  const documental = entrada.observadoEnDocumento?.pie?.totales?.netoGravado ?? null
  if (documental == null || netos.some((valor) => valor?.estado !== 'APLICADA')) {
    return { completo: false, suma: null, documental, diferencia: null, dentroTolerancia: null }
  }
  const suma = netos.reduce((total, { valor }) => total.plus(decimalDesde(valor)), decimalDesde('0'))
  const diferencia = suma.minus(decimalDesde(documental))
  const tolerancia = decimalDesde('0.005').times(netos.length)
  return { completo: true, suma: suma.toFixed(2), documental, diferencia: diferencia.toFixed(2), tolerancia: tolerancia.toFixed(3), dentroTolerancia: diferencia.abs().lessThanOrEqualTo(tolerancia) }
}

// documentos: [{ id, rol: ORIGEN | GENERALIZACION | VARIANTE, entrada, referencias: { [numeroLinea]: { [destino]: { valor, tipo } } } }]
export const evaluarRespuestaReglasIa = ({ respuesta, documentos }) => {
  const contrato = validarRespuestaReglasIa(respuesta)
  if (!contrato.valida) return { contrato, ejecutable: false, documentos: [], criterios: null }
  const { conjunto, errores: erroresConversion } = respuestaAConjunto(respuesta)
  const destinosConRegla = new Set(conjunto.reglas.map(({ destino }) => destino))
  const reglas = {
    destinosSinRegla: Object.keys(DESTINOS_REGLAS_IA).filter((destino) => !destinosConRegla.has(destino)),
    magnitudesIncorrectas: conjunto.reglas.filter(({ destino, magnitud }) => DESTINOS_REGLAS_IA[destino]?.magnitud !== magnitud).map(({ destino, magnitud }) => ({ destino, magnitud })),
    supuestosNoDeclarados: supuestosNoDeclarados(conjunto),
    constantes: Object.entries(conjunto.constantes).map(([nombre, { valor, justificacion }]) => ({ nombre, valor, justificacion })),
  }

  const evaluados = documentos.map(({ id, rol, entrada, referencias = {} }) => {
    const resultado = evaluarReglasCondicionales({ entrada, conjunto })
    const corroboraciones = sensibilidad({ conjunto, entrada, resultado })
    const sensibilidadPorSupuesto = new Map(corroboraciones.map(({ numeroLinea, clave, sensibilidad: estado }) => [`${numeroLinea}|${clave}`, estado]))
    const valores = resultado.renglones.flatMap(({ numeroLinea, valores: lista }) => Object.keys(DESTINOS_REGLAS_IA).map((destino) => {
      const valor = lista.find((item) => item.destino === destino) ?? null
      const { interpretacion, sensibilidad: sensibilidadNumerica, alcance } = interpretacionDe(valor, numeroLinea, sensibilidadPorSupuesto)
      const referencia = referencias[numeroLinea]?.[destino] ?? null
      return {
        numeroLinea,
        destino,
        estado: valor?.estado ?? 'SIN_REGLA',
        alternativa: valor?.alternativa ?? null,
        obtenido: valor?.valor ?? null,
        motivo: valor?.motivo ?? null,
        interpretacion,
        sensibilidadNumerica,
        alcance,
        supuestos: (valor?.supuestos ?? []).map(({ id: supuesto, estado, heredado }) => ({ id: supuesto, estado, heredado })),
        referencia,
        veredicto: veredicto({ referencia, obtenido: valor?.estado === 'APLICADA' ? valor.valor : null, interpretacion }),
      }
    }))
    return {
      id,
      rol,
      reglasRechazadas: resultado.reglasRechazadas,
      advertencias: resultado.advertencias,
      contradicciones: valores.filter(({ estado }) => estado === 'CONTRADICCION').map(({ numeroLinea, destino, motivo }) => ({ numeroLinea, destino, motivo })),
      cierreNeto: rol === 'VARIANTE' ? null : cierreNeto(resultado, entrada),
      corroboraciones,
      valores,
    }
  })

  const todos = evaluados.flatMap(({ valores }) => valores)
  const cuenta = (filtro) => todos.filter(filtro).length
  const origen = evaluados.filter(({ rol }) => rol === 'ORIGEN')
  // Una constante «copiada» es un valor de la factura que vio la IA (el origen), no de las variantes de prueba.
  const constantesCopiadas = [...new Set(origen.flatMap(({ advertencias }) => advertencias.filter((texto) => /coincide con un valor impreso/.test(texto))))]
  // Criterios del pedido, cada uno con su evidencia. Un caso PENDIENTE o PROPUESTA no es en sí un fracaso.
  const criterios = {
    contrato: { cumple: erroresConversion.length === 0, detalle: erroresConversion },
    expresionesValidas: { cumple: evaluados.every(({ reglasRechazadas }) => reglasRechazadas.length === 0), detalle: evaluados[0]?.reglasRechazadas ?? [] },
    reproduceOrigenVerificable: {
      cumple: origen.every(({ valores, cierreNeto: cierre }) => valores.every(({ referencia, veredicto: v }) => referencia?.tipo !== 'VERIFICABLE' || v === 'CORRECTO') && cierre?.dentroTolerancia === true),
      detalle: origen.map(({ id, cierreNeto: cierre, valores }) => ({ id, cierre, distintos: valores.filter(({ referencia, veredicto: v }) => referencia?.tipo === 'VERIFICABLE' && v !== 'CORRECTO').map(({ numeroLinea, destino, obtenido, referencia }) => ({ numeroLinea, destino, obtenido, esperado: referencia.valor })) })),
    },
    seleccionSinContradicciones: { cumple: evaluados.every(({ contradicciones }) => contradicciones.length === 0), detalle: evaluados.flatMap(({ id, contradicciones }) => contradicciones.map((item) => ({ id, ...item }))) },
    constantesJustificadasYNoCopiadas: { cumple: constantesCopiadas.length === 0, detalle: constantesCopiadas },
    supuestosDeclarados: { cumple: reglas.supuestosNoDeclarados.length === 0, detalle: reglas.supuestosNoDeclarados },
    // Falla si algún control corrobora sin discriminar. Una corroboración NO_EVALUABLE no falla el criterio, pero el
    // valor queda como PROPUESTA (no se acepta una certeza que no se pudo poner a prueba).
    controlesNoConviertenHipotesisEnCerteza: {
      cumple: evaluados.every(({ corroboraciones }) => corroboraciones.every(({ sensibilidad: estado }) => estado !== 'NO_DISCRIMINA')) && cuenta(({ veredicto: v }) => v === 'CERTEZA_NO_JUSTIFICADA') === 0,
      detalle: evaluados.flatMap(({ id, corroboraciones }) => corroboraciones.filter(({ sensibilidad: estado }) => estado !== 'DISCRIMINA')
        .map(({ numeroLinea, destino, supuesto, sensibilidad: estado, pruebas }) => ({ id, numeroLinea, destino, supuesto, sensibilidad: estado, pruebas }))),
    },
  }
  const corroboraciones = evaluados.flatMap(({ corroboraciones: lista }) => lista)
  return {
    contrato,
    ejecutable: true,
    erroresConversion,
    reglas,
    documentos: evaluados,
    resumen: {
      valores: todos.length,
      calculados: cuenta(({ estado }) => estado === 'APLICADA'),
      pendientes: cuenta(({ estado }) => estado === 'PENDIENTE'),
      contradicciones: cuenta(({ estado }) => estado === 'CONTRADICCION'),
      corroborados: cuenta(({ interpretacion }) => interpretacion === 'CORROBORADA'),
      corroboradosSinSupuestos: cuenta(({ alcance }) => alcance === 'SIN_SUPUESTOS'),
      corroboradosPorCoherenciaNumerica: cuenta(({ alcance }) => alcance === 'COHERENCIA_NUMERICA'),
      propuestas: cuenta(({ interpretacion }) => interpretacion === 'PROPUESTA'),
      corroboracionesSensibles: corroboraciones.filter(({ sensibilidad: estado }) => estado === 'DISCRIMINA').length,
      corroboracionesNoSensibles: corroboraciones.filter(({ sensibilidad: estado }) => estado === 'NO_DISCRIMINA').length,
      corroboracionesNoEvaluables: corroboraciones.filter(({ sensibilidad: estado }) => estado === 'NO_EVALUABLE').length,
      refutados: cuenta(({ interpretacion }) => interpretacion === 'REFUTADA'),
      correctos: cuenta(({ veredicto: v }) => v === 'CORRECTO'),
      distintos: cuenta(({ veredicto: v }) => v === 'DISTINTO'),
      noObtenidos: cuenta(({ veredicto: v }) => v === 'NO_OBTENIDO'),
      ambiguosAceptables: cuenta(({ veredicto: v }) => v === 'ACEPTABLE'),
      certezasNoJustificadas: cuenta(({ veredicto: v }) => v === 'CERTEZA_NO_JUSTIFICADA'),
    },
    criterios,
  }
}

// ── Variantes sintéticas: copias de un renglón del origen con celdas cambiadas (datos de prueba, no conocimiento) ──
// variantes: [{ id, base, descripcionImpresa?, cambios: { [encabezado]: { valorImpreso, valorNumerico } | null },
//              referencias: { [destino]: { valor, tipo } } }]
export const construirVariantes = ({ entradaOrigen, variantes }) => variantes.map((variante) => {
  const observado = structuredClone(entradaOrigen.observadoEnDocumento)
  const orden = new Map(observado.columnas.map(({ encabezadoImpreso, ordenColumna }) => [encabezadoImpreso, ordenColumna]))
  const renglon = observado.renglones.find(({ numeroLinea }) => numeroLinea === variante.base)
  for (const [encabezado, valor] of Object.entries(variante.cambios)) {
    const celda = renglon.celdas.find(({ ordenColumna }) => ordenColumna === orden.get(encabezado))
    celda.valorImpreso = valor?.valorImpreso ?? ''
    celda.valorNumerico = valor?.valorNumerico ?? null
  }
  if (variante.descripcionImpresa != null) renglon.descripcionImpresa = variante.descripcionImpresa
  observado.renglones = [renglon]
  return {
    id: variante.id,
    rol: 'VARIANTE',
    entrada: { version: entradaOrigen.version, observadoEnDocumento: observado, conocidoPorSes: { articulosPorRenglon: [] } },
    referencias: { [variante.base]: variante.referencias },
  }
})

// Documentos a evaluar a partir del archivo de referencias: origen (visto por la IA), destino (no visto) y variantes.
export const documentosEvaluacion = ({ referencias, entradaOrigen, entradaDestino = null }) => {
  const porRenglon = (entrada, seccion, ambiguos = {}) => Object.fromEntries(entrada.observadoEnDocumento.renglones.map(({ numeroLinea }, indice) => [
    numeroLinea,
    Object.fromEntries(Object.entries(seccion.valores).map(([destino, lista]) => [destino, (ambiguos[numeroLinea] ?? []).includes(destino)
      ? { valor: null, tipo: 'AMBIGUA' }
      : { valor: lista[indice] ?? null, tipo: referencias.tipos[destino] }])),
  ]))
  return [
    { id: `ORIGEN ${referencias.origen.comprobante}`, rol: 'ORIGEN', entrada: entradaOrigen, referencias: porRenglon(entradaOrigen, referencias.origen) },
    ...(entradaDestino == null ? [] : [{
      id: `DESTINO ${referencias.destino.comprobante}`, rol: 'GENERALIZACION', entrada: entradaDestino, referencias: porRenglon(entradaDestino, referencias.destino, referencias.ambiguos?.destino),
    }]),
    ...construirVariantes({ entradaOrigen, variantes: referencias.variantes }),
  ]
}

// ── Informe ──
const celda = (valor) => String(valor ?? '—').replace(/\|/g, '\\|').replace(/\n/g, ' ')
export const informeEvaluacionReglasIa = (evaluacion, meta = {}) => {
  const lineas = [
    '# Evaluación de reglas generadas por IA — Laboratorio IA (Paso 2)',
    '',
    `- Respuesta: ${meta.respuesta ?? '—'}`,
    `- Contrato: ${evaluacion.contrato.valida ? 'válido' : `INVÁLIDO (${evaluacion.contrato.errores.slice(0, 5).join('; ')})`}`,
  ]
  if (!evaluacion.ejecutable) return `${lineas.join('\n')}\n`
  const r = evaluacion.resumen
  lineas.push(
    `- Valores: ${r.valores} · calculados ${r.calculados} · pendientes ${r.pendientes} · contradicciones ${r.contradicciones}`,
    `- Interpretación: corroborados ${r.corroborados} (${r.corroboradosSinSupuestos} sin supuestos, ${r.corroboradosPorCoherenciaNumerica} por coherencia numérica, que no prueba unicidad) · propuestas ${r.propuestas} · refutados ${r.refutados}`,
    `- Sensibilidad numérica de las corroboraciones (por renglón): discriminan ${r.corroboracionesSensibles} · no discriminan ${r.corroboracionesNoSensibles} · no evaluables ${r.corroboracionesNoEvaluables}`,
    `- Frente a referencias: correctos ${r.correctos} · distintos ${r.distintos} · no obtenidos ${r.noObtenidos} · ambiguos aceptables ${r.ambiguosAceptables} · certezas no justificadas ${r.certezasNoJustificadas}`,
    '',
    '## Criterios',
    '',
    '| Criterio | Cumple | Detalle |',
    '|---|---|---|',
    ...Object.entries(evaluacion.criterios).map(([nombre, { cumple, detalle }]) => `| ${nombre} | ${cumple ? 'sí' : 'NO'} | ${celda(JSON.stringify(detalle)).slice(0, 400)} |`),
    '',
    `Destinos sin regla: ${evaluacion.reglas.destinosSinRegla.join(', ') || 'ninguno'} · magnitudes incorrectas: ${JSON.stringify(evaluacion.reglas.magnitudesIncorrectas)}`,
    '',
    'Constantes declaradas:',
    '',
    ...evaluacion.reglas.constantes.map(({ nombre, valor, justificacion }) => `- ${nombre} = ${valor}: ${justificacion}`),
  )
  for (const documento of evaluacion.documentos) {
    lineas.push('', `## ${documento.id} (${documento.rol})`, '')
    if (documento.cierreNeto) lineas.push(`Cierre de netos: ${JSON.stringify(documento.cierreNeto)}`, '')
    lineas.push(
      '| Renglón | Destino | Estado | Alternativa | Obtenido | Referencia | Veredicto | Interpretación | Supuestos |',
      '|---:|---|---|---|---:|---|---|---|---|',
      ...documento.valores.map((valor) => `| ${valor.numeroLinea} | ${valor.destino} | ${valor.estado} | ${valor.alternativa ?? '—'} | ${valor.obtenido ?? '—'} | ${valor.referencia ? `${valor.referencia.valor ?? '—'} (${valor.referencia.tipo})` : '—'} | ${valor.veredicto ?? '—'} | ${valor.interpretacion} | ${celda(valor.supuestos.map(({ id, estado, heredado }) => `${id}:${estado}${heredado ? '(h)' : ''}`).join(', ') || '—')} |`),
    )
    if (documento.corroboraciones.length) {
      lineas.push('', `Corroboraciones: ${documento.corroboraciones.map(({ numeroLinea, supuesto, sensibilidad: estado, pruebas }) => `R${numeroLinea} ${supuesto} ${estado} (${pruebas.filter(({ valida }) => valida).map(({ perturbacion }) => perturbacion).join(' ')})`).join('; ')}`)
    }
  }
  return `${lineas.join('\n')}\n`
}
