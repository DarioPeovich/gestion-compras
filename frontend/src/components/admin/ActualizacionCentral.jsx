import { Download, RefreshCw, Search, Server } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { actualizarCentral, buscarVersionesCentral, consultarActualizacionCentral, consultarInfraestructura } from '../../services/adminService.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import { avisoReconexion, impedimentoCentral, presentarActualizacionCentral, requiereRecarga } from './estadoCentral.js'
import { NOMBRE_CANAL, NOMBRE_CLASE, ofertaDeVersiones } from './estadoVersiones.js'
import ResumenOperacion from './ResumenOperacion.jsx'
import useOperacion from './useOperacion.js'
import VentanaOperacion from './VentanaOperacion.jsx'

// Actualización de SES Central desde su propia administración (documento 10, sección 21.9, 6D.3). La controla el ejecutor del servidor, que sigue aunque Central
// se reinicie; esta pantalla sólo consulta y muestra. Es independiente de la actualización de las empresas (instancias A y B).

// Identidad de esta compilación, fijada al empaquetar; no está definida en desarrollo.
const VERSION_CARGADA = import.meta.env.VITE_SES_CENTRAL_VERSION
const NOTA_RECARGA = 'Recargá la página para usar la pantalla de la versión nueva.'
const motivo = (causa, alternativa) => (causa?.status ? causa.message : alternativa)

const Ayuda = () => (
  <details className="border-b border-slate-100 px-5 py-3 text-sm text-slate-600">
    <summary className="cursor-pointer font-medium text-blue-700">¿Cómo funciona esta actualización?</summary>
    <ul className="mt-3 list-disc space-y-1 pl-5">
      <li>SES Central es la pantalla de administración y también <strong>atiende el acceso de todas las empresas</strong>. Al reiniciarla, el acceso queda interrumpido unos minutos. Conviene hacerlo sin actividad comercial.</li>
      <li>Es independiente de la actualización de versiones de las empresas: no cambia las instancias A y B, sus empresas ni sus datos.</li>
      <li>Sólo se ofrecen versiones publicadas de SES Central. En un servidor de producción, únicamente las oficiales; en uno de pruebas, también las de prueba.</li>
      <li>Se comprueba que la versión sea la publicada y que la base global sea compatible: nunca se aplican migraciones desde acá.</li>
      <li>Antes de cambiar nada se hace un respaldo de <code>ses_global</code> y se guarda una copia de la configuración. SES Central deja de admitir pedidos nuevos y espera a que terminen los que ya había aceptado.</li>
      <li>Si la versión nueva no arranca bien, se vuelve a la anterior y se verifica. <code>ses_global</code> no se restaura sola ni se reintenta.</li>
      <li>La operación sigue en el servidor aunque se cierre o recargue el navegador. Si esta pantalla deja de responder durante el reinicio es lo esperado: se reconecta sola. Al terminar, recargá para usar la pantalla nueva.</li>
    </ul>
  </details>
)

export default function ActualizacionCentral() {
  const hook = useOperacion(consultarActualizacionCentral)
  const { operacion, ventana, enCurso, sinConexion, lanzar, verDetalle, cerrar } = hook
  const [infra, setInfra] = useState(null)
  const [errorInfra, setErrorInfra] = useState('')
  const [publicacion, setPublicacion] = useState(null)
  const [buscando, setBuscando] = useState(false)
  const [error, setError] = useState('')
  const [elegida, setElegida] = useState(null)
  const [enviando, setEnviando] = useState(false)

  const cargarInfra = useCallback(async () => {
    try {
      setInfra(await consultarInfraestructura())
      setErrorInfra('')
    } catch (causa) {
      // Se conserva lo último visto: mientras SES Central se reinicia no responde, y no hay que olvidar qué versión ejecutaba ni ofrecerla de nuevo.
      setErrorInfra(motivo(causa, 'No fue posible consultar el estado de SES Central.'))
    }
  }, [])

  // Se vuelve a consultar mientras la sección está abierta: así, tras el reinicio, muestra sola la versión nueva.
  useEffect(() => {
    const inicial = window.setTimeout(cargarInfra, 0)
    const intervalo = window.setInterval(cargarInfra, enCurso ? 5000 : 15000)
    return () => { window.clearTimeout(inicial); window.clearInterval(intervalo) }
  }, [cargarInfra, enCurso])

  const buscar = useCallback(async () => {
    setBuscando(true)
    setError('')
    try {
      setPublicacion(await buscarVersionesCentral())
    } catch (causa) {
      setPublicacion(null)
      setError(motivo(causa, 'No fue posible buscar versiones.'))
    } finally {
      setBuscando(false)
    }
  }, [])

  const enEjecucion = infra?.central?.version ?? null
  const impedimento = impedimentoCentral(infra, operacion)
  const { destacadas, anteriores } = ofertaDeVersiones(publicacion, enEjecucion)

  // Se llama como función (no es un componente propio) porque usa el estado de la pantalla.
  const fila = (publicada) => (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <span className="font-mono text-xs">{publicada.version}</span>
        <span className="ml-2 font-mono text-xs text-slate-400" title={publicada.digest}>{publicada.digest.slice(7, 19)}</span>
        {publicada.tipo === 'prueba' && <SESBadge className="ml-2" variant="warning">De prueba</SESBadge>}
      </div>
      <SESButton size="sm" icon={Download} onClick={() => setElegida(publicada)} disabled={Boolean(impedimento) || enCurso || enviando} title={impedimento || 'Actualiza SES Central a esta versión; interrumpe el acceso por unos minutos'}>
        Actualizar SES Central
      </SESButton>
    </div>
  )

  const confirmar = async () => {
    const version = elegida
    setEnviando(true)
    setError('')
    const fallo = await lanzar(
      { version: version.version, coincide: (o) => o.tipo === 'central' && o.version === version.version },
      () => actualizarCentral(version),
    )
    setEnviando(false)
    setElegida(null)
    setError(fallo)
  }

  const resultado = operacion ? presentarActualizacionCentral(operacion) : null
  const aviso = avisoReconexion(operacion, sinConexion)
  const debeRecargar = (vista) => requiereRecarga(vista, VERSION_CARGADA, enEjecucion)

  return (
    <SESSection title="Actualización de SES Central" subtitle="Cambia la versión de SES Central, independiente de las instancias A y B y de sus empresas. Interrumpe el acceso por unos minutos." icon={Server} contentClassName="p-0">
      <Ayuda />
      <div className="space-y-5 p-5 text-sm text-slate-700">
        <VentanaOperacion
          ventana={ventana}
          operacion={operacion}
          onCerrar={cerrar}
          titulo="Actualización de SES Central"
          presentar={presentarActualizacionCentral}
          datos={(vista) => [
            ['Versión nueva', vista?.version ?? ventana?.version],
            ['Versión anterior', vista?.versionAnterior],
            ['Respaldo de ses_global', vista?.respaldo?.archivo],
            ['Copia de la configuración', vista?.copiaEnv],
          ]}
          detalle={(vista) => (debeRecargar(vista) ? <p className="mt-3 text-slate-600">{NOTA_RECARGA}</p> : null)}
        />

        {errorInfra && !aviso && <p className="text-red-700" role="alert">{errorInfra}</p>}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-slate-200 bg-slate-50 px-3 py-2">
          <div>
            <p className="text-xs text-slate-500">Versión en ejecución</p>
            <p className="font-mono text-sm font-semibold text-slate-900">{enEjecucion ?? '—'}</p>
          </div>
          <SESButton size="md" icon={Search} onClick={buscar} disabled={buscando || enCurso} title="Consulta las versiones publicadas; no descarga ni instala nada">
            {buscando ? 'Buscando…' : 'Buscar nueva versión'}
          </SESButton>
        </div>

        {operacion && resultado && (
          <>
            <ResumenOperacion
              operacion={operacion}
              resultado={resultado}
              asunto={`SES Central: ${operacion.versionAnterior ?? operacion.anterior ?? '—'} → ${operacion.version}`}
              alVerDetalle={() => verDetalle({ id: operacion.id })}
              nota={debeRecargar(operacion) ? NOTA_RECARGA : ''}
            />
            {aviso && <p className="rounded border border-blue-200 bg-blue-50 px-3 py-2 text-blue-900" role="status">{aviso}</p>}
            {debeRecargar(operacion) && <SESButton icon={RefreshCw} onClick={() => window.location.reload()}>Recargar SES Central</SESButton>}
          </>
        )}

        {impedimento && <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">{impedimento}</p>}
        {error && <p className="text-red-700" role="alert">{error}</p>}

        {publicacion && (
          <div className="space-y-3">
            <p className="text-xs text-slate-500">Canal de este servidor: <span className="font-semibold text-slate-700">{NOMBRE_CANAL[publicacion.canal] ?? publicacion.canal}</span></p>
            {destacadas.map(({ tipo, publicada, instalada }) => (
              <div key={tipo} className="rounded border border-slate-200 px-3 py-2">
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Última versión {NOMBRE_CLASE[tipo]} disponible</p>
                {!publicada && <p>Todavía no hay versiones {tipo === 'oficial' ? 'oficiales' : 'de prueba'} publicadas de SES Central.</p>}
                {instalada && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs">{publicada.version}</span>
                    <SESBadge variant="success">Ya está instalada: es la última {NOMBRE_CLASE[tipo]} disponible</SESBadge>
                  </div>
                )}
                {publicada && !instalada && fila(publicada)}
              </div>
            ))}
            {anteriores.length > 0 && (
              <details className="rounded border border-slate-200">
                <summary className="cursor-pointer px-3 py-2 font-medium text-blue-700">Versiones anteriores ({anteriores.length})</summary>
                <ul className="divide-y divide-slate-100 border-t border-slate-100">
                  {anteriores.map((publicada) => <li key={publicada.version} className="px-3 py-2">{fila(publicada)}</li>)}
                </ul>
              </details>
            )}
          </div>
        )}
      </div>

      <SESConfirmDialog
        open={elegida !== null}
        title="Actualizar SES Central"
        message={`SES Central pasará de ${enEjecucion ?? 'la versión actual'} a ${elegida?.version ?? ''}${elegida?.tipo === 'prueba' ? ' (versión de prueba)' : ''}.\n\nSES Central también atiende el acceso de todas las empresas: su reinicio interrumpirá temporalmente el ingreso y el trabajo de todas ellas. Hacelo en un momento sin actividad comercial.\n\nAntes se respalda ses_global y se guarda la configuración. Si la versión nueva no arranca bien, se vuelve a la anterior. No se modifican las instancias A y B ni las bases de las empresas. ¿Continuar?`}
        confirmLabel="Actualizar SES Central"
        loading={enviando}
        onConfirm={confirmar}
        onCancel={() => setElegida(null)}
      />
    </SESSection>
  )
}
