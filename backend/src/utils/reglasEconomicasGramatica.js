import { decimalDesde } from './decimalCompras.js'

// Gramática pura de reglas económicas (PRECIO_COSTO como EXPRESION; IMP_INTERNO, ICL e IDC como
// COLUMNA). Módulo neutral: sin base, red ni servicios. Lo reutilizan el servicio de resolución
// económica (que reexporta estas funciones sin cambiar su comportamiento) y el dominio de
// interpretación de Factura.

export const DESTINOS_REGLAS_ECONOMICAS = new Set(['PRECIO_COSTO', 'IMP_INTERNO', 'ICL', 'IDC'])
const OPERADORES = new Set(['+', '-', '*', '/'])
const MAGNITUDES_PRECIO = new Set([
  'UNITARIO', 'UNITARIO_DOCUMENTAL', 'UNITARIO_SES', 'UNITARIO_PRESENTACION', 'TOTAL_LINEA',
])
const MAGNITUDES_TRIBUTO = new Set([
  'UNITARIO', 'UNITARIO_DOCUMENTAL', 'UNITARIO_SES', 'TOTAL_LINEA',
])

export class ReglasEconomicasTransitoriasError extends Error {
  constructor() {
    super('Las reglas económicas transitorias no son válidas')
    this.name = 'ReglasEconomicasTransitoriasError'
    this.status = 400
  }
}

const objetoPlano = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
const clavesExactas = (valor, claves) => objetoPlano(valor)
  && Object.keys(valor).sort().join(',') === [...claves].sort().join(',')
const columnaValida = (token) => (
  clavesExactas(token, ['encabezado', 'tipo'])
  || clavesExactas(token, ['encabezado', 'magnitudValor', 'tipo'])
)
  && token.tipo === 'COLUMNA'
  && typeof token.encabezado === 'string'
  && token.encabezado.trim().length > 0
  && (token.magnitudValor === undefined || MAGNITUDES_PRECIO.has(token.magnitudValor))
const columnaEscalarValida = (token) => clavesExactas(token, ['encabezado', 'tipo'])
  && token.tipo === 'COLUMNA_ESCALAR'
  && typeof token.encabezado === 'string'
  && token.encabezado.trim().length > 0
const constanteValida = (token) => {
  if (!clavesExactas(token, ['tipo', 'valor'])
    || token.tipo !== 'CONSTANTE'
    || typeof token.valor !== 'string') return false
  try {
    decimalDesde(token.valor, 'constante')
    return true
  } catch {
    return false
  }
}
const operandoValido = (token) => columnaValida(token)
  || columnaEscalarValida(token)
  || constanteValida(token)
const operadorValido = (token) => clavesExactas(token, ['tipo', 'valor'])
  && token.tipo === 'OPERADOR'
  && OPERADORES.has(token.valor)

const parentesisValido = (token) => clavesExactas(token, ['tipo', 'valor'])
  && token.tipo === 'PARENTESIS'
  && ['(', ')'].includes(token.valor)

const tokensPrecioValidos = (tokens) => {
  if (!Array.isArray(tokens) || tokens.length === 0) return false
  let esperaOperando = true
  let profundidad = 0
  for (const token of tokens) {
    if (esperaOperando) {
      if (operandoValido(token)) {
        esperaOperando = false
      } else if (parentesisValido(token) && token.valor === '(') {
        profundidad += 1
      } else {
        return false
      }
    } else if (operadorValido(token)) {
      esperaOperando = true
    } else if (parentesisValido(token) && token.valor === ')' && profundidad > 0) {
      profundidad -= 1
    } else {
      return false
    }
  }
  return !esperaOperando && profundidad === 0
}

const precioValido = (regla) => clavesExactas(regla, ['tipo', 'tokens', 'version'])
  && regla.version === 1
  && regla.tipo === 'EXPRESION'
  && tokensPrecioValidos(regla.tokens)

const tributoValido = (regla) => clavesExactas(
  regla, ['encabezado', 'magnitud', 'tipo', 'version'],
) && regla.version === 1
  && regla.tipo === 'COLUMNA'
  && typeof regla.encabezado === 'string'
  && regla.encabezado.trim().length > 0
  && MAGNITUDES_TRIBUTO.has(regla.magnitud)

export const validarReglasEconomicasTransitorias = (reglas) => {
  if (!objetoPlano(reglas) || Object.keys(reglas).some((destino) => !DESTINOS_REGLAS_ECONOMICAS.has(destino))) {
    throw new ReglasEconomicasTransitoriasError()
  }
  for (const [destino, regla] of Object.entries(reglas)) {
    const valida = destino === 'PRECIO_COSTO' ? precioValido(regla) : tributoValido(regla)
    if (!valida) throw new ReglasEconomicasTransitoriasError()
  }
  return structuredClone(reglas)
}

export const normalizarReglasEconomicasDocumentales = (reglas) => {
  const normalizadas = validarReglasEconomicasTransitorias(reglas)
  if (normalizadas.PRECIO_COSTO == null) throw new ReglasEconomicasTransitoriasError()
  return normalizarReglasEconomicasParciales(normalizadas)
}

export const normalizarReglasEconomicasParciales = (reglas) => {
  const normalizadas = validarReglasEconomicasTransitorias(reglas)
  if (normalizadas.PRECIO_COSTO != null) {
    normalizadas.PRECIO_COSTO.tokens = normalizadas.PRECIO_COSTO.tokens.map((token) => (
      token.tipo === 'COLUMNA'
        ? { ...token, magnitudValor: token.magnitudValor ?? 'UNITARIO_DOCUMENTAL' }
        : token
    ))
  }
  for (const destino of ['IMP_INTERNO', 'ICL', 'IDC']) {
    if (normalizadas[destino]?.magnitud === 'UNITARIO') {
      normalizadas[destino].magnitud = 'UNITARIO_DOCUMENTAL'
    }
  }
  return normalizadas
}
