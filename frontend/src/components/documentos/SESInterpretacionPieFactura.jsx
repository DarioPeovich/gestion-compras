import SESField from '../ui/forms/SESField.jsx'
import SESSelect from '../ui/forms/SESSelect.jsx'
import SESSection from '../ui/layout/SESSection.jsx'

const OPCIONES_ESTRUCTURALES = Object.freeze([
  ['NETO_GRAVADO', 'Neto gravado'],
  ['NETO_NO_GRAVADO', 'Neto no gravado'],
  ['EXENTO', 'Exento'],
  ['IVA_TOTAL', 'IVA total'],
  ['TOTAL_COMPROBANTE', 'Total comprobante'],
])

const ETIQUETAS_ESTRUCTURALES = Object.fromEntries(OPCIONES_ESTRUCTURALES)

const importeVisible = (valor) => {
  const numero = Number(valor)
  return Number.isFinite(numero)
    ? numero.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 6 })
    : '—'
}

const importeMaterial = (valor) => !/^[-+]?0*(?:\.0*)?$/.test(String(valor ?? '').trim())

const valorSelectorPrincipal = (resolucion) => {
  if (resolucion?.tipoResolucion === 'TRIBUTO_SES') return 'TRIBUTO_SES'
  if (resolucion?.tipoResolucion === 'ESTRUCTURAL' && resolucion.conceptoEstructural) {
    return `ESTRUCTURAL:${resolucion.conceptoEstructural}`
  }
  return ''
}

const resolucionCompleta = (resolucion) => resolucion?.tipoResolucion === 'ESTRUCTURAL'
  || (resolucion?.tipoResolucion === 'TRIBUTO_SES'
    && Number.isSafeInteger(resolucion.tributoSesId)
    && resolucion.tributoSesId > 0
    && Number.isSafeInteger(resolucion.tributosRolesID)
    && resolucion.tributosRolesID > 0)

export default function SESInterpretacionPieFactura({
  conceptos,
  tributos,
  rolesTributarios = [],
  cargandoTributos,
  cargandoRolesTributarios,
  errorTributos,
  errorRolesTributarios,
  disabled = false,
  onChange,
}) {
  if (!Array.isArray(conceptos) || conceptos.length === 0) return null

  return (
    <SESSection
      variant="executive"
      title="Interpretación del pie de factura"
      subtitle="Identificá cada total documental para conciliación; esta selección no vuelve a sumar importes de las líneas."
    >
      {(errorTributos || errorRolesTributarios) && (
        <p className="mb-4 text-sm text-red-600">
          {errorTributos || errorRolesTributarios}
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {conceptos.map((concepto) => {
          const resolucion = concepto.resolucion
          const pendiente = importeMaterial(concepto.importe) && !resolucionCompleta(resolucion)
          const tributoPendiente = pendiente && !Number.isSafeInteger(resolucion?.tributoSesId)
          const rolPendiente = pendiente && !Number.isSafeInteger(resolucion?.tributosRolesID)
          return (
            <article key={concepto.claveConcepto} className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="font-semibold text-slate-900">{concepto.etiqueta}</h3>
                  {concepto.descripcionObservada
                    && concepto.descripcionObservada !== concepto.etiqueta && (
                    <p className="text-xs text-slate-500">{concepto.descripcionObservada}</p>
                  )}
                </div>
                <p className="whitespace-nowrap text-sm font-semibold text-slate-900">
                  $ {importeVisible(concepto.importe)}
                </p>
              </div>

              {concepto.semanticaOcr && (
                <p className="mt-2 text-xs text-slate-500">
                  Propuesta documental: {ETIQUETAS_ESTRUCTURALES[concepto.semanticaOcr]}
                </p>
              )}

              <div className="mt-4 grid gap-3">
                <SESField
                  label="¿Qué representa este valor?"
                  error={pendiente ? 'Falta indicar qué representa.' : ''}
                >
                  <SESSelect
                    value={valorSelectorPrincipal(resolucion)}
                    disabled={disabled}
                    error={pendiente}
                    onChange={(evento) => {
                      const valor = evento.target.value
                      if (!valor) {
                        onChange(concepto.claveConcepto, null)
                        return
                      }
                      if (valor === 'TRIBUTO_SES') {
                        onChange(concepto.claveConcepto, {
                          claveConcepto: concepto.claveConcepto,
                          tipoResolucion: 'TRIBUTO_SES',
                          conceptoEstructural: null,
                          tributoSesId: resolucion?.tipoResolucion === 'TRIBUTO_SES'
                            ? resolucion.tributoSesId : null,
                          tributosRolesID: resolucion?.tipoResolucion === 'TRIBUTO_SES'
                            ? (resolucion.tributosRolesID ?? null) : null,
                        })
                        return
                      }
                      onChange(concepto.claveConcepto, {
                        claveConcepto: concepto.claveConcepto,
                        tipoResolucion: 'ESTRUCTURAL',
                        conceptoEstructural: valor.replace('ESTRUCTURAL:', ''),
                        tributoSesId: null,
                        tributosRolesID: null,
                      })
                    }}
                  >
                    <option value="">Seleccioná una opción...</option>
                    {OPCIONES_ESTRUCTURALES.map(([valor, etiqueta]) => (
                      <option key={valor} value={`ESTRUCTURAL:${valor}`}>{etiqueta}</option>
                    ))}
                    <option value="TRIBUTO_SES">Tributo SES</option>
                  </SESSelect>
                </SESField>

                {resolucion?.tipoResolucion === 'TRIBUTO_SES' && (
                  <SESField
                    label="Tributo SES"
                    error={errorTributos || (tributoPendiente ? 'Seleccioná un tributo.' : '')}
                  >
                    <SESSelect
                      value={resolucion.tributoSesId ?? ''}
                      disabled={disabled || cargandoTributos || Boolean(errorTributos)}
                      error={Boolean(errorTributos) || tributoPendiente}
                      onChange={(evento) => onChange(concepto.claveConcepto, {
                        ...resolucion,
                        tributoSesId: evento.target.value === ''
                          ? null : Number(evento.target.value),
                      })}
                    >
                      <option value="">
                        {cargandoTributos ? 'Cargando tributos...' : 'Seleccioná un tributo...'}
                      </option>
                      {tributos.map((tributo) => (
                        <option
                          key={tributo.tributosSubTablaID}
                          value={tributo.tributosSubTablaID}
                        >
                          {tributo.tributoNombreAbrev
                            ? `${tributo.tributoNombreAbrev} — ${tributo.tributoNombre}`
                            : tributo.tributoNombre}
                        </option>
                      ))}
                    </SESSelect>
                  </SESField>
                )}

                {resolucion?.tipoResolucion === 'TRIBUTO_SES' && (
                  <SESField
                    label="Rol tributario"
                    error={errorRolesTributarios || (rolPendiente ? 'Seleccioná un rol tributario.' : '')}
                  >
                    <SESSelect
                      value={resolucion.tributosRolesID ?? ''}
                      disabled={disabled || cargandoRolesTributarios || Boolean(errorRolesTributarios)}
                      error={Boolean(errorRolesTributarios) || rolPendiente}
                      onChange={(evento) => onChange(concepto.claveConcepto, {
                        ...resolucion,
                        tributosRolesID: evento.target.value === ''
                          ? null : Number(evento.target.value),
                      })}
                    >
                      <option value="">
                        {cargandoRolesTributarios
                          ? 'Cargando roles...' : 'Seleccioná un rol tributario...'}
                      </option>
                      {rolesTributarios.map((rol) => (
                        <option key={rol.tributosRolesID} value={rol.tributosRolesID}>
                          {rol.nombre}
                        </option>
                      ))}
                    </SESSelect>
                  </SESField>
                )}
              </div>
            </article>
          )
        })}
      </div>
    </SESSection>
  )
}
