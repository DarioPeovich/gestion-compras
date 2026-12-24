import { formatearDecimal, formatearRegistracion } from '../detalle/detalleComprobante.js'
import { Bloque, Datos, Numero, Tabla } from '../detalle/DetalleComprobanteVista.jsx'
import { formatearFecha } from '../listado/listadoComprobantes.js'
import { numeroRemito } from './criteriosRemitos.js'

export default function DatosRemito({ remito, deposito }) {
  const { proveedor, items } = remito
  return (
    <>
      <Bloque titulo="Proveedor">
        <Datos pares={[['Razón social', proveedor.razon_social], ['CUIT', proveedor.cuit ?? 'Sin dato']]} />
      </Bloque>
      <Bloque titulo="Datos del remito">
        <Datos pares={[
          ['Número', numeroRemito(remito)],
          ['Fecha de emisión', formatearFecha(remito.fecha)],
          ['Fecha de registración', formatearRegistracion(remito.registrado_el)],
          ['Registrado por', remito.operador ?? 'Sin dato'],
          ['Depósito', deposito ?? `Depósito N.º ${remito.deposito_id}`],
        ]} />
      </Bloque>
      <Bloque titulo="Artículos">
        {items.length === 0
          ? <p className="text-sm text-slate-600">Este remito no tiene artículos registrados.</p>
          : (
            <Tabla columnas={[['Código'], ['Descripción'], ['Cantidad', true]]}>
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="whitespace-nowrap px-3 py-3">{item.codigo ?? '—'}</td>
                  <td className="px-3 py-3">{item.descripcion}</td>
                  <Numero>{formatearDecimal(item.cantidad, 0)}</Numero>
                </tr>
              ))}
            </Tabla>
            )}
      </Bloque>
      <Bloque titulo="Observaciones">
        <p className="whitespace-pre-line text-sm text-slate-700">{remito.observaciones ?? 'Sin observaciones.'}</p>
      </Bloque>
    </>
  )
}
