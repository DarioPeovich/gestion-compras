import { Rocket } from 'lucide-react'

import SESButton from '../ui/actions/SESButton.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import EtapasActualizacion from './EtapasActualizacion.jsx'
import { ETAPAS } from './estadoActualizacion.js'

// Pantalla de información general de la actualización de versiones (documento 10, sección 21.6): explica cómo funciona, muestra el estado real
// de las instancias y ofrece la acción principal. Las acciones del procedimiento están en el asistente.
const Instancia = ({ instancia }) => (
  <div className="rounded-xl border border-slate-200 px-4 py-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="font-semibold text-slate-900">Instancia {instancia.id}</p>
      <SESBadge variant={instancia.rol === 'ESTABLE' ? 'success' : 'warning'}>{instancia.rol}</SESBadge>
    </div>
    <p className="mt-1 text-sm font-medium text-slate-800">{instancia.rotulo}</p>
    {instancia.version !== null && (
      <p className="mt-1 text-xs text-slate-600">
        {instancia.etiquetaVersion} <span className="font-mono">{instancia.version ?? '—'}</span>
        {instancia.aprobada && <> <SESBadge variant="success" size="sm">Aprobada</SESBadge></>}
      </p>
    )}
    {instancia.nota && <p className="mt-1 text-xs text-slate-500">{instancia.nota}</p>}
    <p className="mt-2 text-xs text-slate-600">
      {instancia.empresas.length === 0
        ? 'Sin empresas asignadas.'
        : <>Empresas: {instancia.empresas.map((e) => `${e.razonSocial}${e.activa ? '' : ' (inactiva)'}`).join(', ')}.</>}
    </p>
  </div>
)

export default function InformacionActualizacion({ listo, error, etapa, instancias, abierto, onAlternar, resumen }) {
  const enProceso = Boolean(etapa?.enProceso)
  const numero = etapa ? ETAPAS.findIndex((e) => e.id === etapa.etapa) + 1 : 0
  return (
    <div className="space-y-4 px-5 py-4 text-sm text-slate-700">
      <div className="space-y-2">
        <p>
          SES se actualiza de forma segura y progresiva. Hay <strong>dos instancias comerciales independientes</strong>, A y B, que corren en Docker:
          una atiende a las empresas con la <strong>versión oficial</strong> y la otra queda <strong>disponible</strong> para recibir una versión nueva.
          Así las empresas se actualizan de a una, sin interrumpirlas a todas a la vez, y las que todavía no se actualizaron siguen operando con normalidad.
        </p>
        <p>
          La actualización tiene cuatro etapas: <strong>instalar</strong> la versión nueva en la instancia disponible, <strong>evaluarla</strong> con una primera empresa
          (la <strong>empresa piloto</strong>, una empresa real en producción), <strong>distribuirla</strong> al resto y <strong>finalizar</strong> convirtiéndola en la versión oficial.
          Puede llevar varios días: al volver a esta pantalla se muestra en qué etapa está y cuál es la próxima acción.
        </p>
      </div>

      {error && <p className="text-red-700" role="alert">{error}</p>}
      {!listo && !error && <p className="text-center text-slate-500">Consultando el estado…</p>}

      {listo && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {instancias.map((instancia) => <Instancia key={instancia.id} instancia={instancia} />)}
          </div>

          <div className="space-y-3 rounded-xl border-2 border-blue-200 bg-blue-50/60 px-4 py-4">
            {/* Con el asistente abierto la secuencia ya se muestra ahí. */}
            {!abierto && <EtapasActualizacion actual={etapa.etapa} completa={etapa.paso === 'finalizada'} />}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1 text-blue-950">
                <p className="font-semibold">
                  {enProceso ? `Actualización en curso · etapa ${numero} de ${ETAPAS.length}` : 'No hay una actualización en curso'}
                </p>
                {etapa.paso === 'finalizada'
                  ? <p><strong>{etapa.titulo}.</strong> {etapa.texto}</p>
                  : <p>{etapa.etapa === 'finalizar' ? <strong>{etapa.titulo}</strong> : <>Siguiente paso: <strong>{etapa.titulo}</strong></>}{etapa.etapa === 'finalizar' && <> · {etapa.texto}</>}</p>}
              </div>
              <SESButton size="lg" variant={abierto ? 'secondary' : 'primary'} icon={Rocket} onClick={onAlternar}>
                {abierto ? 'Ocultar el asistente' : enProceso ? 'Continuar actualización' : 'Buscar nueva versión'}
              </SESButton>
            </div>
            {etapa.hecho.length > 0 && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Lo realizado hasta ahora</p>
                <ul className="mt-1 space-y-0.5 text-slate-700">
                  {etapa.hecho.map((linea) => <li key={linea}>✔ {linea}</li>)}
                </ul>
              </div>
            )}
          </div>
          {resumen}
        </>
      )}
    </div>
  )
}
