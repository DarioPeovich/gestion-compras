import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, FlaskConical, Search, Undo2 } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import SESBadge from '../ui/feedback/SESBadge'
import { Labo2ImagenDirectaPanel } from './Labo2ImagenDirecta'
import SESButton from '../ui/actions/SESButton'
import SESSection from '../ui/layout/SESSection'
import SESTable from '../ui/data/SESTable'
import BuscadorArticulos from '../comprobantes/BuscadorArticulos'
import PdfPreviewDialog from '../documentos/PdfPreviewDialog'
import { obtenerCandidatos, obtenerPdf } from '../../services/documentosComprasService'
import { articulosService } from '../../services/articulosService'
import { obtenerContextoLaboratorio } from '../../services/laboratorioIaService'
import {
  consultarLabo2, evaluarEjecucionLabo2, guardarModoDocumentalLabo2, listarEjecucionesLabo2, obtenerEjecucionLabo2, prepararLabo2,
} from '../../services/laboratorio2Service'
import {
  articuloDesdeBusqueda, articuloEfectivo, corregirMatchingLocal, datosMaestrosDesdeFicha, descartarCorreccionLocal,
} from '../laboratorioIa/laboratorioIaEstado'
import { etiquetaComprobante, etiquetaProveedor, valorOVacio } from '../laboratorioIa/laboratorioIaPresentacion'
import { DocumentoOriginal, EvidenciaOcr } from '../laboratorioIa/LaboratorioIaPage'
import usePresentacionesLaboratorio from '../laboratorioIa/usePresentacionesLaboratorio'
import {
  MAX_OBSERVACION_CONTEXTO, MODALIDADES_HABITUALES, contextoComercialParaConsulta, contextoVigenteDelDocumento, etiquetaContextoComercial,
} from './contextoComercialLabo2'
import { aplicarRestauraciones, hidratarCorrecciones } from '../laboratorioIa/hidratacionMatching'
import { estadoDeLinea } from '../laboratorioIa/sincronizadorPresentaciones'
import {
  articuloDesdeCandidato, borradorPackDesdeRegistro, construirGuardadoLabo2,
  FAMILIA_COMPACTA_2, FAMILIA_FISCAL_INCERTIDUMBRE, FAMILIA_FISCAL_MODALIDAD, FAMILIA_FISCAL_ORIENTATIVA, FAMILIA_FISCAL_ORIENTATIVA_2, FAMILIA_FISCAL_ORIENTATIVA_3, FAMILIA_FISCAL_AUTONOMA, OPCIONES_INTERPRETACION, OPCIONES_MODO_DOCUMENTAL, construirGuardadoModoGeneral, construirGuardadoModoRenglon, resumenModoDocumental, esInterpretacionExperimental, etiquetaInterpretacion, etiquetaInterpretacionDePrompt, etiquetaPack, interpretacionElegida, seleccionDe,
} from './labo2Estado'

// Laboratorio 2 (experimental): matching de artículos SES + Pack Compra operativo por renglón, confirmación del modo documental
// (Unidades / Packs / Mixto) y UNA consulta a la IA con la versión activa del prompt que informa el servidor (hoy
// LABORATORIO_2_PROMPT_6). Reutiliza el documento original, la evidencia OCR, el buscador de artículos y el guardado experimental
// del Laboratorio IA. No verifica la economía (lo hace una auditoría independiente), no escribe en HFSQL ni registra comprobantes.
// Matching y Pack Compra se conservan en un archivo del laboratorio para reabrir la factura sin repetir; el modo documental, en
// otro archivo propio atado al PDF. Sin modo confirmado no hay entrada preparada y «Consultar IA» queda deshabilitado.

const fmtMs = (ms) => (ms == null ? '—' : `${(ms / 1000).toFixed(1)} s`)

function PackRenglon({ numeroLinea, articuloId, registro, bloqueado, desconocido, errorSincronizacion, onGuardar, onReintentar }) {
  const inicial = borradorPackDesdeRegistro(registro, articuloId)
  const [modo, setModo] = useState(inicial.modo)
  const [unidades, setUnidades] = useState(inicial.unidades)
  const [error, setError] = useState('')
  if (desconocido) {
    return (
      <div className="w-56 space-y-2 text-xs">
        <p className="text-red-700">{errorSincronizacion}</p>
        <SESButton variant="secondary" size="sm" onClick={onReintentar}>Reintentar</SESButton>
      </div>
    )
  }
  if (articuloId == null) return <span className="text-slate-400">—</span>
  const guardado = registro?.articuloSesId === articuloId ? etiquetaPack(registro.packCompraConfirmadoRevision) : null
  const guardar = () => {
    const decision = construirGuardadoLabo2({ articuloId, modo, unidades })
    if (decision.error) { setError(decision.error); return }
    setError('')
    onGuardar(numeroLinea, decision.cuerpo)
  }
  return (
    <div className="w-56 space-y-2 text-xs" data-pack-renglon={numeroLinea}>
      <SESBadge variant={guardado ? 'success' : 'warning'} size="sm">{guardado ? `Guardado: ${guardado}` : 'Pack Compra pendiente'}</SESBadge>
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label={`Pack Compra del renglón ${numeroLinea}`}
          value={modo}
          disabled={bloqueado}
          onChange={(evento) => setModo(evento.target.value)}
          className="rounded border border-slate-300 px-1 py-0.5"
        >
          <option value="">Elegir…</option>
          <option value="UNIDADES">Unidades (1)</option>
          <option value="PACK">Pack</option>
        </select>
        {modo === 'PACK' && (
          <input
            type="text"
            inputMode="decimal"
            disabled={bloqueado}
            value={unidades}
            onChange={(evento) => setUnidades(evento.target.value)}
            className="w-16 rounded border border-slate-300 px-1 py-0.5"
            aria-label={`Unidades por pack del renglón ${numeroLinea}`}
          />
        )}
      </div>
      {(error || errorSincronizacion) && <p className="text-red-700">{error || errorSincronizacion}</p>}
      <SESButton variant="primary" size="sm" disabled={bloqueado} onClick={guardar}>Guardar</SESButton>
    </div>
  )
}

// Sugerencias del fuzzy existente de Review V2 (GET /documentos-compras/:id/lineas/:n/candidatos). Sólo lectura: elegir una es lo
// mismo que elegir del buscador manual (guardado experimental del artículo); el Pack Compra lo confirma el operador aparte.
function CandidatosFuzzy({ documentoId, numeroLinea, proveedorId, onElegir }) {
  const [estado, setEstado] = useState({ cargando: true, candidatos: [], error: '' })
  useEffect(() => {
    let vigente = true
    obtenerCandidatos(documentoId, numeroLinea, proveedorId)
      .then((candidatos) => { if (vigente) setEstado({ cargando: false, candidatos, error: '' }) })
      .catch(() => { if (vigente) setEstado({ cargando: false, candidatos: [], error: 'No se pudieron cargar las sugerencias; buscá el artículo manualmente.' }) })
    return () => { vigente = false }
  }, [documentoId, numeroLinea, proveedorId])
  if (estado.cargando) return <p className="mb-2 text-xs text-slate-500">Buscando sugerencias…</p>
  if (estado.error) return <p className="mb-2 text-xs text-amber-700">{estado.error}</p>
  if (estado.candidatos.length === 0) return <p className="mb-2 text-xs text-slate-500">Sin sugerencias automáticas: buscá el artículo manualmente.</p>
  return (
    <div className="mb-2 space-y-1" data-candidatos-renglon={numeroLinea}>
      <p className="text-xs font-semibold text-slate-600">Sugerencias (elegí una o buscá manualmente)</p>
      <ul className="space-y-1">
        {estado.candidatos.map((candidato) => (
          <li key={candidato.articuloId} className="flex items-center justify-between gap-2 text-xs">
            <span className="min-w-0 truncate">{candidato.descripcion} · SES {candidato.codigoSes}</span>
            <SESButton variant="secondary" size="sm" onClick={() => onElegir(articuloDesdeCandidato(candidato))}>Elegir</SESButton>
          </li>
        ))}
      </ul>
    </div>
  )
}

function MatchingYPack({ documentoId, matching, proveedorId, correcciones, maestros, sincronizacion, onCorregir, onDeshacer }) {
  const [corrigiendo, setCorrigiendo] = useState(null)
  return (
    <SESSection
      title="C. Artículo SES y Pack Compra"
      subtitle="Asociá cada renglón con su artículo SES y confirmá su Pack Compra: las unidades físicas por presentación de compra (Unidades = 1, o Pack con sus unidades). Se guarda en un archivo del laboratorio; no se modifica HFSQL ni el matching productivo."
      variant="modern"
    >
      <SESTable>
        <thead className="bg-slate-50 text-left text-xs text-slate-500">
          <tr>
            <th className="px-3 py-2 font-semibold">#</th>
            <th className="px-3 py-2 font-semibold">Renglón documental</th>
            <th className="px-3 py-2 font-semibold">Artículo SES</th>
            <th className="px-3 py-2 font-semibold">Pack Compra del maestro (referencia)</th>
            <th className="px-3 py-2 font-semibold">Pack Compra operativo</th>
            <th className="px-3 py-2 text-right font-semibold">Artículo</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {matching.map((renglon) => {
            const articulo = articuloEfectivo(renglon, correcciones)
            const linea = estadoDeLinea(sincronizacion.estado, renglon.numeroLinea)
            const registro = sincronizacion.estado.registros[renglon.numeroLinea] ?? null
            const maestro = articulo == null ? null : maestros[articulo.articuloId]
            const esConcepto = renglon.tipoLinea === 'CONCEPTO'
            return (
              <tr key={renglon.numeroLinea} className="align-top text-slate-700" data-renglon={renglon.numeroLinea}>
                <td className="px-3 py-2">{renglon.numeroLinea}</td>
                <td className="px-3 py-2">
                  <p className="font-medium text-slate-900">{valorOVacio(renglon.descripcion)}</p>
                  <p className="text-xs text-slate-500">Código {valorOVacio(renglon.codigoProveedor)} · Cant. {valorOVacio(renglon.cantidad)} · {esConcepto ? 'Concepto' : 'Artículo'}</p>
                </td>
                <td className="px-3 py-2">
                  {esConcepto ? <span className="text-slate-400">Concepto: no lleva artículo</span>
                    : articulo == null ? <span className="text-slate-400">Sin asociar</span>
                      : <p className="font-medium text-slate-900">{articulo.codigoSes} · {valorOVacio(articulo.descripcionSes)}</p>}
                </td>
                <td className="px-3 py-2 text-xs">
                  {maestro?.cargando ? 'Cargando…' : maestro?.error ? <span className="text-red-700">{maestro.error}</span>
                    : maestro?.datos == null ? '—' : <>PackCompra {valorOVacio(maestro.datos.packCompra)} · relación {maestro.datos.relacionProveedor === true ? 'sí' : maestro.datos.relacionProveedor === false ? 'no' : '—'}</>}
                </td>
                <td className="px-3 py-2">
                  {esConcepto ? <span className="text-slate-400">—</span> : (
                    <PackRenglon
                      key={`${articulo?.articuloId ?? 'sin'}:${JSON.stringify(registro)}`}
                      numeroLinea={renglon.numeroLinea}
                      articuloId={articulo?.articuloId ?? null}
                      registro={registro}
                      bloqueado={linea.bloqueado}
                      desconocido={linea.desconocido}
                      errorSincronizacion={linea.error}
                      onGuardar={sincronizacion.guardar}
                      onReintentar={() => sincronizacion.reintentar(renglon.numeroLinea)}
                    />
                  )}
                </td>
                <td className="px-3 py-2">
                  {!esConcepto && (
                    <div className="flex flex-col items-end gap-2">
                      {corrigiendo === renglon.numeroLinea && !linea.bloqueado ? (
                        <div className="w-80 max-w-full text-left">
                          <CandidatosFuzzy
                            documentoId={documentoId}
                            numeroLinea={renglon.numeroLinea}
                            proveedorId={proveedorId}
                            onElegir={(seleccionado) => { onCorregir(renglon.numeroLinea, seleccionado); setCorrigiendo(null) }}
                          />
                          <BuscadorArticulos
                            proveedorId={proveedorId ?? 0}
                            mostrarCosto={false}
                            onSeleccionar={(seleccionado) => { onCorregir(renglon.numeroLinea, articuloDesdeBusqueda(seleccionado)); setCorrigiendo(null) }}
                          />
                          <SESButton variant="ghost" size="sm" onClick={() => setCorrigiendo(null)}>Cancelar</SESButton>
                        </div>
                      ) : (
                        <SESButton variant="secondary" size="sm" disabled={linea.bloqueado} onClick={() => setCorrigiendo(renglon.numeroLinea)}>
                          <Search className="h-4 w-4" /> {articulo == null ? 'Asociar' : 'Cambiar'}
                        </SESButton>
                      )}
                      {articulo?.origen === 'CORRECCION_LOCAL' && (
                        <SESButton variant="ghost" size="sm" disabled={linea.bloqueado} onClick={() => onDeshacer(renglon.numeroLinea)}>
                          <Undo2 className="h-4 w-4" /> Deshacer
                        </SESButton>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </SESTable>
    </SESSection>
  )
}

function ResultadoLabo2({ ejecucion, onEvaluar, evaluando }) {
  const { metricas, estructura, respuesta, error } = ejecucion
  return (
    <div className="space-y-3" data-ejecucion={ejecucion.ejecucionId}>
      <div className="flex flex-wrap items-center gap-2">
        <SESBadge variant={ejecucion.estado === 'COMPLETADA' ? 'success' : 'danger'}>{ejecucion.estado}</SESBadge>
        {estructura && <SESBadge variant={estructura.valida ? 'success' : 'danger'}>{estructura.valida ? 'Estructura válida' : 'Estructura inválida'}</SESBadge>}
        {estructura?.cobertura && (
          <SESBadge variant={estructura.cobertura.completa ? 'success' : 'warning'}>
            Cobertura {estructura.cobertura.recibidos}/{estructura.cobertura.esperados}
          </SESBadge>
        )}
        <span className="text-xs text-slate-500">Ejecución {ejecucion.ejecucionId}</span>
      </div>
      <p className="text-xs text-slate-600">
        La respuesta de la IA se muestra tal como llegó: este laboratorio no verifica la economía. Evaluá el resultado manualmente o con la auditoría independiente.
      </p>
      {metricas && (
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <div><dt className="text-xs text-slate-500">Modelo</dt><dd>{metricas.modelo} · {metricas.razonamiento}</dd></div>
          <div><dt className="text-xs text-slate-500">Duración</dt><dd>{fmtMs(metricas.duracionMs)}</dd></div>
          <div><dt className="text-xs text-slate-500">Tokens (entrada / salida / razonamiento)</dt><dd>{metricas.tokens ? `${metricas.tokens.entrada} / ${metricas.tokens.salida} / ${metricas.tokens.razonamiento ?? '—'}` : '—'}</dd></div>
          <div><dt className="text-xs text-slate-500">Costo estimado (USD)</dt><dd>{metricas.costoEstimadoUsd == null ? 'sin tarifa configurada' : metricas.costoEstimadoUsd}</dd></div>
        </dl>
      )}
      {error && <p className="text-sm text-red-700">{error.mensaje} ({error.codigo})</p>}
      {estructura && !estructura.valida && <ul className="list-disc pl-5 text-sm text-red-700">{estructura.errores.map((texto) => <li key={texto}>{texto}</li>)}</ul>}
      {respuesta && (
        <>
          <SESTable>
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                {['#', 'Artículo SES', 'Cantidad física', 'Costo unit. físico', 'Neto línea', 'Imp. interno', 'Explicación / incertidumbres'].map((titulo) => <th key={titulo} className="px-3 py-2 font-semibold">{titulo}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {respuesta.renglones.map((renglon) => (
                <tr key={renglon.numeroLinea} className="align-top text-slate-700">
                  <td className="px-3 py-2">{renglon.numeroLinea}</td>
                  <td className="px-3 py-2">{valorOVacio(renglon.articuloSesId)}</td>
                  <td className="px-3 py-2">{valorOVacio(renglon.cantidadFisica)}</td>
                  <td className="px-3 py-2">{valorOVacio(renglon.costoUnitarioFisico)}</td>
                  <td className="px-3 py-2">{valorOVacio(renglon.netoLinea)}</td>
                  <td className="px-3 py-2">{valorOVacio(renglon.impuestoInterno)}</td>
                  <td className="px-3 py-2 text-xs">
                    {renglon.explicacion}
                    {renglon.incertidumbres.length > 0 && <ul className="mt-1 list-disc pl-4 text-amber-800">{renglon.incertidumbres.map((texto) => <li key={texto}>{texto}</li>)}</ul>}
                  </td>
                </tr>
              ))}
            </tbody>
          </SESTable>
          {respuesta.observaciones.length > 0 && <ul className="list-disc pl-5 text-sm text-slate-700">{respuesta.observaciones.map((texto) => <li key={texto}>{texto}</li>)}</ul>}
        </>
      )}
      {ejecucion.respuestaTexto && (
        <details><summary className="cursor-pointer text-sm text-slate-700">Respuesta original (fuera de contrato)</summary><pre className="max-h-96 overflow-auto rounded bg-slate-50 p-3 text-xs">{ejecucion.respuestaTexto}</pre></details>
      )}
      {respuesta && <details><summary className="cursor-pointer text-sm text-slate-700">Respuesta JSON completa</summary><pre className="max-h-96 overflow-auto rounded bg-slate-50 p-3 text-xs">{JSON.stringify(respuesta, null, 2)}</pre></details>}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-600">Evaluación del operador:</span>
        {['EXITO', 'PARCIAL', 'FALLO'].map((resultado) => (
          <SESButton
            key={resultado}
            size="sm"
            variant={ejecucion.evaluacionOperador?.resultado === resultado ? 'primary' : 'secondary'}
            disabled={evaluando}
            onClick={() => onEvaluar(resultado)}
          >
            {{ EXITO: 'Éxito', PARCIAL: 'Parcial', FALLO: 'Fallo' }[resultado]}
          </SESButton>
        ))}
        {ejecucion.evaluacionOperador == null && <span className="text-xs text-slate-500">sin evaluar</span>}
      </div>
    </div>
  )
}

// Confirmación del operador, antes de consultar (sólo en la variante experimental con modalidad): cómo expresa la factura las cantidades impresas.
// Sin valor predeterminado. La IA recibe esta decisión resuelta por renglón (UNIDAD / PACK) y el Pack Compra confirmado aparte.
function ModoDocumental({ modo, renglones, articuloDe, bloqueado, onGuardar }) {
  const numeros = renglones.map((renglon) => renglon.numeroLinea)
  const resumen = resumenModoDocumental(modo, numeros)
  const elegirGeneral = (general) => {
    const decision = construirGuardadoModoGeneral(general)
    if (decision.cuerpo) onGuardar(decision.cuerpo)
  }
  const elegirRenglon = (numeroLinea, valor) => {
    const decision = construirGuardadoModoRenglon(modo, numeroLinea, valor)
    if (decision.cuerpo) onGuardar(decision.cuerpo)
  }
  return (
    <fieldset className="mb-3 space-y-2 text-sm text-slate-700" data-modo-documental disabled={bloqueado}>
      <legend className="font-semibold text-slate-900">¿Cómo expresa esta factura las cantidades de los artículos?</legend>
      <div className="flex flex-wrap gap-4">
        {OPCIONES_MODO_DOCUMENTAL.map((opcion) => (
          <label key={opcion.valor} className="flex max-w-xs items-start gap-2">
            <input type="radio" name="modo-documental" value={opcion.valor} checked={modo?.general === opcion.valor} onChange={() => elegirGeneral(opcion.valor)} className="mt-1" />
            <span><strong>{opcion.etiqueta}</strong><span className="block text-xs text-slate-600">{opcion.ayuda}</span></span>
          </label>
        ))}
      </div>
      {!resumen.confirmado && (
        <p className="text-xs text-amber-800" role="status">
          {modo?.general == null ? 'Elegí una opción para poder consultar a la IA.' : `Falta definir ${resumen.pendientes} renglón(es) del modo Mixto.`}
        </p>
      )}
      {modo?.general === 'MIXTO' && (
        <ul className="space-y-1" data-modo-documental-renglones>
          {renglones.map((renglon) => {
            const articulo = articuloDe(renglon)
            return (
              <li key={renglon.numeroLinea} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="w-6 text-slate-500">#{renglon.numeroLinea}</span>
                <span className="min-w-0 flex-1 truncate">{valorOVacio(renglon.descripcion)}{articulo ? ` · SES ${articulo.codigoSes}` : ''} · Cant. {valorOVacio(renglon.cantidad)}</span>
                <select
                  aria-label={`Modo documental del renglón ${renglon.numeroLinea}`}
                  value={modo.renglones?.[String(renglon.numeroLinea)] ?? ''}
                  onChange={(evento) => elegirRenglon(renglon.numeroLinea, evento.target.value)}
                  className="rounded border border-slate-300 px-1 py-0.5"
                >
                  <option value="">Elegir…</option>
                  <option value="UNIDAD">Unidades</option>
                  <option value="PACK">Packs</option>
                </select>
              </li>
            )
          })}
        </ul>
      )}
    </fieldset>
  )
}

export default function Labo2Page() {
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
  const [preparacion, setPreparacion] = useState({ cargando: true, datos: null, error: '', version: null })
  const [consultando, setConsultando] = useState(false)
  // Variante experimental con modalidad documental: guardado de la confirmación del operador y versión de la preparación que la refleja.
  const [guardandoModo, setGuardandoModo] = useState(false)
  const [versionModo, setVersionModo] = useState(0)
  // Interpretación a ejecutar: la habitual (Fiscal completo por objetivos, PROMPT_8) por defecto; COMPACTA_2 y la experimental sólo si el operador las elige.
  const [interpretacion, setInterpretacion] = useState(interpretacionElegida(null))
  const [errorConsulta, setErrorConsulta] = useState('')
  const [ejecucion, setEjecucion] = useState(null)
  const [ejecuciones, setEjecuciones] = useState([])
  const [evaluando, setEvaluando] = useState(false)
  // Contexto comercial habitual del proveedor informado por el operador: vale sólo para este documento y para la próxima consulta.
  const [contextoInformado, setContextoInformado] = useState({ documentoId: null, modalidadHabitual: '', observacion: '' })
  const contextoComercial = contextoVigenteDelDocumento(contextoInformado, documentoId)
  const presentaciones = usePresentacionesLaboratorio(documentoId)
  const solicitadosRef = useRef(new Set())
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
    return () => { vigente = false; if (url) URL.revokeObjectURL(url) }
  }, [documentoId])

  const proveedorId = contexto?.documento?.proveedor?.id ?? null
  const presentacionesCargadas = presentaciones.estado.cargado && !presentaciones.estado.cargaFallida
  const ocupado = Object.values(presentaciones.estado.lineas).some((linea) => linea.ocupado || linea.desconocido)

  // Recupera las asociaciones guardadas (artículo + Pack Compra) al reabrir la factura, una sola vez.
  useEffect(() => {
    if (contexto == null || !presentacionesCargadas || hidratadoRef.current === documentoId) return undefined
    hidratadoRef.current = documentoId
    let vigente = true
    let terminado = false
    const versionesInicio = { ...versionesRef.current }
    hidratarCorrecciones({ matching: contexto.matching, registros: presentaciones.estado.registros, buscarPorId: articulosService.buscarPorId, proveedorId })
      .then(({ restauradas }) => {
        if (!vigente) return
        setCorrecciones((actual) => aplicarRestauraciones(actual, restauradas, { versionesInicio, versionesActuales: { ...versionesRef.current } }))
      }).finally(() => { terminado = true })
    return () => {
      vigente = false
      if (!terminado && hidratadoRef.current === documentoId) hidratadoRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentoId, contexto, presentacionesCargadas])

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

  // Revisión de la preparación: la entrada exacta que recibiría la IA, calculada por el servidor con lo guardado.
  const firmaGuardado = JSON.stringify(presentaciones.estado.registros)
  useEffect(() => {
    if (!presentacionesCargadas || ocupado) return undefined
    let vigente = true
    prepararLabo2(documentoId, interpretacion)
      .then((datos) => { if (vigente) setPreparacion({ cargando: false, datos, error: '', version: versionModo }) })
      .catch((causa) => { if (vigente) setPreparacion({ cargando: false, datos: null, error: causa?.message || 'No se pudo preparar la entrada.', version: versionModo }) })
    return () => { vigente = false }
  }, [documentoId, presentacionesCargadas, ocupado, firmaGuardado, interpretacion, versionModo])

  const usaOrientativa = interpretacion === FAMILIA_FISCAL_ORIENTATIVA || interpretacion === FAMILIA_FISCAL_ORIENTATIVA_2 || interpretacion === FAMILIA_FISCAL_ORIENTATIVA_3
  const usaModalidad = interpretacion === FAMILIA_FISCAL_MODALIDAD || usaOrientativa
  // Guarda la confirmación de la modalidad en el servidor y vuelve a preparar la entrada (el servidor la reconstruye).
  const guardarModo = async (modo) => {
    setGuardandoModo(true)
    setErrorConsulta('')
    try {
      await guardarModoDocumentalLabo2(documentoId, modo)
      setVersionModo((actual) => actual + 1)
    } catch (causa) {
      setErrorConsulta(causa?.message || 'No se pudo guardar cómo expresa la factura las cantidades.')
    } finally {
      setGuardandoModo(false)
    }
  }
  // La entrada mostrada corresponde a la última confirmación de la modalidad recién cuando la preparación de esa versión llegó.
  const entradaVigente = preparacion.version === versionModo && !guardandoModo

  const refrescarEjecuciones = useCallback(() => {
    listarEjecucionesLabo2(documentoId).then(setEjecuciones).catch(() => {})
  }, [documentoId])
  useEffect(() => { refrescarEjecuciones() }, [refrescarEjecuciones])

  const seleccionActual = seleccionDe(preparacion.datos, null, null)
  // Ni PROMPT_8.2 ni la variante con modalidad usan el contexto comercial: la primera deja que Terra declare su incertidumbre y la segunda recibe la modalidad confirmada.
  const usaAutonoma = interpretacion === FAMILIA_FISCAL_AUTONOMA
  const usaContextoComercial = interpretacion !== FAMILIA_FISCAL_INCERTIDUMBRE && !usaModalidad && !usaAutonoma
  const consultar = async () => {
    if (seleccionActual == null) return
    if (usaModalidad && !entradaVigente) return
    // PROMPT_8.2 (habitual): el operador no anticipa la modalidad de las cantidades; Terra la interpreta y declara su incertidumbre. Los prompts anteriores conservan el contexto opcional.
    const contextoParaConsulta = usaContextoComercial ? contextoComercialParaConsulta(contextoComercial) : null
    const experimental = esInterpretacionExperimental(interpretacion)
    if (experimental && !window.confirm(`Interpretación EXPERIMENTAL «${etiquetaInterpretacion(interpretacion)}»: la IA entregará además el IVA y los impuestos de cada renglón y el pie económico final. La ejecución se guarda aparte y no reemplaza la habitual. ¿Seguir con esta opción?`)) return
    if (!window.confirm(`Se hará UNA consulta real a la IA con ${seleccionActual.modelo} · razonamiento ${seleccionActual.razonamiento}, el PDF y la entrada revisada (sin reintentos). ${usaContextoComercial ? `Modalidad habitual del proveedor informada: ${etiquetaContextoComercial(contextoParaConsulta)}. ` : ''}¿Continuar?`)) return
    setConsultando(true)
    setErrorConsulta('')
    try {
      // La familia se envía siempre de forma explícita: lo que el operador ve elegido es lo que el servidor ejecuta.
      setEjecucion(await consultarLabo2(documentoId, seleccionActual, contextoParaConsulta, interpretacion))
    } catch (causa) {
      setErrorConsulta(causa?.message || 'La consulta no se completó.')
    } finally {
      setConsultando(false)
      refrescarEjecuciones()
    }
  }
  const abrirEjecucion = async (ejecucionId) => {
    try { setEjecucion(await obtenerEjecucionLabo2(documentoId, ejecucionId)) } catch (causa) { setErrorConsulta(causa?.message || 'No se pudo abrir la ejecución.') }
  }
  const evaluar = async (resultado) => {
    setEvaluando(true)
    try {
      setEjecucion(await evaluarEjecucionLabo2(documentoId, ejecucion.ejecucionId, { resultado }))
      refrescarEjecuciones()
    } catch (causa) {
      setErrorConsulta(causa?.message || 'No se pudo guardar la evaluación.')
    } finally {
      setEvaluando(false)
    }
  }

  if (cargando) return <p className="py-10 text-center text-sm text-slate-600">Cargando Laboratorio 2…</p>
  const datos = preparacion.datos

  return (
    <div className="space-y-5">
      <SESSection
        title="Laboratorio 2"
        subtitle="Experimental: asociá los artículos SES, confirmá el Pack Compra de cada renglón, revisá la entrada y consultá a la IA (una sola consulta por acción). No registra el comprobante ni modifica HFSQL, stock, costos o precios."
        icon={FlaskConical}
        actions={(
          <SESButton variant="secondary" onClick={() => navigate('/documentos-compras')}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Documentos de compras
          </SESButton>
        )}
      >
        {error && <p className="text-sm text-red-700">{error}</p>}
        {presentaciones.estado.cargaFallida && (
          <p className="text-sm text-red-700">{presentaciones.estado.errorCarga}{' '}
            <SESButton variant="secondary" size="sm" onClick={() => presentaciones.reintentarCarga()}>Reintentar</SESButton>
          </p>
        )}
      </SESSection>

      {contexto && (
        <>
          <DocumentoOriginal documento={contexto.documento} blobUrl={blobUrl} cargandoPdf={cargandoPdf} errorPdf={errorPdf} onAmpliar={() => setPdfAmpliado(true)} />
          <EvidenciaOcr evidencia={contexto.evidencia} ocrV2={contexto.ocrV2} />
          <MatchingYPack
            documentoId={documentoId}
            matching={contexto.matching}
            proveedorId={proveedorId}
            correcciones={correcciones}
            maestros={maestros}
            sincronizacion={presentaciones}
            onCorregir={(numeroLinea, articulo) => {
              if (articulo == null) return
              versionesRef.current[numeroLinea] = (versionesRef.current[numeroLinea] ?? 0) + 1
              presentaciones.cambiarArticulo(numeroLinea, articulo.articuloId, () => setCorrecciones((actual) => corregirMatchingLocal(actual, numeroLinea, articulo)))
            }}
            onDeshacer={(numeroLinea) => {
              versionesRef.current[numeroLinea] = (versionesRef.current[numeroLinea] ?? 0) + 1
              const original = contexto.matching.find((item) => item.numeroLinea === numeroLinea)
              presentaciones.cambiarArticulo(numeroLinea, articuloEfectivo(original, {})?.articuloId ?? null, () => setCorrecciones((actual) => descartarCorreccionLocal(actual, numeroLinea)))
            }}
          />

          <SESSection title="D. Revisión de la entrada y consulta" variant="modern" subtitle="La entrada la arma el servidor con lo guardado en C: evidencia OCR, artículo SES y Pack Compra confirmados. La modalidad de facturación del documento no se confirma acá: SES sólo la sugiere desde el Pack Compra (o desde el contexto comercial que informes) y la IA la contrasta con la evidencia de la factura.">
            {preparacion.cargando && <p className="text-sm text-slate-600">Preparando la entrada…</p>}
            {preparacion.error && <p className="text-sm text-red-700">{preparacion.error}</p>}
            {datos && !datos.preparada && (
              <div className="text-sm text-amber-900" role="status">
                <p>La entrada no está lista ({datos.confirmados} de {datos.requeridos} renglones con artículo y Pack Compra):</p>
                <ul className="list-disc pl-5">{datos.problemas.map((p) => <li key={`${p.numeroLinea}:${p.codigo}`}>{p.numeroLinea == null ? 'Documento' : `Renglón ${p.numeroLinea}`}: {p.mensaje}</li>)}</ul>
              </div>
            )}
            {datos?.preparada && (
              <div className="space-y-2 text-sm text-slate-700">
                <p><SESBadge variant="success">Entrada lista</SESBadge> {datos.confirmados} renglones · {etiquetaComprobante(contexto.documento.comprobante)} · {etiquetaProveedor(contexto.documento.proveedor)}</p>
                <p className="text-xs text-slate-600">
                  {datos.configuracion.model} · razonamiento {datos.configuracion.reasoningEffort} · máx. {datos.configuracion.maxOutputTokens} tokens · PDF con detail high ·
                  prompt {datos.huellas.instrucciones} ({datos.huellas.instruccionesSha256.slice(0, 10)}…) · esquema {datos.huellas.esquema} ({datos.huellas.esquemaSha256.slice(0, 10)}…)
                </p>
                <details><summary className="cursor-pointer">Ver la entrada completa</summary><pre className="max-h-96 overflow-auto rounded bg-slate-50 p-3 text-xs">{JSON.stringify(datos.entrada, null, 2)}</pre></details>
              </div>
            )}
            <Labo2ImagenDirectaPanel documentoId={documentoId} onComponer={refrescarEjecuciones} />
            <fieldset className="mt-3 space-y-2 text-sm text-slate-700" data-interpretacion>
              <legend className="font-semibold">Interpretación a ejecutar</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-1">
                {OPCIONES_INTERPRETACION.map((opcion) => (
                  <label key={opcion.valor} className="flex items-center gap-1.5" title={opcion.ayuda}>
                    <input type="radio" name="interpretacion" value={opcion.valor} checked={interpretacion === opcion.valor} disabled={consultando} onChange={() => setInterpretacion(interpretacionElegida(opcion.valor))} />
                    {opcion.etiqueta}
                  </label>
                ))}
              </div>
              {esInterpretacionExperimental(interpretacion) && (
                <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status" data-interpretacion-experimental>
                  Opción experimental: la IA entrega además el IVA y los impuestos de cada renglón y el pie económico final. Usa la misma entrada (OCR, artículos y Pack Compra). La ejecución se guarda aparte; no reemplaza la habitual y no registra ningún comprobante.
                </p>
              )}
            </fieldset>
            {usaModalidad && (
              <div className="mt-3 space-y-2">
                <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status" data-interpretacion-modalidad>
                  {usaOrientativa
                    ? `Variante experimental (PROMPT_${interpretacion === FAMILIA_FISCAL_ORIENTATIVA_3 ? '8.7' : (interpretacion === FAMILIA_FISCAL_ORIENTATIVA_2 ? '8.6' : '8.5')}): elegís cómo expresa la factura sus cantidades y esa elección viaja a la IA sólo como contexto comercial orientativo; el Pack Compra de cada artículo es un dato aparte. La evidencia del documento decide y la IA conserva la posibilidad de declarar una incertidumbre real. No reemplaza la interpretación habitual y no registra ningún comprobante.`
                    : 'Variante experimental (PROMPT_8.4): confirmás cómo expresa la factura sus cantidades y esa modalidad viaja a la IA junto con el Pack Compra de cada artículo (dato aparte). La IA conserva la posibilidad de declarar una incertidumbre real. No reemplaza la interpretación habitual y no registra ningún comprobante.'}
                </p>
                <ModoDocumental
                  modo={datos?.modoDocumental ?? null}
                  renglones={contexto.matching.filter((renglon) => renglon.tipoLinea !== 'CONCEPTO')}
                  articuloDe={(renglon) => articuloEfectivo(renglon, correcciones)}
                  bloqueado={guardandoModo || consultando || ocupado || datos == null || !entradaVigente}
                  onGuardar={(modo) => { void guardarModo(modo) }}
                />
              </div>
            )}
            {usaAutonoma && (
              <p className="mt-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status" data-interpretacion-autonoma>
                Variante experimental (PROMPT_8.8): no se pide ni se envía ninguna orientación de modalidad (Unidades, Packs o Mixto). La IA interpreta las cantidades con el documento, los artículos vinculados, el Pack Compra confirmado y el costo de referencia de SES, y conserva la posibilidad de declarar una incertidumbre real. No reemplaza la interpretación habitual y no registra ningún comprobante.
              </p>
            )}
            {usaContextoComercial && (
            <fieldset className="mt-3 space-y-2 text-sm text-slate-700" data-contexto-comercial>
              <legend className="font-semibold">Contexto comercial del proveedor (opcional)</legend>
              <p className="text-xs text-slate-600">
                ¿Cómo suele expresar este proveedor la cantidad impresa de sus renglones? Es sólo información para la IA: no confirma la modalidad de esta factura,
                no se guarda como dato del proveedor y no se reutiliza en otras facturas ni consultas. La evidencia del documento sigue decidiendo.
              </p>
              <div className="flex flex-wrap gap-x-5 gap-y-1">
                <label className="flex items-center gap-1.5">
                  <input type="radio" name="modalidad-habitual" checked={contextoComercial.modalidadHabitual === ''} onChange={() => setContextoInformado({ documentoId, modalidadHabitual: '', observacion: '' })} />
                  No lo sé / no informar
                </label>
                {MODALIDADES_HABITUALES.map((opcion) => (
                  <label key={opcion.valor} className="flex items-center gap-1.5" title={opcion.ayuda}>
                    <input
                      type="radio"
                      name="modalidad-habitual"
                      checked={contextoComercial.modalidadHabitual === opcion.valor}
                      onChange={() => setContextoInformado({ documentoId, modalidadHabitual: opcion.valor, observacion: contextoComercial.observacion })}
                    />
                    {opcion.etiqueta}
                  </label>
                ))}
              </div>
              {contextoComercial.modalidadHabitual !== '' && (
                <label className="block text-xs text-slate-600">
                  Observación para la IA (opcional)
                  <textarea
                    className="mt-1 block w-full max-w-xl rounded border border-slate-300 p-2 text-sm text-slate-800"
                    rows={2}
                    maxLength={MAX_OBSERVACION_CONTEXTO}
                    value={contextoComercial.observacion}
                    onChange={(evento) => setContextoInformado({ documentoId, modalidadHabitual: contextoComercial.modalidadHabitual, observacion: evento.target.value })}
                  />
                </label>
              )}
            </fieldset>
            )}
            {seleccionActual && (
              <p className="mt-3 text-xs text-slate-600" data-modelo-habitual>
                La interpretación económica se consulta con el modelo habitual: <strong>{seleccionActual.modelo}</strong> · razonamiento <strong>{seleccionActual.razonamiento}</strong>.
              </p>
            )}
            <div className="mt-3 flex items-center gap-3">
              <SESButton disabled={!datos?.preparada || (usaModalidad && !entradaVigente) || consultando || ocupado} onClick={() => { void consultar() }}>
                {consultando ? 'Consultando… (puede tardar un minuto)' : (esInterpretacionExperimental(interpretacion) ? 'Consultar IA (Fiscal completo, experimental)' : (usaModalidad ? (usaOrientativa ?'Consultar IA (modalidad orientativa, experimental)' : 'Consultar IA (con modalidad, experimental)') : (usaAutonoma ? 'Consultar IA (sin modalidad, experimental)' : (interpretacion === FAMILIA_COMPACTA_2 ? 'Consultar IA (COMPACTA_2)' : 'Consultar IA'))))}
              </SESButton>
              <SESButton variant="ghost" onClick={() => setPdfAmpliado(true)} disabled={!blobUrl}>Ver PDF</SESButton>
              <SESButton
                variant="secondary"
                onClick={() => navigate(`/documentos-compras/${encodeURIComponent(documentoId)}/labo-2/review`)}
              >
                Revisar y continuar a NuevoComprobante
              </SESButton>
            </div>
            {errorConsulta && <p className="mt-2 text-sm text-red-700">{errorConsulta}</p>}
          </SESSection>

          {ejecucion && (
            <SESSection title="E. Resultado" variant="modern">
              <ResultadoLabo2 ejecucion={ejecucion} onEvaluar={evaluar} evaluando={evaluando} />
            </SESSection>
          )}

          <SESSection title="F. Ejecuciones guardadas" variant="modern" subtitle="Cada consulta se conserva en un archivo JSON propio, sin sobrescribir las anteriores.">
            {ejecuciones.length === 0 ? <p className="text-sm text-slate-600">Todavía no hay ejecuciones.</p> : (
              <SESTable>
                <thead className="bg-slate-50 text-left text-xs text-slate-500">
                  <tr>{['Fecha', 'Modelo', 'Razonamiento', 'Prompt', 'Evaluación', 'Duración', 'Tokens totales', 'Costo estimado (USD)', 'Estado / estructura', ''].map((titulo) => <th key={titulo} className="px-3 py-2 font-semibold">{titulo}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ejecuciones.map((fila) => (
                    <tr key={fila.ejecucionId} className="text-slate-700">
                      <td className="px-3 py-2">{fila.creadaEn}</td>
                      <td className="px-3 py-2">{fila.modeloSolicitado ?? fila.modelo ?? '—'}</td>
                      <td className="px-3 py-2">{fila.razonamientoSolicitado ?? fila.razonamiento ?? '—'}</td>
                      <td className="px-3 py-2">{fila.prompt ?? '—'}{etiquetaInterpretacionDePrompt(fila.prompt) && <SESBadge variant="warning" size="sm">{etiquetaInterpretacionDePrompt(fila.prompt)}</SESBadge>}</td>
                      <td className="px-3 py-2">{fila.evaluacionOperador ?? 'sin evaluar'}</td>
                      <td className="px-3 py-2">{fmtMs(fila.duracionMs)}</td>
                      <td className="px-3 py-2">{fila.tokens?.total ?? '—'}</td>
                      <td className="px-3 py-2" title="Estimado con la tarifa configurada para el modelo; no es el costo facturado">{fila.costoEstimadoUsd == null ? 'sin tarifa' : `${fila.costoEstimadoUsd} (est.)`}</td>
                      <td className="px-3 py-2">{fila.estado}{fila.estructuraValida == null ? '' : fila.estructuraValida ? (fila.coberturaCompleta ? ' · válida' : ' · cobertura incompleta') : ' · inválida'}</td>
                      <td className="px-3 py-2 text-right"><SESButton variant="secondary" size="sm" onClick={() => { void abrirEjecucion(fila.ejecucionId) }}>Abrir</SESButton></td>
                    </tr>
                  ))}
                </tbody>
              </SESTable>
            )}
          </SESSection>

          <PdfPreviewDialog
            open={pdfAmpliado}
            titulo={`${etiquetaComprobante(contexto.documento.comprobante)} · ${etiquetaProveedor(contexto.documento.proveedor)}`}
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
