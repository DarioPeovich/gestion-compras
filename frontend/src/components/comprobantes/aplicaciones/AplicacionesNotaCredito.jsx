import { useCallback, useEffect, useState } from 'react'
import { consultarAplicaciones } from '../../../services/aplicacionNotasCreditoService.js'
import SESButton from '../../ui/actions/SESButton'
import { Bloque, Numero, Tabla } from '../detalle/DetalleComprobanteVista.jsx'
import { formatearMonto, rotuloComprobante } from '../detalle/detalleComprobante.js'
import { formatearFecha } from '../listado/listadoComprobantes.js'
import { tieneCredito } from './aplicacionNotaCredito.js'
import DialogoAplicarNotaCredito from './DialogoAplicarNotaCredito.jsx'
import DialogoRevertirAplicacion from './DialogoRevertirAplicacion.jsx'

// `onCambio` avisa que los saldos cambiaron para que la pantalla que la contiene actualice los suyos.
export default function AplicacionesNotaCredito({ notaId, onCambio, onAbrirComprobante }) {
  const [datos, setDatos] = useState(null)
  const [dialogo, setDialogo] = useState(null)
  const cargar = useCallback(() => consultarAplicaciones(notaId).then(setDatos).catch(() => setDatos({ error: true })), [notaId])
  useEffect(() => { cargar() }, [cargar])

  const actualizar = () => { cargar(); onCambio?.() }
  // Al cerrar sin confirmar también se actualiza: el diálogo pudo mostrar saldos más nuevos que los de la pantalla.
  const cerrar = () => { setDialogo(null); actualizar() }

  if (!datos || datos.error) {
    return (
      <Bloque titulo="Aplicaciones">
        {datos?.error
          ? <div className="flex items-center gap-3 text-sm text-red-700" role="alert">No se pudieron consultar las aplicaciones.<SESButton variant="secondary" size="sm" onClick={() => { setDatos(null); cargar() }}>Reintentar</SESButton></div>
          : <p className="text-sm text-slate-600">Cargando aplicaciones…</p>}
      </Bloque>
    )
  }

  const { nota, aplicaciones, facturas, puedeOperar } = datos
  return (
    <>
      <Bloque titulo="Crédito disponible">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-2xl font-semibold tabular-nums text-slate-900">{formatearMonto(nota.disponible)}</p>
          {puedeOperar && tieneCredito(nota) && facturas.length > 0 && <SESButton onClick={() => setDialogo({ tipo: 'aplicar' })}>Aplicar a factura</SESButton>}
        </div>
        {puedeOperar && tieneCredito(nota) && facturas.length === 0 && <p className="mt-2 text-sm text-slate-600">No hay facturas con saldo pendiente de este proveedor.</p>}
      </Bloque>
      <Bloque titulo="Aplicaciones">
        {aplicaciones.length === 0 ? <p className="text-sm text-slate-600">La nota todavía no se aplicó a ninguna factura.</p> : (
          <Tabla columnas={[['Fecha'], ['Factura'], ['Importe', true], ['Operador'], ['Estado'], ['Acciones']]}>
            {aplicaciones.map((a) => (
              <tr key={a.id}>
                <td className="whitespace-nowrap px-3 py-3">{formatearFecha(a.fecha)}</td>
                <td className="px-3 py-3"><SESButton variant="ghost" size="sm" onClick={() => onAbrirComprobante(a.destino.id)}>{rotuloComprobante(a.destino)}</SESButton></td>
                <Numero>{formatearMonto(a.importe)}</Numero>
                <td className="px-3 py-3">{a.operador ?? '—'}</td>
                <td className="min-w-52 px-3 py-3">
                  {a.reversion
                    ? <span className="text-slate-500">Revertida el {formatearFecha(a.reversion.fecha)}{a.reversion.operador && ` por ${a.reversion.operador}`}{a.reversion.motivo && `: ${a.reversion.motivo}`}</span>
                    : 'Vigente'}
                </td>
                <td className="px-3 py-3">
                  {a.revertible && <SESButton variant="secondary" size="sm" onClick={() => setDialogo({ tipo: 'revertir', aplicacion: a })}>Revertir</SESButton>}
                </td>
              </tr>
            ))}
          </Tabla>
        )}
      </Bloque>
      {dialogo?.tipo === 'aplicar' && <DialogoAplicarNotaCredito notaId={notaId} onCerrar={cerrar} onAplicada={cerrar} onGuardada={actualizar} />}
      {dialogo?.tipo === 'revertir' && <DialogoRevertirAplicacion notaId={notaId} aplicacion={dialogo.aplicacion} onCerrar={cerrar} onRevertida={cerrar} />}
    </>
  )
}
