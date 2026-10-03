import SESSection from '../ui/layout/SESSection.jsx'
import {
  cantidadSesValida,
  obtenerPackCompraEfectivo,
} from './revisionDocumentoComprasState.js'

export default function SESComposicionArticulosWizard({ datos, lineas, onCambiarPackCompra }) {
  const articulos = datos.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO')

  return (
    <SESSection
      variant="executive"
      title="Presentación de cada artículo"
      subtitle="Indicá cuántas unidades contiene la presentación facturada de cada artículo."
    >
      <div className="mx-auto max-w-3xl">
        <p className="mb-1 text-sm text-slate-600">
          Usá 1 cuando el proveedor factura unidades individuales. Para cajas, packs o bultos,
          indicá la cantidad de unidades que contiene cada presentación.
        </p>
        <p className="mb-4 text-xs text-slate-500">
          Los valores aprendidos para este proveedor aparecen precargados.
        </p>

        <div className="overflow-hidden rounded-lg border border-slate-200">
          {articulos.map((linea) => {
            const estadoLinea = lineas[linea.numeroLinea]
            const packCompra = String(obtenerPackCompraEfectivo(estadoLinea) ?? '')
            const valido = cantidadSesValida(packCompra)
            return (
              <div
                key={linea.numeroLinea}
                className="grid gap-3 border-b border-slate-200 px-4 py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">
                    {linea.extraido.descripcion || 'Artículo sin descripción'}
                  </p>
                  {estadoLinea?.seleccionado?.descripcion && (
                    <p className="mt-0.5 text-xs text-slate-500">
                      Artículo SES: {estadoLinea.seleccionado.descripcion}
                    </p>
                  )}
                </div>

                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <span>1 presentación contiene</span>
                  <input
                    type="number"
                    min="0.000001"
                    step="any"
                    inputMode="decimal"
                    value={packCompra}
                    onChange={(event) => onCambiarPackCompra(linea.numeroLinea, event.target.value)}
                    className={`w-24 rounded-md border px-3 py-2 text-right font-semibold outline-none focus:ring-2 focus:ring-blue-200 ${
                      valido ? 'border-slate-300' : 'border-amber-400 bg-amber-50'
                    }`}
                    aria-label={`Unidades por presentación de ${linea.extraido.descripcion || 'artículo'}`}
                  />
                  <span>unidades</span>
                </label>
              </div>
            )
          })}
        </div>
      </div>
    </SESSection>
  )
}
