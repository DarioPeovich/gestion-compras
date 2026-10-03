import Decimal from 'decimal.js'

import SESSection from '../ui/layout/SESSection.jsx'
import {
  cantidadSesValida,
  lineasCantidadNoConvencional,
  obtenerPackCompraEfectivo,
} from './revisionDocumentoComprasState.js'

const decimalVisible = (valor) => {
  try {
    const decimal = new Decimal(valor)
    if (!decimal.isPositive()) return ''
    return decimal.toFixed(6).replace(/\.?0+$/, '')
  } catch {
    return ''
  }
}

const packsDesdeUnidades = (unidades, packCompra) => {
  try {
    const resultado = new Decimal(unidades).dividedBy(packCompra)
    return resultado.isPositive() ? decimalVisible(resultado) : ''
  } catch {
    return ''
  }
}

const unidadesDesdePacks = (packs, packCompra) => {
  try {
    const resultado = new Decimal(packs).times(packCompra)
    return resultado.isPositive() ? decimalVisible(resultado) : ''
  } catch {
    return ''
  }
}

export default function SESCantidadesNoConvencionalesWizard({ estado, onConfirmarCantidad }) {
  const lineas = lineasCantidadNoConvencional(estado)

  return (
    <SESSection
      variant="executive"
      title="Cantidades que requieren interpretación"
      subtitle="Algunas cantidades informadas por el proveedor necesitan tu confirmación."
    >
      <div className="mx-auto max-w-4xl overflow-hidden rounded-lg border border-slate-200">
        {lineas.map((linea) => {
          const estadoLinea = estado.lineas[linea.numeroLinea]
          const packCompra = String(obtenerPackCompraEfectivo(estadoLinea) ?? '')
          const cantidadConfirmada = estadoLinea.resolucionCantidad?.estado === 'CONFIRMADA'
            ? String(estadoLinea.resolucionCantidad.cantidadSesConfirmada ?? '')
            : ''
          const packs = cantidadSesValida(cantidadConfirmada)
            ? packsDesdeUnidades(cantidadConfirmada, packCompra)
            : ''
          return (
            <div key={linea.numeroLinea} className="border-b border-slate-200 p-4 last:border-b-0">
              <p className="text-sm font-semibold text-slate-900">
                {linea.extraido.descripcion || 'Artículo sin descripción'}
              </p>
              {estadoLinea.seleccionado?.descripcion && (
                <p className="mt-0.5 text-xs text-slate-500">Artículo SES: {estadoLinea.seleccionado.descripcion}</p>
              )}
              <p className="mt-2 text-sm text-slate-700">
                1 pack contiene <strong>{packCompra}</strong> unidades. El proveedor informó{' '}
                <strong>{linea.extraido.cantidad}</strong>. ¿Qué cantidad representa?
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3">
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="number"
                    min="0.000001"
                    step="any"
                    inputMode="decimal"
                    value={cantidadConfirmada}
                    onChange={(event) => onConfirmarCantidad(linea.numeroLinea, event.target.value)}
                    className="w-28 rounded-md border border-slate-300 px-3 py-2 text-right outline-none focus:ring-2 focus:ring-blue-200"
                    aria-label={`Unidades representadas por ${linea.extraido.descripcion || 'artículo'}`}
                  />
                  <span>unidades del artículo</span>
                </label>
                <span className="text-sm text-slate-400">o</span>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="number"
                    min="0.000001"
                    step="any"
                    inputMode="decimal"
                    value={packs}
                    onChange={(event) => onConfirmarCantidad(
                      linea.numeroLinea,
                      unidadesDesdePacks(event.target.value, packCompra),
                    )}
                    className="w-28 rounded-md border border-slate-300 px-3 py-2 text-right outline-none focus:ring-2 focus:ring-blue-200"
                    aria-label={`Packs representados por ${linea.extraido.descripcion || 'artículo'}`}
                  />
                  <span>packs</span>
                </label>
              </div>
              {cantidadSesValida(cantidadConfirmada) && packs && (
                <p className="mt-2 text-xs font-medium text-emerald-700">
                  Resultado: {cantidadConfirmada} unidades = {packs} packs de {packCompra}.
                </p>
              )}
            </div>
          )
        })}
      </div>
    </SESSection>
  )
}
