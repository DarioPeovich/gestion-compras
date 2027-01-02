// Acción de anular o revertir en un detalle de Comprobantes (documento 14, sección 29.7). La disponibilidad la informa el detalle y el backend
// la revalida al ejecutar. Un pedido sin respuesta se muestra aunque el detalle ya figure anulado, hasta resolverlo.
import { useState } from 'react'

import SESButton from '../../ui/actions/SESButton.jsx'
import SESSection from '../../ui/layout/SESSection.jsx'
import { nuevaOperacionId } from '../aplicaciones/aplicacionNotaCredito.js'
import { formatearFecha } from '../listado/listadoComprobantes.js'
import { mismoAlcance, obtenerAlcance } from '../../pagos/pedidoPendiente.js'
import { ACCIONES, CAUSAS, rutaAnulacion } from './anulacion.js'
import DialogoAnulacion from './DialogoAnulacion.jsx'
import useAnulacion from './useAnulacion.js'

const aviso = 'rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900'

function PedidoSinConfirmar({ anulacion }) {
  const { fase, pedido, enviando, verificar, reintentar } = anulacion
  if (fase === 'verificando') return <p role="status" className="p-4 text-center text-sm text-slate-500">Verificando la sesión…</p>
  if (fase === 'sin-identidad') {
    return (
      <div role="alert" className="mb-4 flex flex-col items-center gap-3 p-4 text-sm text-red-700">
        <p>No se pudo verificar la sesión para recuperar un pedido pendiente.</p>
        <SESButton variant="secondary" onClick={verificar}>Reintentar</SESButton>
      </div>
    )
  }
  const cuerpo = JSON.parse(pedido.cuerpo)
  return (
    <SESSection title="Registro sin confirmar" className="mb-4">
      <p role="alert" className={`${aviso} font-medium`}>Todavía no pudimos confirmar si la operación quedó registrada</p>
      {anulacion.aviso && <p className="mt-2 text-sm text-red-700">{anulacion.aviso}</p>}
      <p className="my-3 text-sm text-slate-700">
        {pedido.resumen} · Fecha {formatearFecha(cuerpo.fecha)} · {cuerpo.motivo}
        {cuerpo.tipo ? ` · ${CAUSAS.find((c) => c.valor === cuerpo.tipo)?.nombre}` : ''}
      </p>
      <p className="mb-3 text-sm text-slate-600">Reintentar envía el mismo pedido: si ya se había registrado, no se duplica.</p>
      <SESButton disabled={enviando} onClick={reintentar}>{enviando ? 'Reintentando…' : 'Reintentar registro'}</SESButton>
    </SESSection>
  )
}

export default function AccionAnulacion({ tipo, pagoId = null, confirmacionId = null, accion, alcanceDetalle, descripcion, fechaMinima, onActualizar, onInvalidar }) {
  const ruta = rutaAnulacion({ pagoId, confirmacionId })
  const anulacion = useAnulacion({ ruta, alcanceDetalle, onRegistrada: onActualizar, onInvalidar })
  // El pedido queda ligado al contexto que autenticó el detalle, no a uno nuevo al abrir el diálogo.
  const [dialogo, setDialogo] = useState(null)

  if (anulacion.fase !== 'libre') return <PedidoSinConfirmar anulacion={anulacion} />

  const abrir = async () => {
    try {
      const actual = await obtenerAlcance()
      if (!mismoAlcance(alcanceDetalle, actual)) return onInvalidar()
      setDialogo({ abierto: true })
    } catch {
      setDialogo({ error: 'No se pudo verificar la sesión. Vuelva a intentarlo.' })
    }
  }
  // Tras un rechazo, al cerrar se recarga el detalle para mostrar lo vigente.
  const cerrar = () => {
    setDialogo(null)
    if (anulacion.rechazado) onActualizar()
  }
  const confirmar = (datos) => anulacion.registrar({
    cuerpo: JSON.stringify({ operacionId: nuevaOperacionId(), ...datos }),
    alcance: alcanceDetalle, acto: { pagoId, confirmacionId }, resumen: `${ACCIONES[tipo]} · ${descripcion}`,
  })

  // Un rechazo al reintentar se informa aunque el detalle ya no ofrezca la acción.
  if (!accion) return anulacion.aviso ? <p role="alert" className={`mb-4 ${aviso}`}>{anulacion.aviso}</p> : null
  if (accion.bloqueo) return <p role="note" className={`mb-4 ${aviso}`}>{ACCIONES[tipo]}: {accion.bloqueo}</p>
  return (
    <div className="mb-4 flex flex-col items-end gap-2">
      <SESButton variant="danger" onClick={abrir}>{ACCIONES[tipo]}</SESButton>
      {dialogo?.error && <p role="alert" className={aviso}>{dialogo.error}</p>}
      {!dialogo && anulacion.aviso && <p role="alert" className={aviso}>{anulacion.aviso}</p>}
      {dialogo?.abierto && (
        <DialogoAnulacion
          tipo={tipo}
          conjunta={Boolean(confirmacionId)}
          descripcion={descripcion}
          fechaMinima={fechaMinima}
          restituciones={accion.restituciones}
          enviando={anulacion.enviando}
          aviso={anulacion.aviso}
          onCerrar={cerrar}
          onConfirmar={confirmar}
        />
      )}
    </div>
  )
}
