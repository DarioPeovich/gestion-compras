import { useState } from 'react'
import { revertirAplicacionNotaCredito } from '../../../services/aplicacionNotasCreditoService.js'
import SESButton from '../../ui/actions/SESButton'
import SESDatePicker from '../../ui/forms/SESDatePicker'
import SESField from '../../ui/forms/SESField'
import SESInput from '../../ui/forms/SESInput'
import { formatearMonto, rotuloComprobante } from '../detalle/detalleComprobante.js'
import { crearIdentidades, errorDeFecha, hoy, mensajeDeRechazo } from './aplicacionNotaCredito.js'
import VentanaAplicacion from './VentanaAplicacion.jsx'

export default function DialogoRevertirAplicacion({ notaId, aplicacion, onCerrar, onRevertida }) {
  const [motivo, setMotivo] = useState('')
  const [fecha, setFecha] = useState(() => hoy())
  const [aviso, setAviso] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const [identidad] = useState(() => crearIdentidades())
  const errorFecha = errorDeFecha(fecha, aplicacion.fecha)

  const confirmar = async () => {
    const pedido = { fecha, motivo: motivo.trim() }
    setEnviando(true)
    setAviso(null)
    try {
      await revertirAplicacionNotaCredito(notaId, aplicacion.id, { ...pedido, operacionId: identidad(pedido) })
      onRevertida()
    } catch (error) {
      setAviso(mensajeDeRechazo(error))
      setEnviando(false)
    }
  }

  return (
    <VentanaAplicacion
      titulo="Revertir aplicación"
      onCerrar={onCerrar}
      ocupado={enviando}
      acciones={(
        <>
          <SESButton variant="secondary" onClick={onCerrar} disabled={enviando}>Cancelar</SESButton>
          <SESButton variant="danger" onClick={confirmar} disabled={enviando || !motivo.trim() || Boolean(errorFecha)}>
            {enviando ? 'Revirtiendo…' : 'Confirmar reversión'}
          </SESButton>
        </>
      )}
    >
      <p className="text-sm text-slate-700">
        Se devolverán {formatearMonto(aplicacion.importe)} al crédito de la nota y al saldo de {rotuloComprobante(aplicacion.destino)}. La aplicación queda en el historial.
      </p>
      {aviso && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{aviso}</p>}
      <SESField label="Motivo" required>
        <SESInput value={motivo} maxLength={250} disabled={enviando} aria-label="Motivo" onChange={(e) => setMotivo(e.target.value)} />
      </SESField>
      <SESField label="Fecha efectiva" required error={errorFecha}>
        <SESDatePicker value={fecha} min={aplicacion.fecha} max={hoy()} disabled={enviando} aria-label="Fecha efectiva" onChange={(e) => setFecha(e.target.value)} />
      </SESField>
    </VentanaAplicacion>
  )
}
