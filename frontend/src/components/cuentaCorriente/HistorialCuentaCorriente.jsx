// Historial cronológico de Cuenta Corriente (documento 14, sección 30). Presenta lo que calcula el backend: la pantalla no suma ni resta importes.
import { esCero, formatearMonto } from '../comprobantes/detalle/detalleComprobante.js'
import { Numero, Tabla } from '../comprobantes/detalle/DetalleComprobanteVista.jsx'
import { formatearFecha, rutaDetalle } from '../comprobantes/listado/listadoComprobantes.js'
import Paginacion from './Paginacion.jsx'
import TotalesTabla from './TotalesTabla.jsx'
import { paginar } from './paginar.js'
import { rotuloOperacion } from './rotuloOperacion.js'

export default function HistorialCuentaCorriente({ historial, pagina, onPagina, onAbrir }) {
  const { desde, hasta, filas, saldoAnterior, totalDebe, totalHaber, saldoCierre, saldoGeneral } = historial
  const { paginas, actual, visibles } = paginar(filas, pagina)
  const etiquetaCierre = hasta ? `Saldo al cierre del período (${formatearFecha(hasta)})` : 'Saldo al cierre del período'

  return (
    <>
      <p className="mb-3 text-right text-sm font-semibold text-slate-800">
        {desde ? `Saldo anterior al ${formatearFecha(desde)}` : 'Saldo anterior'}: {formatearMonto(saldoAnterior)}
      </p>
      {filas.length === 0
        ? <p className="text-sm text-slate-600">No hay movimientos en el período.</p>
        : (
          <Tabla
            columnas={[['Fecha'], ['Comprobante'], ['Debe', true], ['Haber', true], ['Saldo', true]]}
            pie={<TotalesTabla columnasIniciales={2} etiqueta={etiquetaCierre} debe={totalDebe} haber={totalHaber} saldo={saldoCierre} />}
          >
            {visibles.map((fila) => (
              <tr key={`${fila.origen}:${fila.id}:${fila.anulacion}`}>
                <td className="whitespace-nowrap px-3 py-3">{formatearFecha(fila.fecha)}</td>
                <td className="px-3 py-3">
                  {fila.detalle
                    ? <button type="button" className="font-medium text-blue-700 hover:underline" onClick={() => onAbrir(rutaDetalle(fila))}>{rotuloOperacion(fila)}</button>
                    : rotuloOperacion(fila)}
                </td>
                <Numero>{esCero(fila.debe) ? '—' : formatearMonto(fila.debe)}</Numero>
                <Numero>{esCero(fila.haber) ? '—' : formatearMonto(fila.haber)}</Numero>
                <Numero>{formatearMonto(fila.saldo)}</Numero>
              </tr>
            ))}
          </Tabla>
        )}
      <Paginacion actual={actual} paginas={paginas} onPagina={onPagina} />
      {filas.length === 0 && (
        <p className="mt-4 text-right text-sm font-semibold text-slate-800">{etiquetaCierre}: {formatearMonto(saldoCierre)}</p>
      )}
      {saldoCierre !== saldoGeneral && (
        <p className="mt-4 text-right text-sm font-semibold text-slate-900">Saldo general actual: {formatearMonto(saldoGeneral)}</p>
      )}
    </>
  )
}
