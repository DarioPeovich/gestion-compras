import { Fragment, useState } from 'react'
import { AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react'

import SESButton from '../ui/actions/SESButton'
import { formatearCantidad, formatearCosto, formatearImporte, textoEditable } from './revisionFacturaEstado'

// Tabla económica compacta de la Revisión: una fila por renglón, en el orden del comprobante. El detalle (explicación, verificaciones y corrección
// voluntaria) se abre por fila; las cantidades ambiguas muestran sus alternativas siempre a la vista.
const AYUDA_EXPANDIR = 'Haga clic para ampliar información y corregir valores'
const ETIQUETA_INTERPRETACION = { UNIDADES_FISICAS: 'Unidades físicas', PACKS: 'Packs' }
const CAMPOS_IMPUESTOS = { otroImpuestoInterno: 'Imp. interno', iclItc: 'ICL', idc: 'IDC' }

const celda = 'px-2 py-1.5 text-right tabular-nums whitespace-nowrap'
const claseCorregido = (fila, campo) => (fila.corregidos.includes(campo) ? 'font-semibold text-sky-700 underline decoration-dotted' : '')

function Editor({ fila, alicuotas, columnas, deshabilitado, onCorregir, onDescartar }) {
  const inicial = () => ({
    cantidadFisica: textoEditable(fila.cantidadFisica), costoUnitarioFisico: textoEditable(fila.costoUnitarioFisico), alicuotaIva: textoEditable(fila.alicuotaIva),
    otroImpuestoInterno: textoEditable(fila.otroImpuestoInterno), iclItc: textoEditable(fila.iclItc), idc: textoEditable(fila.idc),
  })
  const [valores, setValores] = useState(inicial)
  const [error, setError] = useState('')
  const cambiar = (campo) => (evento) => setValores((actual) => ({ ...actual, [campo]: evento.target.value }))
  const impuestos = fila.esCombustible ? ['iclItc', 'idc'] : ['otroImpuestoInterno']
  const campo = (nombre, etiqueta) => (
    <label key={nombre} className="flex flex-col gap-0.5 text-xs text-slate-600">
      {etiqueta}
      <input
        className="w-28 rounded border border-slate-300 bg-white px-2 py-1 text-right text-sm text-slate-900"
        inputMode="decimal" value={valores[nombre]} onChange={cambiar(nombre)} disabled={deshabilitado} data-campo={nombre}
      />
    </label>
  )
  const aplicar = async (evento) => {
    evento.preventDefault()
    setError((await onCorregir(fila, valores)) ?? '')
  }
  return (
    <form className="space-y-1" onSubmit={(evento) => { void aplicar(evento) }} data-editor-renglon={fila.numeroLinea}>
      <div className="flex flex-wrap items-end gap-2">
        {campo('cantidadFisica', 'Cantidad física')}
        {campo('costoUnitarioFisico', 'Costo unitario')}
        <label className="flex flex-col gap-0.5 text-xs text-slate-600">
          IVA
          <select className="rounded border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900" value={valores.alicuotaIva} onChange={cambiar('alicuotaIva')} disabled={deshabilitado} data-campo="alicuotaIva">
            {!alicuotas.some((a) => textoEditable(a) === valores.alicuotaIva) && <option value={valores.alicuotaIva}>{valores.alicuotaIva || '—'} %</option>}
            {alicuotas.map((a) => <option key={a} value={textoEditable(a)}>{textoEditable(a)} %</option>)}
          </select>
        </label>
        {[...new Set([...impuestos, ...Object.keys(CAMPOS_IMPUESTOS).filter((c) => columnas[c] && Number(fila[c] ?? 0) !== 0)])].map((nombre) => campo(nombre, CAMPOS_IMPUESTOS[nombre]))}
        <SESButton size="sm" type="submit" disabled={deshabilitado}>Aplicar corrección</SESButton>
        {fila.correccion != null && <SESButton size="sm" variant="ghost" onClick={() => onDescartar(fila.numeroLinea)} disabled={deshabilitado}>Volver a lo interpretado</SESButton>}
      </div>
      <p className="text-xs text-slate-500">Cambiar la cantidad conserva el neto y recalcula el costo. Cambiar el costo recalcula el neto. El pie de la factura no se ajusta.</p>
      {error && <p className="text-xs text-red-700" role="alert">{error}</p>}
    </form>
  )
}

function Detalle({ fila, columnas, alicuotas, deshabilitado, onCorregir, onDescartar }) {
  return (
    <div className="space-y-2 text-xs text-slate-700" data-detalle-renglon={fila.numeroLinea}>
      {fila.discrepancias.length > 0 && <ul className="list-disc pl-4 text-amber-800">{fila.discrepancias.map((texto) => <li key={texto}>{texto}</li>)}</ul>}
      <p className="text-slate-900" data-descripcion-documental>
        Según la factura: <strong>{fila.descripcion ?? '—'}</strong>
        <span className="ml-2 text-slate-600">Código del proveedor: {fila.codigoImpreso ?? '—'}</span>
      </p>
      {fila.incertidumbres.length > 0 && <ul className="list-disc pl-4 text-slate-600">{fila.incertidumbres.map((texto) => <li key={texto}>{texto}</li>)}</ul>}
      <p>
        {fila.explicacion}
        {fila.costoReferencia != null && <span className="ml-2 text-slate-500">Costo de referencia SES: {formatearCosto(fila.costoReferencia)}</span>}
        <span className="ml-2 text-slate-500">Cantidad impresa: {fila.cantidadImpresa ?? '—'}</span>
      </p>
      {fila.importesDocumentales.length > 0 && (
        <p className="text-slate-500">Impreso: {fila.importesDocumentales.map((item) => `${item.columna ?? item.concepto} ${item.valor}`).join(' · ')}</p>
      )}
      {fila.corregidos.length > 0 && (
        <p className="text-sky-800">
          Antes de corregir: cantidad {formatearCantidad(fila.original.cantidadFisica)} · costo {formatearCosto(fila.original.costoUnitarioFisico)} · neto {formatearImporte(fila.original.netoLinea)} · IVA {fila.original.alicuotaIva ?? '—'} % · imp. interno {formatearImporte(fila.original.otroImpuestoInterno)}
        </p>
      )}
      {fila.verificaciones.length > 0 && (
        <details className="text-slate-500" data-verificacion-renglon>
          <summary className="cursor-pointer">Detalle técnico</summary>
          <ul className="list-disc pl-4">{fila.verificaciones.map((texto) => <li key={texto}>{texto}</li>)}</ul>
        </details>
      )}
      {fila.corregible
        ? <Editor key={JSON.stringify([fila.cantidadFisica, fila.costoUnitarioFisico, fila.alicuotaIva, fila.otroImpuestoInterno, fila.iclItc, fila.idc])} fila={fila} columnas={columnas} alicuotas={alicuotas} deshabilitado={deshabilitado} onCorregir={onCorregir} onDescartar={onDescartar} />
        : <p className="text-slate-500">Este renglón no es un artículo: no admite correcciones acá.</p>}
    </div>
  )
}

export default function RevisionRenglones({ filas, columnas, alicuotas, deshabilitado, onElegir, onCorregir, onDescartar }) {
  const [abiertas, setAbiertas] = useState(() => new Set())
  const alternar = (numeroLinea) => setAbiertas((actual) => {
    const nuevo = new Set(actual)
    if (!nuevo.delete(numeroLinea)) nuevo.add(numeroLinea)
    return nuevo
  })
  const titulos = [
    'Cant.', 'Costo unit.', ...(columnas.bonificacion ? ['Bonif.'] : []), 'Neto',
    ...Object.entries(CAMPOS_IMPUESTOS).filter(([campo]) => columnas[campo]).map(([, titulo]) => titulo), 'IVA',
  ]
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full border-collapse text-sm" data-tabla-revision>
        <thead className="bg-slate-50 text-xs text-slate-500">
          <tr>
            <th className="px-2 py-1.5 text-left font-semibold">#</th>
            <th className="px-2 py-1.5 text-left font-semibold">Renglón</th>
            {titulos.map((titulo) => <th key={titulo} className="px-2 py-1.5 text-right font-semibold">{titulo}</th>)}
          </tr>
        </thead>
        <tbody>
          {filas.map((fila) => {
            const abierta = abiertas.has(fila.numeroLinea)
            const ambigua = fila.alternativas.length > 0
            const tono = fila.pendiente ? 'bg-red-50' : fila.discrepancias.length > 0 ? 'bg-amber-50' : ''
            return (
              <Fragment key={fila.numeroLinea}>
                <tr className={`border-t border-slate-100 align-top ${tono}`} data-renglon={fila.numeroLinea} data-discrepancia={fila.discrepancias.length > 0 || undefined}>
                  <td className="px-2 py-1.5">
                    <button type="button" className="flex cursor-pointer items-center gap-0.5 rounded px-0.5 font-semibold text-blue-600 hover:bg-blue-50 hover:text-blue-800" title={AYUDA_EXPANDIR} onClick={() => alternar(fila.numeroLinea)} aria-expanded={abierta} aria-label={`Detalle y corrección del renglón ${fila.numeroLinea}`}>
                      {abierta ? <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}{fila.numeroLinea}
                    </button>
                  </td>
                  <td className="min-w-40 px-2 py-1.5">
                    <p className="leading-tight text-slate-900" data-descripcion-fila>
                      {fila.discrepancias.length > 0 && <AlertTriangle className="mr-1 inline h-3.5 w-3.5 text-amber-600" aria-label="Con discrepancias" />}
                      {/* Artículo SES; un concepto sin artículo conserva la descripción de la factura. */}
                      {fila.articulo?.descripcion || fila.descripcion}
                    </p>
                  </td>
                  <td className={`${celda} ${claseCorregido(fila, 'cantidadFisica')}`}>{fila.pendiente ? <span className="text-red-700">?</span> : formatearCantidad(fila.cantidadFisica)}</td>
                  <td className={`${celda} ${claseCorregido(fila, 'costoUnitarioFisico')}`}>{formatearCosto(fila.costoUnitarioFisico)}</td>
                  {columnas.bonificacion && <td className={`${celda} text-slate-500`}>{Number(fila.bonificacion ?? 0) === 0 ? '—' : formatearImporte(fila.bonificacion)}</td>}
                  <td className={`${celda} ${claseCorregido(fila, 'netoLinea')}`}>{formatearImporte(fila.netoLinea)}</td>
                  {Object.keys(CAMPOS_IMPUESTOS).filter((campo) => columnas[campo]).map((campo) => <td key={campo} className={`${celda} ${claseCorregido(fila, campo)}`}>{formatearImporte(fila[campo])}</td>)}
                  <td className={`${celda} ${claseCorregido(fila, 'alicuotaIva')}`}>{fila.alicuotaIva == null ? '—' : `${textoEditable(Number(fila.alicuotaIva))} %`}</td>
                </tr>
                {ambigua && (
                  <tr className={tono}>
                    <td />
                    <td colSpan={titulos.length + 1} className="px-2 pb-2">
                      <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs" data-cantidad-incierta={fila.numeroLinea}>
                        <legend className="sr-only">Cantidad del renglón {fila.numeroLinea}</legend>
                        <span className={fila.pendiente ? 'font-semibold text-red-700' : 'text-slate-500'}>{fila.pendiente ? 'Cantidad ambigua, elegí una:' : 'Cantidad elegida:'}</span>
                        {fila.alternativas.map((alternativa) => (
                          <label key={alternativa.interpretacion} className="flex items-center gap-1 text-slate-800" title={alternativa.explicacion ?? ''}>
                            <input
                              type="radio" name={`cantidad-${fila.numeroLinea}`} disabled={deshabilitado}
                              checked={fila.elegida?.interpretacion === alternativa.interpretacion}
                              onChange={() => onElegir(fila.numeroLinea, alternativa.interpretacion, alternativa.cantidadFisica)}
                              data-alternativa-cantidad={alternativa.interpretacion}
                            />
                            {ETIQUETA_INTERPRETACION[alternativa.interpretacion] ?? alternativa.interpretacion}: <strong>{formatearCantidad(alternativa.cantidadFisica)}</strong> a {formatearCosto(alternativa.costoUnitarioFisico)}
                          </label>
                        ))}
                      </fieldset>
                    </td>
                  </tr>
                )}
                {abierta && (
                  <tr className="bg-slate-50">
                    <td />
                    <td colSpan={titulos.length + 1} className="px-2 py-2">
                      <Detalle fila={fila} columnas={columnas} alicuotas={alicuotas} deshabilitado={deshabilitado} onCorregir={onCorregir} onDescartar={onDescartar} />
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
