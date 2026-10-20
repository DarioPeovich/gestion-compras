import SESButton from '../ui/actions/SESButton.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import {
  cantidadDocumentoVisible,
  cantidadSesValida,
  obtenerPackCompraEfectivo,
  obtenerResolucionPresentacionEfectiva,
  RESOLUCION_PRESENTACION_ORIGENES,
} from './revisionDocumentoComprasState.js'

const precioImpreso = (datos, linea) => {
  const candidatas = (datos.estructuraColumnasDetalle ?? []).filter((columna) => (
    ['PRECIO_UNITARIO_LISTA', 'PRECIO_UNITARIO_FINAL'].includes(columna.semantica)
  ))
  if (candidatas.length !== 1) return null
  return linea.extraido?.valoresColumnasDetalleObservados
    ?.find((valor) => valor.ordenColumna === candidatas[0].ordenColumna)?.valorObservado ?? null
}

const cantidadSesVisible = (estadoLinea) => (
  cantidadDocumentoVisible(
    estadoLinea?.resolucionCantidad?.cantidadSesConfirmada
    ?? estadoLinea?.resolucionCantidad?.cantidadSesPropuesta,
  )
)

const origenPresentacionVisible = (origen) => ({
  [RESOLUCION_PRESENTACION_ORIGENES.COLUMNA_DOCUMENTO]: 'columna del documento',
  [RESOLUCION_PRESENTACION_ORIGENES.MAESTRO_PROVEEDOR_ARTICULO]: 'maestro proveedor-artículo',
  [RESOLUCION_PRESENTACION_ORIGENES.OPERADOR]: 'operador',
}[origen] ?? 'pendiente')

const SelectorSemantica = ({ valor, onCambiar }) => (
  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
    <p className="font-semibold text-slate-900">¿Qué representa la Cantidad impresa?</p>
    <div className="mt-3 flex flex-wrap gap-2">
      {[
        ['UNIDADES', 'Unidades'],
        ['PRESENTACION', 'Presentación (Pack)'],
        ['OTRA', 'Otra forma de expresar la cantidad'],
      ].map(([opcion, etiqueta]) => (
        <SESButton
          key={opcion}
          size="sm"
          variant={valor === opcion ? 'primary' : 'secondary'}
          onClick={() => onCambiar(opcion)}
        >
          {etiqueta}
        </SESButton>
      ))}
    </div>
  </div>
)

const VistaLegacy = ({ articulos, lineas, onCambiarPackCompra }) => (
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
          <p className="text-sm font-semibold text-slate-900">
            {linea.extraido.descripcion || 'Artículo sin descripción'}
          </p>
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
            />
            <span>unidades</span>
          </label>
        </div>
      )
    })}
  </div>
)

export default function SESComposicionArticulosWizard({
  datos,
  lineas,
  resolucionCantidadDocumento,
  onCambiarSemantica,
  onCambiarPackCompra,
  onAceptarPresentacionMaestro,
  onCambiarPresentacion,
  onConfirmarCantidad,
}) {
  const articulos = datos.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO')
  const legacy = resolucionCantidadDocumento != null
    && resolucionCantidadDocumento.version !== 2
    && resolucionCantidadDocumento.origen !== 'DEFAULT_PROVEEDOR'

  return (
    <SESSection
      variant="executive"
      title={legacy ? 'Presentación de cada artículo' : 'Cantidad y Presentación (Pack)'}
      subtitle={legacy
        ? 'Se conserva la interpretación histórica de este documento.'
        : 'Interpretá la Cantidad impresa y verificá el resultado final en unidades SES.'}
    >
      <div className="mx-auto max-w-4xl space-y-4">
        {legacy ? (
          <VistaLegacy
            articulos={articulos}
            lineas={lineas}
            onCambiarPackCompra={onCambiarPackCompra}
          />
        ) : (
          <>
            <SelectorSemantica
              valor={resolucionCantidadDocumento?.semanticaCantidad ?? ''}
              onCambiar={onCambiarSemantica}
            />
            {/* Trazabilidad: la interpretación la aportó el perfil aprendido (no es una decisión del operador). */}
            {resolucionCantidadDocumento?.origen === 'PERFIL_LOCAL' && (
              <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status" data-procedencia="PERFIL_LOCAL">
                Cantidad cargada desde el perfil aprendido del proveedor. Revisala y seguí con el botón Siguiente.
              </p>
            )}
            {resolucionCantidadDocumento?.semanticaCantidad && (
              <div className="overflow-hidden rounded-lg border border-slate-200">
                {articulos.map((linea) => {
                  const estadoLinea = lineas[linea.numeroLinea]
                  const presentacion = obtenerResolucionPresentacionEfectiva({
                    lineaDocumento: linea,
                    estadoLinea,
                    resolucionCantidadDocumento,
                  })
                  const otra = resolucionCantidadDocumento.semanticaCantidad === 'OTRA'
                  const precio = precioImpreso(datos, linea)
                  return (
                    <div key={linea.numeroLinea} className="border-b border-slate-200 p-4 last:border-b-0">
                      <p className="text-sm font-semibold text-slate-900">
                        {linea.extraido.descripcion || 'Artículo sin descripción'}
                      </p>
                      <p className="mt-1 text-xs text-slate-600">
                        Impreso: Cantidad <strong>{cantidadDocumentoVisible(linea.extraido.cantidad)}</strong>
                        {presentacion?.unidadesPorPresentacion && (
                          <> · Presentación (Pack) <strong>{cantidadDocumentoVisible(
                            presentacion.unidadesPorPresentacion,
                          )}</strong></>
                        )}
                        {precio != null && <> · Precio impreso <strong>{precio}</strong></>}
                      </p>

                      {presentacion?.estado === 'PROPUESTA' && (
                        <div className="mt-3 space-y-2 text-sm text-amber-900">
                          <div className="flex flex-wrap items-center gap-2">
                            <span>
                              El maestro propone {cantidadDocumentoVisible(
                                presentacion.unidadesPorPresentacion,
                              )} unidades por Presentación (Pack).
                            </span>
                            <SESButton size="sm" onClick={() => onAceptarPresentacionMaestro(linea.numeroLinea)}>
                              Usar en esta factura
                            </SESButton>
                          </div>
                          <label className="flex flex-wrap items-center gap-2 text-slate-700">
                            <span>O ingresar otro valor para esta factura</span>
                            <input
                              type="number"
                              min="0.000001"
                              step="any"
                              inputMode="decimal"
                              value={estadoLinea?.resolucionPresentacion?.unidadesPorPresentacion ?? ''}
                              onChange={(event) => onCambiarPresentacion(
                                linea.numeroLinea, event.target.value,
                              )}
                              className="w-28 rounded-md border border-amber-400 bg-amber-50 px-3 py-2 text-right font-semibold"
                            />
                          </label>
                        </div>
                      )}
                      {resolucionCantidadDocumento.semanticaCantidad === 'PRESENTACION'
                        && presentacion?.estado === 'AMBIGUA' && (
                        <label className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-700">
                          <span>Unidades por Presentación (Pack)</span>
                          <input
                            type="number"
                            min="0.000001"
                            step="any"
                            inputMode="decimal"
                            value={estadoLinea?.resolucionPresentacion?.unidadesPorPresentacion ?? ''}
                            onChange={(event) => onCambiarPresentacion(
                              linea.numeroLinea, event.target.value,
                            )}
                            className="w-28 rounded-md border border-amber-400 bg-amber-50 px-3 py-2 text-right font-semibold"
                          />
                        </label>
                      )}
                      {otra && (
                        <label className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-700">
                          <span>Cantidad SES</span>
                          <input
                            type="number"
                            min="0.000001"
                            step="any"
                            inputMode="decimal"
                            value={estadoLinea?.resolucionCantidad?.cantidadSesConfirmada ?? ''}
                            onChange={(event) => onConfirmarCantidad(
                              linea.numeroLinea, event.target.value,
                            )}
                            className="w-28 rounded-md border border-amber-400 bg-amber-50 px-3 py-2 text-right font-semibold"
                          />
                        </label>
                      )}

                      <p className="mt-3 text-sm text-slate-800">
                        SES: <strong>{cantidadSesVisible(estadoLinea)} unidades</strong>
                        {presentacion?.estado === 'CONFIRMADA' && (
                          <span className="ml-2 text-xs text-slate-500">
                            Presentación desde {origenPresentacionVisible(presentacion.origen)}
                          </span>
                        )}
                      </p>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>
    </SESSection>
  )
}
