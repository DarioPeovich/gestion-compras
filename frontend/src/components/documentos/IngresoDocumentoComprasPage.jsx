import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'

import NuevoComprobante from '../comprobantes/NuevoComprobante.jsx'
import SESButton from '../ui/actions/SESButton.jsx'
import { prepararPrecargaDocumentoComprobante } from '../../services/precargaDocumentoComprobanteService.js'
import {
  mensajeErrorIngresoDocumento,
  mensajesAdvertenciasPrecarga,
  rutaRevisionDocumentoCompras,
} from './ingresoDocumentoComprasState.js'

export default function IngresoDocumentoComprasPage() {
  const { documentoId = '' } = useParams()
  const navigate = useNavigate()
  const solicitudRef = useRef(0)
  const [intento, setIntento] = useState(0)
  const [estado, setEstado] = useState({ cargando: true, dto: null, error: '' })
  const idValido = documentoId.trim()
  const rutaRevision = rutaRevisionDocumentoCompras(idValido)

  useEffect(() => {
    solicitudRef.current += 1
    const solicitud = solicitudRef.current
    const inicio = setTimeout(async () => {
      if (!idValido) {
        setEstado({ cargando: false, dto: null, error: 'El documento indicado no es válido.' })
        return
      }
      setEstado({ cargando: true, dto: null, error: '' })
      try {
        const dto = await prepararPrecargaDocumentoComprobante(idValido)
        if (solicitud === solicitudRef.current) {
          setEstado({ cargando: false, dto, error: '' })
        }
      } catch (error) {
        if (solicitud === solicitudRef.current) {
          setEstado({ cargando: false, dto: null, error: mensajeErrorIngresoDocumento(error) })
        }
      }
    }, 0)

    return () => {
      clearTimeout(inicio)
      if (solicitud === solicitudRef.current) solicitudRef.current += 1
    }
  }, [idValido, intento])

  if (estado.cargando) {
    return <p className="py-16 text-center text-sm text-slate-600">Preparando comprobante...</p>
  }

  if (estado.error || !estado.dto) {
    return (
      <div className="flex flex-col items-center gap-4 py-16 text-center">
        <p className="text-sm text-red-700">{estado.error || 'No se pudo preparar el comprobante.'}</p>
        <div className="flex gap-2">
          <SESButton variant="secondary" onClick={() => navigate(rutaRevision)}>Volver a revisión</SESButton>
          <SESButton onClick={() => setIntento((actual) => actual + 1)}>Reintentar</SESButton>
        </div>
      </div>
    )
  }

  const advertencias = mensajesAdvertenciasPrecarga(estado.dto)
  return (
    <div className="space-y-4">
      {advertencias.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-medium">Revisá estas observaciones antes de confirmar:</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {advertencias.map((mensaje, indice) => <li key={`${indice}-${mensaje}`}>{mensaje}</li>)}
          </ul>
        </div>
      )}
      <NuevoComprobante
        datosIniciales={estado.dto}
        documentoId={idValido}
        onCancelar={() => navigate(rutaRevision)}
        onRegistrado={() => navigate('/documentos-compras')}
      />
    </div>
  )
}
