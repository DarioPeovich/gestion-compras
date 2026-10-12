import SESCheckbox from '../ui/forms/SESCheckbox.jsx'
import {
  ETIQUETAS_CAMPO_PENDIENTE,
  ETIQUETAS_MOTIVO_PENDIENTE,
  itemsConPendientes,
  pendientesRenglonesYPie,
} from './nuevoComprobanteContingencia.js'

// Aviso persistente del ingreso que completa una revisión en CONTINGENCIA: qué falta completar y
// qué renglones o conceptos del pie no se pudieron precargar. Desaparece sólo al salir del ingreso.
export default function SESContingenciaIngreso({ advertencia, items, metadata, pendientesRevisados, onPendientesRevisados, error }) {
  const conPendientes = itemsConPendientes(items)
  const otros = pendientesRenglonesYPie(metadata)
  return (
    <section role="alert" className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
      <p className="font-semibold">Documento pendiente de completar en ingreso</p>
      <p>{advertencia}</p>
      {conPendientes.length > 0 ? (
        <div>
          <p className="font-medium">Datos por completar:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {conPendientes.map((item) => (
              <li key={item._uid}>
                {item.descripcion}: {item._pendientesContingencia.map((campo) => ETIQUETAS_CAMPO_PENDIENTE[campo] ?? campo).join(', ')}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="font-medium">Los datos de los ítems precargados están completos. Revisalos antes de registrar.</p>
      )}
      {otros.length > 0 && (
        <div className="space-y-2">
          <p className="font-medium">No se precargaron (agregalos o reflejalos en el pie si corresponde):</p>
          <ul className="list-disc space-y-0.5 pl-5">
            {otros.map((pendiente) => (
              <li key={pendiente.numeroLinea ?? pendiente.claveConcepto}>
                {ETIQUETAS_MOTIVO_PENDIENTE[pendiente.motivo] ?? pendiente.motivo}: {pendiente.descripcion}
                {pendiente.importeImpreso != null && ` · importe impreso ${pendiente.importeImpreso}`}
                {pendiente.importe != null && ` · importe ${pendiente.importe}`}
              </li>
            ))}
          </ul>
          <label className="flex items-center gap-2">
            <SESCheckbox checked={pendientesRevisados} onChange={(e) => onPendientesRevisados(e.target.checked)} />
            Revisé estos renglones y conceptos del pie
          </label>
        </div>
      )}
      {error && <p className="font-medium text-red-800">{error}</p>}
    </section>
  )
}
