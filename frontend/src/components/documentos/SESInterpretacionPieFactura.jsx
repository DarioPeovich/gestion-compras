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
const CLAVE_TOTAL_COMPROBANTE = 'ESTRUCTURAL:TOTAL_COMPROBANTE'

const importeVisible = (valor) => {
  if (valor == null || String(valor).trim() === '') return '—'
  const numero = Number(valor)
  return Number.isFinite(numero)
    ? numero.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 6 })
    : '—'
}

const importeMaterial = (valor) => !/^[-+]?0*(?:\.0*)?$/.test(String(valor ?? '').trim())

const valorSelectorPrincipal = (resolucion) => {
  if (resolucion?.tipoResolucion === 'INFORMACION_ADICIONAL') return 'INFORMACION_ADICIONAL'
  if (resolucion?.tipoResolucion === 'TRIBUTO_SES') return 'TRIBUTO_SES'
  if (resolucion?.tipoResolucion === 'ESTRUCTURAL' && resolucion.conceptoEstructural) {
    return `ESTRUCTURAL:${resolucion.conceptoEstructural}`
  }
  return ''
}

const resolucionCompleta = (resolucion) => resolucion?.tipoResolucion === 'ESTRUCTURAL'
  || resolucion?.tipoResolucion === 'INFORMACION_ADICIONAL'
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
  title = 'Interpretación del pie de factura',
  subtitle = 'Identificá cada total documental para conciliación; esta selección no vuelve a sumar importes de las líneas.',
  onChange,
}) {
  if (!Array.isArray(conceptos) || conceptos.length === 0) return null

  return (
    <SESSection
      variant="executive"
      title={title}
      subtitle={subtitle}
    >
      {(errorTributos || errorRolesTributarios) && (
        <p className="mb-4 text-sm text-red-600">
          {errorTributos || errorRolesTributarios}
        </p>
      )}
      <div className="mx-auto grid max-w-4xl gap-4">
        {conceptos.map((concepto) => {
          const resolucion = concepto.resolucion
          const esTotalFinal = concepto.claveConcepto === CLAVE_TOTAL_COMPROBANTE
          const totalConfirmado = resolucion?.tipoResolucion === 'ESTRUCTURAL'
            && resolucion.conceptoEstructural === 'TOTAL_COMPROBANTE'
          const importePendiente = concepto.importe == null
          const pendiente = esTotalFinal
            && (importePendiente || (importeMaterial(concepto.importe) && !totalConfirmado))
          const sinResolver = !esTotalFinal && importeMaterial(concepto.importe) && resolucion == null
          const tributoIncompleto = resolucion?.tipoResolucion === 'TRIBUTO_SES'
            && !resolucionCompleta(resolucion)
          const tributoPendiente = tributoIncompleto
            && !Number.isSafeInteger(resolucion?.tributoSesId)
          const rolPendiente = tributoIncompleto
            && !Number.isSafeInteger(resolucion?.tributosRolesID)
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
              {importePendiente && (
                <p className="mt-2 text-xs text-amber-700">
                  {concepto.valorObservado
                    ? `Importe observado: ${concepto.valorObservado}. ` : ''}
                  Corregí el importe desde “Revisar datos del documento” para continuar.
                </p>
              )}

              <div className="mt-4 grid gap-3">
                <SESField
                  label="¿Qué representa este valor?"
                  error={pendiente
                    ? (importePendiente
                        ? 'Falta confirmar el importe final.'
                        : 'Falta indicar qué representa.')
                    : ''}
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
                      if (valor === 'INFORMACION_ADICIONAL') {
                        onChange(concepto.claveConcepto, {
                          claveConcepto: concepto.claveConcepto,
                          tipoResolucion: 'INFORMACION_ADICIONAL',
                          conceptoEstructural: null,
                          tributoSesId: null,
                          tributosRolesID: null,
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
                    {OPCIONES_ESTRUCTURALES
                      .filter(([valor]) => valor !== 'TOTAL_COMPROBANTE' || esTotalFinal)
                      .map(([valor, etiqueta]) => (
                      <option key={valor} value={`ESTRUCTURAL:${valor}`}>{etiqueta}</option>
                      ))}
                    <option value="TRIBUTO_SES">Tributo SES</option>
                    <option value="INFORMACION_ADICIONAL">
                      Información adicional — no registrar
                    </option>
                  </SESSelect>
                </SESField>
                {sinResolver && <p className="text-xs text-slate-500">Sin resolver</p>}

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
