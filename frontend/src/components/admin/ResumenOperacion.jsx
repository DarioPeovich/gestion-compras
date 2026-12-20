import SESButton from '../ui/actions/SESButton.jsx'
import { TONOS } from './estadoInstalacion.js'
import { fechaHora24 } from './formatoFecha.js'

// El recuadro destacado de la última operación, con acceso a la ventana.
export default function ResumenOperacion({ operacion, resultado, asunto, alVerDetalle, nota = '' }) {
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 rounded border-2 px-3 py-2 ${TONOS[resultado.tono]}`} role="status">
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <p className="font-semibold">{resultado.titulo}</p>
        <p>
          {asunto}
          <span className="ml-2 text-xs opacity-75">{fechaHora24(operacion.inicio)}</span>
        </p>
        {operacion.estado === 'EN_CURSO' && <p>{operacion.paso}…</p>}
        {operacion.mensaje && <p className="whitespace-pre-line">{operacion.mensaje}</p>}
        {nota && <p className="mt-1 border-t border-current/20 pt-1 font-medium">{nota}</p>}
      </div>
      <SESButton size="sm" variant="secondary" onClick={alVerDetalle} title="Abre la ventana con el paso actual o el resultado">Ver detalle</SESButton>
    </div>
  )
}
