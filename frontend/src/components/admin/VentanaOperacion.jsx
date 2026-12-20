import { CircleCheck, LoaderCircle, TriangleAlert, Undo2 } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'

import SESButton from '../ui/actions/SESButton.jsx'
import { TONOS } from './estadoInstalacion.js'
import { hora24 } from './formatoFecha.js'

// Ventana de progreso y resultado de una operación del servidor. Ocultarla no cancela nada y nunca se cierra sola.
const ICONOS = { curso: LoaderCircle, exito: CircleCheck, recuperada: Undo2, intervencion: TriangleAlert }

const hora = (fecha) => (fecha ? hora24(fecha) : '')

export default function VentanaOperacion({ ventana, operacion, onCerrar, titulo, presentar, datos, detalle }) {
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

  // Sólo se muestra la operación de este pedido. Sin respuesta al enviarlo, la que esté en curso y coincida.
  const propia = ventana.id
    ? operacion?.id === ventana.id
    : Boolean(ventana.error) && operacion?.estado === 'EN_CURSO' && ventana.coincide?.(operacion)
  const vista = !ventana.enviando && propia ? operacion : null
  const enCurso = vista?.estado === 'EN_CURSO'
  const enEspera = enCurso || (!vista && !ventana.error)
  const resultado = vista
    ? presentar(vista)
    : ventana.error ? { tono: 'intervencion', titulo: ventana.error.titulo } : { tono: 'curso', titulo: ventana.enviando ? 'Enviando el pedido al servidor…' : 'Consultando la operación…' }
  const Icono = ICONOS[resultado.tono]

  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-950/55 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby={tituloId} className="max-h-full w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 text-sm text-slate-700 shadow-2xl">
        <h2 id={tituloId} className="text-xl font-semibold text-slate-900">{titulo}</h2>

        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          {datos(vista).filter(([, valor]) => valor).map(([nombre, valor]) => (
            <div key={nombre} className="contents">
              <dt className="text-slate-500">{nombre}</dt>
              <dd className="font-semibold text-slate-900 [overflow-wrap:anywhere]">{valor}</dd>
            </div>
          ))}
        </dl>

        <div className={`mt-4 flex gap-3 rounded-xl border-2 p-4 ${TONOS[resultado.tono]}`} role="status" aria-live="polite">
          <Icono aria-hidden="true" size={28} className={`shrink-0 ${enEspera ? 'animate-spin' : ''}`} />
          <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
            <p className="text-base font-semibold">{resultado.titulo}</p>
            {enCurso && <p>Paso actual: <strong>{vista.paso}…</strong></p>}
            {vista?.mensaje && <p className="whitespace-pre-line">{vista.mensaje}</p>}
            {!vista && ventana.error && <p>{ventana.error.mensaje}</p>}
          </div>
        </div>

        {vista && detalle?.(vista)}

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
          {enCurso && <p className="flex-1 text-xs text-slate-500">Ocultar no cancela: la operación sigue en el servidor. Se vuelve a ver con «Ver detalle».</p>}
          <SESButton ref={boton} variant={enEspera ? 'secondary' : 'primary'} onClick={onCerrar}>
            {enEspera ? 'Ocultar ventana' : 'Cerrar'}
          </SESButton>
        </div>
      </div>
    </div>
  )
}
