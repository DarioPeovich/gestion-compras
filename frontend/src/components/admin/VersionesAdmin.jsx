import { RefreshCw } from 'lucide-react'

import SESButton from '../ui/actions/SESButton.jsx'
import SESTable from '../ui/data/SESTable.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'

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

// Detalles de infraestructura (documento 10, secciones 21.3 y 21.6): la información técnica de siempre, plegada en la pantalla general.
// Los datos los consulta ActualizacionAdmin, que también los usa para decidir la etapa.
export default function VersionesAdmin({ infra }) {
  const { datos, error, cargando, recargar } = infra
  return (
    <details className="border-t border-slate-100">
      <summary className="cursor-pointer px-5 py-3 text-sm font-medium text-blue-700">Detalles de infraestructura: versiones, instancias y servicios</summary>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3 text-sm text-slate-600">
        <p>Qué versión ejecuta cada instancia y cómo están los servicios.</p>
        <SESButton size="sm" variant="secondary" icon={RefreshCw} onClick={recargar} disabled={cargando} title="Vuelve a consultar el estado; no modifica nada">Actualizar consulta</SESButton>
      </div>
      <details className="border-y border-slate-100 px-5 py-3 text-sm text-slate-600">
        <summary className="cursor-pointer font-medium text-blue-700">¿Cómo se lee esta información?</summary>
        <ul className="mt-3 list-disc space-y-1 pl-5">
          <li><strong>A y B</strong> son las dos instancias de SES Compras. <strong>ESTABLE</strong> atiende la operación habitual (la versión oficial); <strong>PILOTO</strong> es la instancia disponible: recibe primero una versión nueva.</li>
          <li><strong>En ejecución</strong> es la versión que informa la instancia ahora; <strong>registrada</strong>, la anotada para la distribución. Si difieren, hay que registrar las versiones antes de distribuir.</li>
          <li><strong>Aprobada</strong> indica que la versión PILOTO puede distribuirse al resto de las empresas.</li>
          <li><strong>Servicio</strong> es el estado del contenedor, informado por el ejecutor del servidor.</li>
          <li>La versión nueva se instala, se evalúa con la empresa piloto, se distribuye y se promueve con el asistente de actualización.</li>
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
    </details>
  )
}
