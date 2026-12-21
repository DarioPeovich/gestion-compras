import { Download, Search } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { buscarVersiones, instalarVersion } from '../../services/adminService.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import { NOMBRE_CANAL, NOMBRE_CLASE, ultimaDe } from './estadoVersiones.js'

// Buscar e instalar una versión en la instancia disponible (PILOTO), la que no tiene empresas (documento 10, secciones 21.4 y 21.6). Instalar una versión
// en una instancia Docker no actualiza ninguna empresa. La versión oficial se identifica pero no se ofrece instalarla. Las condiciones las comprueba
// el servidor; acá sólo se muestran. La operación y su ventana las maneja ActualizacionAdmin (`hook`); `busqueda` pide buscar apenas se muestra.
const motivo = (causa, alternativa) => (causa?.status ? causa.message : alternativa)

export default function InstalacionVersion({ disponible, piloto, alTerminar, hook, principal = false, busqueda = 0, versionOficial = null, puedeUtilizar = false, utilizar = () => {}, bloqueado = false }) {
  const { operacion: actual, ventana, enCurso, lanzar } = hook
  const [publicacion, setPublicacion] = useState(null)
  const [buscando, setBuscando] = useState(false)
  const [error, setError] = useState('')
  const estadoPrevio = useRef(null)
  // La última operación del servidor puede ser de distribución: acá sólo cuentan las instalaciones.
  const operacion = actual && actual.tipo !== 'distribucion' ? actual : null

  useEffect(() => {
    if (estadoPrevio.current === 'EN_CURSO' && !enCurso) alTerminar()
    estadoPrevio.current = operacion?.estado ?? null
  }, [operacion?.estado, enCurso, alTerminar])

  const buscar = useCallback(async () => {
    setBuscando(true)
    setError('')
    try {
      setPublicacion(await buscarVersiones())
    } catch (causa) {
      setPublicacion(null)
      setError(motivo(causa, 'No fue posible buscar versiones.'))
    } finally {
      setBuscando(false)
    }
  }, [])

  // El botón principal de la pantalla general pide buscar apenas se abre el asistente.
  useEffect(() => {
    if (!busqueda) return undefined
    const pedido = window.setTimeout(buscar, 0)
    return () => window.clearTimeout(pedido)
  }, [busqueda, buscar])

  const instalar = async (elegida) => {
    if (!window.confirm(`Instalar la versión ${elegida.version} en la instancia disponible (${piloto.id}, PILOTO).\n\nEsto no actualiza ninguna empresa: la versión oficial, SES Central y las empresas no se modifican. ¿Continuar?`)) return
    setError('')
    const fallo = await lanzar(
      { version: elegida.version, instancia: piloto.id, coincide: (o) => o.tipo !== 'distribucion' && o.version === elegida.version },
      () => instalarVersion(elegida),
    )
    setError(fallo)
  }

  const enviando = ventana?.enviando === true

  const impedimento = !piloto
    ? 'No hay una instancia disponible (PILOTO) definida.'
    : piloto.empresasActivas > 0
      ? `La instancia disponible (${piloto.id}, PILOTO) tiene empresas activas: no se puede instalar.`
      : piloto.distribucionEnCurso ? 'Hay una evaluación o distribución en curso: finalizarla antes de instalar otra versión.' : ''

  const versiones = publicacion?.versiones ?? null

  if (!disponible) return <p className="text-sm text-slate-500">Consultando el estado de las instancias…</p>

  return (
    <div className="space-y-3 text-sm text-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold text-slate-900">Buscar e instalar una versión en la instancia disponible</h3>
        <SESButton size={principal ? 'md' : 'sm'} variant={principal ? 'primary' : 'secondary'} icon={Search} onClick={buscar} disabled={buscando || enCurso} title="Consulta las versiones publicadas; no descarga ni instala nada">
          {buscando ? 'Buscando…' : 'Buscar nueva versión'}
        </SESButton>
      </div>

      <details className="text-slate-600">
        <summary className="cursor-pointer font-medium text-blue-700">¿Qué hace la instalación?</summary>
        <ul className="mt-3 list-disc space-y-1 pl-5">
          <li>Descarga la versión elegida, comprueba que sea la publicada y la pone a funcionar en la instancia disponible (PILOTO), la que no tiene empresas.</li>
          <li>Es distinto de actualizar una empresa: instalar no cambia la versión que usa ninguna empresa.</li>
          <li>La versión oficial se identifica, pero no se ofrece instalarla: ya la usan las empresas.</li>
          <li>Sólo se ofrecen publicaciones de SES Compras: en un servidor de producción, las oficiales; en uno de pruebas, también las de prueba.</li>
          <li>Sólo se permite si la instancia disponible no tiene empresas activas ni hay una evaluación o distribución iniciada.</li>
          <li>Sigue en el servidor aunque se cierre el navegador; al volver se ve el resultado.</li>
          <li>Si falla, se vuelve a la versión anterior cuando es seguro. No reintenta sola.</li>
          <li>Instalar no actualiza empresas ni aprueba la versión.</li>
        </ul>
      </details>

      {impedimento && <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">{impedimento}</p>}
      {error && <p className="text-red-700" role="alert">{error}</p>}

      {publicacion && <p className="text-xs text-slate-500">Canal de este servidor: <span className="font-semibold text-slate-700">{NOMBRE_CANAL[publicacion.canal] ?? publicacion.canal}</span></p>}
      {versiones && versiones.length === 0 && <p>No hay versiones publicadas de SES Compras para este canal.</p>}
      {versiones && versiones.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded border border-slate-200">
          {versiones.map((publicada) => {
            const oficial = publicada.version === versionOficial
            const instalada = !oficial && publicada.version === piloto?.versionEnEjecucion
            // «Última publicada» es del registro; no dice nada de la versión aprobada que usan las empresas.
            const ultima = ultimaDe(versiones, publicada.tipo)?.version === publicada.version
            return (
              <li key={publicada.version} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <div>
                  <span className="font-mono text-xs">{publicada.version}</span>
                  <span className="ml-2 font-mono text-xs text-slate-400" title={publicada.digest}>{publicada.digest.slice(7, 19)}</span>
                  {ultima && <SESBadge className="ml-2" variant={publicada.tipo === 'prueba' ? 'warning' : 'success'}>Última publicación {NOMBRE_CLASE[publicada.tipo]}</SESBadge>}
                  {!ultima && publicada.tipo === 'prueba' && <SESBadge className="ml-2" variant="warning">De prueba</SESBadge>}
                </div>
                {oficial && <SESBadge variant="info">Versión oficial: ya la usan las empresas</SESBadge>}
                {instalada && (
                  <div className="flex flex-wrap items-center gap-2">
                    <SESBadge variant="success">Instalada en la instancia disponible</SESBadge>
                    {puedeUtilizar && (
                      <SESButton size="sm" variant="secondary" onClick={utilizar} disabled={bloqueado || enCurso} title="Continúa con la versión que ya tiene la instancia disponible, sin instalar otra; se pide confirmación">
                        Utilizar esta versión
                      </SESButton>
                    )}
                  </div>
                )}
                {!oficial && !instalada && (
                  <SESButton size="sm" icon={Download} onClick={() => instalar(publicada)} disabled={Boolean(impedimento) || enCurso || enviando} title={impedimento || 'Descarga e instala esta versión en la instancia disponible; no actualiza ninguna empresa'}>
                    Instalar en la instancia disponible
                  </SESButton>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
