// Aplicar una nota de crédito a una factura del mismo proveedor. Sólo necesita el identificador de la nota: se puede abrir desde cualquier pantalla.
import { useCallback, useEffect, useState } from 'react'
import { aplicarNotaCredito, consultarAplicaciones } from '../../../services/aplicacionNotasCreditoService.js'
import SESButton from '../../ui/actions/SESButton'
import SESDatePicker from '../../ui/forms/SESDatePicker'
import SESField from '../../ui/forms/SESField'
import SESNumberInput from '../../ui/forms/SESNumberInput'
import { formatearMonto, rotuloComprobante } from '../detalle/detalleComprobante.js'
import { formatearFecha } from '../listado/listadoComprobantes.js'
import { errorDeFecha, esResultadoIncierto, fechaMinima, hoy, maximoAplicable, mensajeDeRechazo, nuevaOperacionId, simularAplicacion, tieneCredito } from './aplicacionNotaCredito.js'
import VentanaAplicacion from './VentanaAplicacion.jsx'

export default function DialogoAplicarNotaCredito({ notaId, onCerrar, onAplicada, onGuardada }) {
  const [datos, setDatos] = useState(null)
  const [facturaId, setFacturaId] = useState(null)
  const [importe, setImporte] = useState('')
  const [fecha, setFecha] = useState(() => hoy())
  const [aviso, setAviso] = useState(null)
  const [enviando, setEnviando] = useState(false)
  // Pedido enviado cuyo resultado se desconoce: se reenvía tal cual, sin rearmarlo con saldos nuevos.
  const [pendiente, setPendiente] = useState(null)
  const [recuperado, setRecuperado] = useState(null)

  const cargar = useCallback(() => consultarAplicaciones(notaId).then(setDatos).catch(() => setDatos({ error: true })), [notaId])
  useEffect(() => { cargar() }, [cargar])

  const nota = datos?.nota
  const factura = datos?.facturas?.find((f) => f.id === facturaId)
  const resultado = factura && simularAplicacion(nota, factura, importe)
  const minima = factura && fechaMinima(nota.fecha, factura.fecha)
  const errorFecha = factura && errorDeFecha(fecha, minima)

  const elegir = (elegida) => {
    setFacturaId(elegida.id)
    setImporte(maximoAplicable(nota, elegida))
    setAviso(null)
  }

  const confirmar = async () => {
    const pedido = pendiente ?? { facturaId, importe, fecha, saldoNota: nota.disponible, saldoFactura: factura.saldo, operacionId: nuevaOperacionId() }
    setEnviando(true)
    setAviso(null)
    try {
      const respuesta = await aplicarNotaCredito(notaId, pedido)
      if (!pendiente) return onAplicada()
      setRecuperado({ ...respuesta, destino: rotuloComprobante(factura) })
      onGuardada?.()
    } catch (error) {
      if (esResultadoIncierto(error)) {
        setPendiente(pedido)
        setAviso('No se pudo saber si la aplicación se guardó. Reintente para comprobarlo: no se aplicará dos veces. Si cierra, revise el historial antes de volver a aplicar.')
      } else {
        setPendiente(null)
        await cargar()
        setAviso(mensajeDeRechazo(error))
      }
      setEnviando(false)
    }
  }

  if (recuperado) {
    return (
      <VentanaAplicacion titulo="Aplicación registrada" onCerrar={onCerrar} acciones={<SESButton onClick={onCerrar}>Cerrar</SESButton>}>
        <p role="status" className="text-sm text-slate-700">
          La aplicación de {formatearMonto(recuperado.aplicacion.importe)} a {recuperado.destino} quedó registrada.
        </p>
        <dl className="space-y-1 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
          <div className="flex justify-between gap-4"><dt>Crédito disponible</dt><dd className="font-semibold tabular-nums">{formatearMonto(recuperado.nota.disponible)}</dd></div>
          <div className="flex justify-between gap-4"><dt>Saldo de la factura</dt><dd className="font-semibold tabular-nums">{formatearMonto(recuperado.factura.saldo)}</dd></div>
        </dl>
      </VentanaAplicacion>
    )
  }
  const fijo = enviando || Boolean(pendiente)

  return (
    <VentanaAplicacion
      titulo="Aplicar a factura"
      onCerrar={onCerrar}
      ocupado={enviando}
      acciones={(
        <>
          <SESButton variant="secondary" onClick={onCerrar} disabled={enviando}>Cancelar</SESButton>
          <SESButton onClick={confirmar} disabled={enviando || !factura || Boolean(resultado?.error) || Boolean(errorFecha)}>
            {enviando ? 'Aplicando…' : pendiente ? 'Reintentar' : 'Confirmar aplicación'}
          </SESButton>
        </>
      )}
    >
      {!datos && <p className="text-sm text-slate-600">Cargando facturas…</p>}
      {datos?.error && (
        <div role="alert" className="space-y-2 text-sm text-red-700">
          <p>No se pudieron consultar las facturas.</p>
          <SESButton variant="secondary" size="sm" onClick={() => { setDatos(null); cargar() }}>Reintentar</SESButton>
        </div>
      )}
      {nota && (
        <p className="text-sm text-slate-700">
          <span className="font-semibold">{nota.proveedor}</span> · {rotuloComprobante(nota)} · Crédito disponible {formatearMonto(nota.disponible)}
        </p>
      )}
      {aviso && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{aviso}</p>}
      {nota && (!tieneCredito(nota) || datos.facturas.length === 0) && (
        <p className="text-sm text-slate-600">
          {tieneCredito(nota) ? 'No hay facturas con saldo pendiente de este proveedor.' : 'La nota ya no tiene crédito disponible.'}
        </p>
      )}
      {nota && tieneCredito(nota) && datos.facturas.length > 0 && (
        <fieldset className="max-h-64 divide-y divide-slate-200 overflow-y-auto rounded-xl border border-slate-200">
          <legend className="sr-only">Facturas pendientes</legend>
          {datos.facturas.map((f) => (
            <label key={f.id} className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-slate-50">
              <input type="radio" name="factura" checked={f.id === facturaId} onChange={() => elegir(f)} disabled={fijo} />
              <span className="flex-1 font-medium text-slate-800">{rotuloComprobante(f)}</span>
              <span className="text-slate-500">{formatearFecha(f.fecha)}</span>
              <span className="w-40 text-right tabular-nums text-slate-800">{formatearMonto(f.saldo)}</span>
            </label>
          ))}
        </fieldset>
      )}
      {factura && tieneCredito(nota) && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <SESField label="Importe a aplicar" required error={resultado.error} hint={`Máximo ${formatearMonto(maximoAplicable(nota, factura))}`}>
              <SESNumberInput
                value={importe} valueIsNumericString decimals={6} placeholder="0,00" disabled={fijo} aria-label="Importe a aplicar"
                onValueChange={(valores) => setImporte(valores.value)}
              />
            </SESField>
            <SESField label="Fecha efectiva" required error={errorFecha}>
              <SESDatePicker value={fecha} min={minima} max={hoy()} disabled={fijo} aria-label="Fecha efectiva" onChange={(e) => setFecha(e.target.value)} />
            </SESField>
          </div>
          {!resultado.error && (
            <dl className="space-y-1 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
              <div className="flex justify-between gap-4"><dt>Crédito disponible después</dt><dd className="font-semibold tabular-nums">{formatearMonto(resultado.saldoNota)}</dd></div>
              <div className="flex justify-between gap-4"><dt>Saldo de la factura después</dt><dd className="font-semibold tabular-nums">{formatearMonto(resultado.saldoFactura)}</dd></div>
            </dl>
          )}
        </>
      )}
    </VentanaAplicacion>
  )
}
