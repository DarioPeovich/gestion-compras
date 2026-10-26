import {
  analizarCondicion,
  analizarFormula,
  ErrorEjecucionDerivacion,
  evaluarCondicion,
  evaluarFormula,
  identificadoresDe,
} from '../../src/domain/laboratorioIa/ejecutorDerivaciones.js'
import { decimalDesde } from '../../src/utils/decimalCompras.js'

// Laboratorio IA — Paso 1 (resultado A): ejecución de reglas con condiciones ejecutables. AISLADO, puro y en memoria:
// no lee archivos, no usa base de datos ni red y no consulta a OpenAI.
//
// Una regla dice cómo obtener un valor de destino en cualquier renglón: operandos declarados (dónde se leen), varias
// alternativas excluyentes (condición + fórmula + supuestos semánticos) y controles económicos que corroboran
// supuestos. Todo el conocimiento del documento está en los datos de la regla; este módulo sólo sabe:
//  - leer un operando de una celda, de un texto con un patrón, del pie o de otro destino;
//  - analizar y evaluar con la gramática del ejecutor V3 (Decimal, sin eval);
//  - elegir la alternativa: exactamente una condición verdadera; ninguna → PENDIENTE; varias → CONTRADICCION,
//    sin depender del orden;
//  - separar condición, supuesto y control: que una condición sea verdadera no confirma ningún supuesto; sólo un
//    control verdadero lo corrobora y uno falso lo refuta.
// Demostrar que SES ejecuta reglas no demuestra que la IA pueda generarlas (`autoria` lo registra).

export const VERSION_REGLAS_CONDICIONALES = 'LABORATORIO_IA_REGLAS_CONDICIONALES_1'
export const AUTORIAS_REGLAS = Object.freeze(['MANUAL_PRUEBA_EJECUTOR', 'IA'])
export const FUENTES_OPERANDO = Object.freeze(['CELDA', 'TEXTO', 'PIE', 'DERIVADO'])
export const CORROBORACIONES = Object.freeze(['CONTROL', 'MAESTRO', 'OPERADOR'])
// Estado de la selección de un valor en un renglón.
export const ESTADOS_SELECCION = Object.freeze(['APLICADA', 'PENDIENTE', 'CONTRADICCION', 'REGLA_INVALIDA'])
// Estado de verificación de un valor aplicado, según sus supuestos (propios y heredados por sus operandos).
export const ESTADOS_VERIFICACION = Object.freeze(['VERIFICADO', 'PROPUESTA', 'REFUTADO'])

const LARGO_MAXIMO_PATRON = 100
const LARGO_MAXIMO_TEXTO = 200
const normalizar = (texto) => String(texto ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const decimalONulo = (valor) => {
  try {
    return valor == null || String(valor).trim() === '' ? null : decimalDesde(String(valor).trim()).toFixed()
  } catch {
    return null
  }
}
const objetoPlano = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
const textoNoVacio = (valor) => typeof valor === 'string' && valor.trim() !== ''

// Un patrón lo escribe la IA: se admite sólo un subconjunto sin retroreferencias, lookarounds ni cuantificadores
// anidados (sin retroceso catastrófico), corto, y se aplica a textos cortos.
const PATRONES_PROHIBIDOS = [
  [/\\[1-9]|\\k</, 'retroreferencias'],
  [/\(\?[=!<]/, 'lookarounds'],
  [/\((?:[^()\\]|\\.)*[+*}]\)[+*{?]/, 'cuantificadores anidados'],
]
export const validarPatron = (patron, grupo) => {
  if (!textoNoVacio(patron) || patron.length > LARGO_MAXIMO_PATRON) return `el patrón debe tener entre 1 y ${LARGO_MAXIMO_PATRON} caracteres`
  const prohibido = PATRONES_PROHIBIDOS.find(([expresion]) => expresion.test(patron))
  if (prohibido) return `el patrón usa ${prohibido[1]}`
  let compilado
  try {
    compilado = new RegExp(patron)
  } catch {
    return 'el patrón no es una expresión regular válida'
  }
  const grupos = new RegExp(`${patron}|`).exec('').length - 1
  if (!Number.isSafeInteger(grupo) || grupo < 1 || grupo > grupos) return `el grupo ${grupo} no existe en el patrón`
  return compilado == null ? 'patrón inválido' : null
}

// ── Validación estática del conjunto: lo defectuoso se rechaza por regla, sin evaluar nada ──

const analizarSeguro = (analizador, texto) => {
  try {
    return { arbol: analizador(texto) }
  } catch (error) {
    if (!(error instanceof ErrorEjecucionDerivacion)) throw error
    return { error: `${error.codigo}: ${error.message}` }
  }
}

const validarRegla = (regla, { destinos, constantes }) => {
  const errores = []
  const error = (mensaje) => errores.push(mensaje)
  if (!textoNoVacio(regla?.destino)) return { errores: ['la regla no tiene destino'] }
  const operandos = objetoPlano(regla.operandos) ? regla.operandos : {}
  for (const [nombre, operando] of Object.entries(operandos)) {
    if (Object.hasOwn(constantes, nombre)) error(`«${nombre}» es a la vez operando y constante`)
    if (!FUENTES_OPERANDO.includes(operando?.fuente)) {
      error(`el operando «${nombre}» tiene una fuente no admitida`)
      continue
    }
    if (['CELDA', 'TEXTO'].includes(operando.fuente) && !textoNoVacio(operando.columna)) error(`el operando «${nombre}» no indica la columna`)
    if (operando.fuente === 'TEXTO') {
      const problema = validarPatron(operando.patron, operando.grupo)
      if (problema) error(`operando «${nombre}»: ${problema}`)
    }
    if (operando.fuente === 'PIE' && !textoNoVacio(operando.etiqueta)) error(`el operando «${nombre}» no indica la etiqueta del pie`)
    if (operando.fuente === 'DERIVADO' && !destinos.has(operando.destino)) error(`el operando «${nombre}» remite a un destino que no tiene regla`)
  }
  const declarados = new Set([...Object.keys(operandos), ...Object.keys(constantes)])
  const comprobar = (texto, analizador, donde) => {
    const { arbol, error: problema } = analizarSeguro(analizador, texto)
    if (problema) {
      error(`${donde}: ${problema}`)
      return null
    }
    for (const nombre of identificadoresDe(arbol).todos) if (!declarados.has(nombre)) error(`${donde}: «${nombre}» no es un operando ni una constante declarados`)
    return arbol
  }
  const alternativas = Array.isArray(regla.alternativas) ? regla.alternativas : []
  if (alternativas.length === 0) error('la regla no tiene alternativas')
  const ids = new Set()
  const supuestos = new Set()
  const compiladas = alternativas.map((alternativa) => {
    if (!textoNoVacio(alternativa?.id) || ids.has(alternativa.id)) error(`alternativa sin id o con id repetido (${alternativa?.id})`)
    ids.add(alternativa?.id)
    for (const supuesto of alternativa?.supuestos ?? []) {
      if (!textoNoVacio(supuesto?.id) || !textoNoVacio(supuesto.texto) || !CORROBORACIONES.includes(supuesto.corroborablePor)) {
        error(`la alternativa ${alternativa?.id} tiene un supuesto incompleto`)
      }
      supuestos.add(supuesto?.id)
    }
    return {
      ...alternativa,
      arbolCondicion: comprobar(alternativa?.condicion, analizarCondicion, `condición de ${alternativa?.id}`),
      arbolFormula: comprobar(alternativa?.formula, analizarFormula, `fórmula de ${alternativa?.id}`),
    }
  })
  const controles = (Array.isArray(regla.controles) ? regla.controles : []).map((control) => {
    if (!textoNoVacio(control?.id) || !Array.isArray(control.corrobora) || control.corrobora.length === 0) error('control sin id o sin supuestos que corroborar')
    for (const id of control?.corrobora ?? []) if (!supuestos.has(id)) error(`el control ${control?.id} corrobora «${id}», que no es un supuesto de la regla`)
    return { ...control, arbol: comprobar(control?.condicion, analizarCondicion, `control ${control?.id}`) }
  })
  return { errores, regla: { ...regla, operandos, alternativas: compiladas, controles } }
}

export const validarConjuntoReglas = (conjunto) => {
  const errores = []
  if (conjunto?.version !== VERSION_REGLAS_CONDICIONALES) errores.push(`versión no admitida: ${conjunto?.version}`)
  if (!AUTORIAS_REGLAS.includes(conjunto?.autoria)) errores.push('la autoría debe ser MANUAL_PRUEBA_EJECUTOR o IA')
  const constantes = objetoPlano(conjunto?.constantes) ? conjunto.constantes : {}
  for (const [nombre, constante] of Object.entries(constantes)) {
    if (decimalONulo(constante?.valor) == null || !textoNoVacio(constante.justificacion)) errores.push(`la constante «${nombre}» necesita un valor decimal y una justificación`)
  }
  const reglas = Array.isArray(conjunto?.reglas) ? conjunto.reglas : []
  const destinos = new Map()
  for (const regla of reglas) destinos.set(regla?.destino, (destinos.get(regla?.destino) ?? 0) + 1)
  const validas = new Map()
  const rechazadas = []
  for (const regla of reglas) {
    const resultado = destinos.get(regla?.destino) > 1
      ? { errores: [`el destino ${regla.destino} tiene más de una regla: sus alternativas deben estar en una sola`] }
      : validarRegla(regla, { destinos: new Set(destinos.keys()), constantes })
    if (resultado.errores.length > 0) rechazadas.push({ destino: regla?.destino ?? null, errores: resultado.errores })
    else validas.set(regla.destino, resultado.regla)
  }
  return { valido: errores.length === 0, errores, constantes, reglas: validas, rechazadas }
}

// ── Lectura de operandos en un documento (OCR del laboratorio: observadoEnDocumento) ──

const lectorDocumento = (observado) => {
  const columnas = new Map()
  for (const columna of observado?.columnas ?? []) {
    const clave = normalizar(columna.encabezadoImpreso)
    columnas.set(clave, columnas.has(clave) ? null : columna.ordenColumna)
  }
  const apariciones = new Map()
  for (const aparicion of observado?.pie?.apariciones ?? []) {
    const clave = normalizar(aparicion.etiquetaImpresa)
    apariciones.set(clave, apariciones.has(clave) ? null : aparicion)
  }
  const celda = (renglon, columna) => {
    const orden = columnas.get(normalizar(columna))
    return orden == null ? null : (renglon.celdas ?? []).find((item) => item.ordenColumna === orden) ?? null
  }
  return {
    celda: (renglon, columna) => decimalONulo(celda(renglon, columna)?.valorNumerico),
    texto: (renglon, { columna, patron, grupo }) => {
      const texto = String(celda(renglon, columna)?.valorImpreso ?? '').slice(0, LARGO_MAXIMO_TEXTO)
      return decimalONulo(new RegExp(patron).exec(texto)?.[grupo])
    },
    pie: (etiqueta) => decimalONulo(apariciones.get(normalizar(etiqueta))?.valorNumerico),
    valoresNumericos: () => new Set([
      ...(observado?.renglones ?? []).flatMap(({ celdas }) => (celdas ?? []).map(({ valorNumerico }) => decimalONulo(valorNumerico))),
      ...(observado?.pie?.apariciones ?? []).map(({ valorNumerico }) => decimalONulo(valorNumerico)),
    ].filter((valor) => valor != null)),
  }
}

// ── Evaluación ──

const claveSupuesto = (destino, alternativa, id) => `${destino}.${alternativa}.${id}`

export const evaluarReglasCondicionales = ({ entrada, conjunto }) => {
  const validacion = validarConjuntoReglas(conjunto)
  const observado = entrada?.observadoEnDocumento
  const lector = lectorDocumento(observado)
  const constantes = Object.fromEntries(Object.entries(validacion.constantes).map(([nombre, { valor }]) => [nombre, decimalONulo(valor)]))
  const numerosDocumento = lector.valoresNumericos()
  const advertencias = [
    ...(conjunto?.autoria === 'MANUAL_PRUEBA_EJECUTOR' ? ['Reglas escritas a mano: prueban el ejecutor, no la capacidad de la IA para generarlas.'] : []),
    // Una constante igual a un importe del documento sugiere un valor de esta factura escrito como constante (el cero no
    // identifica ningún importe).
    ...Object.entries(constantes).filter(([, valor]) => valor != null && valor !== '0' && numerosDocumento.has(valor))
      .map(([nombre, valor]) => `La constante «${nombre}» (${valor}) coincide con un valor impreso del documento.`),
  ]

  const renglones = (observado?.renglones ?? []).map((renglon) => {
    const resultados = new Map()
    const enCurso = []
    // Valores (null si faltan) de los operandos de una regla que usan las expresiones dadas, y sus dependencias. Sólo se
    // leen los usados: un control puede referirse al propio destino sin crear una dependencia circular.
    const valoresDe = (regla, arboles) => {
      const valores = new Map(Object.entries(constantes))
      const dependencias = new Map()
      const usados = new Set(arboles.flatMap((arbol) => [...identificadoresDe(arbol).todos]))
      for (const [nombre, operando] of Object.entries(regla.operandos).filter(([nombre]) => usados.has(nombre))) {
        if (operando.fuente === 'CELDA') valores.set(nombre, lector.celda(renglon, operando.columna))
        else if (operando.fuente === 'TEXTO') valores.set(nombre, lector.texto(renglon, operando))
        else if (operando.fuente === 'PIE') valores.set(nombre, lector.pie(operando.etiqueta))
        else {
          const dependencia = resolver(operando.destino)
          dependencias.set(nombre, dependencia)
          valores.set(nombre, dependencia.estado === 'APLICADA' ? dependencia.valor : null)
        }
      }
      return { valores, dependencias }
    }
    function resolver(destino) {
      if (resultados.has(destino)) return resultados.get(destino)
      const regla = validacion.reglas.get(destino)
      const base = { destino, alternativa: null, valor: null, condiciones: {}, supuestos: [], motivo: null }
      if (regla == null) return { ...base, estado: 'REGLA_INVALIDA', motivo: 'la regla del destino fue rechazada' }
      if (enCurso.includes(destino)) return { ...base, estado: 'PENDIENTE', motivo: `dependencia circular: ${[...enCurso, destino].join(' → ')}` }
      enCurso.push(destino)
      const resultado = ejecutarRegla(regla, base)
      enCurso.pop()
      resultados.set(destino, resultado)
      return resultado
    }
    const ejecutarRegla = (regla, base) => {
      const { valores, dependencias } = valoresDe(regla, regla.alternativas.flatMap(({ arbolCondicion, arbolFormula }) => [arbolCondicion, arbolFormula]))
      const condiciones = {}
      for (const alternativa of regla.alternativas) {
        try {
          condiciones[alternativa.id] = evaluarCondicion(alternativa.arbolCondicion, valores)
        } catch (error) {
          if (!(error instanceof ErrorEjecucionDerivacion)) throw error
          condiciones[alternativa.id] = 'ERROR'
        }
      }
      // Todas las condiciones se evalúan siempre: el resultado no depende del orden de las alternativas.
      const verdaderas = regla.alternativas.filter(({ id }) => condiciones[id] === 'VERDADERA')
      if (verdaderas.length > 1) return { ...base, condiciones, estado: 'CONTRADICCION', motivo: `varias condiciones verdaderas: ${verdaderas.map(({ id }) => id).join(', ')}` }
      if (verdaderas.length === 0) {
        const dudosas = Object.entries(condiciones).filter(([, valor]) => valor !== 'FALSA').map(([id]) => id)
        return {
          ...base, condiciones, estado: 'PENDIENTE',
          motivo: dudosas.length > 0 ? `condición indeterminada o con error (falta un dato): ${dudosas.join(', ')}` : 'ninguna condición es verdadera',
        }
      }
      const [alternativa] = verdaderas
      const usados = new Set([...identificadoresDe(alternativa.arbolFormula).todos, ...identificadoresDe(alternativa.arbolCondicion).todos])
      const faltantes = [...identificadoresDe(alternativa.arbolFormula).todos].filter((nombre) => valores.get(nombre) == null)
      // Supuestos propios y heredados de los destinos de los que depende la alternativa elegida.
      const supuestos = [
        ...(alternativa.supuestos ?? []).map((supuesto) => ({ ...supuesto, clave: claveSupuesto(regla.destino, alternativa.id, supuesto.id), heredado: false })),
        ...[...dependencias].filter(([nombre]) => usados.has(nombre)).flatMap(([, dependencia]) => dependencia.supuestos.map((supuesto) => ({ ...supuesto, heredado: true }))),
      ].filter((supuesto, indice, lista) => lista.findIndex(({ clave }) => clave === supuesto.clave) === indice)
      const elegido = { ...base, alternativa: alternativa.id, condiciones, supuestos }
      if (faltantes.length > 0) return { ...elegido, estado: 'PENDIENTE', motivo: `falta el operando ${faltantes.join(', ')} para la fórmula de ${alternativa.id}` }
      try {
        return { ...elegido, estado: 'APLICADA', valor: evaluarFormula(alternativa.arbolFormula, valores).toFixed() }
      } catch (error) {
        if (!(error instanceof ErrorEjecucionDerivacion)) throw error
        return { ...elegido, estado: 'PENDIENTE', motivo: `${error.codigo}: ${error.message}` }
      }
    }

    const valores = [...validacion.reglas.keys()].map(resolver)
    // Controles: sólo los que corroboran un supuesto activo en este renglón. Verdadero corrobora, falso refuta.
    const estadosSupuesto = new Map()
    const controles = []
    for (const regla of validacion.reglas.values()) {
      const aplicada = resultados.get(regla.destino)
      if (aplicada?.estado !== 'APLICADA') continue
      const activos = new Set(aplicada.supuestos.filter(({ heredado }) => !heredado).map(({ id }) => id))
      for (const control of regla.controles) {
        const corroborables = control.corrobora.filter((id) => activos.has(id))
        if (corroborables.length === 0) continue
        let resultado
        try {
          resultado = evaluarCondicion(control.arbol, valoresDe(regla, [control.arbol]).valores)
        } catch (error) {
          if (!(error instanceof ErrorEjecucionDerivacion)) throw error
          resultado = 'ERROR'
        }
        controles.push({ destino: regla.destino, control: control.id, resultado })
        for (const id of corroborables) {
          const clave = claveSupuesto(regla.destino, aplicada.alternativa, id)
          if (resultado === 'FALSA') estadosSupuesto.set(clave, 'REFUTADO')
          else if (resultado === 'VERDADERA' && estadosSupuesto.get(clave) !== 'REFUTADO') estadosSupuesto.set(clave, 'CORROBORADO')
        }
      }
    }
    return {
      numeroLinea: renglon.numeroLinea,
      controles,
      valores: valores.map((valor) => {
        const supuestos = valor.supuestos.map((supuesto) => ({ ...supuesto, estado: estadosSupuesto.get(supuesto.clave) ?? 'SIN_CORROBORAR' }))
        const verificacion = valor.estado !== 'APLICADA'
          ? null
          : supuestos.some(({ estado }) => estado === 'REFUTADO') ? 'REFUTADO' : supuestos.every(({ estado }) => estado === 'CORROBORADO') ? 'VERIFICADO' : 'PROPUESTA'
        return { ...valor, supuestos, verificacion }
      }),
    }
  })
  return {
    version: VERSION_REGLAS_CONDICIONALES,
    autoria: conjunto?.autoria ?? null,
    conjuntoValido: validacion.valido,
    errores: validacion.errores,
    reglasRechazadas: validacion.rechazadas,
    advertencias,
    renglones,
  }
}
