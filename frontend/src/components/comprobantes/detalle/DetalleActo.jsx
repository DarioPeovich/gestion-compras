// Detalle mínimo de sólo lectura de un acto de aplicación sin Orden de Pago (documento 14, sección 29.5). No calcula importes.
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { ArrowLeftRight } from 'lucide-react'
import SESButton from '../../ui/actions/SESButton'
import SESBadge from '../../ui/feedback/SESBadge'
import SESSection from '../../ui/layout/SESSection'
import { obtenerActo } from '../../../services/comprobantesService.js'
import BloqueAplicaciones from '../aplicaciones/TablaAplicaciones.jsx'
import AccionAnulacion from '../anulacion/AccionAnulacion.jsx'
import { formatearFecha } from '../listado/listadoComprobantes.js'
import { formatearMonto } from './detalleComprobante.js'
import { Bloque, Datos, EstadoDetalle, VolverAlListado } from './DetalleComprobanteVista.jsx'
import useVolver from './useVolver.js'

export function DatosActo({ acto, onAbrir }) {
  return (
    <>
      <Bloque titulo="Proveedor">
        <Datos pares={[['Razón social', acto.proveedor.razon_social], ['CUIT', acto.proveedor.cuit ?? 'Sin dato']]} />
      </Bloque>
      <Bloque titulo="Datos de la aplicación">
        <Datos pares={[
          ['Estado', <SESBadge variant={acto.estado === 'REVERTIDO' ? 'danger' : 'success'}>{acto.estado === 'REVERTIDO' ? 'Revertida' : 'Vigente'}</SESBadge>],
          ['Fecha', formatearFecha(acto.fecha)],
          ['Importe aplicado', formatearMonto(acto.importe)],
        ]} />
      </Bloque>
      <BloqueAplicaciones aplicaciones={acto.aplicaciones} actual={`/comprobantes/actos/${acto.id}`} onAbrir={onAbrir} />
    </>
  )
}

export default function DetalleActo() {
  const { id } = useParams()
  const { volver, rotulo, abrir } = useVolver()
  const [intento, setIntento] = useState(0)
  const [respuesta, setRespuesta] = useState(null)
  const clave = `${id}:${intento}`

  useEffect(() => {
    const control = new AbortController()
    obtenerActo(id, { signal: control.signal })
      .then((acto) => { if (!control.signal.aborted) setRespuesta({ clave, acto }) })
      .catch((error) => {
        if (control.signal.aborted) return
        setRespuesta({ clave, noDisponible: error?.status === 404 || error?.status === 400, error: true })
      })
    return () => control.abort()
  }, [id, clave])

  const consulta = respuesta?.clave === clave ? respuesta : { cargando: true }
  const { acto } = consulta
  return (
    <SESSection
      title="Aplicación de créditos"
      subtitle={acto ? acto.proveedor.razon_social : undefined}
      icon={ArrowLeftRight}
      actions={<VolverAlListado onVolver={volver} rotulo={rotulo} />}
    >
      {acto ? (
        <>
          <AccionAnulacion
            key={clave}
            tipo="aplicacion"
            confirmacionId={acto.id}
            accion={acto.accion}
            alcanceDetalle={acto.alcance}
            onInvalidar={() => setRespuesta((actual) => actual?.clave === clave ? { clave, contextoCambio: true } : actual)}
            descripcion={`Aplicación de créditos del ${formatearFecha(acto.fecha)} por ${formatearMonto(acto.importe)} · ${acto.proveedor.razon_social}`}
            fechaMinima={acto.fecha}
            onActualizar={() => setIntento((actual) => actual + 1)}
          />
          <DatosActo acto={acto} onAbrir={abrir} />
          <div className="mt-8 border-t border-slate-200 pt-6"><VolverAlListado onVolver={volver} rotulo={rotulo} /></div>
        </>
      ) : (
        <EstadoDetalle consulta={consulta} sujeto="acto">
          <SESButton variant="secondary" onClick={() => setIntento((actual) => actual + 1)}>
            {consulta.contextoCambio ? 'Recargar detalle' : 'Reintentar'}
          </SESButton>
        </EstadoDetalle>
      )}
    </SESSection>
  )
}
