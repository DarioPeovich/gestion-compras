import { useState } from 'react'

import SESButton from '../ui/actions/SESButton.jsx'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import { resumenContingencia } from './contingenciaRevisionEstado.js'

const valor = (texto) => {
  const numero = Number(texto)
  return Number.isFinite(numero)
    ? numero.toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 6 })
    : String(texto ?? '—')
}

// Salida CONTINGENCIA: el operador decide continuar en NuevoComprobante sin completar la
// interpretación económica. Disponible con o sin IA; nunca se activa sola.
export default function SESContinuarContingencia({ estado, motivoBloqueo, enviando, onContinuar }) {
  const [abierto, setAbierto] = useState(false)
  const resumen = resumenContingencia(estado)
  return (
    <SESSection title="Continuar sin completar la interpretación">
      <div className="space-y-3 text-sm text-slate-700">
        <p>
          Si la interpretación económica no puede completarse aquí, podés continuar en el ingreso del
          comprobante y completar allí las cantidades, los costos y los impuestos pendientes.
        </p>
        <SESButton variant="secondary" disabled={motivoBloqueo != null || enviando} onClick={() => setAbierto(true)}>
          {enviando ? 'Enviando…' : 'Continuar en NuevoComprobante'}
        </SESButton>
        {motivoBloqueo && <p className="text-slate-600">{motivoBloqueo}</p>}
      </div>
      <SESConfirmDialog
        open={abierto}
        title="Continuar en NuevoComprobante"
        message={(
          <div className="space-y-2 text-left text-sm">
            <p>La interpretación económica de este documento quedará incompleta. Se conservan el tipo, el
              proveedor, la asociación de artículos y las cantidades ya confirmadas.</p>
            {resumen.conCantidad.length > 0 && (
              <p>Cantidades confirmadas: {resumen.conCantidad.map((fila) => `${fila.descripcion} (${valor(fila.cantidadSes)})`).join(', ')}.</p>
            )}
            {resumen.sinCantidad.length > 0 && (
              <p>Sin cantidad confirmada: {resumen.sinCantidad.map((fila) => fila.descripcion).join(', ')}.</p>
            )}
            <p>Quedan pendientes los costos y los impuestos de línea de {resumen.articulos === 1 ? 'el artículo' : `los ${resumen.articulos} artículos`}.</p>
            {resumen.renglonesPendientes.length > 0 && (
              <p>Renglones a resolver en el ingreso (conceptos o descuentos): {resumen.renglonesPendientes.map((fila) => fila.descripcion).join(', ')}.</p>
            )}
            {resumen.piePendiente.length > 0 && (
              <p>Conceptos del pie sin resolver: {resumen.piePendiente.length}.</p>
            )}
            <p>No se actualizarán costos automáticamente. Deberás completar y revisar el comprobante antes de registrarlo.</p>
          </div>
        )}
        confirmLabel="Continuar en NuevoComprobante"
        cancelLabel="Seguir revisando"
        onConfirm={() => {
          setAbierto(false)
          onContinuar()
        }}
        onCancel={() => setAbierto(false)}
      />
    </SESSection>
  )
}
