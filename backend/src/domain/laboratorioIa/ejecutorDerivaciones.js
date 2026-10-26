import Decimal from 'decimal.js'

import { decimalDesde, REDONDEO_ECONOMICO } from '../../utils/decimalCompras.js'
import { VERSION_RESPUESTA_LABORATORIO_IA } from './contratoInterpretacionIntegral.js'

// Laboratorio IA — ejecución determinística EXPERIMENTAL de las derivaciones del contrato INTEGRAL_3.
// Puro, en memoria y aislado del circuito operativo: no lo usa el servicio, no cambia ningún valor ni la
// verificación y no aprende nada. Comprueba si la fórmula declarada por la IA reproduce matemáticamente el
// valor declarado, partiendo de las fuentes y no del resultado:
//  - los operandos documentales se leen de la entrada (celda OCR, aparición o concepto del pie, maestro SES),
//    nunca del valor que la IA dice haber usado;
//  - un VALOR_DERIVADO se calcula ejecutando la derivación del valor al que remite (referencia estructurada),
//    nunca copiando el valor declarado; sin derivación, no se reproduce;
//  - lo que sólo la IA puede afirmar (un número leído dentro de un texto como «4X6», una constante propuesta
//    como un factor de conversión, un origen OTRA) se usa como SUPUESTO y se informa como tal.
// La fórmula se analiza con una gramática mínima (+ - * /, paréntesis, identificadores y
// redondear(x, decimales)); nunca se evalúa como código. Reproducir un valor no aprueba su reutilización.

export const VERSION_EJECUCION_DERIVACIONES = 'LABORATORIO_IA_EJECUCION_DERIVACIONES_1'
export const CRITERIO_REDONDEO_EJECUCION = `Decimal con 40 dígitos significativos y ${REDONDEO_ECONOMICO} (convención SES); `
  + 'sin redondeos intermedios: sólo redondea redondear(x, decimales), con ROUND_HALF_UP.'
export const CRITERIO_TOLERANCIA_EJECUCION = 'EXACTO: diferencia cero. PRECISION_INTERMEDIA: diferencia de hasta 1e-30, residuo de '
  + 'dividir con 40 dígitos significativos. POR_REDONDEO: hasta media unidad del último decimal del valor declarado (el declarado es '
  + 'el reconstruido redondeado a su propia precisión). Cualquier otra diferencia es DIFERENCIA.'
const RESIDUO_PRECISION = '1e-30'

// Estado de una derivación ejecutada.
//  - REPRODUCIDO_DESDE_FUENTE: todos sus operandos (y los de sus dependencias) salen de fuentes comprobables.
//  - REPRODUCIDO_CON_SUPUESTOS: reproduce el valor, pero usa algún valor que sólo afirma la IA.
//  - NO_REPRODUCIBLE: no pudo ejecutarse (ver errores).
//  - DIFERENCIA: se ejecutó y el resultado difiere del declarado más allá de la tolerancia.
export const ESTADOS_EJECUCION = Object.freeze(['REPRODUCIDO_DESDE_FUENTE', 'REPRODUCIDO_CON_SUPUESTOS', 'NO_REPRODUCIBLE', 'DIFERENCIA'])
// Estados sin valor declarado con que comparar (compararConDeclarado: false, p. ej. fórmulas aplicadas a otro
// documento): sólo se calcula, nada se reproduce.
export const ESTADOS_CALCULO = Object.freeze(['CALCULADO_DESDE_FUENTE', 'CALCULADO_CON_SUPUESTOS', 'NO_REPRODUCIBLE'])
// Procedencia del valor usado para cada operando.
export const PROCEDENCIAS_OPERANDO = Object.freeze({
  FUENTE_DOCUMENTAL: 'FUENTE_DOCUMENTAL', // celda OCR, aparición o concepto del pie de la entrada
  FUENTE_MAESTRO: 'FUENTE_MAESTRO', // dato del maestro SES de la entrada
  CALCULADO: 'CALCULADO', // resultado de ejecutar otra derivación
  CONVENCION: 'CONVENCION', // escala de redondear, o 100 de un porcentaje
  INTERPRETADO_DE_TEXTO: 'INTERPRETADO_DE_TEXTO', // número que la IA lee dentro de un texto impreso (supuesto)
  CONSTANTE_IA: 'CONSTANTE_IA', // constante propuesta por la IA (supuesto)
  DECLARADO_IA: 'DECLARADO_IA', // valor sin fuente que sólo declara la IA (supuesto)
})
const SUPUESTOS = new Set(['INTERPRETADO_DE_TEXTO', 'CONSTANTE_IA', 'DECLARADO_IA'])

export class ErrorEjecucionDerivacion extends Error {
  constructor(codigo, mensaje) {
    super(mensaje)
    this.codigo = codigo
  }
}
const fallar = (codigo, mensaje) => {
  throw new ErrorEjecucionDerivacion(codigo, mensaje)
}

// ── Gramática ──
// expresion := termino (('+' | '-') termino)*
// termino   := factor (('*' | '/') factor)*
// factor    := identificador | '(' expresion ')' | 'redondear' '(' expresion ',' escala ')'
//            | ('parteEntera' | 'parteDecimal') '(' expresion ')'
// escala    := entero | identificador (cuyo valor debe ser un entero entre 0 y 20)
// Un número sólo se admite como escala de redondear: cualquier otro valor debe ser un operando.
//
// Condición (analizarCondicion; una fórmula nunca admite comparaciones ni conectores):
// condicion  := conjuncion ('o' conjuncion)*
// conjuncion := atomo ('y' atomo)*
// atomo      := 'no' atomo | 'existe' '(' identificador ')' | '(' condicion ')' | expresion comparador expresion
// comparador := '=' | '!=' | '<' | '<=' | '>' | '>='
// Se evalúa con lógica de tres valores: un operando declarado sin valor hace INDETERMINADA la comparación que lo usa.

const FUNCIONES = new Set(['redondear'])
const FUNCIONES_NUMERICAS = new Set(['parteEntera', 'parteDecimal'])
const RESERVADAS_CONDICION = new Set(['y', 'o', 'no', 'existe'])
const COMPARADORES = new Set(['=', '!=', '<', '<=', '>', '>='])
const ESCALA_MAXIMA = 20
const PATRON_TOKEN = /\s*(?:(\d+(?:\.\d+)?)|([A-Za-z_À-ſ][\wÀ-ſ]*)|(<=|>=|!=|[-+*/(),=<>]))/y

const tokenizar = (formula) => {
  const fuente = String(formula ?? '')
  const tokens = []
  PATRON_TOKEN.lastIndex = 0
  while (PATRON_TOKEN.lastIndex < fuente.length) {
    if (/^\s*$/.test(fuente.slice(PATRON_TOKEN.lastIndex))) break
    const inicio = PATRON_TOKEN.lastIndex
    const token = PATRON_TOKEN.exec(fuente)
    if (token == null) fallar('EXPRESION_NO_ADMITIDA', `Carácter no admitido en la fórmula: «${fuente.slice(inicio).trim()[0]}»`)
    if (token[1] != null) tokens.push({ tipo: 'numero', texto: token[1] })
    else if (token[2] != null) tokens.push({ tipo: 'identificador', texto: token[2] })
    else tokens.push({ tipo: 'simbolo', texto: token[3] })
  }
  return tokens
}

// Árbol de la fórmula, o ErrorEjecucionDerivacion EXPRESION_NO_ADMITIDA.
export const analizarFormula = (formula) => analizar(formula, { condicion: false })
// Árbol de una condición booleana (gramática de arriba), o ErrorEjecucionDerivacion EXPRESION_NO_ADMITIDA.
export const analizarCondicion = (condicion) => analizar(condicion, { condicion: true })

const analizar = (formula, { condicion }) => {
  if (formula == null || String(formula).trim() === '') fallar('EXPRESION_NO_ADMITIDA', condicion ? 'La condición está vacía' : 'La derivación no tiene fórmula')
  const tokens = tokenizar(formula)
  let posicion = 0
  const actual = () => tokens[posicion]
  const esSimbolo = (texto) => actual()?.tipo === 'simbolo' && actual().texto === texto
  const esperar = (texto) => {
    if (!esSimbolo(texto)) fallar('EXPRESION_NO_ADMITIDA', `Se esperaba «${texto}» ${actual() ? `y aparece «${actual().texto}»` : 'al final de la fórmula'}`)
    posicion += 1
  }
  const factor = () => {
    const token = actual()
    if (token == null) fallar('EXPRESION_NO_ADMITIDA', 'La fórmula termina antes de completar una operación')
    if (token.tipo === 'numero') fallar('EXPRESION_NO_ADMITIDA', `Número incrustado en la fórmula (${token.texto}): debe ser un operando`)
    if (esSimbolo('(')) {
      posicion += 1
      const interior = expresion()
      esperar(')')
      return interior
    }
    if (token.tipo !== 'identificador') fallar('EXPRESION_NO_ADMITIDA', `Operación no admitida: «${token.texto}»`)
    if (condicion && RESERVADAS_CONDICION.has(token.texto)) fallar('EXPRESION_NO_ADMITIDA', `«${token.texto}» es una palabra reservada de las condiciones`)
    posicion += 1
    if (!esSimbolo('(')) return { tipo: 'identificador', nombre: token.texto }
    if (FUNCIONES_NUMERICAS.has(token.texto)) {
      posicion += 1
      const argumento = expresion()
      esperar(')')
      return { tipo: 'funcion', nombre: token.texto, argumento }
    }
    if (!FUNCIONES.has(token.texto)) fallar('EXPRESION_NO_ADMITIDA', `Función no admitida: ${token.texto}`)
    posicion += 1
    const valor = expresion()
    esperar(',')
    const escala = actual()
    if (escala?.tipo === 'numero' && /^\d+$/.test(escala.texto)) {
      posicion += 1
      esperar(')')
      return { tipo: 'redondear', valor, escala: { tipo: 'entero', valor: Number(escala.texto) } }
    }
    if (escala?.tipo !== 'identificador') fallar('EXPRESION_NO_ADMITIDA', 'La escala de redondear debe ser un entero o un operando')
    posicion += 1
    esperar(')')
    return { tipo: 'redondear', valor, escala: { tipo: 'identificador', nombre: escala.texto } }
  }
  const binaria = (siguiente, operadores) => () => {
    let izquierda = siguiente()
    while (actual()?.tipo === 'simbolo' && operadores.includes(actual().texto)) {
      const operador = actual().texto
      posicion += 1
      izquierda = { tipo: 'binaria', operador, izquierda, derecha: siguiente() }
    }
    return izquierda
  }
  const termino = binaria(factor, ['*', '/'])
  const expresion = binaria(termino, ['+', '-'])
  const esPalabra = (texto) => actual()?.tipo === 'identificador' && actual().texto === texto
  const atomo = () => {
    if (esPalabra('no')) {
      posicion += 1
      return { tipo: 'no', operando: atomo() }
    }
    if (esPalabra('existe') && tokens[posicion + 1]?.texto === '(') {
      posicion += 2
      const nombre = actual()
      if (nombre?.tipo !== 'identificador' || RESERVADAS_CONDICION.has(nombre.texto)) fallar('EXPRESION_NO_ADMITIDA', 'existe() recibe un operando')
      posicion += 1
      esperar(')')
      return { tipo: 'existe', nombre: nombre.texto }
    }
    // Un paréntesis puede agrupar una condición o una expresión aritmética: se prueba primero la condición.
    if (esSimbolo('(')) {
      const inicio = posicion
      try {
        posicion += 1
        const interior = disyuncion()
        esperar(')')
        if (!(actual()?.tipo === 'simbolo' && (COMPARADORES.has(actual().texto) || '+-*/'.includes(actual().texto)))) return interior
      } catch (error) {
        if (!(error instanceof ErrorEjecucionDerivacion)) throw error
      }
      posicion = inicio
    }
    const izquierda = expresion()
    const comparador = actual()
    if (comparador?.tipo !== 'simbolo' || !COMPARADORES.has(comparador.texto)) {
      fallar('EXPRESION_NO_ADMITIDA', `La condición debe comparar dos expresiones${comparador ? ` y aparece «${comparador.texto}»` : ''}`)
    }
    posicion += 1
    return { tipo: 'comparacion', operador: comparador.texto, izquierda, derecha: expresion() }
  }
  const logica = (siguiente, palabra, tipo) => () => {
    let izquierda = siguiente()
    while (esPalabra(palabra)) {
      posicion += 1
      izquierda = { tipo, izquierda, derecha: siguiente() }
    }
    return izquierda
  }
  const conjuncion = logica(atomo, 'y', 'y')
  const disyuncion = logica(conjuncion, 'o', 'o')
  const arbol = condicion ? disyuncion() : expresion()
  if (posicion < tokens.length) fallar('EXPRESION_NO_ADMITIDA', `Sobra «${actual().texto}» en la ${condicion ? 'condición' : 'fórmula'}`)
  return arbol
}

// Identificadores del árbol: los que son valores y los que sólo se usan como escala de redondear.
export const identificadoresDe = (arbol) => {
  const valores = new Set()
  const escalas = new Set()
  const recorrer = (nodo) => {
    if (nodo.tipo === 'identificador' || nodo.tipo === 'existe') valores.add(nodo.nombre)
    else if (['binaria', 'comparacion', 'y', 'o'].includes(nodo.tipo)) {
      recorrer(nodo.izquierda)
      recorrer(nodo.derecha)
    } else if (nodo.tipo === 'no') recorrer(nodo.operando)
    else if (nodo.tipo === 'funcion') recorrer(nodo.argumento)
    else if (nodo.tipo === 'redondear') {
      recorrer(nodo.valor)
      if (nodo.escala.tipo === 'identificador') escalas.add(nodo.escala.nombre)
    }
  }
  recorrer(arbol)
  return { valores, escalas, todos: new Set([...valores, ...escalas]) }
}

const MODO_REDONDEO = Decimal[REDONDEO_ECONOMICO]

// Sólo valores propios: un identificador como «constructor» no alcanza el prototipo.
const valorCrudo = (valores, nombre) => (valores instanceof Map
  ? { declarado: valores.has(nombre), crudo: valores.get(nombre) ?? null }
  : { declarado: Object.hasOwn(valores, nombre), crudo: Object.hasOwn(valores, nombre) ? valores[nombre] ?? null : null })

// Evaluador aritmético. `valor(nombre)` devuelve un Decimal o null (operando declarado sin valor); null se propaga.
const evaluadorAritmetico = (valor) => {
  const evaluar = (nodo) => {
    switch (nodo.tipo) {
      case 'identificador':
        return valor(nodo.nombre)
      case 'redondear': {
        const escala = nodo.escala.tipo === 'entero' ? decimalDesde(String(nodo.escala.valor)) : valor(nodo.escala.nombre)
        const interior = evaluar(nodo.valor)
        if (escala == null || interior == null) return null
        if (!escala.isInteger() || escala.isNegative() || escala.greaterThan(ESCALA_MAXIMA)) {
          fallar('EXPRESION_NO_ADMITIDA', `La escala de redondear debe ser un entero entre 0 y ${ESCALA_MAXIMA} (vale ${escala.toString()})`)
        }
        return interior.toDecimalPlaces(escala.toNumber(), MODO_REDONDEO)
      }
      case 'funcion': {
        const argumento = evaluar(nodo.argumento)
        if (argumento == null) return null
        return nodo.nombre === 'parteEntera' ? argumento.trunc() : argumento.minus(argumento.trunc())
      }
      case 'binaria': {
        const izquierda = evaluar(nodo.izquierda)
        const derecha = evaluar(nodo.derecha)
        if (izquierda == null || derecha == null) return null
        if (nodo.operador === '+') return izquierda.plus(derecha)
        if (nodo.operador === '-') return izquierda.minus(derecha)
        if (nodo.operador === '*') return izquierda.times(derecha)
        if (derecha.isZero()) fallar('DIVISION_POR_CERO', 'La fórmula divide por cero')
        return izquierda.dividedBy(derecha)
      }
      default:
        return fallar('EXPRESION_NO_ADMITIDA', 'Nodo de fórmula desconocido')
    }
  }
  return evaluar
}

// Evalúa el árbol con valores Decimal (Map o objeto identificador → string decimal).
export const evaluarFormula = (arbol, valores) => evaluadorAritmetico((nombre) => {
  const { crudo } = valorCrudo(valores, nombre)
  if (crudo == null) fallar('IDENTIFICADOR_NO_DECLARADO', `La fórmula usa «${nombre}», que no es un operando declarado`)
  return decimalDesde(String(crudo), nombre)
})(arbol)

// Resultado de una condición: VERDADERA, FALSA o INDETERMINADA (lógica de Kleene).
export const RESULTADOS_CONDICION = Object.freeze(['VERDADERA', 'FALSA', 'INDETERMINADA'])

// Evalúa una condición. `valores`: Map u objeto identificador → string decimal, o null si el operando está
// declarado pero no tiene valor en el documento. Un identificador no declarado es un error.
export const evaluarCondicion = (arbol, valores) => {
  const valor = (nombre) => {
    const { declarado, crudo } = valorCrudo(valores, nombre)
    if (!declarado) fallar('IDENTIFICADOR_NO_DECLARADO', `La condición usa «${nombre}», que no es un operando declarado`)
    return crudo == null ? null : decimalDesde(String(crudo), nombre)
  }
  const aritmetica = evaluadorAritmetico(valor)
  const evaluar = (nodo) => {
    switch (nodo.tipo) {
      case 'existe':
        return valor(nodo.nombre) == null ? 'FALSA' : 'VERDADERA'
      case 'no': {
        const operando = evaluar(nodo.operando)
        return operando === 'INDETERMINADA' ? operando : operando === 'VERDADERA' ? 'FALSA' : 'VERDADERA'
      }
      case 'y': {
        const resultados = [evaluar(nodo.izquierda), evaluar(nodo.derecha)]
        return resultados.includes('FALSA') ? 'FALSA' : resultados.includes('INDETERMINADA') ? 'INDETERMINADA' : 'VERDADERA'
      }
      case 'o': {
        const resultados = [evaluar(nodo.izquierda), evaluar(nodo.derecha)]
        return resultados.includes('VERDADERA') ? 'VERDADERA' : resultados.includes('INDETERMINADA') ? 'INDETERMINADA' : 'FALSA'
      }
      case 'comparacion': {
        const izquierda = aritmetica(nodo.izquierda)
        const derecha = aritmetica(nodo.derecha)
        if (izquierda == null || derecha == null) return 'INDETERMINADA'
        const orden = izquierda.comparedTo(derecha)
        const cumple = { '=': orden === 0, '!=': orden !== 0, '<': orden < 0, '<=': orden <= 0, '>': orden > 0, '>=': orden >= 0 }[nodo.operador]
        return cumple ? 'VERDADERA' : 'FALSA'
      }
      default:
        return fallar('EXPRESION_NO_ADMITIDA', 'Una condición debe ser una comparación, existe() o una combinación lógica')
    }
  }
  return evaluar(arbol)
}

// ── Fuentes y referencias ──

const decimalONulo = (valor) => {
  if (valor == null || String(valor).trim() === '') return null
  try {
    return decimalDesde(String(valor).trim())
  } catch {
    return null
  }
}
const textoDecimal = (decimal) => decimal.toFixed()
const normalizarTexto = (valor) => String(valor ?? '').toLowerCase().replace(/\s+/g, ' ').trim()

const claveRenglon = (numeroLinea, componente, ordenDescuento) => `renglón ${numeroLinea}: ${componente === 'descuento' ? `descuento ${ordenDescuento}` : componente}`
const clavePie = (claveConcepto) => `pie: ${claveConcepto}`

// Magnitud esperada de los valores interpretados cuya magnitud es inequívoca (para rechazar, p. ej., una
// cantidad usada como precio). Los valores documentales (precio, descuento, impuestos) admiten varias.
const MAGNITUDES_COMPONENTE = Object.freeze({
  cantidadDocumental: ['CANTIDAD_DOCUMENTAL'],
  unidadesPorBulto: ['UNIDADES_POR_BULTO', 'FACTOR'],
  cantidadSes: ['CANTIDAD_SES'],
  precioCostoUnitarioSes: ['UNITARIO_SES'],
  netoLinea: ['TOTAL_LINEA'],
  ivaAlicuota: ['PORCENTAJE'],
  ivaImporte: ['TOTAL_LINEA'],
})
const MAGNITUDES_MAESTRO = Object.freeze({
  alicuotaIva: ['PORCENTAJE'],
  unidadesPorPackVenta: ['UNIDADES_POR_BULTO', 'FACTOR'],
  unidadesPorPackCompra: ['UNIDADES_POR_BULTO', 'FACTOR'],
})
const comprobarMagnitud = (operando, esperadas, descripcion) => {
  if (esperadas == null || operando.magnitud === 'OTRA' || esperadas.includes(operando.magnitud)) return
  fallar('MAGNITUD_INCOMPATIBLE', `El operando «${operando.identificador}» se declara ${operando.magnitud}, pero ${descripcion} es ${esperadas.join(' o ')}`)
}

const indices = ({ entrada, respuesta }) => {
  const observado = entrada?.observadoEnDocumento ?? {}
  const derivacionesRenglon = new Map()
  for (const renglon of respuesta?.renglones ?? []) {
    for (const derivacion of renglon.derivaciones ?? []) {
      const clave = claveRenglon(renglon.numeroLinea, derivacion.componente, derivacion.componente === 'descuento' ? derivacion.ordenDescuento : null)
      derivacionesRenglon.set(clave, [...(derivacionesRenglon.get(clave) ?? []), derivacion])
    }
  }
  const derivacionesPie = new Map()
  for (const derivacion of respuesta?.pie?.derivaciones ?? []) {
    const clave = clavePie(derivacion.claveConcepto)
    derivacionesPie.set(clave, [...(derivacionesPie.get(clave) ?? []), derivacion])
  }
  return {
    columnas: new Map((observado.columnas ?? []).map((columna) => [columna.ordenColumna, columna])),
    documentales: new Map((observado.renglones ?? []).map((renglon) => [renglon.numeroLinea, renglon])),
    conceptosOcr: new Map((observado.pie?.conceptos ?? []).map((concepto) => [concepto.claveConcepto, concepto])),
    aparicionesOcr: new Map((observado.pie?.apariciones ?? []).map((aparicion) => [aparicion.orden, aparicion])),
    maestros: new Map((entrada?.conocidoPorSes?.articulosPorRenglon ?? []).map((item) => [item.numeroLinea, item.maestro])),
    interpretados: new Map((respuesta?.renglones ?? []).map((renglon) => [renglon.numeroLinea, renglon])),
    conceptosIa: new Map((respuesta?.pie?.conceptos ?? []).map((concepto) => [concepto.claveConcepto, concepto])),
    derivaciones: new Map([...derivacionesRenglon, ...derivacionesPie]),
  }
}

// Valor declarado por la IA para un objetivo (sólo para comparar; nunca es entrada de una fórmula).
const valorDeclarado = (idx, objetivo) => {
  if (objetivo.claveConcepto != null) {
    const concepto = idx.conceptosIa.get(objetivo.claveConcepto)
    return concepto == null ? { existe: false } : { existe: true, valor: concepto.importe, estado: concepto.importe == null ? 'SIN_IMPORTE' : 'DETERMINADO' }
  }
  const renglon = idx.interpretados.get(objetivo.numeroLinea)
  if (renglon == null) return { existe: false }
  if (objetivo.componente === 'descuento') {
    const descuento = Number.isInteger(objetivo.ordenDescuento) ? renglon.descuentos?.[objetivo.ordenDescuento - 1] : null
    return descuento == null ? { existe: false } : { existe: true, valor: descuento.valor, estado: 'DETERMINADO' }
  }
  const componente = renglon[objetivo.componente]
  return componente == null ? { existe: false } : { existe: true, valor: componente.valor, estado: componente.estado }
}

const clave = (objetivo) => (objetivo.claveConcepto != null
  ? clavePie(objetivo.claveConcepto)
  : claveRenglon(objetivo.numeroLinea, objetivo.componente, objetivo.ordenDescuento))

const compararConValorDeclarado = (reconstruido, declarado) => {
  const valorDeclaradoDecimal = decimalONulo(declarado)
  if (valorDeclaradoDecimal == null) return { resultado: 'SIN_VALOR_DECLARADO', diferencia: null, tolerancia: null }
  const diferencia = reconstruido.minus(valorDeclaradoDecimal)
  if (diferencia.isZero()) return { resultado: 'EXACTO', diferencia: '0', tolerancia: '0' }
  const decimales = (String(declarado).trim().split('.')[1] ?? '').length
  const tolerancia = decimalDesde('0.5').times(decimalDesde('10').pow(-decimales))
  const resultado = diferencia.abs().lessThanOrEqualTo(RESIDUO_PRECISION)
    ? 'PRECISION_INTERMEDIA'
    : diferencia.abs().lessThanOrEqualTo(tolerancia) ? 'POR_REDONDEO' : 'DIFERENCIA'
  return {
    resultado,
    diferencia: textoDecimal(diferencia),
    tolerancia: textoDecimal(tolerancia),
  }
}

// Ejecutor de una respuesta: ejecuta cada derivación una sola vez (memoria) y detecta ciclos.
// compararConDeclarado: false ejecuta sin valores declarados (estados ESTADOS_CALCULO, sin comparación).
export const crearEjecutorDerivaciones = ({ entrada, respuesta, compararConDeclarado = true }) => {
  const idx = indices({ entrada, respuesta })
  const resultados = new Map()
  const enCurso = []

  // Resuelve un operando a { valor (Decimal), procedencia, fuente, dependencia? }.
  const resolverOperando = (operando, { numeroLinea: lineaContexto, derivacion, usoComoEscala, ejecutarDependencia }) => {
    const referencia = operando.referencia ?? {}
    const numeroLinea = referencia.numeroLinea ?? lineaContexto
    const conValor = (valor, procedencia, fuente, extra = {}) => {
      const decimal = decimalONulo(valor)
      if (decimal == null) fallar('OPERANDO_SIN_VALOR_FUENTE', `El operando «${operando.identificador}» remite a ${fuente}, que no tiene un valor numérico`)
      return { valor: decimal, procedencia, fuente, ...extra }
    }
    switch (operando.origen) {
      case 'COLUMNA_DOCUMENTAL': {
        const renglon = idx.documentales.get(numeroLinea)
        if (renglon == null) fallar('REFERENCIA_INEXISTENTE', `El operando «${operando.identificador}» remite al renglón ${numeroLinea}, que la entrada no tiene`)
        if (referencia.ordenColumna == null) fallar('REFERENCIA_INEXISTENTE', `El operando «${operando.identificador}» no indica la columna`)
        const celda = (renglon.celdas ?? []).find((item) => item.ordenColumna === referencia.ordenColumna)
        if (celda == null) fallar('REFERENCIA_INEXISTENTE', `El operando «${operando.identificador}» remite a la columna ${referencia.ordenColumna} del renglón ${numeroLinea}, que no existe`)
        const encabezado = idx.columnas.get(referencia.ordenColumna)?.encabezadoImpreso
        return conValor(celda.valorNumerico, 'FUENTE_DOCUMENTAL', `celda OCR renglón ${numeroLinea}, columna ${referencia.ordenColumna}${encabezado ? ` (${encabezado})` : ''}`)
      }
      case 'APARICION_PIE': {
        const aparicion = idx.aparicionesOcr.get(referencia.ordenAparicion)
        if (aparicion == null) fallar('REFERENCIA_INEXISTENTE', `El operando «${operando.identificador}» remite a la aparición ${referencia.ordenAparicion} del pie, que no existe`)
        return conValor(aparicion.valorNumerico, 'FUENTE_DOCUMENTAL', `aparición ${aparicion.orden} del pie (${aparicion.etiquetaImpresa})`)
      }
      case 'CONCEPTO_PIE': {
        const concepto = idx.conceptosOcr.get(referencia.claveConcepto)
        if (concepto == null) fallar('REFERENCIA_INEXISTENTE', `El operando «${operando.identificador}» remite al concepto ${referencia.claveConcepto} del pie, que la entrada no tiene`)
        return conValor(concepto.importe, 'FUENTE_DOCUMENTAL', `concepto OCR ${concepto.claveConcepto} (${concepto.descripcionImpresa})`)
      }
      case 'DATO_MAESTRO_SES': {
        const maestro = idx.maestros.get(numeroLinea)
        if (maestro == null || maestro.disponible !== true) fallar('REFERENCIA_INEXISTENTE', `El renglón ${numeroLinea} no tiene un artículo del maestro SES disponible`)
        if (referencia.campoMaestro == null || !Object.hasOwn(maestro, referencia.campoMaestro)) {
          fallar('REFERENCIA_INEXISTENTE', `El operando «${operando.identificador}» remite al campo ${referencia.campoMaestro} del maestro, que no existe`)
        }
        comprobarMagnitud(operando, MAGNITUDES_MAESTRO[referencia.campoMaestro], `el campo ${referencia.campoMaestro} del maestro`)
        return conValor(maestro[referencia.campoMaestro], 'FUENTE_MAESTRO', `maestro SES renglón ${numeroLinea}, ${referencia.campoMaestro}`)
      }
      case 'DESCRIPCION_DOCUMENTAL': {
        // El texto impreso se comprueba en la entrada; el número que la IA lee en él es una interpretación.
        const renglon = idx.documentales.get(numeroLinea)
        if (renglon == null) fallar('REFERENCIA_INEXISTENTE', `El operando «${operando.identificador}» remite al renglón ${numeroLinea}, que la entrada no tiene`)
        if (referencia.textoImpreso == null) fallar('REFERENCIA_INEXISTENTE', `El operando «${operando.identificador}» no indica el texto impreso del que sale`)
        const textos = referencia.ordenColumna == null
          ? [renglon.descripcionImpresa, ...(renglon.celdas ?? []).map((celda) => celda.valorImpreso)]
          : [(renglon.celdas ?? []).find((celda) => celda.ordenColumna === referencia.ordenColumna)?.valorImpreso]
        if (!textos.some((texto) => texto != null && normalizarTexto(texto).includes(normalizarTexto(referencia.textoImpreso)))) {
          fallar('REFERENCIA_INEXISTENTE', `El texto «${referencia.textoImpreso}» no figura en el renglón ${numeroLinea}`)
        }
        const numerosDelTexto = (String(referencia.textoImpreso).match(/\d+(?:[.,]\d+)?/g) ?? []).map((texto) => decimalONulo(texto.replace(',', '.')))
        const valor = decimalONulo(operando.valor)
        const figura = valor != null && numerosDelTexto.some((numero) => numero?.equals(valor))
        return conValor(operando.valor, 'INTERPRETADO_DE_TEXTO', `texto impreso «${referencia.textoImpreso}» del renglón ${numeroLinea}`, {
          nota: figura
            ? 'el número figura en el texto impreso; su significado lo interpreta la IA'
            : 'el número no figura literalmente en el texto impreso: lo deduce la IA',
        })
      }
      case 'CONSTANTE': {
        const valor = decimalONulo(operando.valor)
        const porcentual = valor?.equals(100) && derivacion.operandos.some(({ magnitud }) => magnitud === 'PORCENTAJE')
        const procedencia = usoComoEscala || porcentual ? 'CONVENCION' : 'CONSTANTE_IA'
        return conValor(operando.valor, procedencia, usoComoEscala ? 'escala de redondeo' : porcentual ? 'base de un porcentaje' : 'constante propuesta por la IA')
      }
      case 'VALOR_DERIVADO': {
        let objetivo
        if (referencia.componente != null) {
          objetivo = { numeroLinea, componente: referencia.componente, ordenDescuento: referencia.componente === 'descuento' ? referencia.ordenDescuento : null }
          comprobarMagnitud(operando, MAGNITUDES_COMPONENTE[referencia.componente], `«${referencia.componente}»`)
        } else if (referencia.claveConcepto != null) {
          objetivo = { claveConcepto: referencia.claveConcepto }
        } else {
          fallar('REFERENCIA_INEXISTENTE', `El operando «${operando.identificador}» no indica a qué valor derivado remite`)
        }
        const dependencia = ejecutarDependencia(objetivo)
        if (dependencia.estado === 'NO_REPRODUCIBLE') {
          fallar(dependencia.errores.some(({ codigo }) => codigo === 'DEPENDENCIA_CIRCULAR') ? 'DEPENDENCIA_CIRCULAR' : 'DEPENDENCIA_NO_REPRODUCIBLE',
            `El operando «${operando.identificador}» depende de ${dependencia.clave}, que no se pudo reproducir (${dependencia.errores[0]?.mensaje})`)
        }
        return { valor: decimalDesde(dependencia.valorReconstruido), procedencia: 'CALCULADO', fuente: dependencia.clave, dependencia }
      }
      default: {
        if (decimalONulo(operando.valor) == null) fallar('OPERANDO_SIN_VALOR_FUENTE', `El operando «${operando.identificador}» (origen ${operando.origen}) no tiene valor`)
        return conValor(operando.valor, 'DECLARADO_IA', `valor declarado por la IA (origen ${operando.origen})`)
      }
    }
  }

  // Ejecuta una derivación (de la respuesta o trasladada) para un objetivo dado.
  const ejecutarDerivacion = (derivacion, objetivo) => {
    const errores = []
    const operandos = []
    const supuestos = []
    const dependencias = []
    const condicionesNoEstructurales = (derivacion.condiciones ?? []).filter(({ tipo }) => tipo !== 'ESTRUCTURAL')
    const base = {
      clave: clave(objetivo),
      objetivo,
      tipo: derivacion.tipo,
      formula: derivacion.formula ?? null,
      reutilizacionPropuesta: derivacion.reutilizacion ?? null,
      condiciones: derivacion.condiciones ?? [],
    }
    const declarado = compararConDeclarado ? valorDeclarado(idx, objetivo) : { existe: true, valor: null }
    const terminar = (extra) => ({
      ...base,
      valorDeclarado: declarado.valor ?? null,
      operandos,
      dependencias,
      supuestos,
      condicionesNoEstructurales,
      errores,
      ...extra,
    })
    const noReproducible = () => terminar({ estado: 'NO_REPRODUCIBLE', valorReconstruido: null, comparacion: null })

    if (!declarado.existe) errores.push({ codigo: 'REFERENCIA_INEXISTENTE', mensaje: `Deriva ${base.clave}, que la respuesta no tiene` })
    if (derivacion.tipo === 'NO_DETERMINADA') {
      errores.push({ codigo: 'DERIVACION_NO_DETERMINADA', mensaje: `La IA no declaró una fórmula: ${derivacion.motivo ?? ''}`.trim() })
      return noReproducible()
    }
    let arbol
    try {
      arbol = analizarFormula(derivacion.formula)
    } catch (error) {
      if (!(error instanceof ErrorEjecucionDerivacion)) throw error
      errores.push({ codigo: error.codigo, mensaje: error.message })
      return noReproducible()
    }
    const { valores: usados, escalas, todos } = identificadoresDe(arbol)
    const declarados = (derivacion.operandos ?? []).map(({ identificador }) => identificador)
    for (const repetido of new Set(declarados.filter((item, indice) => declarados.indexOf(item) !== indice))) {
      errores.push({ codigo: 'IDENTIFICADOR_DUPLICADO', mensaje: `El operando «${repetido}» se declara más de una vez` })
    }
    for (const nombre of todos) {
      if (!declarados.includes(nombre)) errores.push({ codigo: 'IDENTIFICADOR_NO_DECLARADO', mensaje: `La fórmula usa «${nombre}», que no es un operando declarado` })
    }
    const valores = new Map()
    for (const operando of derivacion.operandos ?? []) {
      if (!todos.has(operando.identificador)) {
        operandos.push({ identificador: operando.identificador, origen: operando.origen, usado: false })
        continue
      }
      try {
        const resuelto = resolverOperando(operando, {
          numeroLinea: objetivo.numeroLinea ?? null,
          derivacion,
          usoComoEscala: escalas.has(operando.identificador) && !usados.has(operando.identificador),
          ejecutarDependencia: ejecutarObjetivo,
        })
        valores.set(operando.identificador, textoDecimal(resuelto.valor))
        const declaradoIa = decimalONulo(operando.valor)
        operandos.push({
          identificador: operando.identificador,
          origen: operando.origen,
          magnitud: operando.magnitud,
          usado: true,
          procedencia: resuelto.procedencia,
          fuente: resuelto.fuente,
          valorUsado: textoDecimal(resuelto.valor),
          valorDeclaradoIa: operando.valor ?? null,
          coincideConIa: declaradoIa == null ? null : declaradoIa.equals(resuelto.valor),
          ...(resuelto.nota ? { nota: resuelto.nota } : {}),
        })
        if (SUPUESTOS.has(resuelto.procedencia)) {
          supuestos.push({ en: base.clave, identificador: operando.identificador, procedencia: resuelto.procedencia, detalle: resuelto.nota ?? resuelto.fuente })
        }
        if (resuelto.dependencia) {
          dependencias.push({ clave: resuelto.dependencia.clave, estado: resuelto.dependencia.estado })
          supuestos.push(...resuelto.dependencia.supuestos)
        }
      } catch (error) {
        if (!(error instanceof ErrorEjecucionDerivacion)) throw error
        errores.push({ codigo: error.codigo, mensaje: error.message })
        operandos.push({ identificador: operando.identificador, origen: operando.origen, magnitud: operando.magnitud, usado: true, procedencia: null, error: error.codigo })
      }
    }
    if (errores.length > 0) return noReproducible()
    // Un mismo supuesto puede llegar por varios caminos de dependencias: se informa una vez.
    const vistos = new Set()
    supuestos.splice(0, supuestos.length, ...supuestos.filter(({ en, identificador }) => !vistos.has(`${en}|${identificador}`) && vistos.add(`${en}|${identificador}`)))
    let reconstruido
    try {
      reconstruido = evaluarFormula(arbol, valores)
    } catch (error) {
      if (!(error instanceof ErrorEjecucionDerivacion)) throw error
      errores.push({ codigo: error.codigo, mensaje: error.message })
      return noReproducible()
    }
    if (!compararConDeclarado) {
      return terminar({ estado: supuestos.length > 0 ? 'CALCULADO_CON_SUPUESTOS' : 'CALCULADO_DESDE_FUENTE', valorReconstruido: textoDecimal(reconstruido), comparacion: null })
    }
    const comparacion = compararConValorDeclarado(reconstruido, declarado.valor)
    if (comparacion.resultado === 'SIN_VALOR_DECLARADO') {
      errores.push({ codigo: 'SIN_VALOR_DECLARADO', mensaje: `${base.clave} no tiene un valor declarado con que comparar` })
      return terminar({ estado: 'NO_REPRODUCIBLE', valorReconstruido: textoDecimal(reconstruido), comparacion })
    }
    const estado = comparacion.resultado === 'DIFERENCIA'
      ? 'DIFERENCIA'
      : supuestos.length > 0 ? 'REPRODUCIDO_CON_SUPUESTOS' : 'REPRODUCIDO_DESDE_FUENTE'
    return terminar({ estado, valorReconstruido: textoDecimal(reconstruido), comparacion })
  }

  // Ejecuta la derivación de la respuesta para un objetivo, con memoria y detección de ciclos.
  function ejecutarObjetivo(objetivo) {
    const claveObjetivo = clave(objetivo)
    if (resultados.has(claveObjetivo)) return resultados.get(claveObjetivo)
    const sinEjecutar = (codigo, mensaje) => ({
      clave: claveObjetivo, objetivo, estado: 'NO_REPRODUCIBLE', valorReconstruido: null, valorDeclarado: valorDeclarado(idx, objetivo).valor ?? null,
      operandos: [], dependencias: [], supuestos: [], condicionesNoEstructurales: [], comparacion: null, errores: [{ codigo, mensaje }],
    })
    if (enCurso.includes(claveObjetivo)) {
      const ciclo = [...enCurso.slice(enCurso.indexOf(claveObjetivo)), claveObjetivo]
      return sinEjecutar('DEPENDENCIA_CIRCULAR', `Dependencia circular: ${ciclo.join(' → ')}`)
    }
    const candidatas = idx.derivaciones.get(claveObjetivo) ?? []
    if (candidatas.length === 0 && !compararConDeclarado) return sinEjecutar('DEPENDENCIA_SIN_DERIVACION', `${claveObjetivo} no tiene derivación`)
    if (candidatas.length === 0) {
      const declarado = valorDeclarado(idx, objetivo)
      return sinEjecutar(declarado.existe ? 'DEPENDENCIA_SIN_DERIVACION' : 'REFERENCIA_INEXISTENTE', declarado.existe
        ? `${claveObjetivo} no tiene derivación: su valor declarado no se usa como entrada`
        : `${claveObjetivo} no existe en la respuesta`)
    }
    enCurso.push(claveObjetivo)
    const resultado = candidatas.length > 1
      ? sinEjecutar('DERIVACION_DUPLICADA', `${claveObjetivo} tiene ${candidatas.length} derivaciones`)
      : ejecutarDerivacion(candidatas[0], objetivo)
    enCurso.pop()
    // Un resultado obtenido dentro de un ciclo no se memoriza: depende de dónde empezó el recorrido.
    if (!resultado.errores.some(({ codigo }) => codigo === 'DEPENDENCIA_CIRCULAR')) resultados.set(claveObjetivo, resultado)
    return resultado
  }

  return {
    ejecutarObjetivo,
    // Ejecuta una derivación arbitraria (p. ej. trasladada de otro renglón) para un objetivo de esta respuesta.
    ejecutarDerivacion: (derivacion, objetivo) => ejecutarDerivacion(derivacion, objetivo),
  }
}

// Traslada una derivación de un renglón a otro: las referencias al renglón de origen (o implícitas) pasan
// al de destino. No cambia la fórmula ni los identificadores; los valores se vuelven a leer de las fuentes.
export const trasladarDerivacion = (derivacion, { desde, hacia }) => ({
  ...derivacion,
  operandos: derivacion.operandos.map((operando) => ({
    ...operando,
    referencia: {
      ...operando.referencia,
      numeroLinea: operando.referencia?.numeroLinea == null || operando.referencia.numeroLinea === desde ? hacia : operando.referencia.numeroLinea,
    },
  })),
})

const objetivoDeRenglon = (numeroLinea, derivacion) => ({
  numeroLinea, componente: derivacion.componente, ordenDescuento: derivacion.componente === 'descuento' ? derivacion.ordenDescuento : null,
})

// Ejecuta todas las derivaciones de una respuesta INTEGRAL_3. null para los contratos anteriores.
export const ejecutarDerivacionesLaboratorioIa = ({ entrada, respuesta }) => {
  if (respuesta?.version !== VERSION_RESPUESTA_LABORATORIO_IA) return null
  const ejecutor = crearEjecutorDerivaciones({ entrada, respuesta })
  // Las duplicadas se informan una vez por derivación declarada.
  const renglones = respuesta.renglones.map((renglon) => ({
    numeroLinea: renglon.numeroLinea,
    derivaciones: renglon.derivaciones.map((derivacion) => ejecutor.ejecutarObjetivo(objetivoDeRenglon(renglon.numeroLinea, derivacion))),
  }))
  const pie = { derivaciones: respuesta.pie.derivaciones.map((derivacion) => ejecutor.ejecutarObjetivo({ claveConcepto: derivacion.claveConcepto })) }
  const todas = [...renglones.flatMap(({ derivaciones }) => derivaciones), ...pie.derivaciones]
  const contar = (condicion) => todas.filter(condicion).length
  return {
    version: VERSION_EJECUCION_DERIVACIONES,
    redondeo: CRITERIO_REDONDEO_EJECUCION,
    tolerancia: CRITERIO_TOLERANCIA_EJECUCION,
    resumen: {
      evaluadas: todas.length,
      ...Object.fromEntries(ESTADOS_EJECUCION.map((estado) => [estado, contar((item) => item.estado === estado)])),
      exactas: contar((item) => item.comparacion?.resultado === 'EXACTO'),
      precisionIntermedia: contar((item) => item.comparacion?.resultado === 'PRECISION_INTERMEDIA'),
      porRedondeo: contar((item) => item.comparacion?.resultado === 'POR_REDONDEO'),
    },
    renglones,
    pie,
  }
}

// Ejecuta, para cada valor que ambos renglones derivan, la derivación de uno con las fuentes del otro.
export const cruzarDerivacionesRenglones = ({ entrada, respuesta, numeroLineaA, numeroLineaB }) => {
  const ejecutor = crearEjecutorDerivaciones({ entrada, respuesta })
  const renglon = (numeroLinea) => respuesta.renglones.find((item) => item.numeroLinea === numeroLinea)
  const a = renglon(numeroLineaA)
  const b = renglon(numeroLineaB)
  if (a == null || b == null) return null
  const sentido = (origen, destino) => origen.derivaciones
    .filter((derivacion) => destino.derivaciones.some((otra) => otra.componente === derivacion.componente && otra.ordenDescuento === derivacion.ordenDescuento))
    .map((derivacion) => ({
      desde: origen.numeroLinea,
      hacia: destino.numeroLinea,
      ...ejecutor.ejecutarDerivacion(trasladarDerivacion(derivacion, { desde: origen.numeroLinea, hacia: destino.numeroLinea }), objetivoDeRenglon(destino.numeroLinea, derivacion)),
    }))
  return [...sentido(a, b), ...sentido(b, a)]
}
