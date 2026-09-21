import SESButton from '../ui/actions/SESButton.jsx'
import SESCheckbox from '../ui/forms/SESCheckbox.jsx'
import SESSection from '../ui/layout/SESSection.jsx'

const ETIQUETAS_SEMANTICA_CANTIDAD = Object.freeze({
  UNIDADES: 'Unidades',
  PACK: 'Packs o presentaciones de compra',
})

const mensajeOrigenSemanticaCantidad = (origen) => ({
  DEFAULT_PROVEEDOR: 'Según lo usual con este proveedor.',
  OPERADOR: 'Según lo indicaste.',
}[origen] ?? null)

export default function SESInterpretacionDocumento({
  resolucionCantidadDocumento,
  edicionCantidadAbierta,
  onCambiarSemanticaCantidad,
  onCambiarRecordarSemanticaCantidad,
  onAbrirEdicionCantidad,
  onCerrarEdicionCantidad,
}) {
  const tieneResolucion = resolucionCantidadDocumento != null
  const mostrarOpciones = !tieneResolucion || edicionCantidadAbierta === true

  return (
    <SESSection variant="executive" title="Interpretación" subtitle="Cómo está redactada esta factura">
      <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
        <p className="text-xs font-semibold uppercase text-slate-500">Cantidad de la factura</p>

        {mostrarOpciones ? (
          <div className="mt-2 space-y-3">
            <p className="text-sm font-medium text-slate-800">
              ¿Qué representa el valor de la columna Cantidad?
            </p>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              {Object.entries(ETIQUETAS_SEMANTICA_CANTIDAD).map(([valor, etiqueta]) => (
                <label key={valor} className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                  <input
                    type="radio"
                    name="semantica-cantidad-documento"
                    value={valor}
                    checked={resolucionCantidadDocumento?.semanticaCantidad === valor}
                    onChange={() => {
                      onCambiarSemanticaCantidad(valor)
                      onCerrarEdicionCantidad()
                    }}
                    className="h-4 w-4 border-slate-300 text-blue-600 focus:ring-2 focus:ring-blue-100"
                  />
                  {etiqueta}
                </label>
              ))}
            </div>
          </div>
        ) : (
          <div className="mt-2 space-y-1">
            <p className="text-sm text-slate-700">
              SES interpreta la cantidad como:{' '}
              <strong>{ETIQUETAS_SEMANTICA_CANTIDAD[resolucionCantidadDocumento.semanticaCantidad]}</strong>
            </p>
            {mensajeOrigenSemanticaCantidad(resolucionCantidadDocumento.origen) && (
              <p className="text-xs text-slate-500">
                {mensajeOrigenSemanticaCantidad(resolucionCantidadDocumento.origen)}
              </p>
            )}
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
          {!mostrarOpciones && (
            <SESButton size="sm" variant="secondary" onClick={onAbrirEdicionCantidad}>
              Cambiar
            </SESButton>
          )}
          {tieneResolucion && (
            <SESCheckbox
              label="Recordar esta interpretación para las próximas facturas de este proveedor"
              checked={resolucionCantidadDocumento?.guardarComoDefaultProveedor === true}
              onChange={(event) => onCambiarRecordarSemanticaCantidad(event.target.checked)}
            />
          )}
        </div>
      </div>
    </SESSection>
  )
}
