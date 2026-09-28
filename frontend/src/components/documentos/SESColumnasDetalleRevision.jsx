import { useState } from 'react'
import { Check } from 'lucide-react'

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
  const [ordenColumnaEnEdicion, setOrdenColumnaEnEdicion] = useState(null)
  const [borrador, setBorrador] = useState('')

  const abrirEdicion = (pregunta) => {
    setOrdenColumnaEnEdicion(pregunta.ordenColumna)
    setBorrador(pregunta.semantica ?? '')
  }

  // Cancelar nunca toca la decisión guardada: la interpretación anterior (resuelta o pendiente)
  // queda intacta.
  const cancelarEdicion = () => {
    setOrdenColumnaEnEdicion(null)
    setBorrador('')
  }

  const confirmarEdicion = (ordenColumna) => {
    onCambiarSemantica(ordenColumna, borrador)
    setOrdenColumnaEnEdicion(null)
    setBorrador('')
  }

  // Aceptar reutiliza exactamente el mismo canal que Cambiar (mismo estado local, sin backend):
  // la única diferencia es que el valor que se confirma es el que ya propuso OCR, sin abrir el
  // selector.
  const aceptarPropuesta = (pregunta) => onCambiarSemantica(pregunta.ordenColumna, pregunta.semantica)

  return (
    <div className="mx-auto max-w-[960px]">
    <SESSection
      variant="executive"
      title="¿Me ayudás a interpretar las columnas del detalle del comprobante?"
    >
      {preguntas.length === 0 ? (
        <p className="text-sm text-slate-600">
          Este documento fue procesado con una versión anterior y no posee información
          estructural de sus columnas.
        </p>
      ) : (
        <div>
          <p className="text-sm font-medium text-slate-700">¿Qué interpretás para:</p>
          <div className="mt-3 overflow-hidden rounded-lg border border-slate-200">
            {/* Cuarta columna (auto) dedicada a "Cambiar": puramente visual, no agrega ninguna
                columna de negocio ni encabezado — sólo le da una posición horizontal estable,
                independiente del largo de la interpretación. */}
            <div className="grid grid-cols-[1fr_1fr_auto_auto] gap-x-4 bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <span>En comprobante</span>
              <span>Interpretación SES</span>
              <span />
              <span />
            </div>
            {preguntas.map((pregunta) => (
              <div
                key={pregunta.ordenColumna}
                className="grid grid-cols-[1fr_1fr_auto_auto] items-center gap-x-4 border-t border-slate-100 px-4 py-2.5 text-sm"
              >
                <span className="font-medium text-slate-900">{pregunta.encabezado}</span>
                {ordenColumnaEnEdicion === pregunta.ordenColumna ? (
                  <div className="col-span-3 flex flex-wrap items-center gap-2">
                    <SESSelect
                      className="max-w-xs"
                      value={borrador}
                      onChange={(event) => setBorrador(event.target.value)}
                    >
                      <option value="">Seleccioná una opción…</option>
                      {OPCIONES_SEMANTICA_COLUMNA_DETALLE.map((opcion) => (
                        <option key={opcion.semantica} value={opcion.semantica}>{opcion.etiqueta}</option>
                      ))}
                    </SESSelect>
                    <SESButton
                      size="sm"
                      disabled={borrador === ''}
                      onClick={() => confirmarEdicion(pregunta.ordenColumna)}
                    >
                      Confirmar
                    </SESButton>
                    <SESButton size="sm" variant="secondary" onClick={cancelarEdicion}>
                      Cancelar
                    </SESButton>
                  </div>
                ) : pregunta.semantica === null ? (
                  <>
                    <span className="text-amber-700">Pendiente</span>
                    <span />
                    <SESButton size="sm" onClick={() => abrirEdicion(pregunta)}>
                      Indicar qué representa
                    </SESButton>
                  </>
                ) : pregunta.aceptada || pregunta.aprendida ? (
                  <>
                    <span className="flex items-center gap-1.5 text-slate-800">
                      <Check className="h-4 w-4 text-emerald-600" />
                      {etiquetaSemanticaColumnaDetalle(pregunta.semantica)}
                    </span>
                    {/* Misma columna de "Cambiar" que en la propuesta pendiente: conserva la
                        posición horizontal al aceptar, sin salto visual. */}
                    <SESButton size="sm" variant="secondary" onClick={() => abrirEdicion(pregunta)}>
                      Cambiar
                    </SESButton>
                    <span />
                  </>
                ) : (
                  <>
                    {/* Aceptar sigue siendo la acción principal de la fila, en su columna de
                        siempre. Cambiar vive en su propia columna (puramente visual) para que
                        todas las filas queden encolumnadas, sin depender del largo del texto de
                        la interpretación. */}
                    <span className="text-slate-700">
                      {etiquetaSemanticaColumnaDetalle(pregunta.semantica)}
                    </span>
                    <SESButton size="sm" variant="secondary" onClick={() => abrirEdicion(pregunta)}>
                      Cambiar
                    </SESButton>
                    <SESButton size="sm" onClick={() => aceptarPropuesta(pregunta)}>
                      Aceptar
                    </SESButton>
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
