import SESTable from '../ui/data/SESTable.jsx'
import SESCheckbox from '../ui/forms/SESCheckbox.jsx'
import SESNumberInput from '../ui/forms/SESNumberInput.jsx'
import { formatearMonto } from '../comprobantes/detalle/detalleComprobante.js'
import { formatearFecha } from '../comprobantes/listado/listadoComprobantes.js'
import { claveDe, errorDeImporte, nombreDocumento } from './ordenPago.js'

// Una tabla de débitos o de créditos. `todas` habilita la selección masiva del encabezado (sólo en débitos).
export default function TablaComprobantes({ filas, conVencimiento, rotuloSaldo, rotuloImporte, todas, elegidas, importes, senaladas, bloqueada, onElegir, onImporte }) {
  const marcadas = filas.filter((f) => elegidas.has(claveDe(f))).length
  const columnas = [['Comprobante'], ['Fecha'], ...(conVencimiento ? [['Vencimiento']] : []), ['Importe original', true], [rotuloSaldo, true], [rotuloImporte, true]]

  return (
    // La tabla llena su panel y se desplaza sola; el encabezado queda fijo.
    <SESTable className="h-full overflow-auto rounded-none border-0">
      <thead className="text-xs uppercase tracking-wide text-slate-500 [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-slate-50 [&_th]:shadow-[inset_0_-1px_0_#e2e8f0]">
        <tr>
          <th scope="col" className="w-8 px-2 py-1.5 text-left">
            {todas ? (
              <SESCheckbox
                aria-label="Seleccionar todos los débitos"
                checked={marcadas > 0 && marcadas === filas.length}
                ref={(nodo) => { if (nodo) nodo.indeterminate = marcadas > 0 && marcadas < filas.length }}
                disabled={bloqueada}
                onChange={() => todas(marcadas < filas.length)}
              />
            ) : <span className="sr-only">Selección</span>}
          </th>
          {columnas.map(([titulo, numerica]) => <th key={titulo} scope="col" className={`px-2 py-1.5 align-bottom xl:whitespace-nowrap ${numerica ? 'text-right' : 'text-left'}`}>{titulo}</th>)}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 text-slate-700">
        {filas.map((f) => {
          const clave = claveDe(f)
          const elegida = elegidas.has(clave)
          const nombre = nombreDocumento(f)
          const error = elegida ? errorDeImporte(f, importes[clave]) : null
          const senalada = senaladas.includes(clave)
          return (
            <tr key={clave} data-senalada={senalada || undefined} className={senalada ? 'bg-amber-50' : undefined}>
              <td className="px-2 py-0.5">
                <SESCheckbox aria-label={`Seleccionar ${nombre}`} checked={elegida} disabled={bloqueada} onChange={() => onElegir(f, !elegida)} />
              </td>
              <td className="min-w-44 px-2 py-0.5 font-medium">{nombre}</td>
              <td className="whitespace-nowrap px-2 py-0.5">{formatearFecha(f.fecha)}</td>
              {conVencimiento && <td className="whitespace-nowrap px-2 py-0.5">{f.vencimiento ? formatearFecha(f.vencimiento) : 'Sin informar'}</td>}
              <td className="whitespace-nowrap px-2 py-0.5 text-right tabular-nums">{formatearMonto(f.total)}</td>
              <td className="whitespace-nowrap px-2 py-0.5 text-right tabular-nums">{formatearMonto(f.saldo)}</td>
              <td className="w-36 px-2 py-0.5">
                {/* Sin límite de decimales en el campo: un importe de más se rechaza a la vista, no se recorta. */}
                <SESNumberInput
                  aria-label={`Importe de ${nombre}`}
                  aria-invalid={Boolean(error) || senalada}
                  value={importes[clave] ?? ''}
                  valueIsNumericString
                  decimals={20}
                  placeholder="0,00"
                  disabled={!elegida || bloqueada}
                  className={`min-h-7 rounded-lg px-1.5 [&_input]:h-6 [&_input]:w-28 [&_input]:min-w-full ${error || senalada ? 'border-red-400' : ''}`}
                  onValueChange={({ value }) => { if (value !== (importes[clave] ?? '')) onImporte(f, value) }}
                />
                {error && <p className="text-right text-xs font-medium text-red-600">{error}</p>}
              </td>
            </tr>
          )
        })}
      </tbody>
    </SESTable>
  )
}
