import { RefreshCw, Server } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { consultarInfraestructura } from '../../services/adminService.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESTable from '../ui/data/SESTable.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import InstalacionVersion from './InstalacionVersion.jsx'

const CONTENEDOR = { running: ['success', 'En ejecución'], restarting: ['warning', 'Reiniciando'], exited: ['danger', 'Detenido'], ausente: ['warning', 'Sin contenedor'] }

const Contenedor = ({ contenedor }) => {
  if (!contenedor) return <span className="text-slate-400">Sin dato</span>
  const enFalla = contenedor.detalle?.includes('(unhealthy)')
  const [variante, texto] = enFalla ? ['danger', 'Con fallas'] : (CONTENEDOR[contenedor.estado] ?? ['warning', contenedor.estado])
  return (
    <div>
      <SESBadge variant={variante}>{texto}</SESBadge>
      {contenedor.imagen && <p className="mt-1 font-mono text-xs text-slate-500">{contenedor.imagen}</p>}
    </div>
  )
}

const Version = ({ instancia }) => {
  const { responde, versionRegistrada, versionEnEjecucion } = instancia
  if (!responde) return <SESBadge variant="warning">No responde</SESBadge>
  return (
    <>
      <span className="font-mono text-xs">{versionEnEjecucion ?? '—'}</span>
      {versionEnEjecucion !== versionRegistrada && <p className="mt-1"><SESBadge variant="warning">Difiere de la registrada</SESBadge></p>}
    </>
  )
}

export default function VersionesAdmin() {
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(true)

  const cargar = useCallback(async () => {
    setCargando(true)
    try {
      setDatos(await consultarInfraestructura())
      setError('')
    } catch (causa) {
      // Sin respuesta no se dejan datos anteriores a la vista.
      setDatos(null)
      setError(causa?.status === 409 ? causa.message : 'No fue posible consultar las versiones.')
    } finally {
      setCargando(false)
    }
  }, [])

  // Se actualiza mientras la sección está abierta: así vuelve sola cuando el ejecutor o una instancia se restablecen.
  useEffect(() => {
    const inicial = window.setTimeout(cargar, 0)
    const intervalo = window.setInterval(cargar, 15000)
    return () => { window.clearTimeout(inicial); window.clearInterval(intervalo) }
  }, [cargar])

  return (
    <SESSection
      title="Versiones e infraestructura"
      subtitle="Qué versión ejecuta cada instancia, cómo están los servicios e instalación de versiones nuevas en PILOTO."
      icon={Server}
      actions={<SESButton size="sm" variant="secondary" icon={RefreshCw} onClick={cargar} disabled={cargando} title="Vuelve a consultar el estado; no modifica nada">Actualizar consulta</SESButton>}
      contentClassName="p-0"
    >
      <details className="border-b border-slate-100 px-5 py-3 text-sm text-slate-600">
        <summary className="cursor-pointer font-medium text-blue-700">¿Cómo se lee esta información?</summary>
        <ul className="mt-3 list-disc space-y-1 pl-5">
          <li><strong>A y B</strong> son las dos instancias de SES Compras. <strong>ESTABLE</strong> atiende la operación habitual; <strong>PILOTO</strong> recibe primero una versión nueva.</li>
          <li><strong>En ejecución</strong> es la versión que informa la instancia ahora; <strong>registrada</strong>, la anotada para la distribución. Si difieren, hay que registrar las versiones antes de distribuir.</li>
          <li><strong>Aprobada</strong> indica que la versión PILOTO puede distribuirse al resto de las empresas.</li>
          <li><strong>Servicio</strong> es el estado del contenedor, informado por el ejecutor del servidor.</li>
          <li>Acá se instala en PILOTO; las empresas se actualizan, y la versión se aprueba, distribuye y promueve, en «Distribución de la versión PILOTO».</li>
        </ul>
      </details>

      {!datos && !error && <p className="p-6 text-center text-sm text-slate-500">Consultando…</p>}
      {error && <p className="p-6 text-center text-sm text-red-700" role="alert">{error}</p>}
      {datos && !datos.ejecutor.disponible && (
        <p className="border-b border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900" role="status">
          {datos.ejecutor.configurado
            ? 'El ejecutor del servidor no responde: no se conoce el estado de los servicios. El resto de la consulta, el mantenimiento y la operación de las empresas no dependen de él.'
            : 'El ejecutor del servidor no está configurado: no se informa el estado de los servicios.'}
        </p>
      )}
      {datos && (
        <SESTable className="rounded-none border-0">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-5 py-3 font-semibold">Componente</th>
              <th className="px-5 py-3 font-semibold">Rol</th>
              <th className="px-5 py-3 font-semibold">En ejecución</th>
              <th className="px-5 py-3 font-semibold">Registrada</th>
              <th className="px-5 py-3 font-semibold">Empresas</th>
              <th className="px-5 py-3 font-semibold">Servicio</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {datos.instancias.map((instancia) => (
              <tr key={instancia.id} className="align-top text-slate-700">
                <td className="px-5 py-4 font-medium text-slate-900">Instancia {instancia.id}</td>
                <td className="px-5 py-4"><SESBadge variant={instancia.rol === 'ESTABLE' ? 'success' : 'warning'}>{instancia.rol}</SESBadge></td>
                <td className="px-5 py-4"><Version instancia={instancia} /></td>
                <td className="px-5 py-4">
                  <span className="font-mono text-xs">{instancia.versionRegistrada ?? '—'}</span>
                  {instancia.versionAprobada && <p className="mt-1"><SESBadge variant="success">Aprobada</SESBadge></p>}
                </td>
                <td className="px-5 py-4">{instancia.empresas}{instancia.empresas !== instancia.empresasActivas && ` (${instancia.empresasActivas} activas)`}</td>
                <td className="px-5 py-4"><Contenedor contenedor={instancia.contenedor} /></td>
              </tr>
            ))}
            <tr className="align-top text-slate-700">
              <td className="px-5 py-4 font-medium text-slate-900">SES Central</td>
              <td className="px-5 py-4">—</td>
              <td className="px-5 py-4 font-mono text-xs">{datos.central.version}</td>
              <td className="px-5 py-4">—</td>
              <td className="px-5 py-4">—</td>
              <td className="px-5 py-4"><Contenedor contenedor={datos.central.contenedor} /></td>
            </tr>
            <tr className="align-top text-slate-700">
              <td className="px-5 py-4 font-medium text-slate-900">PostgreSQL</td>
              <td className="px-5 py-4">—</td>
              <td className="px-5 py-4">—</td>
              <td className="px-5 py-4">—</td>
              <td className="px-5 py-4">—</td>
              <td className="px-5 py-4"><Contenedor contenedor={datos.postgres.contenedor} /></td>
            </tr>
          </tbody>
        </SESTable>
      )}
      <InstalacionVersion disponible={Boolean(datos)} piloto={datos?.instancias.find((i) => i.rol === 'PILOTO') ?? null} alTerminar={cargar} />
    </SESSection>
  )
}
