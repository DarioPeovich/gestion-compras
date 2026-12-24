import SESButton from '../../ui/actions/SESButton'
import SESTable from '../../ui/data/SESTable'
import { formatearFecha } from '../listado/listadoComprobantes.js'
import { Encabezado, Paginacion } from '../listado/ListadoComprobantesVista.jsx'
import { COLUMNAS_REMITOS, numeroRemito } from './criteriosRemitos.js'

export default function ResultadoRemitos({ consulta, criterios, onVer, onOrdenar, onPagina, onPorPagina, onReintentar }) {
  if (consulta.cargando) {
    return <p className="py-10 text-center text-sm text-slate-600">Cargando remitos…</p>
  }
  if (consulta.error) {
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-center" role="alert">
        <p className="text-sm text-red-700">{consulta.error}</p>
        <SESButton variant="secondary" onClick={onReintentar}>Reintentar</SESButton>
      </div>
    )
  }
  if (consulta.filas.length === 0) {
    return (
      <div className="py-12 text-center">
        <p className="font-medium text-slate-700">No se encontraron remitos.</p>
        <p className="mt-1 text-sm text-slate-500">Probá con otro período o con otros filtros.</p>
      </div>
    )
  }
  return (
    <>
      <SESTable>
        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
          <tr>
            {COLUMNAS_REMITOS.map((columna) => (
              <Encabezado key={columna.orden} columna={columna} criterios={criterios} onOrdenar={onOrdenar} />
            ))}
            <th className="px-4 py-3 font-semibold">Ver</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {consulta.filas.map((fila) => (
            <tr key={fila.id} className="text-slate-700">
              <td className="whitespace-nowrap px-4 py-3">{formatearFecha(fila.fecha)}</td>
              <td className="whitespace-nowrap px-4 py-3 tabular-nums">{numeroRemito(fila)}</td>
              <td className="px-4 py-3">{fila.proveedor}</td>
              <td className="px-4 py-2">
                <SESButton variant="ghost" size="sm" onClick={() => onVer(fila.id)} aria-label={`Ver remito ${numeroRemito(fila)}`}>Ver</SESButton>
              </td>
            </tr>
          ))}
        </tbody>
      </SESTable>
      <Paginacion nombre="remitos" paginacion={consulta.paginacion} porPagina={criterios.porPagina} onPagina={onPagina} onPorPagina={onPorPagina} />
    </>
  )
}
