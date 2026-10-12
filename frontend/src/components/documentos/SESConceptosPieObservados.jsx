import SESField from '../ui/forms/SESField.jsx'
import SESSelect from '../ui/forms/SESSelect.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import { VINCULO_PIE_INFORMACION_ADICIONAL } from './revisionDocumentoComprasState.js'

const ETIQUETAS_ESTRUCTURALES = Object.freeze({
  NETO_GRAVADO: 'Neto gravado',
  NETO_NO_GRAVADO: 'Neto no gravado',
  EXENTO: 'Exento',
  IVA_TOTAL: 'IVA total',
  TOTAL_COMPROBANTE: 'Total comprobante',
})

const importeVisible = (valor) => {
  const numero = Number(valor)
  return Number.isFinite(numero)
    ? numero.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 6 })
    : '—'
}

const etiquetaConcepto = (concepto) => {
  const estructural = concepto.claveConcepto.startsWith('ESTRUCTURAL:')
    ? ETIQUETAS_ESTRUCTURALES[concepto.claveConcepto.slice('ESTRUCTURAL:'.length)]
    : null
  return estructural ?? concepto.etiqueta
}

// Cada importe impreso en el pie se vincula con el concepto de Review que lo representa (o se
// declara información adicional). La propuesta documental sólo aparece cuando es inequívoca.
export default function SESConceptosPieObservados({
  preguntas,
  conceptos,
  disabled = false,
  onChange,
}) {
  if (!Array.isArray(preguntas) || preguntas.length === 0) return null

  return (
    <SESSection
      variant="executive"
      title="Conceptos impresos en el pie"
      subtitle="Indicá a qué concepto corresponde cada importe impreso. SES propone la correspondencia sólo cuando es inequívoca."
    >
      <div className="mx-auto grid max-w-4xl gap-4">
        {preguntas.map((pregunta) => {
          const sinEtiqueta = pregunta.etiquetaObservada == null
          const vinculoSinResolver = pregunta.vinculo != null && pregunta.clasificacion == null
          const error = sinEtiqueta
            ? 'Completá la etiqueta desde “Revisar datos del documento”.'
            : pregunta.vinculo == null
              ? 'Indicá a qué concepto corresponde.'
              : vinculoSinResolver ? 'Resolvé primero el concepto vinculado.' : ''
          return (
            <article key={pregunta.orden} className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-start justify-between gap-4">
                <h3 className="font-semibold text-slate-900">
                  {pregunta.etiquetaObservada ?? 'Concepto sin etiqueta'}
                </h3>
                <p className="whitespace-nowrap text-sm font-semibold text-slate-900">
                  $ {importeVisible(pregunta.valorDecimal)}
                </p>
              </div>
              {pregunta.propuesta != null && !pregunta.decidida && (
                <p className="mt-2 text-xs text-slate-500">Propuesta documental</p>
              )}
              <div className="mt-4">
                <SESField label="¿A qué corresponde este importe?" error={error}>
                  <SESSelect
                    value={pregunta.vinculo ?? ''}
                    disabled={disabled || sinEtiqueta}
                    error={Boolean(error)}
                    onChange={(evento) => onChange(pregunta.orden, evento.target.value || null)}
                  >
                    <option value="">Seleccioná una opción...</option>
                    {conceptos.map((concepto) => (
                      <option key={concepto.claveConcepto} value={concepto.claveConcepto}>
                        {etiquetaConcepto(concepto)}
                      </option>
                    ))}
                    <option value={VINCULO_PIE_INFORMACION_ADICIONAL}>
                      Información adicional — no registrar
                    </option>
                  </SESSelect>
                </SESField>
              </div>
            </article>
          )
        })}
      </div>
    </SESSection>
  )
}
