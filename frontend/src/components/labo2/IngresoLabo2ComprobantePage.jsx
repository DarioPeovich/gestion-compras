import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'

import NuevoComprobante from '../comprobantes/NuevoComprobante.jsx'
import SESProveedorSection from '../comprobantes/SESProveedorSection.jsx'
import SESButton from '../ui/actions/SESButton.jsx'
import { obtenerRevision } from '../../services/documentosComprasService.js'
import { obtenerFuenteHidratacionLabo2 } from '../../services/laboratorio2Service.js'
import {
  ProveedorLaboratorio2RequeridoError,
  prepararPrecargaLaboratorio2Comprobante,
} from '../../services/precargaLaboratorio2ComprobanteService.js'
import { aplicarDecisionesReviewLabo2, decisionesIniciales, totalCalculadoSinConfirmar } from './labo2ReviewEstado.js'
import { decisionesConfirmadasDeLaEjecucion, decisionesTributosPersistidas, motivoIngresoBloqueado, proveedorPersistido, revisadoEnLaboratorio2Persistido } from './revisionLabo2Persistencia.js'

export default function IngresoLabo2ComprobantePage() {
  const { documentoId = '' } = useParams()
  const navigate = useNavigate()
  // Decisiones tomadas en Review (tributo y rol de los conceptos del pie, proveedor). Sin ellas el ingreso se comporta como antes.
  const { decisionesReview = null, proveedorId: proveedorReview = null } = useLocation().state ?? {}
  const solicitudRef = useRef(0)
  const [intento, setIntento] = useState(0)
  const [proveedorOperador, setProveedorOperador] = useState(proveedorReview == null ? null : { id: proveedorReview })
  const [estado, setEstado] = useState({ cargando: true, dto: null, error: null, persistidas: null, fuente: null })
  const volver = () => navigate(`/documentos-compras/${encodeURIComponent(documentoId)}/labo-2`)

  useEffect(() => {
    solicitudRef.current += 1
    const solicitud = solicitudRef.current
    setEstado({ cargando: true, dto: null, error: null, persistidas: null, fuente: null })
    // Si la pantalla se abre sin el estado del Review (recarga, reanudación), se recuperan del documento el proveedor y las decisiones
    // de tributo y rol ya confirmadas en Laboratorio 2. Si la lectura falla, el ingreso se comporta como antes.
    obtenerRevision(documentoId).catch(() => null)
      .then(async (leida) => {
        const reanuda = leida != null && revisadoEnLaboratorio2Persistido(leida.datos)
        // La fuente se lee una sola vez (la ejecución vigente) y es la misma con la que se arma el DTO.
        const fuente = await obtenerFuenteHidratacionLabo2(documentoId)
        const proveedorId = proveedorOperador?.id ?? (reanuda ? proveedorPersistido(leida.datos) : null) ?? fuente.confirmacionReview?.proveedorId ?? null
        const dto = await prepararPrecargaLaboratorio2Comprobante(documentoId, { proveedorId, fuenteGuardada: fuente })
        return { dto, fuente, persistidas: reanuda ? decisionesTributosPersistidas(leida.datos) : null }
      })
      .then(({ dto, fuente, persistidas }) => { if (solicitud === solicitudRef.current) setEstado({ cargando: false, dto, error: null, persistidas, fuente }) })
      .catch((error) => { if (solicitud === solicitudRef.current) setEstado({ cargando: false, dto: null, error, persistidas: null, fuente: null }) })
    return () => { if (solicitud === solicitudRef.current) solicitudRef.current += 1 }
  }, [documentoId, intento, proveedorOperador])

  const decisiones = useMemo(() => {
    // COMPACTA_2: las decisiones confirmadas para esta ejecución son las que llegan a NuevoComprobante, no una reconstrucción.
    const confirmadas = decisionesConfirmadasDeLaEjecucion(estado.fuente)
    if (confirmadas != null) return confirmadas
    if (decisionesReview != null) return decisionesReview
    const persistidas = estado.persistidas
    return persistidas != null && Object.keys(persistidas).length > 0 ? { ...decisionesIniciales(), tributos: persistidas } : null
  }, [decisionesReview, estado.persistidas, estado.fuente])
  const datosIniciales = useMemo(
    () => (estado.dto == null || decisiones == null ? estado.dto : aplicarDecisionesReviewLabo2(estado.dto, decisiones)),
    [estado.dto, decisiones],
  )

  if (estado.cargando) return <p className="py-16 text-center text-sm text-slate-600">Hidratando NuevoComprobante desde la interpretación confirmada…</p>
  if (!datosIniciales) {
    if (estado.error instanceof ProveedorLaboratorio2RequeridoError) {
      return (
        <div className="mx-auto max-w-3xl space-y-4 py-12">
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p className="font-medium">Seleccioná el proveedor SES</p>
            <p>{estado.error.message}</p>
          </div>
          <SESProveedorSection
            proveedorId=""
            proveedorSeleccionado={null}
            onSeleccionarProveedor={setProveedorOperador}
            errores={{}}
            ErrMsg={() => null}
          />
          <SESButton variant="secondary" onClick={volver}>Volver a Laboratorio 2</SESButton>
        </div>
      )
    }
    return (
      <div className="flex flex-col items-center gap-4 py-16 text-center">
        <p className="max-w-xl rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">{estado.error?.message || 'No se pudo preparar la prueba de hidratación.'}</p>
        <div className="flex gap-2"><SESButton variant="secondary" onClick={volver}>Volver a Laboratorio 2</SESButton><SESButton onClick={() => setIntento((actual) => actual + 1)}>Reintentar</SESButton></div>
      </div>
    )
  }

  const bloqueo = motivoIngresoBloqueado(estado.fuente)
  if (bloqueo != null) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 py-12">
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950" role="alert" data-ingreso-sin-confirmar>
          <p className="font-medium">Falta confirmar la interpretación</p>
          <p>{bloqueo}</p>
        </div>
        <SESButton onClick={() => navigate(`/documentos-compras/${encodeURIComponent(documentoId)}/labo-2/review`)}>Ir a Review</SESButton>
      </div>
    )
  }

  if (totalCalculadoSinConfirmar(datosIniciales)) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 py-12">
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950" role="alert">
          <p className="font-medium">{datosIniciales.metadataDocumental.totalCalculado.etiqueta}</p>
          <p>El documento no informa su total. Confirmá el total calculado en Review antes de continuar.</p>
        </div>
        <SESButton onClick={() => navigate(`/documentos-compras/${encodeURIComponent(documentoId)}/labo-2/review`)}>Ir a Review</SESButton>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <p className="font-medium">Prueba local con {datosIniciales.metadataDocumental.casoLaboratorio2}</p>
        <p>La pantalla se hidrató desde la interpretación guardada de Laboratorio 2 y confirmada en Review. Revisá todos los valores; ningún comprobante se registra automáticamente.</p>
        {datosIniciales.advertencias.map((advertencia) => <p key={advertencia.codigo} className="mt-1">{advertencia.mensaje}</p>)}
      </div>
      <NuevoComprobante
        datosIniciales={datosIniciales}
        documentoId={documentoId}
        onCancelar={volver}
        onRegistrado={() => navigate('/documentos-compras')}
      />
    </div>
  )
}
