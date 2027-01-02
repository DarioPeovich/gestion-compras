import { Numero } from '../comprobantes/detalle/DetalleComprobanteVista.jsx'
import { formatearMonto } from '../comprobantes/detalle/detalleComprobante.js'

export default function TotalesTabla({ columnasIniciales, etiqueta = 'Totales', debe, haber, saldo }) {
  return (
    <tfoot className="border-t-2 border-slate-200 bg-slate-100 font-semibold text-slate-900">
      <tr>
        <th scope="row" colSpan={columnasIniciales} className="px-3 py-3 text-left">{etiqueta}</th>
        <Numero>{formatearMonto(debe)}</Numero>
        <Numero>{formatearMonto(haber)}</Numero>
        <Numero>{formatearMonto(saldo)}</Numero>
      </tr>
    </tfoot>
  )
}
