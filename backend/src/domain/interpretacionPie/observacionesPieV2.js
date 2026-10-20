import { createHash } from 'node:crypto'

import { decimalAString6, decimalDesde, normalizarDecimalDocumental } from '../../utils/decimalCompras.js'

// Observaciones del pie v2: evidencia física, con identidad estable calculada por SES.
//
// id = "obs:" + primeros 16 hex de SHA-256 sobre [etiqueta, valorImpreso, valorDecimal, ocurrencia]
// tal como quedaron confirmados en la Verificación Documental. `ocurrencia` (1, 2, …) sólo
// distingue repeticiones EXACTAS de la misma terna en orden de lectura; no es la posición en la
// página. Reordenar o agregar otras observaciones no cambia el id; corregir la evidencia de una
// observación sí lo cambia (y así invalida las decisiones que la referenciaban).

const texto = (valor) => (typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null)

// JSON canónico: claves ordenadas recursivamente (para huellas estables).
export const jsonCanonico = (valor) => JSON.stringify(valor, (_clave, contenido) => (
  contenido && typeof contenido === 'object' && !Array.isArray(contenido)
    ? Object.fromEntries(Object.keys(contenido).sort().map((clave) => [clave, contenido[clave]]))
    : contenido
))

export const sha256Hex = (contenido) => createHash('sha256').update(contenido).digest('hex')

// Escala impresa de un importe: la del literal cuando coincide con el decimal normalizado (sin
// contar ceros finales), si no la del decimal. Misma regla que la precisión documental de SES.
export const escalaImpresa = ({ valorImpreso, valorDecimal }) => {
  const decimal = /^[+-]?\d+(?:\.(\d+))?$/.exec(String(valorDecimal ?? '').trim())
  if (!decimal) return null
  const literal = /[.,](\d+)\s*$/.exec(String(valorImpreso ?? '').trim())
  if (!literal) return decimal[1]?.length ?? 0
  return literal[1].replace(/0+$/, '') === (decimal[1] ?? '').replace(/0+$/, '')
    ? literal[1].length
    : decimal[1]?.length ?? 0
}

// Medio último dígito de la escala impresa: el máximo error de redondeo de un importe impreso.
export const medioUltimoDigito = (escala) => (
  escala == null ? decimalDesde('0') : decimalDesde('0.5').times(decimalDesde('10').pow(-escala))
)

const valorNumerico = (valorDecimal) => {
  const normalizado = normalizarDecimalDocumental(valorDecimal)
  return normalizado == null ? null : decimalAString6(normalizado)
}

// Sin importe: sin valor numérico, o con valor cero. Se conserva como evidencia pero no requiere
// decisión ni participa de controles ni de la identidad económica.
const tieneImporte = (valor) => valor != null && !decimalDesde(valor).isZero()

// Devuelve { apto, motivo, observaciones } sin mutar la entrada. `apto` es false si no hay
// observaciones o si dos observaciones distintas producen el mismo id (el documento no puede
// interpretarse con v2).
export const prepararObservacionesPieV2 = (conceptosPieObservados) => {
  if (!Array.isArray(conceptosPieObservados) || conceptosPieObservados.length === 0) {
    return { apto: false, motivo: 'SIN_OBSERVACIONES', observaciones: [] }
  }
  const ordenadas = [...conceptosPieObservados]
    .map((observado, indice) => ({ observado, indice }))
    .sort((a, b) => (Number(a.observado?.orden) || 0) - (Number(b.observado?.orden) || 0) || a.indice - b.indice)
  const ocurrencias = new Map()
  const observaciones = ordenadas.map(({ observado }) => {
    const etiquetaImpresa = texto(observado?.etiquetaObservada)
    const valorImpreso = texto(observado?.valorObservado)
    const valorDecimal = texto(observado?.valorDecimal)
    const terna = jsonCanonico([etiquetaImpresa, valorImpreso, valorDecimal])
    const ocurrencia = (ocurrencias.get(terna) ?? 0) + 1
    ocurrencias.set(terna, ocurrencia)
    const valor = valorNumerico(valorDecimal)
    return {
      id: `obs:${sha256Hex(jsonCanonico([etiquetaImpresa, valorImpreso, valorDecimal, ocurrencia])).slice(0, 16)}`,
      orden: Number.isSafeInteger(observado?.orden) ? observado.orden : null,
      etiquetaImpresa,
      valorImpreso,
      valorNumerico: valor,
      escala: valor == null ? null : escalaImpresa({ valorImpreso, valorDecimal }),
      material: tieneImporte(valor),
      // Texto impreso que no pudo leerse como número: queda sin importe, pero se advierte.
      valorNoNumerico: valor == null && valorImpreso != null,
    }
  })
  const ids = new Set(observaciones.map((observacion) => observacion.id))
  if (ids.size !== observaciones.length) return { apto: false, motivo: 'ID_OBSERVACION_COLISION', observaciones: [] }
  return { apto: true, motivo: null, observaciones }
}

// Huella de los insumos de una interpretación del pie: contrato, contexto, observaciones (id y
// valor) y detalle confirmado. Excluye decisiones y configuración tributaria local: la verificación
// siempre se recalcula con las actuales.
export const calcularHuellaInsumosPieV2 = ({ version, contexto = null, observaciones, detalle }) => sha256Hex(jsonCanonico({
  version,
  contexto,
  observaciones: observaciones.map(({ id, valorNumerico: valor }) => [id, valor]),
  detalle,
}))
