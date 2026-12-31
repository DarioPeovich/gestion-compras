import SESSection from '../ui/layout/SESSection.jsx'
import SESTable from '../ui/data/SESTable.jsx'
import { formatearMonto } from '../comprobantes/detalle/detalleComprobante.js'
import { claveDe, nombreDocumento } from './ordenPago.js'

const Tabla = ({ columnas, children }) => (
  <SESTable className="rounded-none border-0">
    <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
      <tr>{columnas.map(([titulo, numerica]) => <th key={titulo} scope="col" className={`px-5 py-3 ${numerica ? 'text-right' : 'text-left'}`}>{titulo}</th>)}</tr>
    </thead>
    <tbody className="divide-y divide-slate-100 text-slate-700">{children}</tbody>
  </SESTable>
)
const Monto = ({ valor }) => <td className="whitespace-nowrap px-5 py-3 text-right tabular-nums">{formatearMonto(valor)}</td>

// Muestra lo que devolvió la preparación: cruces, totales y saldos resultantes. No calcula la distribución.
export default function RevisionSeleccion({ preparacion, documentos }) {
  const nombre = (tipo, id) => nombreDocumento(documentos.get(`${tipo}:${id}`))
  const sinPago = Number(preparacion.neto) === 0

  return (
    <>
      <SESSection title="Distribución prevista" subtitle="Todavía no se registró ninguna operación." contentClassName="p-0">
        {sinPago && <p role="status" className="px-8 py-4 text-sm font-medium text-emerald-700">Los créditos cubren el importe seleccionado: no hace falta pagar con dinero nuevo.</p>}
        <Tabla columnas={[['Se aplica'], ['Sobre'], ['Importe', true]]}>
          {preparacion.cruces.map((c) => (
            <tr key={`${c.origen}:${c.origenId}:${c.debitoTipo}:${c.debitoId}`}>
              <td className="px-5 py-3">{c.origen === 'ORDEN_PAGO' ? 'Importe a pagar' : nombre(c.origen, c.origenId)}</td>
              <td className="px-5 py-3">{nombre(c.debitoTipo, c.debitoId)}</td>
              <Monto valor={c.importe} />
            </tr>
          ))}
        </Tabla>
      </SESSection>

      <SESSection className="mt-6" title="Saldos resultantes" contentClassName="p-0">
        <Tabla columnas={[['Comprobante'], ['Saldo actual', true], ['Importe', true], ['Saldo resultante', true]]}>
          {[...preparacion.debitos, ...preparacion.creditos].map((f) => (
            <tr key={claveDe(f)}>
              <td className="px-5 py-3">{nombre(f.tipo, f.id)}</td>
              <Monto valor={f.saldo} />
              <Monto valor={f.importe} />
              <Monto valor={f.saldoResultante} />
            </tr>
          ))}
        </Tabla>
      </SESSection>
    </>
  )
}
