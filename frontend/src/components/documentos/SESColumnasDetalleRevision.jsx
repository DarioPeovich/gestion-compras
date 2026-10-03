import { useState } from 'react'
import { Check, CircleHelp } from 'lucide-react'

import SESButton from '../ui/actions/SESButton.jsx'
import SESSelect from '../ui/forms/SESSelect.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import {
  etiquetaSemanticaColumnaDetalle,
  OPCIONES_SEMANTICA_COLUMNA_DETALLE,
  preguntasColumnasDetalle,
} from './revisionDocumentoComprasState.js'

export default function SESColumnasDetalleRevision({ datos, overrides = {}, onCambiarSemantica }) {
  const preguntas = preguntasColumnasDetalle(datos, overrides)
  const pendientes = preguntas.filter((pregunta) => !pregunta.resuelta)
  const resueltas = preguntas.filter((pregunta) => pregunta.resuelta)
  const [ordenColumnaEnEdicion, setOrdenColumnaEnEdicion] = useState(null)
  const [borrador, setBorrador] = useState('')

  const abrirEdicion = (pregunta) => {
    setOrdenColumnaEnEdicion(pregunta.ordenColumna)
    setBorrador(pregunta.sugerencia ?? pregunta.semantica ?? '')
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

  return (
    <div className="mx-auto max-w-[960px]">
      <SESSection
        variant="executive"
        title="Interpretación del detalle"
        subtitle="SES resolvió las columnas claras. Revisá solamente lo que necesita tu decisión."
      >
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
                        {pregunta.sugerencia && (
                          <SESButton size="sm" onClick={() => confirmarEdicion(pregunta.ordenColumna, pregunta.sugerencia)}>
                            Es IVA {pregunta.valoresObservados[0]} %
                          </SESButton>
                        )}
                        <SESButton size="sm" variant="secondary" onClick={() => abrirEdicion(pregunta)}>Otra interpretación</SESButton>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}

            <div className="overflow-hidden rounded-lg border border-slate-200">
              <div className="bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Columnas resueltas</div>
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
                      </span>
                      <SESButton size="sm" variant="secondary" onClick={() => abrirEdicion(pregunta)}>Cambiar</SESButton>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </SESSection>
    </div>
  )
}
