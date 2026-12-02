import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'

import NuevoComprobante from '../comprobantes/NuevoComprobante'
import SESButton from '../ui/actions/SESButton'
import { obtenerRevisionOperativa } from '../../services/matchingOperativoService.js'
import { prepararPrecargaLaboratorio2Comprobante } from '../../services/precargaLaboratorio2ComprobanteService.js'
import { aplicarDecisionesReviewLabo2 } from '../labo2/labo2ReviewEstado.js'
import { decisionesConfirmadasDeLaEjecucion, motivoIngresoBloqueado } from '../labo2/revisionLabo2Persistencia.js'
import AvisoReservaFactura from './AvisoReservaFactura'
import useReservaDocumento from './useReservaDocumento'

// Ingreso del circuito operativo: NuevoComprobante SIN CAMBIOS, hidratado con lo confirmado en la Revisión (ejecución vigente, decisiones y
// correcciones) y con la reserva de la factura activa mientras se completa. No registra nada automáticamente.
export default function IngresoFacturaPage() {
  const { documentoId } = useParams()
  const navigate = useNavigate()
  const reserva = useReservaDocumento(documentoId)
  const revision = `/documentos-compras/${encodeURIComponent(documentoId)}/revision-factura`
  const [intento, setIntento] = useState(0)
  const [estado, setEstado] = useState({ cargando: true, dto: null, error: null })
  const cargada = useRef(null)

  useEffect(() => {
    const clave = `${documentoId}:${intento}`
    // Se carga una vez con la reserva activa: perderla no desmonta el formulario que el operador está completando.
    if (!reserva.editable || cargada.current === clave) return
    cargada.current = clave
    setEstado({ cargando: true, dto: null, error: null })
    const cargar = async () => {
      const fuente = await obtenerRevisionOperativa(documentoId)
      const bloqueo = motivoIngresoBloqueado(fuente)
      if (bloqueo != null) throw new Error(bloqueo)
      const dto = await prepararPrecargaLaboratorio2Comprobante(documentoId, { proveedorId: fuente.confirmacionReview?.proveedorId ?? null, fuenteGuardada: fuente })
      return aplicarDecisionesReviewLabo2(dto, decisionesConfirmadasDeLaEjecucion(fuente) ?? undefined)
    }
    cargar()
      .then((dto) => setEstado({ cargando: false, dto, error: null }))
      .catch((error) => setEstado({ cargando: false, dto: null, error }))
  }, [documentoId, intento, reserva.editable])

  const volverADocumentos = () => navigate('/documentos-compras')

  return (
    <div className="space-y-3" data-pagina="ingreso-factura">
      {!reserva.editable && <AvisoReservaFactura documentoId={documentoId} reserva={reserva} onVolver={volverADocumentos} />}
      {estado.cargando && reserva.editable && <p className="py-16 text-center text-sm text-slate-600">Preparando el ingreso…</p>}
      {estado.error && (
        <div className="flex flex-col items-center gap-3 py-12 text-center">
          <p className="max-w-xl rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">{estado.error.message || 'No se pudo preparar el ingreso.'}</p>
          <div className="flex gap-2">
            <SESButton variant="secondary" onClick={() => navigate(revision)}>Ir a Revisión</SESButton>
            <SESButton onClick={() => setIntento((n) => n + 1)}>Reintentar</SESButton>
          </div>
        </div>
      )}
      {estado.dto && (
        <NuevoComprobante datosIniciales={estado.dto} documentoId={documentoId} onCancelar={() => navigate(revision)} onRegistrado={volverADocumentos} />
      )}
    </div>
  )
}
