// Anulación y reversión desde Comprobantes (documento 14, sección 29.7). Sólo lectura: informa si el operador puede ofrecerla, por qué está
// bloqueada y qué se restituiría. La ejecución, con sus permisos y validaciones, sigue en las rutas de Orden de Pago.
import { Prisma } from '@prisma/client'

import { crearExigirPermisos } from './aplicacionesCuentaCorrienteService.js'
import { crearNucleoTesoreria } from './tesoreriaMovimientosService.js'

// null: el operador sólo consulta. `cuentas` son las de la Tesorería original; sin ellas no interviene Tesorería.
export const habilitacionDe = async (db, { permiso, cuentas = [] }, { usuarioId, empresaId, usuarios }) => {
  if (!usuarioId) return null
  const { exigirOperador, exigirAcceso } = crearNucleoTesoreria({ usuarios })
  try {
    await crearExigirPermisos(exigirOperador)(db, { usuarioId, empresaId }, [permiso])
    if (cuentas.length > 0) await exigirAcceso(db, cuentas, { usuarioId, empresaId })
  } catch (error) {
    if (error.code === 'SIN_RESPONSABLE') return { bloqueo: error.message }
    if (error.code === 'SIN_PERMISO' || error.code === 'SIN_AUTORIZACION') return null
    throw error
  }
  return { bloqueo: null }
}

const sumar = (mapa, clave, dato, importe) => {
  const previo = mapa.get(clave)
  mapa.set(clave, { ...dato, importe: previo ? previo.importe.plus(importe) : new Prisma.Decimal(importe) })
}
const enTexto = (mapa) => [...mapa.values()].map((fila) => ({ ...fila, importe: fila.importe.toFixed() }))

// Variaciones que registrará el acto, a partir de sus aplicaciones vigentes ya presentadas y de sus egresos. La propia orden no recupera crédito.
export const restitucionesDe = (aplicaciones, { pagoId = null, egresos = [] } = {}) => {
  const documentos = new Map()
  for (const a of aplicaciones.filter((fila) => !fila.reversion)) {
    for (const [lado, documento] of [['debito', a.debito], ['credito', a.credito]]) {
      if (!documento || (documento.origen === 'pago' && documento.id === pagoId)) continue
      sumar(documentos, `${lado}:${documento.origen}:${documento.id}`, { lado, documento }, a.importe)
    }
  }
  const cuentas = new Map()
  for (const m of egresos) sumar(cuentas, m.cuenta_id, { cuenta: m.cuenta.nombre }, m.importe)
  return { documentos: enTexto(documentos), cuentas: enTexto(cuentas) }
}
