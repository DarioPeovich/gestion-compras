import { ArrowLeft } from 'lucide-react'
import SESButton from '../../ui/actions/SESButton'
import SESTable from '../../ui/data/SESTable'
import {
  casoPresentacion,
  datosDelComprobante,
  esCero,
  filasTributos,
  formatearDecimal,
  formatearMonto,
  resumenImportes,
} from './detalleComprobante.js'

export function VolverAlListado({ onVolver, rotulo = 'Volver al listado' }) {
  return (
    <SESButton variant="secondary" icon={ArrowLeft} onClick={onVolver}>{rotulo}</SESButton>
  )
}

export function Bloque({ titulo, children }) {
  return (
    <section className="mt-8 first:mt-0">
      <h3 className="mb-3 border-b border-slate-200 pb-2 text-base font-semibold text-slate-800">{titulo}</h3>
      {children}
    </section>
  )
}

export function Datos({ pares }) {
  return (
    <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {pares.map(([etiqueta, valor]) => (
        <div key={etiqueta}>
          <dt className="text-xs uppercase tracking-wide text-slate-500">{etiqueta}</dt>
          <dd className="mt-1 text-sm font-medium text-slate-800">{valor}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Tabla({ columnas, children, pie }) {
  return (
    <SESTable>
      <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
        <tr>
          {columnas.map(([etiqueta, numerica]) => (
            <th key={etiqueta} className={`px-3 py-3 font-semibold ${numerica ? 'text-right' : 'text-left'}`}>{etiqueta}</th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-200 text-slate-700">{children}</tbody>
      {pie}
    </SESTable>
  )
}

export const Numero = ({ children }) => <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{children}</td>

function DetalleArticulos({ items }) {
  // Las columnas de impuestos específicos sólo aparecen cuando algún renglón los registró.
  const impuestos = [['icl', 'ICL'], ['idc', 'IDC'], ['imp_interno', 'Imp. interno']]
    .filter(([campo]) => items.some((item) => !esCero(item[campo])))
  return (
    <>
      <Tabla columnas={[['Código'], ['Descripción'], ['Cantidad', true], ['Costo unitario', true], ['Importe', true], ['IVA %', true], ['IVA', true], ...impuestos.map(([, etiqueta]) => [etiqueta, true])]}>
        {items.map((item) => (
          <tr key={item.id}>
            <td className="whitespace-nowrap px-3 py-3">{item.codigo ?? '—'}</td>
            <td className="px-3 py-3">{item.descripcion}</td>
            <Numero>{formatearDecimal(item.cantidad, 0)}</Numero>
            <Numero>{formatearMonto(item.precio_costo)}</Numero>
            <Numero>{formatearMonto(item.importe)}</Numero>
            <Numero>{formatearDecimal(item.alicuota_iva, 0)}</Numero>
            <Numero>{formatearMonto(item.iva)}</Numero>
            {impuestos.map(([campo]) => <Numero key={campo}>{formatearMonto(item[campo])}</Numero>)}
          </tr>
        ))}
      </Tabla>
      <p className="mt-2 text-xs text-slate-500">Valores de cada renglón. Los importes fiscales registrados son los del detalle fiscal y el resumen.</p>
    </>
  )
}

function DetalleFiscal({ iva, tributos }) {
  return (
    <div className="space-y-4">
      {iva.length > 0 && (
        <Tabla columnas={[['IVA por alícuota'], ['Base imponible', true], ['Importe', true]]}>
          {iva.map((fila) => (
            <tr key={fila.id}>
              <td className="px-3 py-3">{formatearDecimal(fila.alicuota, 0)} %</td>
              <Numero>{formatearMonto(fila.base)}</Numero>
              <Numero>{formatearMonto(fila.importe)}</Numero>
            </tr>
          ))}
        </Tabla>
      )}
      {tributos.length > 0 && (
        <Tabla columnas={[['Otros tributos'], ['Base imponible', true], ['Importe', true]]}>
          {filasTributos(tributos).map((fila) => (
            <tr key={fila.id} className={fila.desglose ? 'text-slate-500' : undefined}>
              <td className={fila.desglose ? 'py-2 pl-8 pr-3' : 'px-3 py-3'}>{fila.etiqueta}</td>
              <Numero>{fila.base == null ? '—' : formatearMonto(fila.base)}</Numero>
              <Numero>{formatearMonto(fila.importe)}</Numero>
            </tr>
          ))}
        </Tabla>
      )}
    </div>
  )
}

export function DatosRegistrados({ comprobante }) {
  const caso = casoPresentacion(comprobante)
  const { proveedor, items, iva, tributos, observaciones } = comprobante
  return (
    <>
      <Bloque titulo="Proveedor">
        <Datos pares={[['Razón social', proveedor.razon_social], ['CUIT', proveedor.cuit ?? 'Sin dato']]} />
      </Bloque>
      <Bloque titulo="Datos del comprobante">
        <Datos pares={datosDelComprobante(comprobante)} />
      </Bloque>
      {caso === 'ajuste' && (
        <Bloque titulo="Motivo del ajuste">
          <p className="whitespace-pre-line text-sm text-slate-700">{observaciones ?? 'Sin motivo registrado.'}</p>
          <p className="mt-2 text-sm font-semibold text-slate-800">Importe: {formatearMonto(comprobante.importes.total)}</p>
        </Bloque>
      )}
      {caso !== 'ajuste' && (
        <Bloque titulo="Detalle">
          {caso === 'articulos'
            ? <DetalleArticulos items={items} />
            : <p className="text-sm text-slate-600">Este comprobante no tiene detalle de artículos registrado.</p>}
        </Bloque>
      )}
      {(iva.length > 0 || tributos.length > 0) && (
        <Bloque titulo="Detalle fiscal">
          <DetalleFiscal iva={iva} tributos={tributos} />
        </Bloque>
      )}
      <Bloque titulo="Resumen">
        <dl className="ml-auto max-w-sm space-y-2 text-sm">
          {resumenImportes(comprobante).map(([etiqueta, valor]) => (
            <div key={etiqueta} className={`flex justify-between gap-4 ${etiqueta === 'Total' ? 'border-t border-slate-200 pt-2 text-base font-semibold text-slate-900' : 'text-slate-700'}`}>
              <dt>{etiqueta}</dt>
              <dd className="tabular-nums">{valor}</dd>
            </div>
          ))}
        </dl>
        {caso !== 'ajuste' && observaciones && (
          <div className="mt-4">
            <p className="text-xs uppercase tracking-wide text-slate-500">Observaciones</p>
            <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{observaciones}</p>
          </div>
        )}
      </Bloque>
    </>
  )
}

// Carga, comprobante no disponible y error de consulta.
export function EstadoDetalle({ consulta, children, sujeto = 'comprobante' }) {
  if (consulta.cargando) {
    return <p className="py-10 text-center text-sm text-slate-600">Cargando {sujeto}…</p>
  }
  if (consulta.noDisponible) {
    return <p className="py-10 text-center text-sm font-medium text-slate-700" role="alert">El {sujeto} no está disponible.</p>
  }
  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center" role="alert">
      <p className="text-sm text-red-700">
        {consulta.contextoCambio
          ? 'Cambió la sesión, la empresa o el operador. Recargá el detalle antes de continuar.'
          : `No se pudo consultar el ${sujeto}.`}
      </p>
      {children}
    </div>
  )
}
