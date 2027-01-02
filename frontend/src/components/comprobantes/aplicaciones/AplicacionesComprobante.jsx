// Historial de una factura o nota de débito. La nota de crédito tiene el suyo, con crédito disponible y reversión.
import { useCallback, useEffect, useState } from 'react'
import { obtenerAplicaciones } from '../../../services/comprobantesService.js'
import SESButton from '../../ui/actions/SESButton'
import { Bloque } from '../detalle/DetalleComprobanteVista.jsx'
import BloqueAplicaciones from './TablaAplicaciones.jsx'

export default function AplicacionesComprobante({ comprobanteId, onAbrir }) {
  const [datos, setDatos] = useState(null)
  const cargar = useCallback((signal) => obtenerAplicaciones(comprobanteId, { signal })
    .then((aplicaciones) => { if (!signal?.aborted) setDatos({ aplicaciones }) })
    .catch(() => { if (!signal?.aborted) setDatos({ error: true }) }), [comprobanteId])
  useEffect(() => {
    const control = new AbortController()
    cargar(control.signal)
    return () => control.abort()
  }, [cargar])

  if (datos?.aplicaciones) return <BloqueAplicaciones aplicaciones={datos.aplicaciones} actual={`/comprobantes/${comprobanteId}`} onAbrir={onAbrir} />
  return (
    <Bloque titulo="Aplicaciones">
      {datos?.error
        ? <div className="flex items-center gap-3 text-sm text-red-700" role="alert">No se pudieron consultar las aplicaciones.<SESButton variant="secondary" size="sm" onClick={() => { setDatos(null); cargar() }}>Reintentar</SESButton></div>
        : <p className="text-sm text-slate-600">Cargando aplicaciones…</p>}
    </Bloque>
  )
}
