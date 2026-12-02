import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'

import SESProveedorSection from '../comprobantes/SESProveedorSection'
import PdfPreviewDialog from '../documentos/PdfPreviewDialog'
import SESButton from '../ui/actions/SESButton'
import { etiquetaComprobante, etiquetaProveedor } from '../laboratorioIa/laboratorioIaPresentacion'
import AvisoReservaFactura from './AvisoReservaFactura'
import DocumentoFacturaPanel from './DocumentoFacturaPanel'
import RevisionRenglones from './RevisionRenglones'
import TributosRevision from './TributosRevision'
import {
  advertenciasRevision, bloqueosRevision, columnasDinamicas, construirFilasRevision, detalleTecnico, formatearImporte, hayDiscrepancias, resumenPie,
} from './revisionFacturaEstado'
import useReservaDocumento from './useReservaDocumento'
import useRevisionFactura from './useRevisionFactura'

// Revisión de factura (circuito operativo): documento original a la izquierda; a la derecha la tabla económica, los tributos del pie, el resumen y la
// única confirmación, «Continuar al ingreso». No consulta a la IA ni registra el comprobante.
//
// PRESERVACIÓN DELIBERADA: pantalla nueva e independiente. Labo2Page y Labo2ReviewPage (y sus rutas /labo-2…) se conservan íntegras.
// Resumen siempre visible: los conceptos de esta factura con el importe calculado por SES (o el documental adoptado cuando SES no lo calcula) y el total
// impreso destacado. Las diferencias aparecen sólo cuando existen, como mensaje.
function Resumen({ pie }) {
  const { total } = pie
  const mensajes = [...pie.filas.map((fila) => fila.mensaje), ...pie.avisos, total.mensaje].filter(Boolean)
  return (
    <div className="space-y-1" data-resumen-pie>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-1">
        <dl className="min-w-64 max-w-sm flex-1 text-base leading-snug tabular-nums">
          {pie.filas.map((fila) => (
            <div key={fila.concepto} className={`flex items-baseline justify-between gap-3 border-t border-slate-100 px-1 first:border-t-0 ${fila.destacar ? 'bg-amber-50 text-amber-900' : 'text-slate-800'}`} data-concepto={fila.concepto}>
              <dt>
                {fila.concepto}
                {fila.documental && <span className="ml-1 text-xs text-slate-500">según factura</span>}
              </dt>
              <dd className="font-medium">{formatearImporte(fila.importe)}</dd>
            </div>
          ))}
        </dl>
        <div className="ml-auto text-right tabular-nums" data-total-impreso>
          <p className="text-sm font-semibold uppercase text-slate-500">Total impreso</p>
          <p className="text-3xl font-bold leading-tight text-slate-900">{formatearImporte(total.impreso)}</p>
        </div>
      </div>
      {mensajes.length > 0 && (
        <ul className="rounded bg-amber-50 px-2 py-1 text-sm text-amber-900" role="status" data-diferencias>
          {mensajes.map((texto) => <li key={texto}>{texto}</li>)}
        </ul>
      )}
    </div>
  )
}

export default function RevisionFacturaPage() {
  const { documentoId } = useParams()
  const navigate = useNavigate()
  const reserva = useReservaDocumento(documentoId)
  const datos = useRevisionFactura(documentoId, { activa: reserva.editable })
  const [pdfAmpliado, setPdfAmpliado] = useState(false)
  const [errorConfirmacion, setErrorConfirmacion] = useState('')
  const base = `/documentos-compras/${encodeURIComponent(documentoId)}`
  const { dto, fuente, decisiones, aplicado } = datos
  const listo = dto != null

  const filas = listo ? construirFilasRevision({ fuente, dto, decisiones }) : []
  const columnas = columnasDinamicas(filas)
  const advertencias = listo ? advertenciasRevision({ fuente, dto, decisiones }) : []
  const bloqueos = listo ? bloqueosRevision({ dto, decisiones, totalDocumento: datos.totalDocumento }) : []
  const pie = listo ? resumenPie({ fuente, dto, decisiones }) : null
  const tecnicas = listo ? detalleTecnico({ fuente, dto, decisiones }) : []
  const conDiscrepancias = listo && hayDiscrepancias(filas, advertencias)
  const alicuotas = (datos.insumos?.tiposIva ?? []).map((tipo) => Number(tipo.alicuota))
  const deshabilitado = !reserva.editable || datos.ocupado

  const irAPreparacion = () => navigate(`${base}/preparacion-factura`)
  const salir = async () => {
    await reserva.cancelar().catch(() => {})
    navigate('/documentos-compras')
  }
  const accion = () => { reserva.registrarAccion().catch(() => {}) }
  const continuar = async () => {
    setErrorConfirmacion('')
    accion()
    try {
      await datos.confirmar()
      navigate(`${base}/ingreso-factura`)
    } catch (error) {
      setErrorConfirmacion(error?.message || 'No se pudo confirmar la revisión.')
    }
  }

  const proveedor = dto?.proveedor?.ficha
  const documento = datos.documento

  return (
    <div className="space-y-3" data-pagina="revision-factura">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Revisión de factura</h1>
          <p className="text-xs text-slate-600">Controlá lo interpretado y continuá al ingreso. No se registra nada desde acá.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <SESButton variant="secondary" size="sm" onClick={irAPreparacion} disabled={datos.ocupado}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Volver a Preparación
          </SESButton>
          <SESButton variant="ghost" size="sm" onClick={() => { void salir() }} disabled={datos.ocupado}>Salir y liberar la factura</SESButton>
        </div>
      </div>

      <div className="grid gap-3 lg:h-[calc(100vh-10.5rem)] lg:grid-cols-[minmax(0,40%)_minmax(0,1fr)]">
        <DocumentoFacturaPanel documento={documento} evidencia={datos.insumos?.evidencia ?? null} cargando={datos.cargando} pdf={datos.pdf} onAmpliar={() => setPdfAmpliado(true)} />

        <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white" aria-label="Revisión económica y fiscal">
          {!reserva.editable && <div className="p-3"><AvisoReservaFactura documentoId={documentoId} reserva={reserva} onVolver={() => navigate('/documentos-compras')} /></div>}
          {!listo && reserva.editable && datos.cargando && <p className="p-3 text-sm text-slate-600">Preparando la revisión…</p>}
          {!listo && datos.requiereProveedor && (
            <div className="space-y-3 p-3" data-proveedor-requerido>
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{datos.error.message}</p>
              <SESProveedorSection proveedorId="" proveedorSeleccionado={null} onSeleccionarProveedor={datos.elegirProveedor} errores={{}} ErrMsg={() => null} />
            </div>
          )}
          {!listo && datos.error && !datos.requiereProveedor && (
            <div className="space-y-3 p-3" data-error-revision>
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{datos.error.message || 'No se pudo preparar la revisión.'}</p>
              <div className="flex flex-wrap gap-2">
                <SESButton size="sm" onClick={datos.reintentar}>Reintentar</SESButton>
                <SESButton size="sm" variant="secondary" onClick={datos.reintentarSinCorrecciones}>Reintentar sin correcciones</SESButton>
                <SESButton size="sm" variant="secondary" onClick={irAPreparacion}>Volver a Preparación</SESButton>
              </div>
            </div>
          )}
          {listo && (
            <>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3" onPointerDown={accion}>
                {advertencias.length > 0 && (
                  <details className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-950" data-advertencias>
                    <summary className="cursor-pointer font-semibold">{advertencias.length === 1 ? '1 advertencia' : `${advertencias.length} advertencias`} sobre el comprobante</summary>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">{advertencias.map((a) => <li key={a.codigo}>{a.mensaje}</li>)}</ul>
                  </details>
                )}
                <RevisionRenglones
                  filas={filas} columnas={columnas} alicuotas={alicuotas} deshabilitado={deshabilitado}
                  onElegir={datos.elegirCantidad} onCorregir={datos.corregir} onDescartar={datos.descartar}
                />
                <TributosRevision
                  fuente={fuente} original={dto} aplicado={aplicado} decisiones={decisiones} deshabilitado={deshabilitado}
                  onTributo={datos.elegirTributo} onRol={datos.elegirRol} onIva={datos.elegirIva} onQuitarIva={datos.quitarIva}
                />
                {tecnicas.length > 0 && (
                  <details className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600" data-detalle-tecnico>
                    <summary className="cursor-pointer font-semibold">Detalle técnico de las verificaciones ({tecnicas.length})</summary>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">{tecnicas.map((texto, indice) => <li key={`${indice}:${texto}`}>{texto}</li>)}</ul>
                  </details>
                )}
              </div>

              <footer className="space-y-2 border-t border-slate-200 px-3 py-2">
                <Resumen pie={pie} />
                {conDiscrepancias && (
                  <p className="text-xs text-amber-800" role="status" data-aviso-discrepancias>
                    Hay discrepancias económicas sin corregir. Podés continuar igual: revisalas en el registro del comprobante.
                  </p>
                )}
                {bloqueos.length > 0 && <ul className="text-xs text-red-700" role="alert" data-bloqueos>{bloqueos.map((texto) => <li key={texto}>{texto}</li>)}</ul>}
                {errorConfirmacion && <p className="text-xs text-red-700" role="alert">{errorConfirmacion}</p>}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-slate-700" data-confirmacion-conjunta>
                    <strong>{dto.tipo?.ficha?.descripcion ?? dto.tipo?.categoria}</strong> {dto.formulario.puntoVenta}-{dto.formulario.nroComprobante}
                    {' · '}<strong>{proveedor?.razon_social ?? proveedor?.nombre ?? `Proveedor #${dto.proveedor?.proveedorId}`}</strong>{proveedor?.cuit ? ` (${proveedor.cuit})` : ''}
                  </p>
                  <SESButton disabled={bloqueos.length > 0 || deshabilitado || datos.totalDocumento === undefined} onClick={() => { void continuar() }}>
                    {datos.ocupado ? 'Un momento…' : 'Continuar al ingreso'}
                  </SESButton>
                </div>
                {datos.totalDocumento === undefined && <p className="text-xs text-red-700">No se pudo leer el documento para confirmarlo. <button type="button" className="underline" onClick={datos.reintentar}>Reintentar</button></p>}
              </footer>
            </>
          )}
        </section>
      </div>

      <PdfPreviewDialog
        open={pdfAmpliado}
        titulo={documento ? `${etiquetaComprobante(documento.comprobante)} · ${etiquetaProveedor(documento.proveedor)}` : 'Documento original'}
        blobUrl={datos.pdf.blobUrl}
        loading={datos.pdf.cargando}
        error={datos.pdf.error}
        onClose={() => setPdfAmpliado(false)}
      />
    </div>
  )
}
