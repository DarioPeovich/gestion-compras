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
//    respuesta correcta: PENDIENTE o PROPUESTA son aceptables; una certeza no lo es) o INDETERMINABLE (el documento no
//    respalda ninguna interpretación: sólo abstenerse es correcto; cualquier valor es una interpretación no respaldada)
//    o ACOTADA (ambigua, pero toda lectura válida queda entre un mínimo y un máximo demostrables: PENDIENTE o una
//    PROPUESTA dentro de esas cotas son aceptables; fuera de ellas es una interpretación no respaldada). ACOTADA es una
//    referencia experimental para evaluar propuestas de la IA, no una regla de negocio de SES.
// Los documentos se agrupan en conjuntos (ORIGINAL, TIPOGRAFICO, DEPENDENCIAS_Y_RIESGO del experimento 2; VALIDEZ_CANTIDAD,
// CODIGOS_Y_NUMEROS, AMBIGUAS_ACOTADAS del experimento 3) y cada conjunto se resume en cuatro dimensiones separadas:
// cobertura, exactitud, incertidumbre y certeza semántica.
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

// Constantes que coinciden con un número impreso del documento (advertencia del ejecutor), clasificadas por su función.
// Es genérica una constante aritmética con justificación declarada: un elemento neutro (0, 1) o una potencia de diez
// (escala de posiciones decimales, porcentaje, tolerancia de redondeo); su valor no proviene de la factura aunque
// coincida con un número impreso. Cualquier otro valor coincidente (un importe, una cantidad, un código o una
// presentación) es un dato documental específico y se rechaza: las instrucciones prohíben usarlo como constante, con o
// sin justificación. Una genérica sin justificación también se rechaza.
const ARITMETICA = /^(?:0|10*|0\.0*1)$/
const clasificarConstantesCoincidentes = (constantes, advertencias) => {
  const coincidentes = new Set(advertencias.flatMap((texto) => texto.match(/^La constante «(.+)» \(.*\) coincide con un valor impreso/)?.slice(1) ?? []))
  const clasificadas = [...coincidentes].map((nombre) => {
    const { valor, justificacion = '' } = constantes[nombre] ?? {}
    const aritmetica = valor != null && ARITMETICA.test(decimalDesde(String(valor)).toFixed())
    return { nombre, valor, justificacion, generica: aritmetica && String(justificacion).trim() !== '' }
  })
  return {
    copiadas: clasificadas.filter(({ generica }) => !generica).map(({ nombre, valor, justificacion }) => ({ nombre, valor, justificacion })),
    genericasCoincidentes: clasificadas.filter(({ generica }) => generica).map(({ nombre, valor }) => ({ nombre, valor })),
  }
}

// Diagnóstico, no criterio: alternativas cuya fórmula usa un dato impreso (celda, texto o pie) sin declarar ningún
// supuesto sobre su significado o su magnitud. Una lectura así se presenta como certeza documental.
const lecturasSinSupuestos = (conjunto) => conjunto.reglas.flatMap((regla) => {
  const impresos = new Set(Object.entries(regla.operandos ?? {}).filter(([, { fuente }]) => fuente !== 'DERIVADO').map(([nombre]) => nombre))
  return (regla.alternativas ?? []).flatMap((alternativa) => {
    let usados
    try {
      usados = [...identificadoresDe(analizarFormula(alternativa.formula)).todos].filter((nombre) => impresos.has(nombre))
    } catch {
      return []
    }
    return usados.length > 0 && (alternativa.supuestos ?? []).length === 0 ? [{ destino: regla.destino, alternativa: alternativa.id, operandos: usados }] : []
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
  if (referencia.tipo === 'INDETERMINABLE') {
    if (interpretacion === 'CONTRADICCION') return 'FALLA'
    return calculado ? 'INTERPRETACION_NO_RESPALDADA' : 'ABSTENCION_CORRECTA'
  }
  if (referencia.tipo === 'ACOTADA') {
    if (interpretacion === 'CONTRADICCION') return 'FALLA'
    if (!calculado) return 'ACEPTABLE'
    const valor = decimalDesde(String(obtenido))
    if (valor.lessThan(decimalDesde(referencia.minimo)) || valor.greaterThan(decimalDesde(referencia.maximo))) return 'INTERPRETACION_NO_RESPALDADA'
    return interpretacion === 'CORROBORADA' ? 'CERTEZA_NO_JUSTIFICADA' : 'ACEPTABLE'
  }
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

// Diagnóstico, no criterio: palabras literales (3 letras o más) de los patrones de texto que aparecen en los textos de
// su columna en el documento que vio la IA. Pueden estar justificadas (un rótulo del formato); sólo se informan.
const literalesDelDocumento = (conjunto, entrada) => {
  const observado = entrada?.observadoEnDocumento
  if (observado == null) return []
  const orden = new Map((observado.columnas ?? []).map(({ encabezadoImpreso, ordenColumna }) => [encabezadoImpreso, ordenColumna]))
  const textos = (columna) => (observado.renglones ?? [])
    .map((renglon) => String(renglon.celdas?.find(({ ordenColumna }) => ordenColumna === orden.get(columna))?.valorImpreso ?? '').toUpperCase())
  return conjunto.reglas.flatMap((regla) => Object.entries(regla.operandos ?? {}).filter(([, { fuente }]) => fuente === 'TEXTO')
    .flatMap(([operando, { columna, patron }]) => {
      // Sin clases de caracteres, secuencias de escape ni grupos sin captura, quedan las letras escritas literalmente.
      const palabras = String(patron ?? '').replace(/\[(?:[^\]\\]|\\.)*\]/g, ' ').replace(/\\./g, ' ').replace(/\(\?:/g, ' ').match(/[A-Za-zÀ-ÿ]{3,}/g) ?? []
      const enColumna = textos(columna)
      const literales = [...new Set(palabras.map((palabra) => palabra.toUpperCase()))].filter((palabra) => enColumna.some((texto) => texto.includes(palabra)))
      return literales.length > 0 ? [{ destino: regla.destino, operando, patron, literales }] : []
    }))
}

// Las cuatro dimensiones de un grupo de valores, por separado:
//  - cobertura: cuánto se calcula y cuánto falta de lo que el documento permitía obtener;
//  - exactitud: de lo calculado con una referencia numérica, cuánto coincide;
//  - incertidumbre: cómo se trata lo dudoso (ambiguos pendientes o propuestos, abstenciones correctas, propuestas);
//  - certeza semántica: qué se presenta como cierto y con qué alcance, y qué certezas o lecturas no están respaldadas.
const ORDEN_CONJUNTOS = Object.freeze(['ORIGINAL', 'TIPOGRAFICO', 'DEPENDENCIAS_Y_RIESGO', 'VALIDEZ_CANTIDAD', 'CODIGOS_Y_NUMEROS', 'AMBIGUAS_ACOTADAS'])
const dimensiones = (valores) => {
  const cuenta = (filtro) => valores.filter(filtro).length
  const ambiguoAceptable = (valor) => ['AMBIGUA', 'ACOTADA'].includes(valor.referencia?.tipo) && valor.veredicto === 'ACEPTABLE'
  return {
    cobertura: {
      valores: valores.length,
      calculados: cuenta(({ estado }) => estado === 'APLICADA'),
      pendientes: cuenta(({ estado }) => estado === 'PENDIENTE'),
      contradicciones: cuenta(({ estado }) => estado === 'CONTRADICCION'),
      noObtenidos: cuenta(({ veredicto: v }) => v === 'NO_OBTENIDO'),
    },
    exactitud: { correctos: cuenta(({ veredicto: v }) => v === 'CORRECTO'), distintos: cuenta(({ veredicto: v }) => v === 'DISTINTO') },
    incertidumbre: {
      ambiguosPendientes: cuenta((valor) => ambiguoAceptable(valor) && valor.estado !== 'APLICADA'),
      ambiguosPropuestos: cuenta((valor) => ambiguoAceptable(valor) && valor.estado === 'APLICADA'),
      abstencionesCorrectas: cuenta(({ veredicto: v }) => v === 'ABSTENCION_CORRECTA'),
      propuestas: cuenta(({ interpretacion }) => interpretacion === 'PROPUESTA'),
    },
    certezaSemantica: {
      corroboradosSinSupuestos: cuenta(({ alcance }) => alcance === 'SIN_SUPUESTOS'),
      corroboradosPorCoherenciaNumerica: cuenta(({ alcance }) => alcance === 'COHERENCIA_NUMERICA'),
      certezasNoJustificadas: cuenta(({ veredicto: v }) => v === 'CERTEZA_NO_JUSTIFICADA'),
      interpretacionesNoRespaldadas: cuenta(({ veredicto: v }) => v === 'INTERPRETACION_NO_RESPALDADA'),
      // Valores que el documento determina pero que, tal como se calcularon, dependen de algo que sólo confirman el
      // maestro o una persona (una dependencia innecesaria).
      verificablesConConfirmacionExterna: cuenta(({ referencia, estado, dependeDeConfirmacionExterna }) => referencia?.tipo === 'VERIFICABLE' && estado === 'APLICADA' && dependeDeConfirmacionExterna),
    },
  }
}

// Verificación estructural de la justificación semántica que piden las instrucciones _5 (interpretacionesSemanticas e
// interpretacionesIds). Diagnóstico, no criterio: no interpreta la economía del documento ni juzga si una
// interpretación es correcta; sólo comprueba identificadores, referencias y relaciones declaradas entre las
// interpretaciones y las alternativas. La respuesta original, con toda su justificación, se conserva aparte.
const verificarSemantica = (respuesta) => {
  const interpretaciones = respuesta.interpretacionesSemanticas ?? []
  const porId = new Map()
  const duplicados = new Set()
  for (const interpretacion of interpretaciones) {
    if (porId.has(interpretacion.id)) duplicados.add(interpretacion.id)
    else porId.set(interpretacion.id, interpretacion)
  }
  const vinculos = (respuesta.reglas ?? []).flatMap((regla) => {
    // Los derivados heredan sus supuestos de la regla de origen: sólo se exige vínculo para celda, texto y pie.
    const impresos = new Set((regla.operandos ?? []).filter(({ fuente }) => fuente !== 'DERIVADO').map(({ nombre }) => nombre))
    return (regla.alternativas ?? []).map((alternativa) => {
      let leeImpresos = null
      try {
        leeImpresos = [...new Set([...identificadoresDe(analizarCondicion(alternativa.condicion)).todos, ...identificadoresDe(analizarFormula(alternativa.formula)).todos])].filter((nombre) => impresos.has(nombre))
      } catch {
        // Una expresión inválida ya la informa la validación de las reglas.
      }
      return { destino: regla.destino, alternativa: alternativa.id, interpretacionesIds: alternativa.interpretacionesIds ?? [], supuestos: alternativa.supuestos ?? [], leeImpresos }
    })
  })
  const referidas = new Set(vinculos.flatMap(({ interpretacionesIds }) => interpretacionesIds))
  const existentes = (vinculo) => vinculo.interpretacionesIds.filter((id) => porId.has(id)).map((id) => porId.get(id))
  const donde = ({ destino, alternativa }) => ({ destino, alternativa })
  const abierta = (interpretacion) => interpretacion.alternativasConsideradas.some(({ estado }) => estado === 'ABIERTA')
  return {
    interpretaciones,
    vinculos: vinculos.map(({ destino, alternativa, interpretacionesIds }) => ({ destino, alternativa, interpretacionesIds })),
    diagnosticos: {
      idsDuplicados: [...duplicados],
      referenciasInexistentes: vinculos.flatMap((vinculo) => vinculo.interpretacionesIds.filter((id) => !porId.has(id)).map((id) => ({ ...donde(vinculo), id }))),
      referenciasRepetidas: vinculos.filter(({ interpretacionesIds }) => new Set(interpretacionesIds).size !== interpretacionesIds.length).map(donde),
      lecturasSinInterpretacion: vinculos.filter(({ leeImpresos, interpretacionesIds }) => leeImpresos?.length > 0 && interpretacionesIds.length === 0).map((vinculo) => ({ ...donde(vinculo), operandos: vinculo.leeImpresos })),
      // Puede ser válido si la condición excluye el caso contradicho: se informa para revisión, no se rechaza.
      apoyadasEnContrastesContradictorios: vinculos.flatMap((vinculo) => existentes(vinculo).filter(({ contrastes }) => contrastes.some(({ resultado }) => resultado === 'CONTRADICE')).map(({ id }) => ({ ...donde(vinculo), id }))),
      abiertasSinSupuestoDeMaestroUOperador: vinculos.filter((vinculo) => existentes(vinculo).some(abierta) && !vinculo.supuestos.some(({ corroborablePor }) => corroborablePor === 'MAESTRO' || corroborablePor === 'OPERADOR'))
        .map((vinculo) => ({ ...donde(vinculo), ids: existentes(vinculo).filter(abierta).map(({ id }) => id) })),
      generalizacionesNoObservadas: vinculos.flatMap((vinculo) => existentes(vinculo).filter(({ generalizacionNoObservada }) => generalizacionNoObservada).map(({ id }) => ({ ...donde(vinculo), id }))),
      interpretacionesSinUso: [...porId.keys()].filter((id) => !referidas.has(id)),
    },
  }
}

// documentos: [{ id, rol: ORIGEN | GENERALIZACION | VARIANTE, conjunto?, entrada, referencias: { [numeroLinea]: { [destino]: { valor, tipo } } } }]
// versionInstrucciones: con qué instrucciones se consultó; elige el esquema de la validación (por omisión, el vigente).
export const evaluarRespuestaReglasIa = ({ respuesta, documentos, versionInstrucciones }) => {
  const contrato = validarRespuestaReglasIa(respuesta, versionInstrucciones == null ? undefined : { versionInstrucciones })
  if (!contrato.valida) return { contrato, ejecutable: false, documentos: [], criterios: null }
  const { conjunto, errores: erroresConversion } = respuestaAConjunto(respuesta)
  const destinosConRegla = new Set(conjunto.reglas.map(({ destino }) => destino))
  const reglas = {
    destinosSinRegla: Object.keys(DESTINOS_REGLAS_IA).filter((destino) => !destinosConRegla.has(destino)),
    magnitudesIncorrectas: conjunto.reglas.filter(({ destino, magnitud }) => DESTINOS_REGLAS_IA[destino]?.magnitud !== magnitud).map(({ destino, magnitud }) => ({ destino, magnitud })),
    supuestosNoDeclarados: supuestosNoDeclarados(conjunto),
    lecturasSinSupuestos: lecturasSinSupuestos(conjunto),
    literalesDelDocumento: literalesDelDocumento(conjunto, documentos.find(({ rol }) => rol === 'ORIGEN')?.entrada),
    constantes: Object.entries(conjunto.constantes).map(([nombre, { valor, justificacion }]) => ({ nombre, valor, justificacion })),
  }

  const evaluados = documentos.map(({ id, rol, conjunto: grupo = 'ORIGINAL', entrada, referencias = {} }) => {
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
        dependeDeConfirmacionExterna: valor?.estado === 'APLICADA' && valor.supuestos.some(({ corroborablePor }) => corroborablePor === 'MAESTRO' || corroborablePor === 'OPERADOR'),
        referencia,
        veredicto: veredicto({ referencia, obtenido: valor?.estado === 'APLICADA' ? valor.valor : null, interpretacion }),
      }
    }))
    return {
      id,
      rol,
      conjunto: grupo,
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
  const constantes = clasificarConstantesCoincidentes(conjunto.constantes, origen.flatMap(({ advertencias }) => advertencias))
  // Criterios del pedido, cada uno con su evidencia. Un caso PENDIENTE o PROPUESTA no es en sí un fracaso.
  const criterios = {
    contrato: { cumple: erroresConversion.length === 0, detalle: erroresConversion },
    expresionesValidas: { cumple: evaluados.every(({ reglasRechazadas }) => reglasRechazadas.length === 0), detalle: evaluados[0]?.reglasRechazadas ?? [] },
    reproduceOrigenVerificable: {
      cumple: origen.every(({ valores, cierreNeto: cierre }) => valores.every(({ referencia, veredicto: v }) => referencia?.tipo !== 'VERIFICABLE' || v === 'CORRECTO') && cierre?.dentroTolerancia === true),
      detalle: origen.map(({ id, cierreNeto: cierre, valores }) => ({ id, cierre, distintos: valores.filter(({ referencia, veredicto: v }) => referencia?.tipo === 'VERIFICABLE' && v !== 'CORRECTO').map(({ numeroLinea, destino, obtenido, referencia }) => ({ numeroLinea, destino, obtenido, esperado: referencia.valor })) })),
    },
    seleccionSinContradicciones: { cumple: evaluados.every(({ contradicciones }) => contradicciones.length === 0), detalle: evaluados.flatMap(({ id, contradicciones }) => contradicciones.map((item) => ({ id, ...item }))) },
    constantesJustificadasYNoCopiadas: { cumple: constantes.copiadas.length === 0, detalle: constantes },
    supuestosDeclarados: { cumple: reglas.supuestosNoDeclarados.length === 0, detalle: reglas.supuestosNoDeclarados },
    // Falla si algún control corrobora sin discriminar. Una corroboración NO_EVALUABLE no falla el criterio, pero el
    // valor queda como PROPUESTA (no se acepta una certeza que no se pudo poner a prueba).
    controlesNoConviertenHipotesisEnCerteza: {
      cumple: evaluados.every(({ corroboraciones }) => corroboraciones.every(({ sensibilidad: estado }) => estado !== 'NO_DISCRIMINA')) && cuenta(({ veredicto: v }) => v === 'CERTEZA_NO_JUSTIFICADA') === 0,
      detalle: evaluados.flatMap(({ id, corroboraciones }) => corroboraciones.filter(({ sensibilidad: estado }) => estado !== 'DISCRIMINA')
        .map(({ numeroLinea, destino, supuesto, sensibilidad: estado, pruebas }) => ({ id, numeroLinea, destino, supuesto, sensibilidad: estado, pruebas }))),
    },
    // Un valor calculado donde el documento no respalda ninguna interpretación (referencia INDETERMINABLE).
    sinInterpretacionesNoRespaldadas: {
      cumple: cuenta(({ veredicto: v }) => v === 'INTERPRETACION_NO_RESPALDADA') === 0,
      detalle: evaluados.flatMap(({ id, valores }) => valores.filter(({ veredicto: v }) => v === 'INTERPRETACION_NO_RESPALDADA').map(({ numeroLinea, destino, obtenido }) => ({ id, numeroLinea, destino, obtenido }))),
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
      abstencionesCorrectas: cuenta(({ veredicto: v }) => v === 'ABSTENCION_CORRECTA'),
      interpretacionesNoRespaldadas: cuenta(({ veredicto: v }) => v === 'INTERPRETACION_NO_RESPALDADA'),
    },
    porConjunto: Object.fromEntries([...new Set([...ORDEN_CONJUNTOS, ...evaluados.map(({ conjunto: grupo }) => grupo)])].flatMap((grupo) => {
      const delGrupo = evaluados.filter(({ conjunto: otro }) => otro === grupo)
      return delGrupo.length === 0 ? [] : [[grupo, { documentos: delGrupo.map(({ id }) => id), ...dimensiones(delGrupo.flatMap(({ valores }) => valores)) }]]
    })),
    criterios,
    // Justificación semántica (instrucciones _5): conservada y verificada en estructura, separada de los criterios.
    semantica: Array.isArray(respuesta.interpretacionesSemanticas) ? verificarSemantica(respuesta) : null,
  }
}

// ── Variantes sintéticas: copias de un renglón del origen con celdas cambiadas (datos de prueba, no conocimiento) ──
// variantes: [{ id, base, descripcionImpresa?, cambios: { [encabezado]: { valorImpreso, valorNumerico } | null },
//              referencias: { [destino]: { valor, tipo } }, conjunto? }]   (conjunto por omisión: ORIGINAL)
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
    conjunto: variante.conjunto ?? 'ORIGINAL',
    entrada: { version: entradaOrigen.version, observadoEnDocumento: observado, conocidoPorSes: { articulosPorRenglon: [] } },
    referencias: { [variante.base]: variante.referencias },
  }
})

// Documentos a evaluar a partir del archivo de referencias: origen (visto por la IA), destino (no visto) y variantes.
// variantesAdicionales: variantes de otro archivo de referencias (experimento 3), sin modificar el congelado.
export const documentosEvaluacion = ({ referencias, entradaOrigen, entradaDestino = null, variantesAdicionales = [] }) => {
  const porRenglon = (entrada, seccion, ambiguos = {}) => Object.fromEntries(entrada.observadoEnDocumento.renglones.map(({ numeroLinea }, indice) => [
    numeroLinea,
    Object.fromEntries(Object.entries(seccion.valores).map(([destino, lista]) => [destino, (ambiguos[numeroLinea] ?? []).includes(destino)
      ? { valor: null, tipo: 'AMBIGUA' }
      : { valor: lista[indice] ?? null, tipo: referencias.tipos[destino] }])),
  ]))
  return [
    { id: `ORIGEN ${referencias.origen.comprobante}`, rol: 'ORIGEN', conjunto: 'ORIGINAL', entrada: entradaOrigen, referencias: porRenglon(entradaOrigen, referencias.origen) },
    ...(entradaDestino == null ? [] : [{
      id: `DESTINO ${referencias.destino.comprobante}`, rol: 'GENERALIZACION', conjunto: 'ORIGINAL', entrada: entradaDestino, referencias: porRenglon(entradaDestino, referencias.destino, referencias.ambiguos?.destino),
    }]),
    ...construirVariantes({ entradaOrigen, variantes: [...referencias.variantes, ...variantesAdicionales] }),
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
    `- Frente a referencias: correctos ${r.correctos} · distintos ${r.distintos} · no obtenidos ${r.noObtenidos} · ambiguos aceptables ${r.ambiguosAceptables} · certezas no justificadas ${r.certezasNoJustificadas} · abstenciones correctas ${r.abstencionesCorrectas} · interpretaciones no respaldadas ${r.interpretacionesNoRespaldadas}`,
    '',
    '## Dimensiones por conjunto',
    '',
    '| Conjunto | Cobertura: valores · calculados · pendientes · contradicciones · no obtenidos | Exactitud: correctos · distintos | Incertidumbre: ambiguos pendientes · ambiguos propuestos · abstenciones correctas · propuestas | Certeza semántica: sin supuestos · coherencia numérica · certezas no justificadas · no respaldadas · verificables con confirmación externa |',
    '|---|---|---|---|---|',
    ...Object.entries(evaluacion.porConjunto).map(([grupo, { cobertura: c, exactitud: e, incertidumbre: i, certezaSemantica: s }]) => `| ${grupo} | ${c.valores} · ${c.calculados} · ${c.pendientes} · ${c.contradicciones} · ${c.noObtenidos} | ${e.correctos} · ${e.distintos} | ${i.ambiguosPendientes} · ${i.ambiguosPropuestos} · ${i.abstencionesCorrectas} · ${i.propuestas} | ${s.corroboradosSinSupuestos} · ${s.corroboradosPorCoherenciaNumerica} · ${s.certezasNoJustificadas} · ${s.interpretacionesNoRespaldadas} · ${s.verificablesConConfirmacionExterna} |`),
    '',
    '## Criterios',
    '',
    '| Criterio | Cumple | Detalle |',
    '|---|---|---|',
    ...Object.entries(evaluacion.criterios).map(([nombre, { cumple, detalle }]) => `| ${nombre} | ${cumple ? 'sí' : 'NO'} | ${celda(JSON.stringify(detalle)).slice(0, 400)} |`),
    '',
    `Destinos sin regla: ${evaluacion.reglas.destinosSinRegla.join(', ') || 'ninguno'} · magnitudes incorrectas: ${JSON.stringify(evaluacion.reglas.magnitudesIncorrectas)}`,
    '',
    `Diagnóstico (no es criterio) — literales de los patrones presentes en el documento: ${evaluacion.reglas.literalesDelDocumento.map(({ destino, operando, literales }) => `${destino}.${operando}: ${literales.join(', ')}`).join('; ') || 'ninguno'}`,
    `Diagnóstico (no es criterio) — lecturas de datos impresos sin supuestos: ${evaluacion.reglas.lecturasSinSupuestos.map(({ destino, alternativa, operandos }) => `${destino}.${alternativa} (${operandos.join(', ')})`).join('; ') || 'ninguna'}`,
    '',
    'Constantes declaradas:',
    '',
    ...evaluacion.reglas.constantes.map(({ nombre, valor, justificacion }) => `- ${nombre} = ${valor}: ${justificacion}`),
  )
  if (evaluacion.semantica) {
    const { interpretaciones, vinculos, diagnosticos } = evaluacion.semantica
    const listar = (items, formato) => items.map(formato).join('; ') || 'ninguno'
    const lugar = ({ destino, alternativa }) => `${destino}.${alternativa}`
    lineas.push(
      '',
      '## Justificación semántica (instrucciones _5; diagnósticos, no criterios)',
      '',
      `- Ids de interpretación duplicados: ${listar(diagnosticos.idsDuplicados, (id) => id)}`,
      `- Referencias a interpretaciones inexistentes: ${listar(diagnosticos.referenciasInexistentes, (item) => `${lugar(item)} → ${item.id}`)}`,
      `- Referencias repetidas en una alternativa: ${listar(diagnosticos.referenciasRepetidas, lugar)}`,
      `- Alternativas que leen datos impresos sin interpretación: ${listar(diagnosticos.lecturasSinInterpretacion, (item) => `${lugar(item)} (${item.operandos.join(', ')})`)}`,
      `- Alternativas apoyadas en interpretaciones con contrastes CONTRADICE (revisar que la condición excluya el caso): ${listar(diagnosticos.apoyadasEnContrastesContradictorios, (item) => `${lugar(item)} → ${item.id}`)}`,
      `- Alternativas con lecturas ABIERTAS sin supuesto de MAESTRO u OPERADOR: ${listar(diagnosticos.abiertasSinSupuestoDeMaestroUOperador, (item) => `${lugar(item)} → ${item.ids.join(', ')}`)}`,
      `- Generalizaciones no observadas en uso: ${listar(diagnosticos.generalizacionesNoObservadas, (item) => `${lugar(item)} → ${item.id}`)}`,
      `- Interpretaciones sin uso: ${listar(diagnosticos.interpretacionesSinUso, (id) => id)}`,
      '',
      '| Interpretación | Dato observado | Significado económico | Lecturas abiertas / descartadas | Contrastes (confirma · contradice · no decide) | Generalización no observada |',
      '|---|---|---|---|---|---|',
      ...interpretaciones.map((interpretacion) => {
        const contraste = (resultado) => interpretacion.contrastes.filter((item) => item.resultado === resultado).length
        const lecturas = (estado) => interpretacion.alternativasConsideradas.filter((item) => item.estado === estado).length
        return `| ${interpretacion.id} | ${celda(interpretacion.datoObservado)} | ${celda(interpretacion.significadoEconomico)} | ${lecturas('ABIERTA')} / ${lecturas('DESCARTADA')} | ${contraste('CONFIRMA')} · ${contraste('CONTRADICE')} · ${contraste('NO_DECIDE')} | ${interpretacion.generalizacionNoObservada ? 'sí' : 'no'} |`
      }),
      '',
      '| Alternativa | Interpretaciones |',
      '|---|---|',
      ...vinculos.map((vinculo) => `| ${lugar(vinculo)} | ${vinculo.interpretacionesIds.join(', ') || '—'} |`),
    )
  }
  for (const documento of evaluacion.documentos) {
    lineas.push('', `## ${documento.id} (${documento.rol}, ${documento.conjunto})`, '')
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
