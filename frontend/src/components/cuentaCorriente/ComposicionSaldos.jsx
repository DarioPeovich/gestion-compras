// Composición de saldos actuales (documento 14, sección 30). Presenta lo que calcula el backend: la pantalla no suma ni resta importes.
import { esCero, formatearMonto } from '../comprobantes/detalle/detalleComprobante.js'
import { Numero, Tabla } from '../comprobantes/detalle/DetalleComprobanteVista.jsx'
import { formatearFecha, rutaDetalle } from '../comprobantes/listado/listadoComprobantes.js'
import Paginacion from './Paginacion.jsx'
import TotalesTabla from './TotalesTabla.jsx'
import { paginar } from './paginar.js'
import { rotuloOperacion } from './rotuloOperacion.js'

export default function ComposicionSaldos({ composicion, pagina, onPagina, onAbrir }) {
  const { filas, totalDebe, totalHaber, saldoComposicion, saldoGeneral, diferencia, coinciden } = composicion
  const { paginas, actual, visibles } = paginar(filas, pagina)

  return (
    <>
      {filas.length === 0
        ? <p className="text-sm text-slate-600">El proveedor no tiene deuda pendiente ni crédito disponible.</p>
        : (
          <Tabla
            columnas={[['Fecha'], ['Comprobante'], ['Importe original', true], ['Debe', true], ['Haber', true], ['Saldo', true]]}
            pie={<TotalesTabla columnasIniciales={3} debe={totalDebe} haber={totalHaber} saldo={saldoComposicion} />}
          >
            {visibles.map((fila) => (
              <tr key={`${fila.origen}:${fila.id}`}>
                <td className="whitespace-nowrap px-3 py-3">{formatearFecha(fila.fecha)}</td>
                <td className="px-3 py-3">
                  {fila.detalle
                    ? <button type="button" className="font-medium text-blue-700 hover:underline" onClick={() => onAbrir(rutaDetalle(fila))}>{rotuloOperacion(fila)}</button>
                    : rotuloOperacion(fila)}
                </td>
                <Numero>{formatearMonto(fila.importeOriginal)}</Numero>
                <Numero>{esCero(fila.debe) ? '—' : formatearMonto(fila.debe)}</Numero>
                <Numero>{esCero(fila.haber) ? '—' : formatearMonto(fila.haber)}</Numero>
                <Numero>{formatearMonto(fila.saldo)}</Numero>
              </tr>
            ))}
          </Tabla>
        )}
      <Paginacion actual={actual} paginas={paginas} onPagina={onPagina} />
      {coinciden
        ? filas.length === 0 && <p className="mt-4 text-right text-base font-semibold text-slate-900">Saldo general actual: {formatearMonto(saldoGeneral)}</p>
        : (
          <div role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-semibold">La composición no concilia con el saldo general.</p>
            <p>Saldo de la composición: {formatearMonto(saldoComposicion)}</p>
            <p>Saldo general: {formatearMonto(saldoGeneral)}</p>
            <p>Diferencia (general menos composición): {formatearMonto(diferencia)}</p>
          </div>
        )}
    </>
  )
}
