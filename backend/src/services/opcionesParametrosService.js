import Decimal from 'decimal.js'

import { CODIGOS_PARAMETROS as C, ORIGENES_OPCIONES, ParametrosError, esPorcentajeCanonico } from '../domain/parametros/catalogoParametros.js'
import { obtenerTiposIva } from './ivaTiposService.js'

// Opciones de los parámetros de selección con origen externo. Hoy un único origen, IVA_ALICUOTAS: los porcentajes del catálogo de IVA de la empresa
// (el mismo que consume NuevoComprobante por /api/iva-tipos). No se copia ninguna alícuota al código de Node.

// Porcentaje del catálogo (21, "21.00", "10.500000") → texto canónico ("21", "10.5"). Devuelve null si no es un porcentaje representable.
export const canonicalizarPorcentaje = (alicuota) => {
  try {
    if (alicuota === null || alicuota === undefined || alicuota === '' || typeof alicuota === 'boolean') return null
    const decimal = new Decimal(alicuota)
    if (!decimal.isFinite() || decimal.isNegative() || decimal.gt(100)) return null
    const texto = decimal.toFixed()
    return esPorcentajeCanonico(texto) ? texto : null
  } catch {
    return null
  }
}

export const opcionesIvaAlicuotas = (tiposIva) => [...new Set(tiposIva.map((tipo) => canonicalizarPorcentaje(tipo?.alicuota)).filter((texto) => texto !== null))]
  .sort((a, b) => new Decimal(a).comparedTo(b))

const noDisponibles = () => new ParametrosError(C.OPCIONES_NO_DISPONIBLES, 'No se pudo consultar el catálogo de IVA de la empresa para validar el parámetro.', 503)

// Devuelve el resolvedor `async (origen) => string[]` de una empresa. Si el catálogo no se puede leer, falla con PARAMETRO_OPCIONES_NO_DISPONIBLES:
// nunca se reemplaza por una lista propia ni por un valor de contingencia.
export const crearResolverOpciones = ({ windevApiUrl, obtenerTipos = obtenerTiposIva, registrar = (evento) => console.error('[parametros]', evento) } = {}) => async (origen) => {
  if (origen !== ORIGENES_OPCIONES.IVA_ALICUOTAS) throw noDisponibles()
  try {
    return opcionesIvaAlicuotas(await obtenerTipos({ windevApiUrl }))
  } catch (error) {
    registrar({ evento: 'OPCIONES_NO_DISPONIBLES', origen, detalle: String(error?.message ?? error) })
    throw noDisponibles()
  }
}
