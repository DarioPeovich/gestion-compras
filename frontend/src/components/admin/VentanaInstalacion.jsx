import { CircleCheck, LoaderCircle, TriangleAlert, Undo2 } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'

import SESButton from '../ui/actions/SESButton.jsx'
import { presentarInstalacion, TONOS } from './estadoInstalacion.js'

// Ventana de progreso y resultado. Ocultarla no cancela nada y nunca se cierra sola.
const ICONOS = { curso: LoaderCircle, exito: CircleCheck, recuperada: Undo2, intervencion: TriangleAlert }

const hora = (fecha) => (fecha ? new Date(fecha).toLocaleTimeString('es-AR') : '')

export default function VentanaInstalacion({ ventana, operacion, onCerrar }) {
  const tituloId = useId()
  const boton = useRef(null)
  const abierta = ventana !== null

  useEffect(() => {
    if (!abierta) return undefined
    boton.current?.focus()
    const tecla = (evento) => { if (evento.key === 'Escape') onCerrar() }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  }, [abierta, onCerrar])

  if (!abierta) return null

  // Mientras se envía el pedido, o si fue rechazado, lo que informa el servidor es de una operación anterior.
  const vista = !ventana.enviando && operacion?.version === ventana.version && (!ventana.error || operacion.estado === 'EN_CURSO') ? operacion : null
  const enCurso = vista?.estado === 'EN_CURSO'
  const instancia = vista?.instancia ?? ventana.instancia
  let { tono, titulo } = vista ? presentarInstalacion(vista) : { tono: 'curso', titulo: 'Enviando el pedido al servidor…' }
  if (!vista && ventana.error) ({ tono, titulo } = { tono: 'intervencion', titulo: ventana.error.titulo })
  const Icono = ICONOS[tono]

  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-950/55 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby={tituloId} className="max-h-full w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 text-sm text-slate-700 shadow-2xl">
        <h2 id={tituloId} className="text-xl font-semibold text-slate-900">Instalación de versión</h2>

        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-slate-500">Versión</dt>
          <dd className="font-mono font-semibold text-slate-900">{ventana.version}</dd>
          <dt className="text-slate-500">Instancia destino</dt>
          <dd className="font-semibold text-slate-900">{instancia ? `Instancia ${instancia} (PILOTO)` : 'PILOTO'}</dd>
        </dl>

        <div className={`mt-4 flex gap-3 rounded-xl border-2 p-4 ${TONOS[tono]}`} role="status" aria-live="polite">
          <Icono aria-hidden="true" size={28} className={`shrink-0 ${enCurso || ventana.enviando ? 'animate-spin' : ''}`} />
          <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
            <p className="text-base font-semibold">{titulo}</p>
            {enCurso && <p>Paso actual: <strong>{vista.paso}…</strong></p>}
            {vista?.mensaje && <p>{vista.mensaje}</p>}
            {!vista && ventana.error && <p>{ventana.error.mensaje}</p>}
          </div>
        </div>

        {vista?.pasos?.length > 0 && (
          <div className="mt-4">
            <p className="font-medium text-slate-900">Pasos registrados</p>
            <ol className="mt-1 space-y-1">
              {vista.pasos.map((paso, indice) => (
                <li key={`${paso.texto}-${indice}`} className={`flex justify-between gap-3 ${enCurso && indice === vista.pasos.length - 1 ? 'font-semibold text-blue-800' : 'text-slate-600'}`}>
                  <span>{indice + 1}. {paso.texto}</span>
                  <span className="shrink-0 text-xs text-slate-400">{hora(paso.en)}</span>
                </li>
              ))}
            </ol>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
          {enCurso && <p className="flex-1 text-xs text-slate-500">Ocultar no cancela: la instalación sigue en el servidor. Se vuelve a ver con «Ver detalle».</p>}
          <SESButton ref={boton} variant={enCurso || ventana.enviando ? 'secondary' : 'primary'} onClick={onCerrar}>
            {enCurso || ventana.enviando ? 'Ocultar ventana' : 'Cerrar'}
          </SESButton>
        </div>
      </div>
    </div>
  )
}
