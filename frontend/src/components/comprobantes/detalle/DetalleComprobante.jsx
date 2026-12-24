import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { FileText } from 'lucide-react'
import SESButton from '../../ui/actions/SESButton'
import SESSection from '../../ui/layout/SESSection'
import { obtenerComprobante, obtenerPdfComprobante } from '../../../services/comprobantesService.js'
import { formatearNumero } from '../listado/listadoComprobantes.js'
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
  // El listado recupera sus criterios al volver a montarse; sin uno previo arranca con los iniciales.
  const volver = () => navigate('/comprobantes')

  return (
    <SESSection
      title={comprobante
        ? `${comprobante.tipo} ${formatearNumero(comprobante.punto_venta, comprobante.numero_comprobante, comprobante.tipo_codigo)}`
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
            ? <DocumentoRegistrado key={comprobante.id} id={comprobante.id} titulo={`${comprobante.tipo} ${formatearNumero(comprobante.punto_venta, comprobante.numero_comprobante, comprobante.tipo_codigo)}`} proveedor={comprobante.proveedor.razon_social} obtenerPdf={obtenerPdfComprobante}><DatosRegistrados comprobante={comprobante} /></DocumentoRegistrado>
            : <DatosRegistrados comprobante={comprobante} />}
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
