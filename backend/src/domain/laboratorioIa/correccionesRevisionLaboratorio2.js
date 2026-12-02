// Correcciones económicas del operador sobre una interpretación guardada (revisión operativa). Lógica pura (sin I/O ni IA).
//
// La respuesta original de la IA NO se modifica: se devuelve una copia con los valores corregidos del renglón, que después recorre los mismos
// verificadores y el mismo adaptador de siempre. Reglas (decisión del propietario):
//  - corregir la cantidad física conserva el neto del renglón y recalcula el costo unitario;
//  - corregir el costo unitario recalcula el neto del renglón (cantidad × costo);
//  - al cambiar el neto o la alícuota se recalculan la base y el importe de IVA DEL RENGLÓN;
//  - el pie fiscal (resultadoFiscal) nunca se ajusta: las diferencias quedan a la vista.
import Decimal from 'decimal.js'

export const CAMPOS_CORRECCION = Object.freeze(['cantidadFisica', 'costoUnitarioFisico', 'netoLinea', 'alicuotaIva', 'otroImpuestoInterno', 'iclItc', 'idc'])
const IMPUESTOS = ['otroImpuestoInterno', 'iclItc', 'idc']
const MAX_RENGLONES = 500
const objeto = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
const DECIMAL = /^\d{1,12}(\.\d{1,6})?$/

// `netoLinea` sólo acompaña a una cantidad corregida (conserva un neto que ya se había corregido por costo): no es un campo editable aparte.
export const validarCorrecciones = (crudas) => {
  if (crudas == null) return { correcciones: {} }
  if (!objeto(crudas) || Object.keys(crudas).length > MAX_RENGLONES) return { error: '«correcciones» debe ser un objeto por renglón' }
  const correcciones = {}
  for (const [linea, cambios] of Object.entries(crudas)) {
    const invalida = { error: `La corrección del renglón «${linea}» no es válida` }
    if (!/^[1-9]\d{0,5}$/.test(linea) || !objeto(cambios)) return invalida
    const limpia = {}
    for (const [campo, valor] of Object.entries(cambios)) {
      if (!CAMPOS_CORRECCION.includes(campo) || !DECIMAL.test(String(valor))) return invalida
      limpia[campo] = String(valor)
    }
    if (limpia.cantidadFisica != null && new Decimal(limpia.cantidadFisica).isZero()) return invalida
    if (limpia.netoLinea != null && (limpia.cantidadFisica == null || limpia.costoUnitarioFisico != null)) return invalida
    if (Object.keys(limpia).length > 0) correcciones[linea] = limpia
  }
  return { correcciones }
}

const dos = (valor) => valor.toDecimalPlaces(2).toFixed(2)
const seis = (valor) => valor.toDecimalPlaces(6).toString()
const CORREGIDO = 'CORREGIDO'

export const aplicarCorrecciones = ({ json, correcciones }) => {
  const copia = structuredClone(json)
  const renglones = new Map((copia.renglones ?? []).map((renglon) => [String(renglon.numeroLinea), renglon]))
  for (const [linea, cambios] of Object.entries(correcciones ?? {})) {
    const renglon = renglones.get(linea)
    if (renglon == null || renglon.tipoRenglon !== 'ARTICULO') return { error: `El renglón ${linea} no es un artículo corregible` }
    const cambiaEconomia = cambios.cantidadFisica != null || cambios.costoUnitarioFisico != null
    let cambiaNeto = false
    if (cambiaEconomia) {
      // Un renglón con cantidad incierta se corrige indicando la cantidad: no se toma el valor provisional de la IA.
      if (Array.isArray(renglon.alternativasCantidad) && cambios.cantidadFisica == null) return { error: `Elegí o indicá la cantidad del renglón ${linea} antes de corregir su costo` }
      const cantidad = new Decimal(cambios.cantidadFisica ?? renglon.cantidadFisica ?? 0)
      if (!cantidad.greaterThan(0)) return { error: `El renglón ${linea} no tiene una cantidad positiva` }
      const costoCorregido = cambios.costoUnitarioFisico == null ? null : new Decimal(cambios.costoUnitarioFisico)
      const netoAnterior = new Decimal(renglon.netoLinea ?? 0)
      const neto = cambios.netoLinea != null ? new Decimal(cambios.netoLinea) : costoCorregido != null ? cantidad.mul(costoCorregido).toDecimalPlaces(2) : netoAnterior
      cambiaNeto = !neto.equals(netoAnterior)
      renglon.cantidadFisica = seis(cantidad)
      renglon.costoUnitarioFisico = seis(costoCorregido ?? neto.div(cantidad))
      if (cambiaNeto) renglon.netoLinea = dos(neto)
      renglon.alternativasCantidad = null
    }
    const fiscal = renglon.fiscalLinea
    const cambiaImpuestos = IMPUESTOS.some((campo) => cambios[campo] != null)
    if (fiscal == null && (cambios.alicuotaIva != null || cambiaImpuestos)) return { error: `El renglón ${linea} no tiene detalle fiscal para corregir` }
    if (fiscal?.iva != null && (cambios.alicuotaIva != null || cambiaNeto)) {
      const alicuota = cambios.alicuotaIva ?? fiscal.iva.alicuota
      if (alicuota != null && alicuota !== '') {
        const neto = new Decimal(renglon.netoLinea ?? 0)
        fiscal.iva = { ...fiscal.iva, alicuota: String(alicuota), base: dos(neto), importe: dos(neto.mul(alicuota).div(100)), origen: CORREGIDO }
      }
    }
    if (cambiaImpuestos) {
      for (const campo of IMPUESTOS) if (cambios[campo] != null) fiscal[campo] = { ...fiscal[campo], importe: dos(new Decimal(cambios[campo])), origen: CORREGIDO }
      renglon.impuestoInterno = dos(IMPUESTOS.reduce((total, campo) => total.plus(fiscal[campo]?.importe ?? 0), new Decimal(0)))
    }
  }
  return { json: copia }
}
