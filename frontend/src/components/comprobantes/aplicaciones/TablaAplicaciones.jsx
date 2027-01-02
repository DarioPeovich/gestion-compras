// Historial de aplicaciones de sólo lectura (documento 14, sección 29.5): enlaza los comprobantes relacionados y el acto de origen.
// `actual` es el detalle en el que se muestra: no se enlaza a sí mismo.
import { Bloque, Numero, Tabla } from '../detalle/DetalleComprobanteVista.jsx'
import { formatearMonto, rotuloComprobante } from '../detalle/detalleComprobante.js'
import { formatearFecha } from '../listado/listadoComprobantes.js'
import EnlaceDetalle from './EnlaceDetalle.jsx'
import { rutaActo, rutaDocumento } from './rutasAplicacion.js'

const rotulo = (documento) => {
  if (!documento) return 'Sin dato'
  return documento.numero_comprobante === null ? documento.tipo : rotuloComprobante(documento)
}

export function TablaAplicaciones({ aplicaciones, actual, onAbrir }) {
  if (aplicaciones.length === 0) return <p className="text-sm text-slate-600">No hay aplicaciones registradas.</p>
  const documento = (d) => <EnlaceDetalle ruta={rutaDocumento(d)} actual={actual} onAbrir={onAbrir}>{rotulo(d)}</EnlaceDetalle>
  return (
    <Tabla columnas={[['Fecha'], ['Crédito'], ['Débito'], ['Importe', true], ['Operador'], ['Estado'], ['Origen']]}>
      {aplicaciones.map(({ id, fecha, credito, debito, importe, operador, reversion, acto }) => (
        <tr key={id}>
          <td className="whitespace-nowrap px-3 py-3">{formatearFecha(fecha)}</td>
          <td className="px-3 py-3">{documento(credito)}</td>
          <td className="px-3 py-3">{documento(debito)}</td>
          <Numero>{formatearMonto(importe)}</Numero>
          <td className="px-3 py-3">{operador ?? '—'}</td>
          <td className="px-3 py-3">
            {reversion
              ? ['Revertida el ' + formatearFecha(reversion.fecha), reversion.motivo, reversion.usuario].filter(Boolean).join(' · ')
              : 'Vigente'}
          </td>
          <td className="whitespace-nowrap px-3 py-3">
            <EnlaceDetalle ruta={rutaActo(acto)} actual={actual} onAbrir={onAbrir}>
              {acto ? (acto.tipo === 'orden' ? 'Ver orden' : 'Ver aplicación') : '—'}
            </EnlaceDetalle>
          </td>
        </tr>
      ))}
    </Tabla>
  )
}

export default function BloqueAplicaciones({ titulo = 'Aplicaciones', ...props }) {
  return <Bloque titulo={titulo}><TablaAplicaciones {...props} /></Bloque>
}
