import { useState } from 'react'
import { Check, CircleHelp } from 'lucide-react'

import SESButton from '../ui/actions/SESButton.jsx'
import SESField from '../ui/forms/SESField.jsx'
import SESSelect from '../ui/forms/SESSelect.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import {
  etiquetaSemanticaColumnaDetalle,
  MAGNITUDES_TRIBUTO_LINEA,
  OPCIONES_SEMANTICA_COLUMNA_DETALLE,
  preguntasColumnasDetalle,
} from './revisionDocumentoComprasState.js'

const DESTINOS_TRIBUTARIOS = [
  ['IMP_INTERNO', 'Impuesto Interno'], ['ICL', 'ICL'], ['IDC', 'IDC'],
]
const ETIQUETAS_MAGNITUD = {
  UNITARIO_DOCUMENTAL: 'Por unidad impresa',
  UNITARIO_SES: 'Por cada unidad SES contenida en la presentación',
  TOTAL_LINEA: 'Por el total de la línea',
}

const semanticaVisibleEnEditor = (semantica) => (
  semantica === 'PRECIO_UNITARIO_FINAL' ? 'PRECIO_UNITARIO_LISTA' : semantica
)

export default function SESColumnasDetalleRevision({
  datos, overrides = {}, onCambiarSemantica, onCambiarTributo,
}) {
  const preguntas = preguntasColumnasDetalle(datos, overrides)
  const pendientes = preguntas.filter(
    (pregunta) => pregunta.requiereDecision && !pregunta.resuelta,
  )
  const resueltas = preguntas.filter((pregunta) => pregunta.resuelta)
  const propuestas = preguntas.filter(
    (pregunta) => !pregunta.requiereDecision && !pregunta.resuelta,
  )
  const [ordenColumnaEnEdicion, setOrdenColumnaEnEdicion] = useState(null)
  const [borrador, setBorrador] = useState('')

  const abrirEdicion = (pregunta) => {
    setOrdenColumnaEnEdicion(pregunta.ordenColumna)
    setBorrador(semanticaVisibleEnEditor(pregunta.sugerencia ?? pregunta.semantica ?? ''))
  }

  const cancelarEdicion = () => {
    setOrdenColumnaEnEdicion(null)
    setBorrador('')
  }

  const confirmarEdicion = (ordenColumna, semantica = borrador) => {
    onCambiarSemantica(ordenColumna, semantica)
    setOrdenColumnaEnEdicion(null)
    setBorrador('')
  }

  const editorTributo = (pregunta) => {
    if (pregunta.semantica !== 'TRIBUTO_LINEA') return null
    const decision = pregunta.decisionTributaria ?? {}
    const actualizar = (cambios) => onCambiarTributo(pregunta.ordenColumna, {
      destino: decision.destino ?? '',
      magnitud: decision.magnitud ?? null,
      ...cambios,
    })
    return (
      <div className="mt-3 grid gap-3 rounded-lg border border-blue-100 bg-blue-50 p-3 md:grid-cols-2">
        <SESField label="¿Qué tributo representa?">
          <SESSelect value={decision.destino ?? ''} onChange={(event) => actualizar({ destino: event.target.value })}>
            <option value="">Seleccioná un tributo…</option>
            {DESTINOS_TRIBUTARIOS.map(([valor, etiqueta]) => <option key={valor} value={valor}>{etiqueta}</option>)}
          </SESSelect>
        </SESField>
        <SESField label="¿Cómo está expresado?">
          <SESSelect value={decision.magnitud ?? ''} onChange={(event) => actualizar({ magnitud: event.target.value })}>
            <option value="">Seleccioná una magnitud…</option>
            {MAGNITUDES_TRIBUTO_LINEA.map((valor) => <option key={valor} value={valor}>{ETIQUETAS_MAGNITUD[valor]}</option>)}
          </SESSelect>
        </SESField>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-[960px]">
      <SESSection
        variant="executive"
        title="Interpretación del detalle"
        subtitle="SES propone las columnas claras. Confirmá solamente lo que necesita una decisión económica."
      >
        <p className="mb-4 rounded-lg border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-slate-700">
          Precio unitario significa importe por cada unidad facturada. No indica si incluye
          descuentos o impuestos ni representa todavía el costo unitario SES; esa composición se
          resuelve después en Precio de costo.
        </p>
        {preguntas.length === 0 ? (
          <p className="text-sm text-slate-600">
            Este documento fue procesado con una versión anterior y no posee información estructural de sus columnas.
          </p>
        ) : (
          <div className="space-y-4">
            {pendientes.map((pregunta) => (
              <div key={pregunta.ordenColumna} className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                <div className="flex items-start gap-3">
                  <CircleHelp className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-slate-900">Esta columna necesita revisión</p>
                    <p className="mt-1 text-sm text-slate-700">
                      <strong>{pregunta.encabezado}</strong>
                      {pregunta.valoresObservados.length > 0 && (
                        <> · Valores encontrados: <strong>{pregunta.valoresObservados.join(', ')}</strong></>
                      )}
                    </p>
                    <p className="mt-1 text-sm text-slate-700">¿Qué representa?</p>
                    {pregunta.mensajeSugerencia && <p className="mt-1 text-xs text-slate-600">{pregunta.mensajeSugerencia}</p>}
                    {ordenColumnaEnEdicion === pregunta.ordenColumna ? (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <SESSelect value={borrador} onChange={(event) => setBorrador(event.target.value)}>
                          <option value="">Seleccioná una opción…</option>
                          {OPCIONES_SEMANTICA_COLUMNA_DETALLE.map((opcion) => (
                            <option key={opcion.semantica} value={opcion.semantica}>{opcion.etiqueta}</option>
                          ))}
                        </SESSelect>
                        <SESButton size="sm" disabled={!borrador} onClick={() => confirmarEdicion(pregunta.ordenColumna)}>Confirmar</SESButton>
                        <SESButton size="sm" variant="secondary" onClick={cancelarEdicion}>Cancelar</SESButton>
                      </div>
                    ) : (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {pregunta.semantica && !pregunta.sugerencia && (
                          <SESButton size="sm" onClick={() => confirmarEdicion(
                            pregunta.ordenColumna,
                            pregunta.semantica,
                          )}>
                            Aceptar {etiquetaSemanticaColumnaDetalle(pregunta.semantica)}
                          </SESButton>
                        )}
                        {pregunta.sugerencia && (
                          <SESButton size="sm" onClick={() => confirmarEdicion(pregunta.ordenColumna, pregunta.sugerencia)}>
                            Es IVA {pregunta.valoresObservados[0]} %
                          </SESButton>
                        )}
                        <SESButton size="sm" variant="secondary" onClick={() => abrirEdicion(pregunta)}>Ver opciones</SESButton>
                      </div>
                    )}
                    {editorTributo(pregunta)}
                  </div>
                </div>
              </div>
            ))}

            {propuestas.length > 0 && (
              <div className="overflow-hidden rounded-lg border border-slate-200">
                <div className="bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Propuestas OCR — no confirmadas
                </div>
                {propuestas.map((pregunta) => (
                  <div key={pregunta.ordenColumna} className="flex items-center justify-between gap-4 border-t border-slate-100 px-4 py-2.5 text-sm">
                    <span className="font-medium text-slate-900">{pregunta.encabezado}</span>
                    {ordenColumnaEnEdicion === pregunta.ordenColumna ? (
                      <div className="ml-auto flex flex-wrap items-center gap-2">
                        <SESSelect value={borrador} onChange={(event) => setBorrador(event.target.value)}>
                          {OPCIONES_SEMANTICA_COLUMNA_DETALLE.map((opcion) => (
                            <option key={opcion.semantica} value={opcion.semantica}>{opcion.etiqueta}</option>
                          ))}
                        </SESSelect>
                        <SESButton size="sm" onClick={() => confirmarEdicion(pregunta.ordenColumna)}>Confirmar</SESButton>
                        <SESButton size="sm" variant="secondary" onClick={cancelarEdicion}>Cancelar</SESButton>
                      </div>
                    ) : (
                      <>
                        <span className="ml-auto text-slate-600">
                          Propuesta: {etiquetaSemanticaColumnaDetalle(pregunta.semantica)}
                        </span>
                        <SESButton size="sm" variant="secondary" onClick={() => abrirEdicion(pregunta)}>Cambiar</SESButton>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}

            {resueltas.length > 0 && (
              <div className="overflow-hidden rounded-lg border border-slate-200">
                <div className="bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Columnas confirmadas</div>
                {resueltas.map((pregunta) => (
                <div key={pregunta.ordenColumna} className="flex items-center justify-between gap-4 border-t border-slate-100 px-4 py-2.5 text-sm">
                  <span className="font-medium text-slate-900">{pregunta.encabezado}</span>
                  {ordenColumnaEnEdicion === pregunta.ordenColumna ? (
                    <div className="ml-auto flex flex-wrap items-center gap-2">
                      <SESSelect value={borrador} onChange={(event) => setBorrador(event.target.value)}>
                        {OPCIONES_SEMANTICA_COLUMNA_DETALLE.map((opcion) => (
                          <option key={opcion.semantica} value={opcion.semantica}>{opcion.etiqueta}</option>
                        ))}
                      </SESSelect>
                      <SESButton size="sm" onClick={() => confirmarEdicion(pregunta.ordenColumna)}>Confirmar</SESButton>
                      <SESButton size="sm" variant="secondary" onClick={cancelarEdicion}>Cancelar</SESButton>
                    </div>
                  ) : (
                    <>
                      <span className="ml-auto flex items-center gap-1.5 text-slate-700">
                        <Check className="h-4 w-4 text-emerald-600" />
                        {etiquetaSemanticaColumnaDetalle(pregunta.semantica)}
                        {pregunta.aprendida && (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700" data-procedencia="PERFIL_LOCAL">
                            Perfil aprendido
                          </span>
                        )}
                      </span>
                      <SESButton size="sm" variant="secondary" onClick={() => abrirEdicion(pregunta)}>Cambiar</SESButton>
                    </>
                  )}
                  {editorTributo(pregunta)}
                </div>
                ))}
              </div>
            )}
          </div>
        )}
      </SESSection>
    </div>
  )
}
