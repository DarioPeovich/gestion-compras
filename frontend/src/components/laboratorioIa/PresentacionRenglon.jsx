import { useState } from 'react'
import SESBadge from '../ui/feedback/SESBadge'
import SESButton from '../ui/actions/SESButton'
import { MODOS_FACTURACION, construirDecision, estadoPresentacion } from './laboratorioIaPresentaciones'
import { valorOVacio } from './laboratorioIaPresentacion'

// Presentación documental de un renglón (Laboratorio IA, experimental): el operador confirma si la cantidad impresa está en
// UNIDAD o en PACK y, para PACK, cuántas unidades trae. PackVenta / PackCompra del maestro se muestran sólo como
// referencia: no completan ni confirman nada. El borrador parte de lo vigente guardado; la pantalla remonta este componente
// (key) cuando cambia el artículo SES o lo guardado. Se guarda en un archivo JSON del laboratorio, no en el documento.
export default function PresentacionRenglon({
  numeroLinea, articuloId, maestro, registro, invalidadas = [], bloqueado = false, desconocido = false, errorSincronizacion = '', onGuardar, onReintentar,
}) {
  const guardada = estadoPresentacion(registro, articuloId)
  const [matchingCorrecto, setMatchingCorrecto] = useState(guardada.matchingCorrecto)
  const [modo, setModo] = useState(guardada.modoFacturacion)
  const [unidades, setUnidades] = useState(guardada.unidadesPorPack == null ? '' : String(guardada.unidadesPorPack))
  const [error, setError] = useState('')

  // Estado real desconocido (la lectura al servidor falló): no se muestra ninguna confirmación como vigente.
  if (desconocido) {
    return (
      <div className="w-60 space-y-2 text-xs" data-presentacion={numeroLinea} data-estado="desconocido">
        <SESBadge variant="danger" size="sm">Estado desconocido</SESBadge>
        <p className="text-red-700">{errorSincronizacion}</p>
        <SESButton variant="secondary" size="sm" onClick={() => onReintentar?.()}>Reintentar</SESButton>
      </div>
    )
  }
  if (articuloId == null) return <span className="text-slate-400">—</span>

  const guardar = (confirmar) => {
    const decision = construirDecision({ articuloId, matchingCorrecto, modoFacturacion: modo, unidadesTexto: unidades, confirmar })
    if (decision.error) { setError(decision.error); return }
    setError('')
    onGuardar(numeroLinea, decision.cuerpo)
  }
  const datosMaestros = maestro?.datos
  return (
    <div className="w-60 space-y-2 text-xs" data-presentacion={numeroLinea}>
      <div className="flex items-center gap-2">
        <SESBadge variant={guardada.estado === 'CONFIRMADO' ? 'success' : 'warning'} size="sm">
          {guardada.estado === 'CONFIRMADO' ? 'Confirmada' : 'Pendiente'}
        </SESBadge>
      </div>
      {guardada.advertencia && <p className="text-amber-700">{guardada.advertencia}</p>}
      {invalidadas.length > 0 && (
        <div className="text-slate-500" data-historial={numeroLinea}>
          <p>Confirmaciones invalidadas ({invalidadas.length}), conservadas como historial:</p>
          <ul className="list-disc pl-4">
            {invalidadas.map((anterior) => (
              <li key={anterior.invalidadaEn}>
                {anterior.modoFacturacion ?? 'sin modalidad'}{anterior.unidadesPorPack == null ? '' : ` x ${anterior.unidadesPorPack}`} · artículo {anterior.articuloSesId ?? '—'} · {anterior.motivoInvalidacion === 'EVIDENCIA_CAMBIADA' ? 'cambió la evidencia' : 'cambió el artículo'}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-slate-500">
        Referencia del maestro SES (no confirma nada): pack_cantidad {valorOVacio(datosMaestros?.packVenta)} · pack_compra {valorOVacio(datosMaestros?.packCompra)}
      </p>
      <label className="flex items-center gap-2">
        <input type="checkbox" disabled={bloqueado} checked={matchingCorrecto} onChange={(evento) => setMatchingCorrecto(evento.target.checked)} />
        El artículo SES corresponde
      </label>
      <div className="flex gap-3">
        {MODOS_FACTURACION.map((opcion) => (
          <label key={opcion} className="flex items-center gap-1">
            <input type="radio" name={`modo-${numeroLinea}`} disabled={bloqueado} checked={modo === opcion} onChange={() => setModo(opcion)} />
            {opcion}
          </label>
        ))}
      </div>
      {modo === 'PACK' && (
        <label className="flex items-center gap-2">
          Unidades por pack
          <input
            type="text"
            inputMode="numeric"
            disabled={bloqueado}
            value={unidades}
            onChange={(evento) => setUnidades(evento.target.value)}
            className="w-16 rounded border border-slate-300 px-1 py-0.5"
            aria-label={`Unidades por pack del renglón ${numeroLinea}`}
          />
        </label>
      )}
      {(error || errorSincronizacion) && <p className="text-red-700">{error || errorSincronizacion}</p>}
      {bloqueado && <p className="text-slate-500">Sincronizando con el servidor…</p>}
      <div className="flex gap-2">
        <SESButton variant="primary" size="sm" disabled={bloqueado} onClick={() => guardar(true)}>Confirmar</SESButton>
        <SESButton variant="ghost" size="sm" disabled={bloqueado} onClick={() => guardar(false)}>Guardar borrador</SESButton>
      </div>
    </div>
  )
}
