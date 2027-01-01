import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import SESButton from '../../ui/actions/SESButton'
import SESBadge from '../../ui/feedback/SESBadge'
import SESTable from '../../ui/data/SESTable'
import SESDatePicker from '../../ui/forms/SESDatePicker'
import SESField from '../../ui/forms/SESField'
import SESInput from '../../ui/forms/SESInput'
import SESSelect from '../../ui/forms/SESSelect'
import {
  COLUMNAS,
  ORDEN_INICIAL,
  PERIODOS,
  TAMANOS_PAGINA,
  TIPOS_PAGO,
  describirOrden,
  editarFecha,
  elegirPeriodo,
  formatearFecha,
  formatearImporte,
  formatearNumero,
} from './listadoComprobantes.js'

export function AvisoPendientes({ pendientes }) {
  if (!pendientes?.length) return null
  return (
    <div role="status" className="mb-5 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      <div className="flex gap-3">
        <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
        <div>
          <p className="font-semibold">Comprobante pendiente de confirmación.</p>
          <p>No se pudo confirmar si Gestión Ventas actualizó los datos.</p>
          <p>SES volverá a verificar el resultado al iniciar un nuevo comprobante.</p>
          <ul className="mt-2 space-y-1">
            {pendientes.map((item) => (
              <li key={item.id} className="font-medium">
                {item.tipo} · {formatearNumero(item.punto_venta, item.numero_comprobante, item.tipo_codigo)} · {item.proveedor} · {formatearImporte(item.total)}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}

export function FiltrosComprobantes({ filtros, tipos, onCambiar, onBuscar, onRestablecer, etiquetaPeriodo = 'Período de emisión' }) {
  const cambiar = (campo) => (event) => onCambiar({ ...filtros, [campo]: event.target.value })
  return (
    <form
      className="grid grid-cols-12 gap-4"
      onSubmit={(event) => { event.preventDefault(); onBuscar() }}
    >
      <SESField label={etiquetaPeriodo} className="col-span-12 sm:col-span-4">
        <SESSelect aria-label={etiquetaPeriodo} value={filtros.periodo} onChange={(event) => onCambiar(elegirPeriodo(filtros, event.target.value))}>
          {PERIODOS.map(({ id, etiqueta }) => <option key={id} value={id}>{etiqueta}</option>)}
        </SESSelect>
      </SESField>
      <SESField label="Desde" className="col-span-12 sm:col-span-4">
        <SESDatePicker aria-label="Desde" value={filtros.desde} onChange={(event) => onCambiar(editarFecha(filtros, 'desde', event.target.value))} />
      </SESField>
      <SESField label="Hasta" className="col-span-12 sm:col-span-4">
        <SESDatePicker aria-label="Hasta" value={filtros.hasta} onChange={(event) => onCambiar(editarFecha(filtros, 'hasta', event.target.value))} />
      </SESField>
      <SESField label="Proveedor" className={`col-span-12 ${tipos ? 'sm:col-span-6' : 'sm:col-span-8'}`}>
        <SESInput aria-label="Proveedor" placeholder="Razón social o CUIT" value={filtros.proveedor} onChange={cambiar('proveedor')} />
      </SESField>
      {tipos && (
        <SESField label="Tipo" className="col-span-12 sm:col-span-3">
          <SESSelect aria-label="Tipo" value={filtros.tipoId} onChange={cambiar('tipoId')}>
            <option value="">Todos</option>
            {[...tipos, ...TIPOS_PAGO].map((tipo) => <option key={tipo.id} value={String(tipo.id)}>{tipo.descripcion}</option>)}
          </SESSelect>
        </SESField>
      )}
      <SESField label="Número" className={`col-span-12 ${tipos ? 'sm:col-span-3' : 'sm:col-span-4'}`}>
        <SESInput aria-label="Número" placeholder="00001-00000123" value={filtros.numero} onChange={cambiar('numero')} />
      </SESField>
      <div className="col-span-12 flex gap-2">
        <SESButton type="submit">Buscar</SESButton>
        <SESButton variant="secondary" onClick={onRestablecer}>Restablecer</SESButton>
      </div>
    </form>
  )
}

export function BarraOrden({ criterios, cargando, onOrdenInicial, onActualizar, columnas, textoIngresados = 'Volver a Últimos ingresados' }) {
  return (
    <div className="my-4 flex flex-wrap items-center justify-end gap-3 text-sm text-slate-600">
      <span>Orden: <strong className="font-medium text-slate-800">{describirOrden(criterios, columnas)}</strong></span>
      {criterios.orden !== ORDEN_INICIAL.orden && (
        <SESButton variant="ghost" size="sm" onClick={onOrdenInicial}>{textoIngresados}</SESButton>
      )}
      <SESButton variant="secondary" size="sm" onClick={onActualizar} disabled={cargando}>Actualizar</SESButton>
    </div>
  )
}

export function Encabezado({ columna, criterios, onOrdenar }) {
  const activa = criterios.orden === columna.orden
  const Flecha = !activa ? ArrowUpDown : criterios.direccion === 'asc' ? ArrowUp : ArrowDown
  return (
    <th
      className={`px-4 py-3 font-semibold ${columna.numerica ? 'text-right' : ''}`}
      aria-sort={!activa ? 'none' : criterios.direccion === 'asc' ? 'ascending' : 'descending'}
    >
      <button type="button" onClick={() => onOrdenar(columna.orden)} className="inline-flex items-center gap-1 uppercase hover:text-slate-800">
        {columna.etiqueta}
        <Flecha className={`h-3.5 w-3.5 ${activa ? 'text-blue-700' : 'text-slate-400'}`} aria-hidden="true" />
      </button>
    </th>
  )
}

export function Paginacion({ paginacion, porPagina, onPagina, onPorPagina, nombre = 'comprobantes' }) {
  const { pagina, total, total_paginas: totalPaginas, por_pagina: tamano } = paginacion
  const desde = (pagina - 1) * tamano + 1
  const hasta = Math.min(pagina * tamano, total)
  const botones = [
    ['« Primera', 1, pagina <= 1],
    ['‹ Anterior', pagina - 1, pagina <= 1],
    ['Siguiente ›', pagina + 1, pagina >= totalPaginas],
    ['Última »', totalPaginas, pagina >= totalPaginas],
  ]
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
      <span>Mostrando {desde}–{hasta} de {total} {nombre}</span>
      <label className="flex items-center gap-2">
        Por página
        <select
          className="h-9 rounded-xl border border-slate-300 bg-white px-2"
          value={porPagina}
          onChange={(event) => onPorPagina(Number(event.target.value))}
        >
          {TAMANOS_PAGINA.map((opcion) => <option key={opcion} value={opcion}>{opcion}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        {botones.slice(0, 2).map(([etiqueta, destino, inactivo]) => (
          <SESButton key={etiqueta} variant="secondary" size="sm" disabled={inactivo} onClick={() => onPagina(destino)}>{etiqueta}</SESButton>
        ))}
        <span>Página {pagina} de {totalPaginas}</span>
        {botones.slice(2).map(([etiqueta, destino, inactivo]) => (
          <SESButton key={etiqueta} variant="secondary" size="sm" disabled={inactivo} onClick={() => onPagina(destino)}>{etiqueta}</SESButton>
        ))}
      </div>
    </div>
  )
}

export function ResultadoComprobantes({ consulta, criterios, onVer, onOrdenar, onPagina, onPorPagina, onReintentar }) {
  if (consulta.cargando) {
    return <p className="py-10 text-center text-sm text-slate-600">Cargando comprobantes…</p>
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
        <p className="font-medium text-slate-700">No se encontraron comprobantes.</p>
        <p className="mt-1 text-sm text-slate-500">Probá con otro período o con otros filtros.</p>
      </div>
    )
  }
  return (
    <>
      <SESTable>
        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
          <tr>
            {COLUMNAS.map((columna) => (
              <Encabezado key={columna.orden} columna={columna} criterios={criterios} onOrdenar={onOrdenar} />
            ))}
            <th className="px-4 py-3 font-semibold">Ver</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {consulta.filas.map((fila) => (
            <tr key={`${fila.origen}-${fila.id}`} className="text-slate-700">
              <td className="whitespace-nowrap px-4 py-3">{formatearFecha(fila.fecha)}</td>
              <td className="px-4 py-3">
                {fila.tipo}
                {fila.anulado && <SESBadge variant="danger" size="sm" className="ml-2">{fila.tipo === 'Anticipo' ? 'Anulado' : 'Anulada'}</SESBadge>}
              </td>
              <td className="whitespace-nowrap px-4 py-3 tabular-nums">{formatearNumero(fila.punto_venta, fila.numero_comprobante, fila.tipo_codigo)}</td>
              <td className="px-4 py-3">{fila.proveedor}</td>
              <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{formatearImporte(fila.total)}</td>
              <td className="px-4 py-2">
                <SESButton variant="ghost" size="sm" onClick={() => onVer(fila)} aria-label={`Ver ${fila.tipo} ${formatearNumero(fila.punto_venta, fila.numero_comprobante, fila.tipo_codigo)}`}>Ver</SESButton>
              </td>
            </tr>
          ))}
        </tbody>
      </SESTable>
      <Paginacion paginacion={consulta.paginacion} porPagina={criterios.porPagina} onPagina={onPagina} onPorPagina={onPorPagina} />
    </>
  )
}
