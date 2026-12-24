import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { FileText } from 'lucide-react'
import SESButton from '../../ui/actions/SESButton'
import SESSection from '../../ui/layout/SESSection'
import { nombreDeposito, obtenerPdfRemito, obtenerRemito } from '../../../services/remitosService.js'
import DocumentoRegistrado from '../detalle/DocumentoRegistrado.jsx'
import { EstadoDetalle, VolverAlListado } from '../detalle/DetalleComprobanteVista.jsx'
import { numeroRemito } from './criteriosRemitos.js'
import DatosRemito from './DatosRemito.jsx'

export default function DetalleRemito() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [intento, setIntento] = useState(0)
  const [respuesta, setRespuesta] = useState(null)
  const [deposito, setDeposito] = useState(null)
  const clave = `${id}:${intento}`

  useEffect(() => {
    const control = new AbortController()
    obtenerRemito(id, { signal: control.signal })
      .then((remito) => { if (!control.signal.aborted) setRespuesta({ clave, remito }) })
      .catch((error) => {
        if (control.signal.aborted) return
        setRespuesta({ clave, noDisponible: error?.status === 404 || error?.status === 400, error: true })
      })
    return () => control.abort()
  }, [id, clave])

  const consulta = respuesta?.clave === clave ? respuesta : { cargando: true }
  const { remito } = consulta
  const depositoId = remito?.deposito_id

  // El nombre depende de Gestión Ventas: la consulta no lo espera y, si falla, queda el número registrado.
  useEffect(() => {
    if (!depositoId) return undefined
    const control = new AbortController()
    nombreDeposito(depositoId, { signal: control.signal })
      .then((nombre) => { if (!control.signal.aborted) setDeposito({ id: depositoId, nombre }) })
    return () => control.abort()
  }, [depositoId])

  const volver = () => navigate('/comprobantes/remitos')
  const titulo = remito ? `Remito ${numeroRemito(remito)}` : 'Remito'
  const datos = remito && <DatosRemito remito={remito} deposito={deposito?.id === depositoId ? deposito.nombre : null} />

  return (
    <SESSection
      title={titulo}
      subtitle={remito
        ? [remito.proveedor.razon_social, remito.proveedor.cuit && `CUIT ${remito.proveedor.cuit}`].filter(Boolean).join(' · ')
        : undefined}
      icon={FileText}
      actions={<VolverAlListado onVolver={volver} />}
    >
      {remito ? (
        <>
          {remito.tiene_documento
            ? (
              <DocumentoRegistrado key={remito.id} id={remito.id} titulo={titulo} proveedor={remito.proveedor.razon_social} obtenerPdf={obtenerPdfRemito}>
                {datos}
              </DocumentoRegistrado>
              )
            : datos}
          <div className="mt-8 border-t border-slate-200 pt-6"><VolverAlListado onVolver={volver} /></div>
        </>
      ) : (
        <EstadoDetalle consulta={consulta} sujeto="remito">
          <SESButton variant="secondary" onClick={() => setIntento((actual) => actual + 1)}>Reintentar</SESButton>
        </EstadoDetalle>
      )}
    </SESSection>
  )
}
