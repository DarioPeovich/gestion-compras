// Composición de saldos actuales (documento 14, sección 30). Presenta lo que calcula el backend: la pantalla no suma ni resta importes.
import { formatearMonto, rotuloComprobante } from '../comprobantes/detalle/detalleComprobante.js'
import { Numero, Tabla } from '../comprobantes/detalle/DetalleComprobanteVista.jsx'
import { formatearFecha, rutaDetalle } from '../comprobantes/listado/listadoComprobantes.js'
import SESButton from '../ui/actions/SESButton.jsx'

export const FILAS_POR_PAGINA = 25
const esCero = (valor) => /^-?0(\.0+)?$/.test(valor)

const rotulo = (fila) => (fila.numero_comprobante === null ? `${fila.tipo} (registro ${fila.id})` : rotuloComprobante(fila))

export default function ComposicionSaldos({ composicion, pagina, onPagina, onAbrir }) {
  const { filas, saldoComposicion, saldoGeneral, diferencia, coinciden } = composicion
  const paginas = Math.max(1, Math.ceil(filas.length / FILAS_POR_PAGINA))
  const actual = Math.min(Math.max(1, pagina), paginas)
  const visibles = filas.slice((actual - 1) * FILAS_POR_PAGINA, actual * FILAS_POR_PAGINA)

  return (
    <>
      {filas.length === 0
        ? <p className="text-sm text-slate-600">El proveedor no tiene deuda pendiente ni crédito disponible.</p>
        : (
          <Tabla columnas={[['Fecha'], ['Comprobante'], ['Importe original', true], ['Debe', true], ['Haber', true], ['Saldo acumulado', true]]}>
            {visibles.map((fila) => (
              <tr key={`${fila.origen}:${fila.id}`}>
                <td className="whitespace-nowrap px-3 py-3">{formatearFecha(fila.fecha)}</td>
                <td className="px-3 py-3">
                  {fila.detalle
                    ? <button type="button" className="font-medium text-blue-700 hover:underline" onClick={() => onAbrir(rutaDetalle(fila))}>{rotulo(fila)}</button>
                    : rotulo(fila)}
                </td>
                <Numero>{formatearMonto(fila.importeOriginal)}</Numero>
                <Numero>{esCero(fila.debe) ? '—' : formatearMonto(fila.debe)}</Numero>
                <Numero>{esCero(fila.haber) ? '—' : formatearMonto(fila.haber)}</Numero>
                <Numero>{formatearMonto(fila.saldo)}</Numero>
              </tr>
            ))}
          </Tabla>
        )}
      {paginas > 1 && (
        <div className="mt-3 flex items-center justify-end gap-3 text-sm text-slate-600">
          <SESButton variant="secondary" disabled={actual === 1} onClick={() => onPagina(actual - 1)}>Anterior</SESButton>
          <span>Página {actual} de {paginas}</span>
          <SESButton variant="secondary" disabled={actual === paginas} onClick={() => onPagina(actual + 1)}>Siguiente</SESButton>
        </div>
      )}
      {coinciden
        ? <p className="mt-4 text-right text-base font-semibold text-slate-900">Saldo general actual: {formatearMonto(saldoGeneral)}</p>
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
