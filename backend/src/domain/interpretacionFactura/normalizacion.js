import { createHash } from 'node:crypto'

import { esCuitArgentinoValido } from '../../utils/cuitArgentino.js'
import { normalizarDescripcionProveedor } from '../../utils/normalizacionArticulosProveedor.js'

// Base común de los contratos de interpretación de Factura (dominio puro: sin base, red ni IA).

export const VERSION_CONTRATO_INTERPRETACION_FACTURA = 1
export const CATEGORIA_FACTURA = 'FACTURA'
export const LETRAS_FACTURA_EN_ALCANCE = Object.freeze(['A', 'B', 'C'])
export const ORIGENES_INTERPRETACION = Object.freeze(['DOCUMENTO', 'LOCAL', 'GLOBAL', 'IA'])

export class InterpretacionFacturaError extends Error {
  constructor(codigo, motivos = []) {
    super(`Contrato de interpretación de Factura inválido: ${codigo}`)
    this.name = 'InterpretacionFacturaError'
    this.codigo = codigo
    this.motivos = motivos
  }
}

export const objetoPlano = (valor) => valor != null
  && typeof valor === 'object'
  && !Array.isArray(valor)

export const clavesExactas = (valor, claves) => objetoPlano(valor)
  && Object.keys(valor).sort().join(',') === [...claves].sort().join(',')

// La identidad de una columna es su encabezado normalizado, nunca su posición.
export const normalizarEncabezado = (valor) => (typeof valor === 'string'
  ? normalizarDescripcionProveedor(valor)
  : '')

// CUIT portable: sólo dígitos, 11 posiciones y dígito verificador válido. null si no lo es.
export const normalizarCuit = (valor) => {
  if (typeof valor !== 'string') return null
  const digitos = valor.replace(/[\s-]/g, '')
  return /^\d{11}$/.test(digitos) && esCuitArgentinoValido(digitos) ? digitos : null
}

export const congelarProfundo = (valor) => {
  if (valor != null && typeof valor === 'object' && !Object.isFrozen(valor)) {
    Object.freeze(valor)
    for (const hijo of Object.values(valor)) congelarProfundo(hijo)
  }
  return valor
}

export const DECIMAL_CANONICO_6 = /^(?:0|[1-9]\d{0,7})\.\d{6}$/

// Identidad tributaria PORTABLE derivada de la evidencia documental estable del proveedor: el
// código documental normalizado y, si no existe, la etiqueta normalizada. Nunca usa IDs locales ni
// importes. Si excede el límite del contrato se acota con un hash determinístico.
const LONGITUD_MAXIMA_TRIBUTO_LOGICO = 60
const baseTributoLogico = (texto) => normalizarEncabezado(texto).replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '')
const acotarTributoLogico = (prefijo, valor) => {
  const clave = `${prefijo}_${valor}`
  return clave.length <= LONGITUD_MAXIMA_TRIBUTO_LOGICO
    ? clave
    : `${prefijo}_H_${createHash('sha256').update(valor).digest('hex').slice(0, 40).toUpperCase()}`
}
export const derivarTributoLogico = ({ codigoObservado = null, descripcionObservada = null } = {}) => {
  const codigo = baseTributoLogico(codigoObservado)
  if (codigo !== '') return acotarTributoLogico('C', codigo)
  const etiqueta = baseTributoLogico(descripcionObservada)
  return etiqueta === '' ? null : acotarTributoLogico('E', etiqueta)
}
