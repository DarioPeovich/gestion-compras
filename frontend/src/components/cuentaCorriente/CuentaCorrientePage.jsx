// Cuenta Corriente de Proveedores (documento 14, sección 30). El proveedor y la página viajan en la dirección para conservarlos al volver.
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { RefreshCw, ScrollText } from 'lucide-react'

import { obtenerComposicionSaldos } from '../../services/cuentaCorrienteService.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import BuscadorProveedorLocal from './BuscadorProveedorLocal.jsx'
import ComposicionSaldos from './ComposicionSaldos.jsx'

export default function CuentaCorrientePage() {
  const navigate = useNavigate()
  const [parametros, setParametros] = useSearchParams()
  const proveedorId = parametros.get('proveedor')
  const pagina = Number(parametros.get('pagina')) || 1
  const [intento, setIntento] = useState(0)
  const [respuesta, setRespuesta] = useState(null)
  const clave = `${proveedorId}:${intento}`

  useEffect(() => {
    if (!proveedorId) return undefined
    const control = new AbortController()
    obtenerComposicionSaldos(proveedorId, { signal: control.signal })
      .then((composicion) => { if (!control.signal.aborted) setRespuesta({ clave, composicion }) })
      .catch((error) => { if (!control.signal.aborted) setRespuesta({ clave, error, noDisponible: error.status === 404 || error.status === 400 }) })
    return () => control.abort()
  }, [proveedorId, clave])

  const consulta = respuesta?.clave === clave ? respuesta : null
  const composicion = consulta?.composicion
  const proveedor = composicion?.proveedor
  const ir = (valores) => setParametros(valores, { replace: true })
  const abrir = (ruta) => {
    const vuelta = new URLSearchParams({ proveedor: proveedorId, pagina: String(pagina) })
    navigate(ruta, { state: { volverA: `/proveedores/cuenta-corriente?${vuelta}` } })
  }

  return (
    <SESSection
      title="Cuenta Corriente de Proveedores"
      subtitle="Composición de saldos actuales"
      icon={ScrollText}
      actions={<SESButton variant="secondary" onClick={() => navigate('/proveedores')}>Volver a Proveedores</SESButton>}
    >
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <BuscadorProveedorLocal
          key={proveedor?.id ?? 'sin-proveedor'}
          nombre={proveedor?.razon_social ?? ''}
          onElegir={(p) => ir({ proveedor: String(p.id) })}
          onLimpiar={() => ir({})}
        />
        <SESButton icon={RefreshCw} disabled={!proveedorId || !consulta} onClick={() => setIntento((actual) => actual + 1)}>Actualizar</SESButton>
      </div>

      {!proveedorId && <p className="text-sm text-slate-500">Busque un proveedor para ver su composición de saldos.</p>}
      {proveedorId && !consulta && <p role="status" className="p-4 text-center text-sm text-slate-500">Consultando saldos…</p>}
      {consulta?.error && (
        <p role="alert" className="text-sm text-red-700">
          {consulta.noDisponible ? 'El proveedor no está disponible.' : 'No se pudo consultar la Cuenta Corriente. Use Actualizar para reintentar.'}
        </p>
      )}
      {composicion && (
        <>
          <p className="mb-3 text-sm text-slate-700">
            {[proveedor.razon_social, proveedor.cuit && `CUIT ${proveedor.cuit}`, proveedor.activo ? null : 'Inactivo'].filter(Boolean).join(' · ')}
          </p>
          <ComposicionSaldos composicion={composicion} pagina={pagina} onPagina={(n) => ir({ proveedor: proveedorId, pagina: String(n) })} onAbrir={abrir} />
        </>
      )}
    </SESSection>
  )
}
