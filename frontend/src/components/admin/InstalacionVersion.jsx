import { Download, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { buscarVersiones, instalarVersion } from '../../services/adminService.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import { presentarInstalacion } from './estadoInstalacion.js'
import ResumenOperacion from './ResumenOperacion.jsx'
import useOperacion from './useOperacion.js'
import VentanaOperacion from './VentanaOperacion.jsx'

// Buscar e instalar una versión en PILOTO (documento 10, sección 21.4). Las condiciones las comprueba el servidor; acá sólo se muestran.
const motivo = (causa, alternativa) => (causa?.status ? causa.message : alternativa)

export default function InstalacionVersion({ disponible, piloto, alTerminar }) {
  const { operacion: actual, ventana, enCurso, lanzar, verDetalle, cerrar } = useOperacion()
  const [versiones, setVersiones] = useState(null)
  const [buscando, setBuscando] = useState(false)
  const [error, setError] = useState('')
  const estadoPrevio = useRef(null)
  // La última operación del servidor puede ser de distribución: acá sólo se muestran las instalaciones.
  const operacion = actual && actual.tipo !== 'distribucion' ? actual : null

  useEffect(() => {
    if (estadoPrevio.current === 'EN_CURSO' && !enCurso) alTerminar()
    estadoPrevio.current = operacion?.estado ?? null
  }, [operacion?.estado, enCurso, alTerminar])

  const buscar = async () => {
    setBuscando(true)
    setError('')
    try {
      setVersiones(await buscarVersiones())
    } catch (causa) {
      setVersiones(null)
      setError(motivo(causa, 'No fue posible buscar versiones.'))
    } finally {
      setBuscando(false)
    }
  }

  const instalar = async (elegida) => {
    if (!window.confirm(`Instalar la versión ${elegida.version} en la instancia PILOTO (${piloto.id}).\n\nESTABLE, SES Central y las empresas no se modifican. ¿Continuar?`)) return
    setError('')
    const fallo = await lanzar(
      { version: elegida.version, instancia: piloto.id, coincide: (o) => o.tipo !== 'distribucion' && o.version === elegida.version },
      () => instalarVersion(elegida),
    )
    setError(fallo)
  }

  const resultado = operacion && presentarInstalacion(operacion)
  const enviando = ventana?.enviando === true

  const impedimento = !piloto
    ? 'No hay una instancia PILOTO definida.'
    : piloto.empresasActivas > 0
      ? `La instancia PILOTO (${piloto.id}) tiene empresas activas: no se puede instalar.`
      : piloto.distribucionEnCurso ? 'Hay una distribución en curso: promover la versión antes de instalar otra.' : ''

  // La ventana queda montada aunque falle la consulta de la tabla: no puede cerrarse sola.
  return (
    <>
    <VentanaOperacion
      ventana={ventana}
      operacion={operacion}
      onCerrar={cerrar}
      titulo="Instalación de versión"
      presentar={presentarInstalacion}
      datos={(vista) => [['Versión', ventana?.version], ['Instancia destino', `${vista?.instancia ?? ventana?.instancia ?? ''} (PILOTO)`.trim()]]}
    />
    {disponible && (
    <div className="space-y-3 border-t border-slate-200 px-5 py-4 text-sm text-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold text-slate-900">Instalar una versión en PILOTO</h3>
        <SESButton size="sm" variant="secondary" icon={Search} onClick={buscar} disabled={buscando || enCurso} title="Consulta las versiones publicadas; no descarga ni instala nada">
          {buscando ? 'Buscando…' : 'Buscar nueva versión'}
        </SESButton>
      </div>

      <details className="text-slate-600">
        <summary className="cursor-pointer font-medium text-blue-700">¿Qué hace la instalación?</summary>
        <ul className="mt-3 list-disc space-y-1 pl-5">
          <li>Descarga la versión elegida, comprueba que sea la publicada y la pone en la instancia PILOTO.</li>
          <li>Sólo se permite si PILOTO no tiene empresas activas ni hay una distribución en curso.</li>
          <li>Sigue en el servidor aunque se cierre el navegador; al volver se ve el resultado.</li>
          <li>Si falla, se vuelve a la versión anterior cuando es seguro. No reintenta sola.</li>
          <li>Instalar no actualiza empresas ni aprueba la versión.</li>
        </ul>
      </details>

      {impedimento && <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">{impedimento}</p>}
      {error && <p className="text-red-700" role="alert">{error}</p>}

      {operacion && (
        <ResumenOperacion
          operacion={operacion}
          resultado={resultado}
          asunto={`${operacion.version}${operacion.instancia ? ` en la instancia ${operacion.instancia}` : ''}`}
          alVerDetalle={() => verDetalle({ id: operacion.id, version: operacion.version, instancia: operacion.instancia })}
        />
      )}

      {versiones && versiones.length === 0 && <p>No hay versiones publicadas.</p>}
      {versiones && versiones.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded border border-slate-200">
          {versiones.map((publicada) => {
            const instalada = publicada.version === piloto?.versionEnEjecucion
            return (
              <li key={publicada.version} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <div>
                  <span className="font-mono text-xs">{publicada.version}</span>
                  <span className="ml-2 font-mono text-xs text-slate-400" title={publicada.digest}>{publicada.digest.slice(7, 19)}</span>
                </div>
                {instalada
                  ? <SESBadge variant="success">Instalada en PILOTO</SESBadge>
                  : (
                    <SESButton size="sm" icon={Download} onClick={() => instalar(publicada)} disabled={Boolean(impedimento) || enCurso || enviando} title={impedimento || 'Descarga e instala esta versión en PILOTO'}>
                      Instalar en PILOTO
                    </SESButton>
                  )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
    )}
    </>
  )
}
