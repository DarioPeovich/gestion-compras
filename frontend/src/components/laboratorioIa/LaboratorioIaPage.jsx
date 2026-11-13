import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, FlaskConical, Maximize2, Search, Undo2 } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import SESBadge from '../ui/feedback/SESBadge'
import SESButton from '../ui/actions/SESButton'
import SESSection from '../ui/layout/SESSection'
import SESTable from '../ui/data/SESTable'
import BuscadorArticulos from '../comprobantes/BuscadorArticulos'
import PdfPreviewDialog from '../documentos/PdfPreviewDialog'
import { formatearFecha } from '../documentos/documentosPresentacion'
import { obtenerPdf } from '../../services/documentosComprasService'
import { articulosService } from '../../services/articulosService'
import { obtenerContextoLaboratorio } from '../../services/laboratorioIaService'
import {
  ETIQUETAS_ESTADO_MATCHING,
  articuloDesdeBusqueda,
  articuloEfectivo,
  corregirMatchingLocal,
  datosMaestrosDesdeFicha,
  descartarCorreccionLocal,
} from './laboratorioIaEstado'
import { DESCONOCIDO, etiquetaComprobante, etiquetaProveedor, siNo, valorOVacio } from './laboratorioIaPresentacion'
import InterpretacionIntegralIa from './InterpretacionIntegralIa'
import PresentacionRenglon from './PresentacionRenglon'
import usePresentacionesLaboratorio from './usePresentacionesLaboratorio'
import { aplicarRestauraciones, hidratarCorrecciones } from './hidratacionMatching'
import { firmaConfirmaciones } from './consultaIntegral5'
import { estadoDeLinea } from './sincronizadorPresentaciones'

// Laboratorio IA (experimental): muestra el documento original, la evidencia OCR y el matching de
// artículos SES (Etapa 1) y permite una interpretación integral con IA bajo acción explícita del
// operador (Etapa 2). Las decisiones sobre la interpretación viven en el estado de esta pantalla. Las asociaciones
// experimentales sólo se recuperan al reabrir cuando respaldan una presentación confirmada y vigente; las demás correcciones
// locales se pierden al salir. Todo se guarda en archivos del laboratorio, nunca en el documento ni en el matching productivo.

function Dato({ etiqueta, children }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-slate-500">{etiqueta}</dt>
      <dd className="text-sm text-slate-900">{children}</dd>
    </div>
  )
}

export function DocumentoOriginal({ documento, blobUrl, cargandoPdf, errorPdf, onAmpliar }) {
  const { proveedor, comprobante, ocr } = documento
  return (
    <SESSection title="A. Documento original" variant="modern">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <dl className="grid content-start gap-3 sm:grid-cols-2">
          <Dato etiqueta="Proveedor (SES)">{valorOVacio(proveedor.razonSocial)}{proveedor.cuit ? ` · CUIT ${proveedor.cuit}` : ''}</Dato>
          <Dato etiqueta="Proveedor (impreso)">{valorOVacio(proveedor.razonSocialImpresa)}{proveedor.cuitImpreso ? ` · CUIT ${proveedor.cuitImpreso}` : ''}</Dato>
          <Dato etiqueta="Comprobante">{etiquetaComprobante(comprobante)}</Dato>
          <Dato etiqueta="Fecha de emisión">{valorOVacio(comprobante.fechaEmision)}</Dato>
          <Dato etiqueta="Estado">
            <SESBadge variant={documento.estado === 'PROCESADO' ? 'success' : 'warning'}>{documento.estado}</SESBadge>
          </Dato>
          <Dato etiqueta="Contrato OCR">{documento.versionOcr ?? 'Sin OCR'}</Dato>
          <Dato etiqueta="OCR">{[ocr.proveedor, ocr.modelo].filter(Boolean).join(' · ') || DESCONOCIDO}{ocr.fecha ? ` · ${formatearFecha(ocr.fecha)}` : ''}</Dato>
          <Dato etiqueta="PDF">{valorOVacio(documento.pdfNombreOriginal)}{documento.pdfPaginas ? ` · ${documento.pdfPaginas} pág.` : ''}</Dato>
        </dl>
        <div className="flex h-[32rem] flex-col overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
          <div className="flex justify-end border-b border-slate-200 bg-white px-2 py-1">
            <SESButton variant="ghost" size="sm" onClick={onAmpliar} disabled={!blobUrl}>
              <Maximize2 className="h-4 w-4" /> Ampliar
            </SESButton>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center">
            {cargandoPdf && <p className="text-sm text-slate-600">Cargando PDF…</p>}
            {!cargandoPdf && errorPdf && <p className="px-6 text-center text-sm text-red-700">{errorPdf}</p>}
            {!cargandoPdf && !errorPdf && blobUrl && <iframe className="h-full w-full border-0" src={blobUrl} title="PDF original" />}
          </div>
        </div>
      </div>
    </SESSection>
  )
}

const celda = (valor) => (valor == null || valor === '' ? <span className="text-slate-400">—</span> : valor)

export function EvidenciaOcr({ evidencia, ocrV2 }) {
  if (evidencia == null) {
    return (
      <SESSection title="B. Evidencia documental OCR" variant="modern">
        <p className="text-sm text-amber-800">El documento no tiene datos OCR: no hay evidencia que mostrar. El laboratorio no ejecuta OCR.</p>
      </SESSection>
    )
  }
  const { columnas, renglones, pie } = evidencia
  return (
    <SESSection
      title="B. Evidencia documental OCR"
      subtitle="Lo impreso, tal como lo leyó el OCR: valor impreso y, debajo, el valor normalizado."
      variant="modern"
    >
      {!ocrV2 && <p className="mb-3 text-sm text-amber-800">Documento con contrato OCR anterior a V2: puede faltar evidencia de columnas y del pie.</p>}
      {columnas.length === 0 && <p className="mb-3 text-sm text-slate-600">El OCR no informó columnas del detalle.</p>}
      <SESTable>
        <thead className="bg-slate-50 text-left text-xs text-slate-500">
          <tr>
            <th className="px-3 py-2 font-semibold">#</th>
            <th className="px-3 py-2 font-semibold">Descripción</th>
            <th className="px-3 py-2 font-semibold">Unidad</th>
            <th className="px-3 py-2 font-semibold">Cantidad</th>
            {columnas.map((columna) => (
              <th key={columna.ordenColumna} className="px-3 py-2 font-semibold">
                {columna.encabezadoGrupoImpreso && <span className="block text-[10px] uppercase text-slate-400">{columna.encabezadoGrupoImpreso}</span>}
                {columna.encabezadoImpreso ?? `Columna ${columna.ordenColumna}`}
                <span className="block text-[10px] font-normal text-slate-400">col. {columna.ordenColumna}{columna.columnaEconomica ? ' · económica' : ''}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {renglones.map((renglon) => {
            const porColumna = new Map(renglon.celdas.map((item) => [item.ordenColumna, item]))
            return (
              <tr key={renglon.numeroLinea} className="align-top text-slate-700">
                <td className="px-3 py-2">{renglon.numeroLinea}</td>
                <td className="px-3 py-2">{celda(renglon.descripcionImpresa)}</td>
                <td className="px-3 py-2">{celda(renglon.unidadImpresa)}</td>
                <td className="px-3 py-2">{celda(renglon.cantidadImpresa)}</td>
                {columnas.map((columna) => {
                  const item = porColumna.get(columna.ordenColumna)
                  return (
                    <td key={columna.ordenColumna} className="px-3 py-2">
                      {celda(item?.valorImpreso)}
                      {item?.valorNumerico != null && <span className="block text-xs text-slate-400">{item.valorNumerico}</span>}
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </SESTable>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div>
          <h4 className="mb-2 text-sm font-semibold text-slate-800">Pie fiscal: conceptos impresos en orden</h4>
          {pie.apariciones.length === 0
            ? <p className="text-sm text-slate-600">El OCR no informó conceptos del pie.</p>
            : (
              <SESTable>
                <tbody className="divide-y divide-slate-100">
                  {pie.apariciones.map((aparicion) => (
                    <tr key={aparicion.orden} className="text-slate-700">
                      <td className="px-3 py-1.5 text-slate-400">{aparicion.orden}</td>
                      <td className="px-3 py-1.5">{celda(aparicion.etiquetaImpresa)}</td>
                      <td className="px-3 py-1.5 text-right">{celda(aparicion.valorImpreso)}<span className="block text-xs text-slate-400">{aparicion.valorNumerico}</span></td>
                    </tr>
                  ))}
                </tbody>
              </SESTable>
            )}
        </div>
        <div className="space-y-3">
          <h4 className="text-sm font-semibold text-slate-800">Totales documentales</h4>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Dato etiqueta="Neto gravado">{valorOVacio(pie.totales.netoGravado)}</Dato>
            <Dato etiqueta="No gravado">{valorOVacio(pie.totales.netoNoGravado)}</Dato>
            <Dato etiqueta="Exento">{valorOVacio(pie.totales.exento)}</Dato>
            <Dato etiqueta="IVA">{valorOVacio(pie.totales.iva)}</Dato>
            <Dato etiqueta="Total">{valorOVacio(pie.totales.total)}</Dato>
          </dl>
          {pie.iva.length > 0 && (
            <p className="text-sm text-slate-700">IVA por alícuota: {pie.iva.map((fila) => `${valorOVacio(fila.alicuota)} % → ${valorOVacio(fila.importe)}`).join(' · ')}</p>
          )}
          {pie.conceptos.length > 0 && (
            <div>
              <p className="text-sm font-medium text-slate-800">Otros conceptos globales</p>
              <ul className="list-disc pl-5 text-sm text-slate-700">
                {pie.conceptos.map((concepto) => (
                  <li key={concepto.claveConcepto}>{[concepto.codigoImpreso, concepto.descripcionImpresa].filter(Boolean).join(' ') || concepto.claveConcepto}: {valorOVacio(concepto.importe)}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </SESSection>
  )
}

function MaestroArticulo({ estado }) {
  if (estado == null) return <span className="text-slate-400">—</span>
  if (estado.cargando) return <span className="text-xs text-slate-500">Cargando…</span>
  if (estado.error) return <span className="text-xs text-red-700">{estado.error}</span>
  const maestro = estado.datos
  if (maestro == null) return <span className="text-xs text-slate-500">{DESCONOCIDO}</span>
  return (
    <dl className="grid grid-cols-2 gap-x-3 text-xs">
      <dt className="text-slate-500">IVA</dt><dd>{maestro.alicuotaIva == null ? DESCONOCIDO : `${maestro.alicuotaIva} %`}</dd>
      <dt className="text-slate-500">Combustible</dt><dd>{siNo(maestro.esCombustible)}</dd>
      <dt className="text-slate-500">Rubro</dt><dd>{valorOVacio(maestro.rubro)}</dd>
      <dt className="text-slate-500">Subrubro</dt><dd>{valorOVacio(maestro.subrubro)}</dd>
      <dt className="text-slate-500">PackVenta</dt><dd>{valorOVacio(maestro.packVenta)}</dd>
      <dt className="text-slate-500">PackCompra</dt><dd>{valorOVacio(maestro.packCompra)}</dd>
      <dt className="text-slate-500">Relación proveedor</dt><dd>{siNo(maestro.relacionProveedor)}</dd>
    </dl>
  )
}

function MatchingArticulos({ matching, proveedorId, correcciones, maestros, sincronizacion, onCorregir, onDeshacer }) {
  const [corrigiendo, setCorrigiendo] = useState(null)
  if (matching.length === 0) {
    return (
      <SESSection title="C. Matching de artículos SES" variant="modern">
        <p className="text-sm text-slate-600">El documento no tiene renglones.</p>
      </SESSection>
    )
  }
  return (
    <SESSection
      title="C. Matching de artículos SES"
      subtitle="Artículo SES de cada renglón y sus datos maestros. Una asociación experimental se recupera al reabrir sólo si respalda una presentación UNIDAD / PACK confirmada y vigente. Nada modifica el matching productivo, el documento ni los datos maestros."
      variant="modern"
    >
      <SESTable>
        <thead className="bg-slate-50 text-left text-xs text-slate-500">
          <tr>
            <th className="px-3 py-2 font-semibold">#</th>
            <th className="px-3 py-2 font-semibold">Renglón documental</th>
            <th className="px-3 py-2 font-semibold">Artículo SES</th>
            <th className="px-3 py-2 font-semibold">Matching</th>
            <th className="px-3 py-2 font-semibold">Datos maestros</th>
            <th className="px-3 py-2 font-semibold">Presentación</th>
            <th className="px-3 py-2 text-right font-semibold">Corrección local</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {matching.map((renglon) => {
            const articulo = articuloEfectivo(renglon, correcciones)
            const [etiqueta, variante] = ETIQUETAS_ESTADO_MATCHING[renglon.resolucionArticulo?.estado] ?? [renglon.resolucionArticulo?.estado ?? DESCONOCIDO, 'default']
            const corregido = articulo?.origen === 'CORRECCION_LOCAL'
            const linea = estadoDeLinea(sincronizacion.estado, renglon.numeroLinea)
            return (
              <tr key={renglon.numeroLinea} className="align-top text-slate-700" data-renglon={renglon.numeroLinea}>
                <td className="px-3 py-2">{renglon.numeroLinea}</td>
                <td className="px-3 py-2">
                  <p className="font-medium text-slate-900">{valorOVacio(renglon.descripcion)}</p>
                  <p className="text-xs text-slate-500">
                    Código {valorOVacio(renglon.codigoProveedor)} · Cant. {valorOVacio(renglon.cantidad)}{renglon.unidad ? ` ${renglon.unidad}` : ''} · {renglon.tipoLinea === 'CONCEPTO' ? 'Concepto' : 'Artículo'}
                  </p>
                </td>
                <td className="px-3 py-2">
                  {articulo == null
                    ? <span className="text-slate-400">Sin artículo SES</span>
                    : (
                      <>
                        <p className="font-medium text-slate-900">{articulo.codigoSes} · {valorOVacio(articulo.descripcionSes)}</p>
                        {corregido && <SESBadge variant="info" size="sm">Corrección local</SESBadge>}
                      </>
                    )}
                </td>
                <td className="px-3 py-2">
                  <SESBadge variant={variante} size="sm">{etiqueta}</SESBadge>
                  {renglon.resolucionArticulo?.origenMatch && <p className="mt-1 text-xs text-slate-500">{renglon.resolucionArticulo.origenMatch}</p>}
                </td>
                <td className="px-3 py-2">{articulo == null ? <span className="text-slate-400">—</span> : <MaestroArticulo estado={maestros[articulo.articuloId]} />}</td>
                <td className="px-3 py-2">
                  <PresentacionRenglon
                    key={`${articulo?.articuloId ?? 'sin-articulo'}:${JSON.stringify(sincronizacion.estado.registros[renglon.numeroLinea] ?? null)}:${(sincronizacion.estado.invalidadas[renglon.numeroLinea] ?? []).length}`}
                    numeroLinea={renglon.numeroLinea}
                    articuloId={articulo?.articuloId ?? null}
                    maestro={articulo == null ? null : maestros[articulo.articuloId]}
                    registro={sincronizacion.estado.registros[renglon.numeroLinea] ?? null}
                    invalidadas={sincronizacion.estado.invalidadas[renglon.numeroLinea] ?? []}
                    bloqueado={linea.bloqueado}
                    desconocido={linea.desconocido}
                    errorSincronizacion={linea.error}
                    onGuardar={sincronizacion.guardar}
                    onReintentar={() => sincronizacion.reintentar(renglon.numeroLinea)}
                  />
                </td>
                <td className="px-3 py-2">
                  <div className="flex flex-col items-end gap-2">
                    {corrigiendo === renglon.numeroLinea && !linea.bloqueado
                      ? (
                        <div className="w-80 max-w-full text-left">
                          <BuscadorArticulos
                            proveedorId={proveedorId ?? 0}
                            mostrarCosto={false}
                            onSeleccionar={(seleccionado) => {
                              onCorregir(renglon.numeroLinea, articuloDesdeBusqueda(seleccionado))
                              setCorrigiendo(null)
                            }}
                          />
                          <SESButton variant="ghost" size="sm" onClick={() => setCorrigiendo(null)}>Cancelar</SESButton>
                        </div>
                      )
                      : (
                        <SESButton variant="secondary" size="sm" disabled={linea.bloqueado} onClick={() => setCorrigiendo(renglon.numeroLinea)}>
                          <Search className="h-4 w-4" /> {articulo == null ? 'Asociar' : 'Cambiar'}
                        </SESButton>
                      )}
                    {corregido && (
                      <SESButton variant="ghost" size="sm" disabled={linea.bloqueado} onClick={() => onDeshacer(renglon.numeroLinea)}>
                        <Undo2 className="h-4 w-4" /> Deshacer
                      </SESButton>
                    )}
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </SESTable>
    </SESSection>
  )
}

export default function LaboratorioIaPage() {
  const { documentoId } = useParams()
  const navigate = useNavigate()
  const [contexto, setContexto] = useState(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [blobUrl, setBlobUrl] = useState(null)
  const [cargandoPdf, setCargandoPdf] = useState(true)
  const [errorPdf, setErrorPdf] = useState('')
  const [pdfAmpliado, setPdfAmpliado] = useState(false)
  const [correcciones, setCorrecciones] = useState({})
  const [maestros, setMaestros] = useState({})
  const presentaciones = usePresentacionesLaboratorio(documentoId)
  const solicitadosRef = useRef(new Set())
  // Cada cambio manual de artículo de un renglón sube su versión: una hidratación en curso no pisa lo que el operador hizo.
  const versionesRef = useRef({})
  const hidratadoRef = useRef(null)

  useEffect(() => {
    let vigente = true
    obtenerContextoLaboratorio(documentoId)
      .then((resultado) => { if (vigente) setContexto(resultado) })
      .catch((causa) => { if (vigente) setError(causa?.message || 'No se pudo cargar el documento.') })
      .finally(() => { if (vigente) setCargando(false) })
    return () => { vigente = false }
  }, [documentoId])

  useEffect(() => {
    let vigente = true
    let url = null
    obtenerPdf(documentoId)
      .then((pdf) => {
        url = URL.createObjectURL(pdf)
        if (vigente) setBlobUrl(url)
        else URL.revokeObjectURL(url)
      })
      .catch((causa) => { if (vigente) setErrorPdf(causa?.message || 'No se pudo cargar el PDF original.') })
      .finally(() => { if (vigente) setCargandoPdf(false) })
    return () => {
      vigente = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [documentoId])

  const proveedorId = contexto?.documento?.proveedor?.id ?? null
  const presentacionesCargadas = presentaciones.estado.cargado && !presentaciones.estado.cargaFallida

  // Tras F5 o al reabrir la factura: se restaura la asociación experimental de artículo SES que respalda las presentaciones
  // confirmadas y vigentes (una sola vez por factura, después de cargar el documento y las presentaciones).
  useEffect(() => {
    if (contexto == null || !presentacionesCargadas || hidratadoRef.current === documentoId) return undefined
    hidratadoRef.current = documentoId
    let vigente = true
    let terminado = false
    const versionesInicio = { ...versionesRef.current }
    hidratarCorrecciones({
      matching: contexto.matching,
      registros: presentaciones.estado.registros,
      buscarPorId: articulosService.buscarPorId,
      proveedorId,
    }).then(({ restauradas }) => {
      if (!vigente) return
      const versionesActuales = { ...versionesRef.current }
      setCorrecciones((actual) => aplicarRestauraciones(actual, restauradas, { versionesInicio, versionesActuales }))
    }).finally(() => { terminado = true })
    return () => {
      vigente = false
      // Una hidratación interrumpida (por ejemplo el doble montaje de desarrollo) se vuelve a intentar.
      if (!terminado && hidratadoRef.current === documentoId) hidratadoRef.current = null
    }
    // Se dispara al completarse la carga; los registros son los recién cargados.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentoId, contexto, presentacionesCargadas])

  // Datos maestros por artículo efectivo (lectura de WinDev), una vez por artículo.
  const cargarMaestro = useCallback((articuloId) => {
    if (articuloId == null || solicitadosRef.current.has(articuloId)) return
    solicitadosRef.current.add(articuloId)
    setMaestros((actual) => ({ ...actual, [articuloId]: { cargando: true } }))
    articulosService.buscarPorId(articuloId, proveedorId ?? 0)
      .then((respuesta) => setMaestros((actual) => ({ ...actual, [articuloId]: { datos: datosMaestrosDesdeFicha(respuesta?.data) } })))
      .catch(() => setMaestros((actual) => ({ ...actual, [articuloId]: { error: 'No se pudieron leer los datos maestros.' } })))
  }, [proveedorId])

  useEffect(() => {
    for (const renglon of contexto?.matching ?? []) cargarMaestro(articuloEfectivo(renglon, correcciones)?.articuloId)
  }, [contexto, correcciones, cargarMaestro])

  if (cargando) return <p className="py-10 text-center text-sm text-slate-600">Cargando laboratorio…</p>

  return (
    <div className="space-y-5">
      <SESSection
        title="Laboratorio IA"
        subtitle="Experimental: contexto documental, artículos SES e interpretación integral con IA. La IA sólo se consulta con el botón de la sección D. El laboratorio guarda en un archivo propio la presentación confirmada y el artículo SES que la respalda; no modifica datos productivos."
        icon={FlaskConical}
        actions={(
          <SESButton variant="secondary" onClick={() => navigate('/documentos-compras/laboratorio-ia')}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Elegir otra factura
          </SESButton>
        )}
      >
        {error && <p className="text-sm text-red-700">{error}</p>}
        {presentaciones.estado.cargaFallida && (
          <p className="text-sm text-red-700">
            {presentaciones.estado.errorCarga}{' '}
            <SESButton variant="secondary" size="sm" onClick={() => presentaciones.reintentarCarga()}>Reintentar</SESButton>
          </p>
        )}
        {contexto && Object.keys(correcciones).length > 0 && (
          <p className="text-sm text-blue-800">
            {Object.keys(correcciones).length} asociación(es) experimental(es) en pantalla. Sólo se recuperan al reabrir las respaldadas por una confirmación vigente.
          </p>
        )}
      </SESSection>

      {contexto && (
        <>
          <DocumentoOriginal
            documento={contexto.documento}
            blobUrl={blobUrl}
            cargandoPdf={cargandoPdf}
            errorPdf={errorPdf}
            onAmpliar={() => setPdfAmpliado(true)}
          />
          <EvidenciaOcr evidencia={contexto.evidencia} ocrV2={contexto.ocrV2} />
          <MatchingArticulos
            matching={contexto.matching}
            proveedorId={proveedorId}
            correcciones={correcciones}
            maestros={maestros}
            sincronizacion={presentaciones}
            onCorregir={(numeroLinea, articulo) => {
              // El matching local se aplica sólo cuando el servidor confirmó el cambio de artículo.
              if (articulo != null) versionesRef.current[numeroLinea] = (versionesRef.current[numeroLinea] ?? 0) + 1
              if (articulo != null) presentaciones.cambiarArticulo(numeroLinea, articulo.articuloId, () => setCorrecciones((actual) => corregirMatchingLocal(actual, numeroLinea, articulo)))
            }}
            onDeshacer={(numeroLinea) => {
              versionesRef.current[numeroLinea] = (versionesRef.current[numeroLinea] ?? 0) + 1
              const original = contexto.matching.find((item) => item.numeroLinea === numeroLinea)
              presentaciones.cambiarArticulo(numeroLinea, articuloEfectivo(original, {})?.articuloId ?? null, () => setCorrecciones((actual) => descartarCorreccionLocal(actual, numeroLinea)))
            }}
          />
          <InterpretacionIntegralIa
            documentoId={documentoId}
            documento={contexto.documento}
            matching={contexto.matching}
            correcciones={correcciones}
            firmaConfirmaciones={firmaConfirmaciones(presentaciones.estado)}
            confirmacionesPendientes={!presentacionesCargadas || Object.values(presentaciones.estado.lineas).some((linea) => linea.ocupado || linea.desconocido)}
            onVerPdf={() => setPdfAmpliado(true)}
          />
          <PdfPreviewDialog
            open={pdfAmpliado}
            titulo={etiquetaComprobante(contexto.documento.comprobante) + ' · ' + etiquetaProveedor(contexto.documento.proveedor)}
            blobUrl={blobUrl}
            loading={cargandoPdf}
            error={errorPdf}
            onClose={() => setPdfAmpliado(false)}
          />
        </>
      )}
    </div>
  )
}
