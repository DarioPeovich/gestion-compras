import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { FileText } from 'lucide-react'
import SESButton from '../../ui/actions/SESButton'
import SESSection from '../../ui/layout/SESSection'
import { obtenerComprobante, obtenerPdfComprobante } from '../../../services/comprobantesService.js'
import { rotuloComprobante } from './detalleComprobante.js'
import AplicacionesComprobante from '../aplicaciones/AplicacionesComprobante.jsx'
import AplicacionesNotaCredito from '../aplicaciones/AplicacionesNotaCredito.jsx'
import { esNotaCredito } from '../aplicaciones/aplicacionNotaCredito.js'
import DocumentoRegistrado from './DocumentoRegistrado.jsx'
import { DatosRegistrados, EstadoDetalle, VolverAlListado } from './DetalleComprobanteVista.jsx'

export default function DetalleComprobante() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [intento, setIntento] = useState(0)
  const [respuesta, setRespuesta] = useState(null)
  const clave = `${id}:${intento}`

  useEffect(() => {
    const control = new AbortController()
    obtenerComprobante(id, { signal: control.signal })
      .then((comprobante) => { if (!control.signal.aborted) setRespuesta({ clave, comprobante }) })
      .catch((error) => {
        if (control.signal.aborted) return
        setRespuesta({ clave, noDisponible: error?.status === 404 || error?.status === 400, error: true })
      })
    return () => control.abort()
  }, [id, clave])

  const consulta = respuesta?.clave === clave ? respuesta : { cargando: true }
  const { comprobante } = consulta
  // Vuelve a leer los saldos sin desmontar la pantalla; si falla, quedan los que ya se mostraban.
  const actualizarSaldos = () => obtenerComprobante(id)
    .then((actual) => setRespuesta((previa) => (previa?.clave === clave ? { clave, comprobante: actual } : previa)))
    .catch(() => {})
  // El listado recupera sus criterios al volver a montarse; sin uno previo arranca con los iniciales.
  const volver = () => navigate('/comprobantes')

  return (
    <SESSection
      title={comprobante
        ? rotuloComprobante(comprobante)
        : 'Comprobante'}
      subtitle={comprobante
        ? [comprobante.proveedor.razon_social, comprobante.proveedor.cuit && `CUIT ${comprobante.proveedor.cuit}`].filter(Boolean).join(' · ')
        : undefined}
      icon={FileText}
      actions={<VolverAlListado onVolver={volver} />}
    >
      {comprobante ? (
        <>
          {comprobante.tiene_documento
            ? <DocumentoRegistrado key={comprobante.id} id={comprobante.id} titulo={rotuloComprobante(comprobante)} proveedor={comprobante.proveedor.razon_social} obtenerPdf={obtenerPdfComprobante}><DatosRegistrados comprobante={comprobante} /></DocumentoRegistrado>
            : <DatosRegistrados comprobante={comprobante} />}
          <div className="mt-8">
            {esNotaCredito(comprobante.tipo_codigo)
              ? <AplicacionesNotaCredito key={comprobante.id} notaId={comprobante.id} onCambio={actualizarSaldos} onAbrirComprobante={(destino) => navigate(`/comprobantes/${destino}`)} onAbrir={navigate} />
              : <AplicacionesComprobante key={comprobante.id} comprobanteId={comprobante.id} onAbrir={navigate} />}
          </div>
          <div className="mt-8 border-t border-slate-200 pt-6"><VolverAlListado onVolver={volver} /></div>
        </>
      ) : (
        <EstadoDetalle consulta={consulta}>
          <SESButton variant="secondary" onClick={() => setIntento((actual) => actual + 1)}>Reintentar</SESButton>
        </EstadoDetalle>
      )}
    </SESSection>
  )
}
