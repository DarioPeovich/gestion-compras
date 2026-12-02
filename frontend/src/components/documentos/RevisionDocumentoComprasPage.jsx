import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, FileSearch, FileText, Pencil } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'

import SESButton from '../ui/actions/SESButton.jsx'
import { aplicarVistaDerivadaDescuentos } from '../../utils/descuentosComercialesAbsorbidos.js'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog.jsx'
import useSESToast from '../ui/feedback/useSESToast.js'
import SESSection from '../ui/layout/SESSection.jsx'
import PdfPreviewDialog from './PdfPreviewDialog.jsx'
import SESColumnasDetalleRevision from './SESColumnasDetalleRevision.jsx'
import SESVerificacionDocumental from './SESVerificacionDocumental.jsx'
import SESBonificacionWizard from './SESBonificacionWizard.jsx'
import SESContinuarContingencia from './SESContinuarContingencia.jsx'
import SESInterpretacionIntegralIA from './SESInterpretacionIntegralIA.jsx'
import { correccionesIncompletas } from './borradorIntegralEstado.js'
import {
  ACCIONES_INTEGRAL_COLUMNAS,
  MENSAJE_DESVIO_COLUMNAS_PENDIENTES,
  accionIntegralEnColumnas,
  avanceBloqueadoPorDesvio,
  desvioCorrespondenciaVigente,
} from './navegacionIntegralWizard.js'
import {
  construirPayloadContingencia,
  motivoContingencia,
  motivoNoPuedeContinuarEnContingencia,
} from './contingenciaRevisionEstado.js'
import SESSugerenciaDescuentosIA from './SESSugerenciaDescuentosIA.jsx'
import { puedeAnalizarFacturaIntegral } from './sugerenciaIntegralEstado.js'
import { useSugerenciaContextual } from './useSugerenciaContextual.js'
import { useSugerenciaIntegral } from './useSugerenciaIntegral.js'
import SESResumenInterpretacionWizard from './SESResumenInterpretacionWizard.jsx'
import SESCorrespondenciaArticulosRevision from './SESCorrespondenciaArticulosRevision.jsx'
import SESIdentificacionDocumento from './SESIdentificacionDocumento.jsx'
import SESComposicionArticulosWizard from './SESComposicionArticulosWizard.jsx'
import SESCantidadesNoConvencionalesWizard from './SESCantidadesNoConvencionalesWizard.jsx'
import SESInterpretacionDocumento from './SESInterpretacionDocumento.jsx'
import SESInterpretacionEconomica from './SESInterpretacionEconomica.jsx'
import SESInterpretacionPieFactura from './SESInterpretacionPieFactura.jsx'
import SESConceptosPieObservados from './SESConceptosPieObservados.jsx'
import SESLineaArticuloRevision from './SESLineaArticuloRevision.jsx'
import { reclasificarRenglon } from './clasificacionRenglonOperador.js'
import SESEtapaIA from './SESEtapaIA.jsx'
import SESPieV2Revision from './SESPieV2Revision.jsx'
import { usePieV2Revision } from './usePieV2Revision.js'
import {
  ESTADOS_PIE_V2_REVIEW,
  construirPayloadConfirmacionPieV2,
  evaluarConfirmacionPieV2,
  usaConfirmacionPieV2,
} from './pieV2ReviewState.js'
import { TIPOS_PIE_V2_NO_LISTO, motivoPieV2NoListo, resumenPieV2 } from './pieV2RevisionVista.js'
import {
  aplicarPropuestaCantidad,
  aplicarPropuestaEconomia,
  aplicarPropuestaPie,
  claveInsumosEtapa,
  construirPayloadEtapa,
  decisionesColumnasDesdePropuesta,
  descartarResultadoEtapa,
  motivoEtapaNoDisponible,
  registrarResultadoEtapa,
  resultadoEtapa,
  resultadoEtapaAplicable,
  resultadoEtapaVigente,
} from './iaEtapasEstado.js'
import { articulosService } from '../../services/articulosService.js'
import { obtenerTributos, obtenerTributosRoles } from '../../services/tributosService.js'
import {
  confirmarRevision,
  confirmarVerificacion,
  evaluarCantidadDocumento,
  evaluarEconomiaRevision,
  actualizarCatalogoArticulos,
  interpretarEtapaIA,
  obtenerCandidatos,
  obtenerMapeosExactosProveedor,
  obtenerPdf,
  obtenerReglasEconomicasProveedor,
  obtenerRevision,
  verificarDuplicadoDocumento,
} from '../../services/documentosComprasService.js'
import { guardarPresentacionLaboratorio, obtenerPresentacionesLaboratorio } from '../../services/laboratorioIaService.js'
import { laboratorioIaHabilitado } from '../laboratorioIa/laboratorioIaEstado.js'
import {
  evaluarTraspasoLaboratorio,
  navegacionNormalPermitida,
  proponerPackUnoEnRelacionesExistentes,
  rutaLaboratorioIa,
  trasladarAlLaboratorio,
} from './recorridoExperimentalLaboratorio.js'
import {
  advertenciasProveedorExtraido,
  calcularProgresoRevision,
  correspondenciaArticuloResuelta,
  cambiarPackCompraRevision,
  confirmarPresentacionDesdeMaestro,
  claveEvaluacionCantidad,
  cambiarProveedorRevision,
  reabrirSeleccionArticulo,
  cambiarResolucionConceptoPieFactura,
  decidirConceptoPieObservado,
  preguntasPieObservado,
  datosMaestrosArticulosSeleccionadosListos,
  cambiarTipoLocal,
  clasificarErrorConfirmacion,
  compararCodigoProveedor,
  CONFIRMACION_REVISION_ESTADOS,
  confirmarAsociacion,
  confirmarConceptoEconomico,
  completarCargaMaestroArticuloProveedor,
  continuarRevisionDocumentoCompras,
  construirDependenciasEconomicasLineas,
  construirPacksCompraOperacionales,
  construirContextoOperacionalEconomia,
  construirInterpretacionDetalleEconomia,
  construirConceptosPieFactura,
  construirPayloadConfirmacion,
  construirRevisionPreparacionPieV2,
  crearEstadoDuplicado,
  crearEstadoRevision,
  actualizarEvidenciaPersistidaPieV2,
  crearLectorMaestroArticuloProveedor,
  debeConfirmarSalida,
  registrarAdvertenciaSalidaSinConfirmar,
  incorporarSugerenciaProveedorRevision,
  DUPLICADO_ESTADOS,
  etiquetaTributoObservado,
  establecerActualizacionCodigoProveedor,
  fallarCargaMaestroArticuloProveedor,
  incorporarCandidatos,
  incorporarMapeosExactosProveedor,
  incorporarReglasEconomicasProveedor,
  iniciarCargaMaestroArticuloProveedor,
  iniciarCambioProveedorLocal,
  liberarConfirmacion,
  mensajePendientePasoWizard,
  MAESTRO_ARTICULO_PROVEEDOR_ESTADOS,
  avanzarPasoWizard,
  columnasDetallePuedenAvanzar,
  cantidadesNoConvencionalesPuedenAvanzar,
  cantidadesConvencionalesPuedenAvanzar,
  bonificacionRequierePaso,
  precioCostoPuedeAvanzar,
  reinterpretarColumnaDetalle,
  aplicarDecisionTributariaPaso2,
  reconstruirDecisionesTributariasPaso2,
  aplicarInterpretacionPerfilRevision,
  RESOLUCION_CANTIDAD_ORIGENES,
  ORIGENES_REGLA_ECONOMICA,
  origenReglaEconomicaRevision,
  registrarEvaluacionPrecioOperador,
  registrarDecisionColumnaOperador,
  decisionesSinPerfilLocal,
  descripcionReglaPrecio,
  columnasResueltasDesdePerfil,
  correspondenciasArticulosPuedenAvanzar,
  encabezadoRevisionPuedeAvanzar,
  interpretacionCantidadPuedeAvanzar,
  packsCompraPuedenAvanzar,
  totalesComprobantePuedenAvanzar,
  pasosWizardRevision,
  construirInterpretacionDescuentosEconomia,
  construirIvaConceptosEconomia,
  renglonesAbsorbidosRevision,
  puedeAnalizarDescuentosConIA,
  pasoWizardInicial,
  retrocederPasoWizard,
  resumenInterpretacionPuedeConfirmarse,
  reglasEconomicasBaseRevision,
  resolverEstadoDuplicado,
  reservarConfirmacion,
  reiniciarActualizacionArticuloProveedor,
  cambiarSemanticaCantidadDocumento,
  seleccionarArticuloRevision,
  establecerRecordarSemanticaCantidadLocal,
  establecerTipoFiscalArticuloRevision,
  aplicarEvaluacionCantidad,
  aplicarEvaluacionEconomicaRevision,
  actualizarCampoExtraidoLinea,
  editarCantidadSes,
  editarPresentacionOperador,
  economiaPendienteDePersistir,
  entradaEvaluacionCantidad,
  extraerCorreccionesVerificacion,
  puedeConfirmarCambiosRevision,
  TOTALES_DOCUMENTALES,
  verificacionDocumentalConfirmada,
} from './revisionDocumentoComprasState.js'
import {
  puedeContinuarIngresoDocumento,
  revisionDocumentalPersistida,
  rutaIngresoDocumentoCompras,
} from './ingresoDocumentoComprasState.js'

const valorVisible = (valor) => valor == null || valor === '' ? '—' : String(valor)
const enteroPositivo = (valor) => Number.isSafeInteger(Number(valor)) && Number(valor) > 0

const importeVisible = (valor) => {
  const numero = Number(valor)
  if (!Number.isFinite(numero)) return valorVisible(valor)
  return numero.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 6 })
}

const proveedorParaSelector = (proveedor) => proveedor == null ? null : ({
  ...proveedor,
  razon_social: proveedor.razon_social ?? proveedor.razonSocial,
  condicion_pago: proveedor.condicion_pago ?? proveedor.condicionPago,
  semanticaCantidadDefault:
    proveedor.semanticaCantidadDefault ?? proveedor.semantica_cantidad_default ?? null,
})

const articuloDesdeBusqueda = (articulo) => ({
  articuloId: articulo.articuloId ?? articulo.articulos_id,
  codigoSes: String(
    articulo.codigoSes ?? articulo.cod_ses ?? articulo.codigo_ses
      ?? articulo.articulos_id ?? articulo.articuloId,
  ),
  descripcion: articulo.descripcion,
  codBarras: articulo.codBarras ?? articulo.cod_barras ?? null,
})

const TributosObservados = ({ titulo, tributos }) => (
  <div>
    <p className="text-xs font-semibold uppercase text-slate-500">{titulo}</p>
    {tributos.length === 0 ? (
      <p className="mt-2 text-sm text-slate-500">Sin importes observados.</p>
    ) : (
      <dl className="mt-2 space-y-1.5">
        {tributos.map((tributo, indice) => (
          <div
            key={`${tributo.codigoObservado ?? ''}:${tributo.descripcionObservada ?? ''}:${indice}`}
            className="flex items-start justify-between gap-3 text-sm"
          >
            <dt className="text-slate-600">{etiquetaTributoObservado(tributo)}</dt>
            <dd className="font-semibold text-slate-900">$ {importeVisible(tributo.importe)}</dd>
          </div>
        ))}
      </dl>
    )}
  </div>
)

export default function RevisionDocumentoComprasPage() {
  const { documentoId } = useParams()
  const navigate = useNavigate()
  const { showToast } = useSESToast()
  const blobUrlRef = useRef(null)
  const solicitudPdfRef = useRef(0)
  const solicitudCandidatosRef = useRef(0)
  const solicitudDuplicadoRef = useRef(0)
  const confirmacionEnCursoRef = useRef(false)
  const solicitudMaestroRef = useRef(0)
  const solicitudCantidadRef = useRef(0)
  const proveedorDefaultsCargadoRef = useRef(null)
  const mapeosExactosCargadoRef = useRef(null)
  const lectorMaestroRef = useRef(null)
  const evaluacionEconomicaAutomaticaRef = useRef('')
  if (lectorMaestroRef.current === null) {
    lectorMaestroRef.current = crearLectorMaestroArticuloProveedor(articulosService.buscarPorId)
  }
  const [documento, setDocumento] = useState(null)
  const [estado, setEstado] = useState(null)
  const [duplicado, setDuplicado] = useState(crearEstadoDuplicado())
  const [reintentoDuplicado, setReintentoDuplicado] = useState(0)
  const [revisionDuplicado, setRevisionDuplicado] = useState(0)
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState('')
  const [dirty, setDirty] = useState(false)
  const [iaDescuentosHabilitada, setIaDescuentosHabilitada] = useState(false)
  // Capacidad propia de la interpretación integral: cuando está habilitada es la acción principal de
  // IA y la de descuentos no se ofrece en la misma pantalla.
  const [iaIntegralHabilitada, setIaIntegralHabilitada] = useState(false)
  const [enviandoContingencia, setEnviandoContingencia] = useState(false)
  const [actualizandoCatalogo, setActualizandoCatalogo] = useState(false)
  // IA por etapas: etapa en curso (una a la vez), errores y avisos de aplicación por etapa.
  const [solicitandoEtapaIA, setSolicitandoEtapaIA] = useState(null)
  const [erroresEtapaIA, setErroresEtapaIA] = useState({})
  const [avisosEtapaIA, setAvisosEtapaIA] = useState({})
  const [versionPrecioCosto, setVersionPrecioCosto] = useState(0)
  const [errorActualizacionCatalogo, setErrorActualizacionCatalogo] = useState('')
  const [selectorProveedorAbierto, setSelectorProveedorAbierto] = useState(false)
  const [avisoProveedor, setAvisoProveedor] = useState('')
  const [detalleLineas, setDetalleLineas] = useState({})
  const [datosAbiertos, setDatosAbiertos] = useState(false)
  const [edicionCantidadAbierta, setEdicionCantidadAbierta] = useState(false)
  const [resumenAbierto, setResumenAbierto] = useState(false)
  // Esqueleto transitorio del Wizard: no afecta ni reinicializa `estado` (el dominio funcional
  // del Review sigue viviendo en su propio useState, ajeno a este paso de navegación).
  const [pasoWizard, setPasoWizard] = useState(pasoWizardInicial())
  // Desvío transitorio Paso 2 → Correspondencia para asociar artículos antes del análisis con IA.
  // Es sólo navegación: no entra al estado de Review ni al payload y se pierde al recargar.
  const [desvioCorrespondenciaIntegral, setDesvioCorrespondenciaIntegral] = useState(false)
  // Recorrido EXPERIMENTAL Correspondencia → Pack Compra → Laboratorio IA. Sólo navegación: no entra al payload de
  // confirmación ni registra nada; se pierde al recargar.
  const [recorridoExperimental, setRecorridoExperimental] = useState(false)
  const [trasladandoLaboratorio, setTrasladandoLaboratorio] = useState(false)
  // Renglones con una presentación CONFIRMADA en el laboratorio: el traspaso no los pisa sin una orden explícita.
  const [conflictosLaboratorio, setConflictosLaboratorio] = useState([])
  // Proyección visual del Paso 2 por ordenColumna. La decisión confirmada también se guarda en
  // datosDraft para reconstruirla al navegar o reabrir el Review sin alterar la evidencia OCR.
  const [columnasDetalleOverrides, setColumnasDetalleOverrides] = useState({})
  // Perfil local aprendido cuya interpretación de columnas se materializó al cargar (trazabilidad).
  const [perfilColumnasAplicado, setPerfilColumnasAplicado] = useState(null)
  // Falla explícita de la evaluación automática (SES) de reglas aprendidas: vuelve a ofrecer la IA.
  const [errorEvaluacionAutomatica, setErrorEvaluacionAutomatica] = useState('')
  const [cancelacionAbierta, setCancelacionAbierta] = useState(false)
  const [pdfAbierto, setPdfAbierto] = useState(false)
  const [blobUrl, setBlobUrl] = useState(null)
  const [cargandoPdf, setCargandoPdf] = useState(false)
  const [errorPdf, setErrorPdf] = useState('')
  const [confirmacionRevision, setConfirmacionRevision] = useState({
    estado: CONFIRMACION_REVISION_ESTADOS.INACTIVA,
    mensaje: '',
  })
  const [revisionPersistida, setRevisionPersistida] = useState(false)
  const [lineaArticuloEnEdicion, setLineaArticuloEnEdicion] = useState(null)
  const [semanticaCantidadModificada, setSemanticaCantidadModificada] = useState(false)
  const [cantidadSesModificada, setCantidadSesModificada] = useState(false)
  const [datosExtraidosModificados, setDatosExtraidosModificados] = useState(false)
  const [economiaModificada, setEconomiaModificada] = useState(false)
  const [pieFacturaModificado, setPieFacturaModificado] = useState(false)
  // Pie v2 persistido VIGENTE (estadoPieV2.vigente de GET /revision, o una confirmación v2 exitosa).
  const [pieV2Vigente, setPieV2Vigente] = useState(false)
  const [mostrandoVerificacionConfirmada, setMostrandoVerificacionConfirmada] = useState(false)
  const [guardandoVerificacion, setGuardandoVerificacion] = useState(false)
  const [catalogoTributos, setCatalogoTributos] = useState({
    estado: 'IDLE',
    datos: [],
    error: '',
  })
  const [catalogoRolesTributarios, setCatalogoRolesTributarios] = useState({
    estado: 'IDLE',
    datos: [],
    error: '',
  })
  // Capacidades del documento (GET /revision). Pie v2: sólo con confirmacionPieV2 y documento OCR v2;
  // sin ella, el Review sigue exactamente el flujo v1.
  const [capacidadesRevision, setCapacidadesRevision] = useState({})
  const usaPieV2 = estado != null && usaConfirmacionPieV2({ capacidades: capacidadesRevision, datos: estado.datosDraft })
  const pasoWizardEnCurso = estado == null ? null : pasosWizardRevision(estado)[pasoWizard]
  // Revisión para preparar y confirmar el pie v2 (la misma en ambos pedidos). Si todavía no puede
  // armarse, el motivo se muestra en el panel y no se pide nada.
  const revisionPieV2 = useMemo(() => {
    if (!usaPieV2 || documento == null) return { revision: null, error: '' }
    try {
      return { revision: construirRevisionPreparacionPieV2({ documento, estado, duplicado }), error: '' }
    } catch (error) {
      return { revision: null, error: error?.message || 'La revisión todavía no está completa.' }
    }
  }, [usaPieV2, documento, estado, duplicado])
  const { estadoPieV2, coordinador: coordinadorPieV2 } = usePieV2Revision({
    documentoId,
    habilitado: usaPieV2,
    enPaso: pasoWizardEnCurso === 'TOTALES_COMPROBANTE',
    revision: revisionPieV2.revision,
  })

  const cargarRevision = useCallback(async () => {
    setCargando(true)
    setErrorCarga('')
    try {
      const resultado = await obtenerRevision(documentoId)
      lectorMaestroRef.current.limpiar()
      proveedorDefaultsCargadoRef.current = resultado.sugerencias.proveedor?.proveedor?.id ?? null
      mapeosExactosCargadoRef.current = resultado.sugerencias.proveedor?.proveedor?.id ?? null
      setDocumento(resultado.documento)
      setDesvioCorrespondenciaIntegral(false)
      // Interpretación aprendida del proveedor (resuelta por el backend): se materializa como decisiones
      // de columnas con procedencia PERFIL_LOCAL, sin pisar lo ya decidido. El pie sigue su flujo propio.
      const estadoInicial = crearEstadoRevision(resultado)
      const conPerfil = aplicarInterpretacionPerfilRevision({
        estado: estadoInicial,
        decisiones: reconstruirDecisionesTributariasPaso2({
          datos: estadoInicial.datosDraft,
          reglasEconomicas: estadoInicial.reglasEconomicas,
        }),
        interpretacionPerfil: resultado.interpretacionPerfil,
      })
      const estadoRevision = conPerfil.estado
      setEstado(estadoRevision)
      setPerfilColumnasAplicado(conPerfil.aplicadas.length > 0 ? { ...conPerfil.perfil, columnas: conPerfil.aplicadas.length } : null)
      setCapacidadesRevision(resultado.capacidades)
      // Pie v2: estado nuevo con las decisiones del vigente como del operador (la huella histórica
      // nunca se reutiliza: siempre se vuelve a preparar).
      coordinadorPieV2.reiniciar(resultado.estadoPieV2)
      setPieV2Vigente(resultado.estadoPieV2?.vigente === true)
      setMostrandoVerificacionConfirmada(false)
      setIaDescuentosHabilitada(resultado.capacidades?.interpretacionContextualIA === true)
      // La acción integral (toda la factura en una llamada) se retiró del recorrido activo: la IA se
      // ofrece por etapas. Su infraestructura se conserva para reutilizarla.
      setIaIntegralHabilitada(false)
      setColumnasDetalleOverrides(conPerfil.decisiones)
      setDuplicado(crearEstadoDuplicado())
      setRevisionDuplicado((revision) => revision + 1)
      setDirty(false)
      setAvisoProveedor('')
      setDetalleLineas({})
      setConfirmacionRevision({
        estado: CONFIRMACION_REVISION_ESTADOS.INACTIVA,
        mensaje: '',
      })
      setRevisionPersistida(revisionDocumentalPersistida(resultado))
      setLineaArticuloEnEdicion(null)
      setSemanticaCantidadModificada(false)
      setCantidadSesModificada(false)
      setDatosExtraidosModificados(false)
      setEconomiaModificada(false)
      setPieFacturaModificado(false)
    } catch (error) {
      setErrorCarga(error?.message || 'No se pudo cargar la revisión del documento.')
    } finally {
      setCargando(false)
    }
  }, [documentoId, coordinadorPieV2])

  useEffect(() => {
    if (estado?.datosDraft.schemaVersion !== 'compras_documento_v2') return
    const proveedorId = estado.proveedor.seleccionado?.id
    if (!proveedorId || proveedorDefaultsCargadoRef.current === proveedorId) return
    proveedorDefaultsCargadoRef.current = proveedorId
    obtenerReglasEconomicasProveedor(documentoId, proveedorId)
      .then((reglas) => setEstado((actual) => incorporarReglasEconomicasProveedor(
        actual,
        proveedorId,
        reglas,
      )))
      .catch((error) => {
        if (proveedorDefaultsCargadoRef.current !== proveedorId) return
        showToast({
          type: 'error',
          message: error?.message || 'No se pudieron cargar las reglas económicas del proveedor.',
        })
      })
  }, [documentoId, estado?.datosDraft.schemaVersion, estado?.proveedor.seleccionado?.id, showToast])

  // Rematch exacto: al resolverse (o cambiar) el proveedor dentro de una revisión ya abierta,
  // reintenta la misma resolución por mapping que ya corre al extraer/cargar el documento
  // (mismo criterio que el efecto de reglas económicas de arriba: proveedorId como clave,
  // guard por ref para descartar respuestas tardías de un proveedor que ya se dejó de usar).
  // No depende de schemaVersion: el mapping por código/descripción es válido en V1 y V2.
  useEffect(() => {
    const proveedorId = estado?.proveedor.seleccionado?.id
    if (!proveedorId || mapeosExactosCargadoRef.current === proveedorId) return
    mapeosExactosCargadoRef.current = proveedorId
    obtenerMapeosExactosProveedor(documentoId, proveedorId)
      .then((mapeos) => setEstado((actual) => incorporarMapeosExactosProveedor(
        actual,
        proveedorId,
        mapeos,
      )))
      .catch((error) => {
        if (mapeosExactosCargadoRef.current !== proveedorId) return
        showToast({
          type: 'error',
          message: error?.message || 'No se pudieron verificar las asociaciones aprendidas del proveedor.',
        })
      })
  }, [documentoId, estado?.proveedor.seleccionado?.id, showToast])

  useEffect(() => {
    if (estado?.datosDraft.schemaVersion !== 'compras_documento_v2') return undefined
    let vigente = true
    const inicio = setTimeout(() => {
      setCatalogoTributos({ estado: 'CARGANDO', datos: [], error: '' })
      setCatalogoRolesTributarios({ estado: 'CARGANDO', datos: [], error: '' })
      Promise.all([obtenerTributos(), obtenerTributosRoles()])
        .then(([tributos, roles]) => {
          if (!vigente) return
          setCatalogoTributos({ estado: 'CARGADO', datos: tributos, error: '' })
          setCatalogoRolesTributarios({ estado: 'CARGADO', datos: roles, error: '' })
        })
        .catch((error) => {
          if (!vigente) return
          const mensaje = error?.message || 'No se pudieron cargar los catálogos tributarios.'
          setCatalogoTributos({ estado: 'ERROR', datos: [], error: mensaje })
          setCatalogoRolesTributarios({ estado: 'ERROR', datos: [], error: mensaje })
        })
    }, 0)
    return () => {
      vigente = false
      clearTimeout(inicio)
    }
  }, [estado?.datosDraft.schemaVersion])

  useEffect(() => {
    const inicio = setTimeout(() => { void cargarRevision() }, 0)
    return () => clearTimeout(inicio)
  }, [cargarRevision])

  useEffect(() => registrarAdvertenciaSalidaSinConfirmar({ dirty }), [dirty])

  useEffect(() => {
    if (!estado) return
    const proveedorId = estado.proveedor.seleccionado?.id
    if (!proveedorId) return
    const pendientes = estado.datosDraft.lineas.filter((linea) => {
      const estadoLinea = estado.lineas[linea.numeroLinea]
      return linea.tipoLinea === 'ARTICULO'
        && (!estadoLinea.sugerencia || estadoLinea.mostrarAlternativas)
        && !estadoLinea.solicitado
        && !estadoLinea.cargando
    })
    if (pendientes.length === 0) return

    const inicio = setTimeout(() => {
      for (const linea of pendientes) {
        solicitudCandidatosRef.current += 1
        const requestKey = `${proveedorId}:${linea.numeroLinea}:${solicitudCandidatosRef.current}`
        setEstado((actual) => ({
          ...actual,
          lineas: {
            ...actual.lineas,
            [linea.numeroLinea]: {
              ...actual.lineas[linea.numeroLinea],
              solicitado: true,
              cargando: true,
              requestKey,
              error: '',
            },
          },
        }))
        obtenerCandidatos(documentoId, linea.numeroLinea, proveedorId)
          .then((candidatos) => setEstado((actual) => {
            const vigente = actual.lineas[linea.numeroLinea]
            if (vigente.requestKey !== requestKey) return actual
            return {
              ...actual,
              lineas: {
                ...actual.lineas,
                [linea.numeroLinea]: {
                  ...incorporarCandidatos(vigente, candidatos),
                  cargando: false,
                  error: '',
                },
              },
            }
          }))
          .catch((error) => setEstado((actual) => {
            const vigente = actual.lineas[linea.numeroLinea]
            if (vigente.requestKey !== requestKey) return actual
            return {
              ...actual,
              lineas: {
                ...actual.lineas,
                [linea.numeroLinea]: {
                  ...vigente,
                  cargando: false,
                  error: error?.message || 'No se pudieron cargar sugerencias.',
                },
              },
            }
          }))
      }
    }, 0)
    return () => clearTimeout(inicio)
  }, [documentoId, estado])

  useEffect(() => {
    if (!estado) return
    const proveedorId = estado.proveedor.seleccionado?.id
    if (!proveedorId) return
    const pendientes = Object.entries(estado.lineas).filter(([, linea]) => {
      const articuloId = linea.seleccionado?.articuloId
      if (linea.tipoLinea !== 'ARTICULO' || !articuloId) return false
      const maestro = linea.maestroArticuloProveedor
      const mismaConsulta = maestro?.proveedorId === proveedorId
        && maestro?.articuloId === articuloId
      return !mismaConsulta || maestro.estado === MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.IDLE
    })

    const inicio = setTimeout(() => {
      for (const [numeroLinea, linea] of pendientes) {
        const articuloId = linea.seleccionado.articuloId
        solicitudMaestroRef.current += 1
        const requestId = solicitudMaestroRef.current
        setEstado((actual) => ({
          ...actual,
          lineas: {
            ...actual.lineas,
            [numeroLinea]: iniciarCargaMaestroArticuloProveedor(
              actual.lineas[numeroLinea],
              proveedorId,
              articuloId,
              requestId,
              {
                conservarActualizacion:
                  actual.lineas[numeroLinea].maestroArticuloProveedor.estado
                    === MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.IDLE
                  && (actual.lineas[numeroLinea].actualizacionArticuloProveedor
                    .actualizarCodigoProveedor === true
                    || actual.lineas[numeroLinea].actualizacionArticuloProveedor.usarPackCompra === true),
              },
            ),
          },
        }))
        lectorMaestroRef.current.cargar({ proveedorId, articuloId })
          .then((ficha) => setEstado((actual) => {
            const vigente = actual.lineas[numeroLinea]
            if (
              actual.proveedor.seleccionado?.id !== proveedorId
              || vigente.seleccionado?.articuloId !== articuloId
            ) return actual
            return {
              ...actual,
              lineas: {
                ...actual.lineas,
                [numeroLinea]: completarCargaMaestroArticuloProveedor(vigente, {
                  proveedorId,
                  articuloId,
                  requestId,
                  ficha,
                  codigoDocumento: actual.datosDraft.lineas.find(
                    (item) => item.numeroLinea === Number(numeroLinea),
                  )?.extraido.codigoProveedor,
                }),
              },
            }
          }))
          .catch((error) => setEstado((actual) => {
            const vigente = actual.lineas[numeroLinea]
            if (
              actual.proveedor.seleccionado?.id !== proveedorId
              || vigente.seleccionado?.articuloId !== articuloId
            ) return actual
            return {
              ...actual,
              lineas: {
                ...actual.lineas,
                [numeroLinea]: fallarCargaMaestroArticuloProveedor(vigente, {
                  proveedorId,
                  articuloId,
                  requestId,
                  error: error?.message || 'No se pudo cargar la ficha maestra.',
                }),
              },
            }
          }))
      }
    }, 0)
    return () => clearTimeout(inicio)
  }, [estado])

  useEffect(() => {
    if (!estado) return
    const semanticaCantidad = estado.resolucionCantidadDocumento?.semanticaCantidad ?? null
    const pendientes = estado.datosDraft.lineas.filter((linea) => {
      if (linea.tipoLinea !== 'ARTICULO') return false
      const estadoLinea = estado.lineas[linea.numeroLinea]
      if (
        estadoLinea.resolucionCantidad?.estado === 'CONFIRMADA'
        || estadoLinea.maestroArticuloProveedor.estado !== MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO
      ) return false
      const key = claveEvaluacionCantidad(
        linea, estadoLinea, semanticaCantidad, estado.resolucionCantidadDocumento,
      )
      return estadoLinea.evaluacionCantidadKey !== key
    })
    if (pendientes.length === 0) return

    const inicio = setTimeout(() => {
      for (const linea of pendientes) {
        const estadoLinea = estado.lineas[linea.numeroLinea]
        const evaluacionCantidadKey = claveEvaluacionCantidad(
          linea,
          estadoLinea,
          semanticaCantidad,
          estado.resolucionCantidadDocumento,
        )
        solicitudCantidadRef.current += 1
        const evaluacionCantidadRequestId = solicitudCantidadRef.current
        setEstado((actual) => ({
          ...actual,
          lineas: {
            ...actual.lineas,
            [linea.numeroLinea]: {
              ...actual.lineas[linea.numeroLinea],
              evaluacionCantidadKey,
              evaluacionCantidadRequestId,
              evaluandoCantidad: true,
              errorCantidad: '',
            },
          },
        }))
        evaluarCantidadDocumento(entradaEvaluacionCantidad(
          linea, estadoLinea, semanticaCantidad, estado.resolucionCantidadDocumento,
        ))
          .then((resolucionCantidad) => setEstado((actual) => {
          const vigente = actual.lineas[linea.numeroLinea]
          if (
            vigente.evaluacionCantidadKey !== evaluacionCantidadKey
            || vigente.evaluacionCantidadRequestId !== evaluacionCantidadRequestId
            || claveEvaluacionCantidad(
              actual.datosDraft.lineas.find(
                (item) => item.numeroLinea === linea.numeroLinea,
              ),
              vigente,
              actual.resolucionCantidadDocumento?.semanticaCantidad ?? null,
              actual.resolucionCantidadDocumento,
            ) !== evaluacionCantidadKey
          ) return actual
          return {
            ...actual,
            lineas: {
              ...actual.lineas,
              [linea.numeroLinea]: aplicarEvaluacionCantidad(
                vigente,
                resolucionCantidad,
                evaluacionCantidadKey,
              ),
            },
          }
        })).catch((error) => setEstado((actual) => {
          const vigente = actual.lineas[linea.numeroLinea]
          if (
            vigente.evaluacionCantidadKey !== evaluacionCantidadKey
            || vigente.evaluacionCantidadRequestId !== evaluacionCantidadRequestId
          ) return actual
          return {
            ...actual,
            lineas: {
              ...actual.lineas,
              [linea.numeroLinea]: {
                ...vigente,
                evaluandoCantidad: false,
                errorCantidad: error?.message || 'No se pudo evaluar la Cantidad SES.',
              },
            },
          }
        }))
      }
    }, 0)
    return () => clearTimeout(inicio)
  }, [estado])

  const proveedorIdDuplicado = estado?.proveedor.confirmado
    ? estado.proveedor.seleccionado?.id
    : null
  const tipoIdDuplicado = estado?.tipo.confirmado ? estado.tipo.seleccionado?.id : null
  const puntoVentaDuplicado = estado?.datosDraft.encabezado.puntoVenta
  const numeroDuplicado = estado?.datosDraft.encabezado.numero

  useEffect(() => {
    solicitudDuplicadoRef.current += 1
    const solicitud = solicitudDuplicadoRef.current
    const tieneDatos = enteroPositivo(proveedorIdDuplicado)
      && enteroPositivo(tipoIdDuplicado)
      && enteroPositivo(puntoVentaDuplicado)
      && enteroPositivo(numeroDuplicado)

    const inicio = setTimeout(() => {
      if (!tieneDatos) {
        setDuplicado(crearEstadoDuplicado())
        return
      }
      setDuplicado(crearEstadoDuplicado(DUPLICADO_ESTADOS.VERIFICANDO))
      verificarDuplicadoDocumento({
        proveedorId: proveedorIdDuplicado,
        puntoVenta: Number(puntoVentaDuplicado),
        numeroComprobante: Number(numeroDuplicado),
        comprobanteTipoId: tipoIdDuplicado,
      })
        .then((resultado) => {
          if (solicitud === solicitudDuplicadoRef.current) {
            setDuplicado(resolverEstadoDuplicado(resultado))
          }
        })
        .catch((error) => {
          if (solicitud === solicitudDuplicadoRef.current) {
            setDuplicado(crearEstadoDuplicado(DUPLICADO_ESTADOS.ERROR, {
              error: error?.message || 'No se pudo verificar si el comprobante ya existe.',
            }))
          }
        })
    }, 0)
    return () => clearTimeout(inicio)
  }, [
    numeroDuplicado,
    proveedorIdDuplicado,
    puntoVentaDuplicado,
    reintentoDuplicado,
    revisionDuplicado,
    tipoIdDuplicado,
  ])

  const liberarPdf = useCallback(() => {
    if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current)
    blobUrlRef.current = null
    setBlobUrl(null)
  }, [])

  useEffect(() => () => {
    solicitudPdfRef.current += 1
    if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current)
  }, [])

  const abrirPdf = async () => {
    solicitudPdfRef.current += 1
    const solicitud = solicitudPdfRef.current
    liberarPdf()
    setPdfAbierto(true)
    setCargandoPdf(true)
    setErrorPdf('')
    try {
      const pdf = await obtenerPdf(documentoId)
      const url = URL.createObjectURL(pdf)
      if (solicitud !== solicitudPdfRef.current) return URL.revokeObjectURL(url)
      blobUrlRef.current = url
      setBlobUrl(url)
    } catch (error) {
      if (solicitud === solicitudPdfRef.current) {
        setErrorPdf(error?.message || 'No se pudo cargar el PDF.')
      }
    } finally {
      if (solicitud === solicitudPdfRef.current) setCargandoPdf(false)
    }
  }

  const cerrarPdf = useCallback(() => {
    solicitudPdfRef.current += 1
    liberarPdf()
    setPdfAbierto(false)
    setCargandoPdf(false)
    setErrorPdf('')
  }, [liberarPdf])

  const actualizarEncabezado = (campo, valor) => {
    setEstado((actual) => ({
      ...actual,
      datosDraft: {
        ...actual.datosDraft,
        encabezado: { ...actual.datosDraft.encabezado, [campo]: valor },
      },
    }))
    setDirty(true)
  }

  const alternarDatosAbiertos = () => setDatosAbiertos((abierto) => !abierto)

  const abrirEdicionCantidad = () => setEdicionCantidadAbierta(true)

  const cerrarEdicionCantidad = () => setEdicionCantidadAbierta(false)

  const actualizarLineaExtraida = (numeroLinea, campo, valor) => {
    const invalidaIdentidad = ['descripcion', 'codigoProveedor'].includes(campo)
    setEstado((actual) => ({
      ...actual,
      datosDraft: actualizarCampoExtraidoLinea({
        datos: actual.datosDraft,
        numeroLinea,
        campo,
        valor,
      }),
      lineas: invalidaIdentidad ? {
        ...actual.lineas,
        [numeroLinea]: {
          ...reiniciarActualizacionArticuloProveedor(actual.lineas[numeroLinea]),
          sugerencia: null,
          candidatos: [],
          seleccionado: null,
          confirmado: false,
          mappingAprendido: false,
          origenSeleccion: null,
          reemplazoMappingAceptado: false,
          solicitado: false,
          requestKey: null,
          error: '',
          mostrarAlternativas: true,
        },
      } : actual.lineas,
    }))
    setDatosExtraidosModificados(true)
    setDirty(true)
  }

  const actualizarTributoLinea = (numeroLinea, indice, campo, valor) => {
    setEstado((actual) => ({
      ...actual,
      datosDraft: {
        ...actual.datosDraft,
        lineas: actual.datosDraft.lineas.map((linea) => {
          if (linea.numeroLinea !== numeroLinea) return linea
          return {
            ...linea,
            extraido: {
              ...linea.extraido,
              tributosExtraidos: linea.extraido.tributosExtraidos.map((tributo, posicion) =>
                posicion === indice ? { ...tributo, [campo]: valor } : tributo),
            },
          }
        }),
      },
    }))
    setDatosExtraidosModificados(true)
    setDirty(true)
  }

  const cambiarProveedor = (proveedor) => {
    lectorMaestroRef.current.limpiar()
    proveedorDefaultsCargadoRef.current = null
    mapeosExactosCargadoRef.current = null
    // Lo aprendido del proveedor anterior se descarta en el estado (cambiarProveedorRevision) y acá en
    // sus decisiones de columnas y su trazabilidad visual; las del operador y del documento quedan.
    setEstado((actual) => cambiarProveedorRevision(actual, proveedorParaSelector(proveedor)))
    setColumnasDetalleOverrides((actual) => decisionesSinPerfilLocal(actual))
    setPerfilColumnasAplicado(null)
    setErrorEvaluacionAutomatica('')
    setSelectorProveedorAbierto(false)
    setAvisoProveedor('Al cambiar el proveedor deben revisarse nuevamente las asociaciones de artículos.')
    setDirty(true)
  }

  // La Verificación Documental reescribe la evidencia en el servidor (correcciones y reconciliación del
  // pie): la copia persistida que usa el pie v2 queda inválida (falla cerrado) hasta volver a leerla del
  // servidor. Sólo se reemplaza esa copia; el borrador y las decisiones locales no cambian.
  const lecturaEvidenciaRef = useRef(0)
  const refrescarEvidenciaPersistida = async () => {
    const lectura = ++lecturaEvidenciaRef.current
    setEstado((actual) => actualizarEvidenciaPersistidaPieV2(actual, null))
    try {
      const resultado = await obtenerRevision(documentoId)
      if (lectura === lecturaEvidenciaRef.current) setEstado((actual) => actualizarEvidenciaPersistidaPieV2(actual, resultado.datos))
    } catch (error) {
      showToast({ type: 'error', message: error?.message || 'No se pudo releer el documento. Recargá la revisión.' })
    }
  }

  const actualizarSugerenciaProveedor = async () => {
    try {
      const resultado = await obtenerRevision(documentoId)
      const sugerencia = resultado.sugerencias?.proveedor
      if (sugerencia?.proveedor?.id == null) return
      lectorMaestroRef.current.limpiar()
      setEstado((actual) => incorporarSugerenciaProveedorRevision(actual, sugerencia))
    } catch (error) {
      showToast({ type: 'error', message: error?.message || 'No se pudo actualizar la sugerencia de proveedor.' })
    }
  }

  const confirmarTipo = () => {
    setEstado((actual) => ({ ...actual, tipo: { ...actual.tipo, confirmado: true } }))
    setDirty(true)
  }

  const cambiarTipo = () => {
    setEstado(cambiarTipoLocal)
    setDirty(true)
  }

  const confirmarProveedor = () => {
    setEstado((actual) => ({
      ...actual,
      proveedor: { ...actual.proveedor, confirmado: true },
    }))
    setDirty(true)
  }

  const abrirCambioProveedor = () => {
    setEstado(iniciarCambioProveedorLocal)
    setDirty(true)
    setSelectorProveedorAbierto((abierto) => !abierto)
  }

  const cambiarSemanticaCantidad = (valor) => {
    setEstado((actual) => cambiarSemanticaCantidadDocumento(actual, valor))
    setSemanticaCantidadModificada(true)
    setDirty(true)
  }

  const cambiarRecordarSemanticaCantidad = (recordar) => {
    setEstado((actual) => establecerRecordarSemanticaCantidadLocal(actual, recordar))
    setSemanticaCantidadModificada(true)
    setDirty(true)
  }

  const reintentarDuplicado = () => setReintentoDuplicado((valor) => valor + 1)

  const cambiarEstadoLinea = (numeroLinea, transformacion) => {
    setEstado((actual) => ({
      ...actual,
      lineas: {
        ...actual.lineas,
        [numeroLinea]: transformacion(actual.lineas[numeroLinea]),
      },
    }))
    setDirty(true)
  }

  // Correspondencia: reclasificación del renglón por el operador en ambos sentidos (artículo ↔
  // concepto). Cambia la clasificación efectiva; se persiste recién con la confirmación final.
  const reclasificarRenglonOperador = (numeroLinea, tipoLinea) => {
    let siguiente
    try {
      siguiente = reclasificarRenglon(estado, numeroLinea, tipoLinea)
    } catch (error) {
      showToast({ type: 'error', message: error?.message || 'No se pudo reclasificar el renglón.' })
      return
    }
    setEstado(siguiente)
    setEconomiaModificada(true)
    setCantidadSesModificada(true)
    setDirty(true)
  }
  // Tras un alta externa en WinDev: sincroniza el catálogo y vuelve a pedir sugerencias de los
  // renglones sin asociar, conservando todo lo ya decidido en la sesión.
  const actualizarBusquedaArticulos = async () => {
    if (actualizandoCatalogo) return
    setActualizandoCatalogo(true)
    setErrorActualizacionCatalogo('')
    try {
      await actualizarCatalogoArticulos()
      setEstado((actual) => ({
        ...actual,
        lineas: Object.fromEntries(Object.entries(actual.lineas).map(([numero, linea]) => (
          linea.tipoLinea === 'ARTICULO' && !correspondenciaArticuloResuelta(linea)
            ? [numero, { ...linea, candidatos: [], solicitado: false, mostrarAlternativas: true, error: '' }]
            : [numero, linea]
        ))),
      }))
    } catch (error) {
      setErrorActualizacionCatalogo(error?.message || 'No se pudo actualizar el catálogo de artículos.')
    } finally {
      setActualizandoCatalogo(false)
    }
  }

  // ── IA por etapas: inferencia sólo con el botón; aplicar nunca reemplaza decisiones tomadas ──
  const interpretarConIA = async (etapa) => {
    if (solicitandoEtapaIA != null || estado == null) return
    const payload = construirPayloadEtapa(estado, etapa, columnasDetalleOverrides)
    const clave = claveInsumosEtapa(documentoId, payload)
    setSolicitandoEtapaIA(etapa)
    setErroresEtapaIA((actual) => ({ ...actual, [etapa]: '' }))
    setAvisosEtapaIA((actual) => ({ ...actual, [etapa]: '' }))
    try {
      const resultado = await interpretarEtapaIA(documentoId, payload)
      setEstado((actual) => registrarResultadoEtapa(actual, etapa, resultado, clave))
    } catch (error) {
      setErroresEtapaIA((actual) => ({ ...actual, [etapa]: error?.message || 'No se pudo interpretar esta etapa con IA.' }))
    } finally {
      setSolicitandoEtapaIA(null)
    }
  }
  const descartarEtapaIA = (etapa) => {
    setEstado((actual) => descartarResultadoEtapa(actual, etapa))
    setAvisosEtapaIA((actual) => ({ ...actual, [etapa]: '' }))
  }
  const aplicarEtapaIA = async (etapa) => {
    const registrado = resultadoEtapa(estado, etapa)
    if (!resultadoEtapaAplicable(registrado)
      || !resultadoEtapaVigente(estado, etapa, documentoId, columnasDetalleOverrides)) return
    if (etapa === 'COLUMNAS') {
      const { aplicar, omitidas } = decisionesColumnasDesdePropuesta(registrado.resultado, columnasDetalleOverrides)
      for (const columna of aplicar) {
        cambiarSemanticaColumnaDetalle(columna.ordenColumna, columna.semantica)
        if (columna.tributo != null) cambiarTributoColumnaDetalle(columna.ordenColumna, columna.tributo)
      }
      setAvisosEtapaIA((actual) => ({
        ...actual,
        COLUMNAS: omitidas.length === 0 ? 'Propuesta cargada. Revisala y seguí con el botón Siguiente.'
          : `Propuesta cargada, salvo las columnas ${omitidas.join(', ')}: ya las habías decidido de otra forma.`,
      }))
      return
    }
    if (etapa === 'CANTIDAD') {
      const { omitida } = aplicarPropuestaCantidad(estado, registrado.resultado)
      if (!omitida) {
        setEstado((actual) => aplicarPropuestaCantidad(actual, registrado.resultado).estado)
        setSemanticaCantidadModificada(true)
        setCantidadSesModificada(true)
        setDirty(true)
      }
      setAvisosEtapaIA((actual) => ({
        ...actual,
        CANTIDAD: omitida ? 'No se aplicó: ya elegiste otra interpretación de la cantidad.'
          : 'Propuesta cargada. SES recalcula la Cantidad SES; revisala y seguí con el botón Siguiente.',
      }))
      return
    }
    if (etapa === 'PIE') {
      const { estado: aplicado, omitidas } = aplicarPropuestaPie(estado, registrado.resultado)
      setEstado(aplicado)
      setPieFacturaModificado(true)
      setDirty(true)
      setAvisosEtapaIA((actual) => ({
        ...actual,
        PIE: omitidas.length === 0
          ? 'Propuesta cargada. Revisá cada concepto impreso y seguí con el botón Siguiente.'
          : `Propuesta cargada salvo ${omitidas.join(', ')}: ya lo habías decidido de otra forma.`,
      }))
      return
    }
    const { estado: aplicado, omitidas } = aplicarPropuestaEconomia(estado, registrado.resultado)
    setEstado(aplicado)
    setEconomiaModificada(true)
    setDirty(true)
    setVersionPrecioCosto((actual) => actual + 1)
    setAvisosEtapaIA((actual) => ({
      ...actual,
      ECONOMIA: omitidas.length === 0 ? 'Propuesta cargada. SES calcula el costo; revisalo y seguí con el botón Siguiente.'
        : `Propuesta cargada salvo ${omitidas.join(', ')}: ya lo habías decidido de otra forma.`,
    }))
    // SES recalcula con su evaluador sobre el estado exacto de Review.
    try {
      const propuestasEconomicas = await evaluarEconomiaRevision(
        documentoId,
        aplicado.proveedor.seleccionado.id,
        aplicado.reglasEconomicasTransitorias,
        construirPacksCompraOperacionales(aplicado),
        construirContextoOperacionalEconomia(aplicado),
        construirInterpretacionDetalleEconomia(aplicado),
        construirInterpretacionDescuentosEconomia(aplicado),
        construirIvaConceptosEconomia(aplicado),
      )
      setEstado((actual) => aplicarEvaluacionEconomicaRevision(actual, {
        reglasEconomicasTransitorias: aplicado.reglasEconomicasTransitorias,
        propuestasEconomicas,
      }))
    } catch (error) {
      setErroresEtapaIA((actual) => ({ ...actual, ECONOMIA: error?.message || 'No se pudo calcular el costo con la propuesta.' }))
    }
  }
  const panelEtapaIA = (etapa) => (iaDescuentosHabilitada ? (
    <SESEtapaIA
      etapa={etapa}
      datos={estado.datosDraft}
      motivoNoDisponible={motivoEtapaNoDisponible(estado, etapa, columnasDetalleOverrides)}
      registrado={resultadoEtapa(estado, etapa)}
      vigente={resultadoEtapaVigente(estado, etapa, documentoId, columnasDetalleOverrides)}
      solicitando={solicitandoEtapaIA === etapa}
      error={erroresEtapaIA[etapa] ?? ''}
      avisoAplicacion={avisosEtapaIA[etapa] ?? ''}
      onInterpretar={() => { void interpretarConIA(etapa) }}
      onAplicar={() => { void aplicarEtapaIA(etapa) }}
      onDescartar={() => descartarEtapaIA(etapa)}
    />
  ) : null)

  const reabrirArticulo = (numeroLinea) => {
    lectorMaestroRef.current.limpiar()
    cambiarEstadoLinea(numeroLinea, reabrirSeleccionArticulo)
    setLineaArticuloEnEdicion(numeroLinea)
  }

  const seleccionarArticuloManual = (numeroLinea, articulo) => {
    setEstado((actual) => {
      const actualizado = seleccionarArticuloRevision(
        actual,
        numeroLinea,
        articuloDesdeBusqueda(articulo),
        'BUSQUEDA_MANUAL',
      )
      return {
        ...actualizado,
        lineas: {
          ...actualizado.lineas,
          [numeroLinea]: {
            ...actualizado.lineas[numeroLinea],
            buscandoManual: false,
            mostrarAlternativas: true,
          },
        },
      }
    })
    setDirty(true)
  }

  const progreso = useMemo(
    () => estado ? calcularProgresoRevision(estado, duplicado) : null,
    [duplicado, estado],
  )
  const conceptosPieFactura = useMemo(
    () => estado ? construirConceptosPieFactura(estado.datosDraft) : [],
    [estado],
  )
  const preguntasConceptosPieObservados = useMemo(
    () => estado ? preguntasPieObservado(estado.datosDraft) : [],
    [estado],
  )
  const conceptosMaterialesPieResueltos = conceptosPieFactura
    .filter((concepto) => Number(concepto.importe) !== 0)
    .every((concepto) => concepto.resolucion?.tipoResolucion === 'ESTRUCTURAL'
      || concepto.resolucion?.tipoResolucion === 'INFORMACION_ADICIONAL'
      || (concepto.resolucion?.tipoResolucion === 'TRIBUTO_SES'
        && Number.isSafeInteger(concepto.resolucion.tributoSesId)
        && Number.isSafeInteger(concepto.resolucion.tributosRolesID)))
  const decidirConceptoPieImpreso = (orden, vinculo) => {
    setEstado((actual) => decidirConceptoPieObservado(actual, orden, vinculo))
    setPieFacturaModificado(true)
    setDirty(true)
  }
  const dependenciasEconomicasLineas = useMemo(
    () => estado ? construirDependenciasEconomicasLineas(estado) : [],
    [estado],
  )
  const datosMaestrosArticulosListos = estado != null
    && datosMaestrosArticulosSeleccionadosListos(estado)
  const cargandoDatosMaestroParaEconomia = estado != null
    && !datosMaestrosArticulosListos
  const catalogosTributariosListos = estado != null
    && (estado.datosDraft.schemaVersion !== 'compras_documento_v2'
      || (catalogoTributos.estado === 'CARGADO'
        && catalogoRolesTributarios.estado === 'CARGADO'))
  const puedeContinuarIngreso = datosMaestrosArticulosListos
    && catalogosTributariosListos && puedeContinuarIngresoDocumento({
    documento,
    revisionPersistida,
    dirty,
    progreso,
    pieV2: { requerido: usaPieV2, vigente: pieV2Vigente },
  })
  const economiaPendientePersistencia = estado != null && economiaPendienteDePersistir({
    datos: estado.datosDraft,
    propuestasEconomicas: estado.propuestasEconomicas,
  })

  const cancelar = () => {
    if (debeConfirmarSalida(dirty)) setCancelacionAbierta(true)
    else navigate('/documentos-compras')
  }

  const cambiosRevisionConfirmables = puedeConfirmarCambiosRevision({
    revisionPersistida,
    semanticaCantidadModificada,
    cantidadSesModificada,
    articuloModificado: lineaArticuloEnEdicion != null,
    datosExtraidosModificados,
    economiaModificada,
    economiaPendienteDePersistir: economiaPendientePersistencia,
    pieFacturaModificado,
  })
  const confirmacionPieV2 = usaPieV2
    ? evaluarConfirmacionPieV2(estadoPieV2, { revision: revisionPieV2.revision ?? undefined })
    : null
  const resumenPuedeConfirmarse = datosMaestrosArticulosListos
    && estado != null
    && resumenInterpretacionPuedeConfirmarse(estado, usaPieV2
      ? { totalesResueltos: revisionPieV2.revision != null && confirmacionPieV2.puede }
      : {})

  // Sin perfil aprendido vigente en el estado (se descartó al cambiar el proveedor) no quedan decisiones
  // de columnas PERFIL_LOCAL ni la trazabilidad «perfil aprendido» del proveedor anterior.
  const perfilLocalDescartado = estado != null && estado.perfilLocalAplicado == null
  useEffect(() => {
    if (!perfilLocalDescartado) return
    setColumnasDetalleOverrides((actual) => decisionesSinPerfilLocal(actual))
    setPerfilColumnasAplicado(null)
  }, [perfilLocalDescartado])

  // Evaluación económica automática (SES) de reglas que no decidió el operador en el paso de precio:
  // decisiones tributarias por columna y el precio de costo aportado por el perfil aprendido. Una vez por
  // clave determinística de insumos (reglas, artículos, cantidades, presentaciones, columnas y
  // descuentos); un cambio de cualquiera la vuelve a pedir y una respuesta obsoleta se ignora. El costo
  // lo calcula SES con la factura actual: el perfil sólo aporta la regla.
  useEffect(() => {
    if (!estado || !datosMaestrosArticulosListos) return
    const reglas = estado.reglasEconomicasTransitorias ?? {}
    const precioDelPerfil = origenReglaEconomicaRevision(estado, 'PRECIO_COSTO') === ORIGENES_REGLA_ECONOMICA.PERFIL_LOCAL
    if (!precioDelPerfil && (bonificacionRequierePaso(estado) || Object.hasOwn(reglas, 'PRECIO_COSTO'))) return
    const tieneDecisionTributaria = ['IMP_INTERNO', 'ICL', 'IDC']
      .some((destino) => Object.hasOwn(reglas, destino))
    if ((!precioDelPerfil && !tieneDecisionTributaria) || !estado.proveedor.seleccionado?.id) return
    const contexto = construirContextoOperacionalEconomia(estado)
    const articulos = estado.datosDraft.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO')
    if (contexto.articulos.length !== articulos.length) return
    const key = JSON.stringify({
      reglas, contexto, interpretacion: construirInterpretacionDetalleEconomia(estado), descuentos: construirInterpretacionDescuentosEconomia(estado),
    })
    if (evaluacionEconomicaAutomaticaRef.current === key) return
    evaluacionEconomicaAutomaticaRef.current = key
    let vigente = true
    evaluarEconomiaRevision(
      documentoId,
      estado.proveedor.seleccionado.id,
      reglas,
      construirPacksCompraOperacionales(estado),
      contexto,
      construirInterpretacionDetalleEconomia(estado),
      construirInterpretacionDescuentosEconomia(estado),
      construirIvaConceptosEconomia(estado),
    ).then((propuestasEconomicas) => {
      if (!vigente || evaluacionEconomicaAutomaticaRef.current !== key) return
      setErrorEvaluacionAutomatica('')
      setEstado((actual) => aplicarEvaluacionEconomicaRevision(actual, {
        reglasEconomicasTransitorias: reglas,
        propuestasEconomicas,
      }))
    }).catch((error) => {
      if (!vigente || evaluacionEconomicaAutomaticaRef.current !== key) return
      evaluacionEconomicaAutomaticaRef.current = ''
      setErrorEvaluacionAutomatica(error?.message || 'No se pudo evaluar la interpretación económica.')
      showToast({ type: 'error', message: error?.message || 'No se pudo evaluar la interpretación económica.' })
    })
    return () => { vigente = false }
  }, [datosMaestrosArticulosListos, documentoId, estado, showToast])
  // Asistencia contextual de IA: la solicitud sólo ocurre al pulsar «Analizar descuentos con IA».
  const asistenciaDescuentos = useSugerenciaContextual({
    documentoId,
    estado,
    setEstado,
    alCambiarEconomia: () => {
      setEconomiaModificada(true)
      setDirty(true)
    },
  })
  // Interpretación integral: la solicitud sólo ocurre al pulsar «Analizar factura con IA».
  const asistenciaIntegral = useSugerenciaIntegral({
    documentoId,
    estado,
    setEstado,
    alCambiarEconomia: (siguiente) => {
      setColumnasDetalleOverrides(reconstruirDecisionesTributariasPaso2({
        datos: siguiente.datosDraft,
        reglasEconomicas: siguiente.reglasEconomicas,
      }))
      setDesvioCorrespondenciaIntegral(false)
      setEconomiaModificada(true)
      setCantidadSesModificada(true)
      setDirty(true)
    },
  })
  // Salida CONTINGENCIA: sólo por decisión expresa del operador (clic y confirmación). Confirma en el
  // backend las decisiones seguras y recién después navega al ingreso. No consulta a la IA.
  const continuarEnContingencia = async () => {
    if (enviandoContingencia) return
    setEnviandoContingencia(true)
    try {
      const payload = construirPayloadContingencia({
        documento,
        estado,
        duplicado,
        motivos: [motivoContingencia({ iaIntegralHabilitada: iaDescuentosHabilitada, interfazIntegral: asistenciaIntegral.interfaz })],
      })
      await confirmarRevision(documentoId, payload)
      setDirty(false)
      navigate(rutaIngresoDocumentoCompras(documentoId))
    } catch (error) {
      showToast({ type: 'error', message: error?.message || 'No se pudo continuar en el ingreso del comprobante.' })
    } finally {
      setEnviandoContingencia(false)
    }
  }
  const seccionContingencia = (
    <SESContinuarContingencia
      estado={estado}
      motivoBloqueo={motivoNoPuedeContinuarEnContingencia(estado, duplicado)}
      enviando={enviandoContingencia}
      onContinuar={continuarEnContingencia}
    />
  )
  const puedeConfirmarCambios = (catalogosTributariosListos && cambiosRevisionConfirmables)
    || (resumenPuedeConfirmarse && !puedeContinuarIngreso)
  const guardandoCambiosRevision = revisionPersistida
    && puedeConfirmarCambios
    && !puedeContinuarIngreso
  const confirmarRevisionActual = async () => {
    if (
      !datosMaestrosArticulosListos
      || !puedeConfirmarCambios
      || !reservarConfirmacion(confirmacionEnCursoRef)
    ) return false

    let payload
    try {
      if (usaPieV2) {
        if (revisionPieV2.revision == null) throw new Error(revisionPieV2.error || 'La revisión todavía no está completa.')
        // Sólo la revisión preparada + pieV2 (nunca el payload v1): exige preparación vigente,
        // LISTA_PARA_CONFIRMAR, sin pendientes ni ediciones posteriores y la misma revisión.
        payload = construirPayloadConfirmacionPieV2(estadoPieV2, { revisionActual: revisionPieV2.revision })
      } else {
        payload = construirPayloadConfirmacion({ documento, estado, duplicado })
      }
    } catch (error) {
      liberarConfirmacion(confirmacionEnCursoRef)
      setConfirmacionRevision({
        estado: CONFIRMACION_REVISION_ESTADOS.ERROR,
        mensaje: error.message,
      })
      return false
    }

    setConfirmacionRevision({
      estado: CONFIRMACION_REVISION_ESTADOS.GUARDANDO,
      mensaje: '',
    })
    try {
      const resultado = await confirmarRevision(documentoId, payload)
      setDocumento((actual) => ({ ...actual, ...resultado.documento }))
      setEstado((actual) => ({
        // Los datos devueltos son los persistidos: también renuevan la copia de evidencia del pie v2.
        ...actualizarEvidenciaPersistidaPieV2(actual, resultado.datos),
        datosDraft: resultado.datos,
        lineas: Object.fromEntries(Object.entries(actual.lineas).map(([numero, linea]) => {
          const persistida = resultado.datos.lineas.find(
            (item) => item.numeroLinea === Number(numero),
          )?.actualizacionArticuloProveedor
          return [numero, {
            ...linea,
            codigoProveedorDecisionExplicita: Object.hasOwn(persistida ?? {}, 'actualizarCodigoProveedor'),
            packCompraDecisionExplicita: Object.hasOwn(persistida ?? {}, 'actualizarPackCompra'),
          }]
        })),
      }))
      setDirty(false)
      setRevisionPersistida(true)
      setLineaArticuloEnEdicion(null)
      setSemanticaCantidadModificada(false)
      setCantidadSesModificada(false)
      setDatosExtraidosModificados(false)
      setEconomiaModificada(false)
      setPieFacturaModificado(false)
      if (usaPieV2) setPieV2Vigente(true)
      setConfirmacionRevision({
        estado: CONFIRMACION_REVISION_ESTADOS.PERSISTIDA,
        mensaje: '',
      })
      showToast({
        type: 'success',
        message: resultado.documento.listoParaRegistrar
          ? 'Revisión confirmada correctamente.'
          : 'Revisión guardada. Continúe con los datos pendientes.',
      })
      return { listoParaRegistrar: resultado.documento.listoParaRegistrar }
    } catch (error) {
      const clasificado = clasificarErrorConfirmacion(error)
      // Un rechazo de concurrencia, huella o configuración deja vencida la preparación del pie v2.
      if (usaPieV2 && error?.status === 409) coordinadorPieV2.invalidar()
      setConfirmacionRevision(clasificado)
      showToast({ type: 'error', message: clasificado.mensaje })
      if (clasificado.estado === CONFIRMACION_REVISION_ESTADOS.DUPLICADO) {
        setDuplicado(crearEstadoDuplicado(DUPLICADO_ESTADOS.DUPLICADO))
      }
      return false
    } finally {
      liberarConfirmacion(confirmacionEnCursoRef)
    }
  }

  // Un click es una única confirmación: si el backend todavía no está listo para registrar, se
  // recarga la revisión persistida y se permanece en Review, sin reconfirmar automáticamente.
  const continuar = () => {
    void continuarRevisionDocumentoCompras({
      puedeContinuarIngreso,
      confirmarRevision: confirmarRevisionActual,
      recargarRevision: cargarRevision,
      navegarIngreso: () => navigate(rutaIngresoDocumentoCompras(documentoId)),
    })
  }

  // Volver al Paso 2 (con «Anterior» o con el atajo) termina el desvío hacia Correspondencia.
  const fueraDePackCompra = estado != null && pasosWizardRevision(estado)[pasoWizard] !== 'PACK_COMPRA_ARTICULOS'
  useEffect(() => {
    if (!fueraDePackCompra) return undefined
    const fin = setTimeout(() => { setRecorridoExperimental(false); setConflictosLaboratorio([]) }, 0)
    return () => clearTimeout(fin)
  }, [fueraDePackCompra])
  const enPasoColumnasDetalle = estado != null && pasosWizardRevision(estado)[pasoWizard] === 'COLUMNAS_DETALLE'
  useEffect(() => {
    if (!enPasoColumnasDetalle || !desvioCorrespondenciaIntegral) return undefined
    const fin = setTimeout(() => setDesvioCorrespondenciaIntegral(false), 0)
    return () => clearTimeout(fin)
  }, [enPasoColumnasDetalle, desvioCorrespondenciaIntegral])

  if (cargando) return <p className="py-16 text-center text-sm text-slate-600">Cargando revisión…</p>

  if (errorCarga || !estado || !documento) {
    return (
      <div className="flex flex-col items-center gap-4 py-16 text-center">
        <p className="text-sm text-red-700">{errorCarga || 'No se pudo cargar la revisión.'}</p>
        <div className="flex gap-2">
          <SESButton variant="secondary" onClick={() => navigate('/documentos-compras')}>Volver</SESButton>
          <SESButton onClick={cargarRevision}>Reintentar</SESButton>
        </div>
      </div>
    )
  }

  const proveedorSeleccionado = proveedorParaSelector(estado.proveedor.seleccionado)
  const tipoExtraido = [
    estado.datosDraft.tipoDocumento.categoriaExtraida,
    estado.datosDraft.tipoDocumento.letraExtraida,
  ].filter(Boolean).join(' ')
  const encabezado = estado.datosDraft.encabezado
  const advertenciasProveedor = advertenciasProveedorExtraido(estado.datosDraft)
  const encabezadoPuedeAvanzar = encabezadoRevisionPuedeAvanzar({
    tipo: estado.tipo, proveedor: estado.proveedor, duplicado,
  })
  const columnasDetallePuedenAvanzarValor = columnasDetallePuedenAvanzar(
    estado.datosDraft, columnasDetalleOverrides,
  )
  const correspondenciasPuedenAvanzar = correspondenciasArticulosPuedenAvanzar(estado)
  const esperandoFichasMaestras = !datosMaestrosArticulosListos
  const fichasMaestrasConError = Object.values(estado.lineas).some((linea) => (
    linea.tipoLinea === 'ARTICULO'
    && linea.seleccionado?.articuloId
    && linea.maestroArticuloProveedor?.estado === MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.ERROR
  ))
  const pasosWizard = pasosWizardRevision(estado)
  const pasoWizardActual = pasosWizard[pasoWizard]
  const packsCompraPuedenAvanzarValor = packsCompraPuedenAvanzar(estado)
  const interpretacionCantidadPuedeAvanzarValor = interpretacionCantidadPuedeAvanzar(
    estado.resolucionCantidadDocumento,
  )
  const cantidadesConvencionalesPuedenAvanzarValor = cantidadesConvencionalesPuedenAvanzar(estado)
  const cantidadesNoConvencionalesPuedenAvanzarValor = cantidadesNoConvencionalesPuedenAvanzar(estado)
  const precioCostoPuedeAvanzarValor = precioCostoPuedeAvanzar(estado)
  const totalesComprobantePuedenAvanzarValor = totalesComprobantePuedenAvanzar(
    estado.datosDraft,
  )
  const accionIntegralColumnas = accionIntegralEnColumnas({ iaIntegralHabilitada, estado, duplicado })
  const desvioIntegralVigente = desvioCorrespondenciaVigente({
    desvio: desvioCorrespondenciaIntegral,
    columnasResueltas: columnasDetallePuedenAvanzarValor,
  })
  // El recorrido experimental no habilita el avance normal desde Pack Compra (ni «Siguiente» ni su atajo).
  const navegacionNormalHabilitada = navegacionNormalPermitida({ recorridoExperimental, paso: pasoWizardActual })
  const avanceBloqueadoDesvio = !navegacionNormalHabilitada || avanceBloqueadoPorDesvio({
    pasoActual: pasoWizardActual,
    desvio: desvioCorrespondenciaIntegral,
    columnasResueltas: columnasDetallePuedenAvanzarValor,
  })
  const pasoWizardPuedeAvanzar = !avanceBloqueadoDesvio && (
    (pasoWizardActual !== 'ENCABEZADO' || encabezadoPuedeAvanzar)
    && (pasoWizardActual !== 'COLUMNAS_DETALLE' || columnasDetallePuedenAvanzarValor)
    && (pasoWizardActual !== 'CORRESPONDENCIA_ARTICULOS' || correspondenciasPuedenAvanzar)
    && (pasoWizardActual !== 'PACK_COMPRA_ARTICULOS'
      || (interpretacionCantidadPuedeAvanzarValor
        && packsCompraPuedenAvanzarValor
        && cantidadesConvencionalesPuedenAvanzarValor))
    && (pasoWizardActual !== 'CANTIDADES_NO_CONVENCIONALES'
      || cantidadesNoConvencionalesPuedenAvanzarValor)
    && (pasoWizardActual !== 'BONIFICACION' || precioCostoPuedeAvanzarValor)
    && (pasoWizardActual !== 'TOTALES_COMPROBANTE'
      || usaPieV2
      || totalesComprobantePuedenAvanzarValor)
  )
  const mensajePasoPendiente = pasoWizardPuedeAvanzar || (usaPieV2 && pasoWizardActual === 'TOTALES_COMPROBANTE') ? '' : !navegacionNormalHabilitada
    ? 'Estás en el recorrido experimental: continuá al Laboratorio IA o volvé al recorrido normal.'
    : avanceBloqueadoDesvio
    ? MENSAJE_DESVIO_COLUMNAS_PENDIENTES
    : mensajePendientePasoWizard({
    paso: pasoWizardActual,
    estado,
    duplicado,
    columnasDetalleOverrides,
  })
  const cambiarSemanticaColumnaDetalle = (ordenColumna, semantica) => {
    setColumnasDetalleOverrides((actual) => ({
      ...actual,
      [ordenColumna]: {
        semantica,
        ...(semantica === 'TRIBUTO_LINEA' ? { tributo: actual[ordenColumna]?.tributo ?? null } : {}),
      },
    }))
    setEstado((anterior) => {
      const actual = registrarDecisionColumnaOperador(anterior, ordenColumna)
      const semanticaAnterior = actual.datosDraft.estructuraColumnasDetalle
        ?.find((columna) => columna.ordenColumna === ordenColumna)?.semantica ?? null
      const datosDraft = reinterpretarColumnaDetalle(
        actual.datosDraft, ordenColumna, semantica,
      )
      const afectaPresentacion = actual.resolucionCantidadDocumento?.version === 2
        && actual.resolucionCantidadDocumento.semanticaCantidad === 'PRESENTACION'
        && semanticaAnterior !== semantica
        && [semanticaAnterior, semantica].includes('UNIDADES_POR_PRESENTACION')
      if (!afectaPresentacion) return { ...actual, datosDraft }
      const origenAnterior = actual.resolucionCantidadDocumento.origen
      const recalculado = cambiarSemanticaCantidadDocumento(
        { ...actual, datosDraft }, 'PRESENTACION',
      )
      return {
        ...recalculado,
        resolucionCantidadDocumento: {
          ...recalculado.resolucionCantidadDocumento,
          origen: origenAnterior,
        },
      }
    })
    setDirty(true)
    setDatosExtraidosModificados(true)
  }
  const cambiarTributoColumnaDetalle = (ordenColumna, tributo) => {
    setColumnasDetalleOverrides((actual) => ({
      ...actual,
      [ordenColumna]: { semantica: 'TRIBUTO_LINEA', tributo },
    }))
    setEstado((actual) => registrarDecisionColumnaOperador(aplicarDecisionTributariaPaso2(actual, {
      ordenColumna,
      destino: tributo.destino,
      magnitud: tributo.magnitud,
    }), ordenColumna, { tributo: true }))
    setEconomiaModificada(true)
    setDirty(true)
  }
  const avanzarWizard = async () => {
    if (esperandoFichasMaestras) return
    if (!pasoWizardPuedeAvanzar) {
      showToast({ type: 'warning', message: mensajePasoPendiente })
      return
    }
    const pasosSiguientes = pasosWizardRevision(estado)
    if (usaPieV2 && pasoWizardActual === 'TOTALES_COMPROBANTE') {
      // Aceptación explícita: lo visible pasa a ser del operador y SES reverifica sin IA. Sólo se
      // avanza con LISTA_PARA_CONFIRMAR; si no, los pendientes quedan marcados en el panel.
      if (revisionPieV2.revision == null) {
        showToast({ type: 'warning', message: revisionPieV2.error || 'La revisión todavía no está completa.' })
        return
      }
      // Si alguna precarga pasa a OPERADOR, es una decisión humana: queda modificado (aunque falte algo).
      const lista = await coordinadorPieV2.aceptarYReverificar(revisionPieV2.revision, {
        alAceptarPrecargas: () => {
          setPieFacturaModificado(true)
          setDirty(true)
        },
      })
      if (!lista) {
        // Distingue decisiones pendientes, selección tributaria pendiente e incompatibilidad de la
        // proyección al formato de registración (que no es una decisión faltante del operador).
        const motivo = motivoPieV2NoListo(coordinadorPieV2.estado())
        showToast({
          type: motivo?.tipo === TIPOS_PIE_V2_NO_LISTO.PROYECCION_V1 ? 'error' : 'warning',
          message: motivo?.mensaje ?? 'Quedan decisiones pendientes en el pie del comprobante.',
        })
        return
      }
    }
    setPasoWizard((actual) => avanzarPasoWizard(actual, pasosSiguientes.length))
  }
  const cambiarPasoWizard = (identificador) => {
    const indice = pasosWizard.indexOf(identificador)
    if (indice >= 0) setPasoWizard(indice)
  }
  // Paso 2 → Correspondencia sin confirmar ni materializar columnas: sólo navegación.
  const asociarArticulosParaIntegral = () => {
    setDesvioCorrespondenciaIntegral(true)
    cambiarPasoWizard('CORRESPONDENCIA_ARTICULOS')
  }
  // Recorrido experimental: salta a Pack Compra sin exigir Columnas de detalle ni los pasos económicos. Reutiliza el estado
  // actual; en las relaciones existentes con Pack Compra vacío propone 1 editable (sólo en este recorrido).
  const iniciarRecorridoExperimental = () => {
    setRecorridoExperimental(true)
    setEstado((actual) => proponerPackUnoEnRelacionesExistentes(actual))
    setDirty(true)
    cambiarPasoWizard('PACK_COMPRA_ARTICULOS')
  }
  const traspasoLaboratorio = estado != null ? evaluarTraspasoLaboratorio(estado) : null
  const salirDelRecorridoExperimental = () => {
    setRecorridoExperimental(false)
    setConflictosLaboratorio([])
    cambiarPasoWizard('COLUMNAS_DETALLE')
  }
  const continuarALaboratorioIa = async (reemplazar = false) => {
    const traspaso = evaluarTraspasoLaboratorio(estado)
    if (!traspaso.listo) {
      showToast({ type: 'warning', message: traspaso.problemas[0] })
      return
    }
    setTrasladandoLaboratorio(true)
    try {
      const resultado = await trasladarAlLaboratorio({
        documentoId,
        decisiones: traspaso.decisiones,
        guardarPresentacion: guardarPresentacionLaboratorio,
        obtenerPresentaciones: obtenerPresentacionesLaboratorio,
        reemplazar,
      })
      if (resultado.conflictos.length > 0) {
        setConflictosLaboratorio(resultado.conflictos)
        return
      }
      setConflictosLaboratorio([])
      navigate(rutaLaboratorioIa(documentoId))
    } catch (error) {
      showToast({ type: 'error', message: error?.message || 'No se pudo llevar la revisión al Laboratorio IA.' })
    } finally {
      setTrasladandoLaboratorio(false)
    }
  }
  const volverAColumnasDetalle = () => {
    setDesvioCorrespondenciaIntegral(false)
    cambiarPasoWizard('COLUMNAS_DETALLE')
  }
  const panelInterpretacionIntegral = (puedeAnalizar) => (
    <SESInterpretacionIntegralIA
      datos={estado.datosDraft}
      puedeAnalizar={puedeAnalizar}
      interfaz={asistenciaIntegral.interfaz}
      sugerencia={asistenciaIntegral.sugerencia}
      errorAplicar={asistenciaIntegral.errorAplicar}
      advertenciasAplicadas={asistenciaIntegral.advertenciasAplicadas}
      onAnalizar={asistenciaIntegral.analizar}
      onAplicar={asistenciaIntegral.aplicar}
      onDescartar={asistenciaIntegral.descartar}
      onCerrarDiagnostico={asistenciaIntegral.cerrarDiagnostico}
      borrador={asistenciaIntegral.borrador}
      verificando={asistenciaIntegral.verificando}
      incompletas={correccionesIncompletas(estado)}
      tributos={catalogoTributos.datos}
      roles={catalogoRolesTributarios.datos}
      onReverificar={asistenciaIntegral.reverificar}
      onCambiarTributoLocal={asistenciaIntegral.cambiarTributoLocal}
      onCambiarConcepto={asistenciaIntegral.cambiarConcepto}
      onCambiarAparicion={asistenciaIntegral.cambiarAparicion}
    />
  )
  const reintentarFichasMaestras = () => {
    lectorMaestroRef.current.limpiar()
    setEstado((actual) => ({
      ...actual,
      lineas: Object.fromEntries(Object.entries(actual.lineas).map(([numero, linea]) => (
        linea.tipoLinea === 'ARTICULO'
          && linea.seleccionado?.articuloId
          && linea.maestroArticuloProveedor?.estado === MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.ERROR
          ? [numero, {
              ...linea,
              maestroArticuloProveedor: {
                ...linea.maestroArticuloProveedor,
                estado: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.IDLE,
                requestId: null,
                error: '',
              },
            }]
          : [numero, linea]
      ))),
    }))
  }

  // Reutilizados sin cambios tanto en el Paso 1 (Encabezado) como, temporalmente, dentro del
  // Review V1 completo — mismo componente, mismas props, una sola vez cada uno.
  const seccionEncabezadoSuperior = (
    <SESSection
      variant="premium"
      icon={FileSearch}
      title="Revisar documento"
      subtitle={documento.nombreOriginal || 'Documento de compras'}
      actions={(
        <div className="flex items-center gap-2">
          <SESBadge variant="warning">
            {documento.listoParaCompletarEnIngreso ? 'Pendiente de completar en ingreso' : 'En revisión'}
          </SESBadge>
          <SESButton size="sm" variant="secondary" onClick={abrirPdf}>
            <FileText className="h-4 w-4" /> Ver PDF
          </SESButton>
        </div>
      )}
    >
      <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <p><span className="text-slate-500">Tipo:</span> <strong>{tipoExtraido || 'No identificado'}</strong></p>
        <p><span className="text-slate-500">Fecha:</span> <strong>{valorVisible(encabezado.fechaEmision)}</strong></p>
        <p><span className="text-slate-500">PV / Número:</span> <strong>{valorVisible(encabezado.puntoVenta)} / {valorVisible(encabezado.numero)}</strong></p>
        <p><span className="text-slate-500">Moneda:</span> <strong>{valorVisible(encabezado.moneda)}</strong></p>
      </div>
      {documento.resultadoRevision?.estado === 'CONTINGENCIA' && (
        <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="status">
          <p className="font-medium">Este documento se envió a contingencia.</p>
          <p>
            Se confirmaron el tipo, el proveedor, la asociación de artículos y las cantidades disponibles; la
            economía se completa en el ingreso. También podés resolver aquí la interpretación completa y
            confirmarla, lo que reemplaza la contingencia.
          </p>
          {documento.listoParaCompletarEnIngreso && (
            <SESButton size="sm" variant="secondary" className="mt-2" onClick={() => navigate(rutaIngresoDocumentoCompras(documentoId))}>
              Ir al ingreso del comprobante
            </SESButton>
          )}
        </div>
      )}
    </SESSection>
  )

  // Paso 1 del Wizard permite corregir Identificación aun con revisionPersistida=true; el
  // Review V1 transitorio conserva el bloqueo histórico. Mismos props/handlers en ambos casos:
  // sólo cambia permitirEdicionPersistida.
  const renderIdentificacion = (permitirEdicionPersistida) => (
    <SESIdentificacionDocumento
      revisionPersistida={revisionPersistida}
      permitirEdicionPersistida={permitirEdicionPersistida}
      tipo={estado.tipo}
      tipoExtraido={tipoExtraido}
      proveedor={estado.proveedor}
      proveedorSeleccionado={proveedorSeleccionado}
      proveedorExtraido={estado.datosDraft.proveedorExtraido}
      advertenciasProveedor={advertenciasProveedor}
      avisoProveedor={avisoProveedor}
      selectorProveedorAbierto={selectorProveedorAbierto}
      encabezado={encabezado}
      datosAbiertos={datosAbiertos}
      duplicado={duplicado}
      onConfirmarTipo={confirmarTipo}
      onCambiarTipo={cambiarTipo}
      onConfirmarProveedor={confirmarProveedor}
      onCambiarProveedor={abrirCambioProveedor}
      onSeleccionarProveedor={cambiarProveedor}
      onAlternarDatosAbiertos={alternarDatosAbiertos}
      onActualizarCampoEncabezado={actualizarEncabezado}
      onReintentarDuplicado={reintentarDuplicado}
    />
  )

  return (
    <div className="space-y-4">
      {/* Pre-Wizard: Verificación Documental, mostrada mientras no esté confirmada */}
      {(!verificacionDocumentalConfirmada(estado.datosDraft) || mostrandoVerificacionConfirmada) && (
        <SESVerificacionDocumental
          datos={estado.datosDraft}
          guardando={guardandoVerificacion}
          soloLectura={mostrandoVerificacionConfirmada && verificacionDocumentalConfirmada(estado.datosDraft)}
          onCerrar={() => setMostrandoVerificacionConfirmada(false)}
          onActualizarDatos={(updater) => {
            setEstado((actual) => ({
              ...actual,
              datosDraft: updater(actual.datosDraft),
            }))
            setDatosExtraidosModificados(true)
            setDirty(true)
          }}
          onConfirmar={async (confirmada, correcciones = null) => {
            setGuardandoVerificacion(true)
            try {
              const correccionesActuales = correcciones
                ?? (confirmada ? extraerCorreccionesVerificacion(estado.datosDraft) : null)
              const verificacion = await confirmarVerificacion(documentoId, confirmada, correccionesActuales)
              // La evidencia pudo cambiar: el backend emite sus huellas vigentes.
              if (verificacion?.huellasEvidencia) {
                setEstado((actual) => ({ ...actual, huellasEvidencia: verificacion.huellasEvidencia }))
              }
              void refrescarEvidenciaPersistida()
              if (confirmada) {
                setPasoWizard(0)
                if (!estado.proveedor.confirmado) void actualizarSugerenciaProveedor()
              }
            } catch (error) {
              showToast({ type: 'error', message: error?.message || 'No se pudo guardar la verificación.' })
              setEstado((actual) => ({
                ...actual,
                datosDraft: {
                  ...actual.datosDraft,
                  verificacionDocumental: { confirmada: !confirmada },
                },
              }))
            } finally {
              setGuardandoVerificacion(false)
            }
          }}
        />
      )}

      {/* Wizard: navegación y pasos, solo cuando la verificación documental está confirmada */}
      {verificacionDocumentalConfirmada(estado.datosDraft) && !mostrandoVerificacionConfirmada && (
      <>

      {/* Navegación del Wizard (Review OCR V2). */}
      <div className="flex items-center justify-between rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-500">
        <div className="flex items-center gap-3">
          <SESButton
            variant="secondary"
            icon={Pencil}
            disabled={guardandoVerificacion}
            onClick={async () => {
              if (pieV2Vigente) {
                setMostrandoVerificacionConfirmada(true)
                return
              }
              setEstado((actual) => ({
                ...actual,
                datosDraft: {
                  ...actual.datosDraft,
                  verificacionDocumental: { confirmada: false },
                },
              }))
              setGuardandoVerificacion(true)
              try {
                await confirmarVerificacion(documentoId, false, null)
                void refrescarEvidenciaPersistida()
              } catch (error) {
                showToast({ type: 'error', message: error?.message || 'No se pudo reabrir la verificación.' })
                setEstado((actual) => ({
                  ...actual,
                  datosDraft: {
                    ...actual.datosDraft,
                    verificacionDocumental: { confirmada: true },
                  },
                }))
              } finally {
                setGuardandoVerificacion(false)
              }
            }}
          >
            Revisar datos del documento
          </SESButton>
          <span>
            Wizard — paso {pasoWizard + 1} de {pasosWizard.length}
          </span>
        </div>
        <div className="flex gap-2">
          <SESButton
            variant="secondary"
            disabled={pasoWizard === 0}
            onClick={() => setPasoWizard((actual) => retrocederPasoWizard(actual))}
          >
            Anterior
          </SESButton>
          <SESButton
            variant="primary"
            disabled={
              pasoWizard === pasosWizard.length - 1
              || esperandoFichasMaestras
              || (usaPieV2 && pasoWizardActual === 'TOTALES_COMPROBANTE'
                && estadoPieV2.estado === ESTADOS_PIE_V2_REVIEW.CARGANDO)
            }
            onClick={() => { void avanzarWizard() }}
          >
            Siguiente
          </SESButton>
        </div>
      </div>

      {laboratorioIaHabilitado() && (pasoWizardActual === 'CORRESPONDENCIA_ARTICULOS'
        || (pasoWizardActual === 'PACK_COMPRA_ARTICULOS' && recorridoExperimental)) && (
        <div
          data-recorrido-experimental
          className="flex flex-wrap items-center gap-3 rounded-md border border-violet-300 bg-violet-50 px-3 py-2 text-sm text-violet-900"
        >
          <strong>Recorrido experimental (Laboratorio IA)</strong>
          <span>No registra el comprobante ni modifica HFSQL.</span>
          {pasoWizardActual === 'CORRESPONDENCIA_ARTICULOS' && (
            <SESButton
              variant="secondary"
              disabled={esperandoFichasMaestras || !correspondenciasPuedenAvanzar}
              onClick={iniciarRecorridoExperimental}
            >
              Ir a Pack Compra (experimental)
            </SESButton>
          )}
          {pasoWizardActual === 'PACK_COMPRA_ARTICULOS' && recorridoExperimental && (
            <>
              <SESButton
                variant="primary"
                disabled={esperandoFichasMaestras || trasladandoLaboratorio || !traspasoLaboratorio?.listo}
                onClick={() => { void continuarALaboratorioIa(false) }}
              >
                {trasladandoLaboratorio ? 'Llevando al Laboratorio IA…' : 'Continuar al Laboratorio IA'}
              </SESButton>
              <SESButton variant="secondary" disabled={trasladandoLaboratorio} onClick={salirDelRecorridoExperimental}>
                Volver al recorrido normal
              </SESButton>
              {!traspasoLaboratorio?.listo && traspasoLaboratorio?.problemas.map((problema) => (
                <span key={problema} role="status" className="basis-full">{problema}</span>
              ))}
              {conflictosLaboratorio.length > 0 && (
                <div role="alert" className="basis-full rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
                  <p>
                    El Laboratorio ya tiene presentaciones CONFIRMADAS en los renglones {conflictosLaboratorio.join(', ')}.
                    No se tocó nada. Si las reemplazás, vuelven a quedar pendientes y las anteriores se conservan en el historial.
                  </p>
                  <SESButton
                    variant="secondary"
                    disabled={trasladandoLaboratorio}
                    onClick={() => { void continuarALaboratorioIa(true) }}
                  >
                    Reemplazar confirmaciones y continuar
                  </SESButton>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {mensajePasoPendiente && !esperandoFichasMaestras && (
        <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {mensajePasoPendiente}
        </p>
      )}

      {fichasMaestrasConError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>No se pudieron cargar todos los datos de los artículos. Reintentá para continuar.</span>
          <SESButton size="sm" variant="secondary" onClick={reintentarFichasMaestras}>
            Reintentar datos de artículos
          </SESButton>
        </div>
      )}

      {pasoWizardActual === 'ENCABEZADO' && (
        <>
          {seccionEncabezadoSuperior}
          {renderIdentificacion(true)}
        </>
      )}

      {pasoWizardActual === 'COLUMNAS_DETALLE' && (
        <>
          {seccionEncabezadoSuperior}
          <SESColumnasDetalleRevision
            datos={estado.datosDraft}
            overrides={columnasDetalleOverrides}
            onCambiarSemantica={cambiarSemanticaColumnaDetalle}
            onCambiarTributo={cambiarTributoColumnaDetalle}
          />
          {perfilColumnasAplicado != null && (
            <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status">
              Interpretación de columnas cargada desde el perfil aprendido del proveedor
              (revisión {perfilColumnasAplicado.revision}). Revisala y seguí con el botón Siguiente.
            </p>
          )}
          {/* Con las columnas resueltas desde el perfil aprendido no hace falta la IA. */}
          {!columnasResueltasDesdePerfil(estado.datosDraft, columnasDetalleOverrides) && panelEtapaIA('COLUMNAS')}
          {accionIntegralColumnas === ACCIONES_INTEGRAL_COLUMNAS.ANALIZAR && panelInterpretacionIntegral(true)}
          {accionIntegralColumnas === ACCIONES_INTEGRAL_COLUMNAS.ASOCIAR_ARTICULOS && (
            <SESSection title="Interpretación de la factura con IA">
              <div className="space-y-3 text-sm text-slate-700">
                <p>
                  La IA puede proponer la interpretación completa de la factura (columnas, cantidades,
                  costos y conceptos del pie) sin que confirmes antes estas columnas. Para analizarla,
                  primero asociá los artículos del comprobante.
                </p>
                <SESButton variant="secondary" onClick={asociarArticulosParaIntegral}>
                  Asociar artículos antes del análisis con IA
                </SESButton>
              </div>
            </SESSection>
          )}
        </>
      )}

      {pasoWizardActual === 'CORRESPONDENCIA_ARTICULOS' && (
        <>
          {seccionEncabezadoSuperior}
          <SESCorrespondenciaArticulosRevision
            datos={estado.datosDraft}
            lineas={estado.lineas}
            proveedorSeleccionado={proveedorSeleccionado}
            onReabrirArticulo={reabrirArticulo}
            onConfirmarArticulo={(numeroLinea) => cambiarEstadoLinea(
              numeroLinea,
              confirmarAsociacion,
            )}
            onSeleccionarArticulo={(numeroLinea, articulo) => {
              setEstado((actual) => seleccionarArticuloRevision(
                actual,
                numeroLinea,
                articulo,
                'FUZZY',
              ))
              setDirty(true)
            }}
            onAlternarBusquedaManual={(numeroLinea) => cambiarEstadoLinea(
              numeroLinea,
              (actual) => ({
                ...actual,
                buscandoManual: !actual.buscandoManual,
                confirmado: false,
              }),
            )}
            onSeleccionarArticuloManual={seleccionarArticuloManual}
            actualizandoCatalogo={actualizandoCatalogo}
            errorActualizacion={errorActualizacionCatalogo}
            onMarcarConcepto={(numeroLinea) => reclasificarRenglonOperador(numeroLinea, 'CONCEPTO')}
            onMarcarArticulo={(numeroLinea) => reclasificarRenglonOperador(numeroLinea, 'ARTICULO')}
            onActualizarBusqueda={actualizarBusquedaArticulos}
          />
          {desvioIntegralVigente && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
              <span>
                Las columnas del detalle siguen pendientes. Al aplicar el análisis con IA, la
                interpretación económica pendiente se completa con la propuesta verificada por SES.
              </span>
              <SESButton size="sm" variant="secondary" onClick={volverAColumnasDetalle}>
                Volver a las columnas del detalle
              </SESButton>
            </div>
          )}
          {iaIntegralHabilitada && (
            <SESInterpretacionIntegralIA
              datos={estado.datosDraft}
              puedeAnalizar={puedeAnalizarFacturaIntegral(estado)}
              interfaz={asistenciaIntegral.interfaz}
              sugerencia={asistenciaIntegral.sugerencia}
              errorAplicar={asistenciaIntegral.errorAplicar}
              advertenciasAplicadas={asistenciaIntegral.advertenciasAplicadas}
              onAnalizar={asistenciaIntegral.analizar}
              onAplicar={asistenciaIntegral.aplicar}
              onDescartar={asistenciaIntegral.descartar}
              onCerrarDiagnostico={asistenciaIntegral.cerrarDiagnostico}
              borrador={asistenciaIntegral.borrador}
              verificando={asistenciaIntegral.verificando}
              incompletas={correccionesIncompletas(estado)}
              tributos={catalogoTributos.datos}
              roles={catalogoRolesTributarios.datos}
              onReverificar={asistenciaIntegral.reverificar}
              onCambiarTributoLocal={asistenciaIntegral.cambiarTributoLocal}
              onCambiarConcepto={asistenciaIntegral.cambiarConcepto}
              onCambiarAparicion={asistenciaIntegral.cambiarAparicion}
            />
          )}
          {seccionContingencia}
        </>
      )}

      {pasoWizardActual === 'PACK_COMPRA_ARTICULOS' && (
        <>
          {seccionEncabezadoSuperior}
          <SESComposicionArticulosWizard
            datos={estado.datosDraft}
            lineas={estado.lineas}
            resolucionCantidadDocumento={estado.resolucionCantidadDocumento}
            modoExperimental={recorridoExperimental}
            onCambiarSemantica={cambiarSemanticaCantidad}
            onCambiarPackCompra={(numeroLinea, valor) => {
              setEstado((actual) => cambiarPackCompraRevision(actual, numeroLinea, valor))
              setCantidadSesModificada(true)
              setDirty(true)
            }}
            onAceptarPresentacionMaestro={(numeroLinea) => {
              setEstado((actual) => confirmarPresentacionDesdeMaestro(actual, numeroLinea))
              setCantidadSesModificada(true)
              setDirty(true)
            }}
            onCambiarPresentacion={(numeroLinea, valor) => {
              setEstado((actual) => editarPresentacionOperador(actual, numeroLinea, valor))
              setCantidadSesModificada(true)
              setDirty(true)
            }}
            onConfirmarCantidad={(numeroLinea, valor) => {
              setEstado((actual) => ({
                ...actual,
                lineas: {
                  ...actual.lineas,
                  [numeroLinea]: editarCantidadSes(actual.lineas[numeroLinea], valor),
                },
                propuestasEconomicas: [],
                conciliacionEconomica: null,
              }))
              setCantidadSesModificada(true)
              setDirty(true)
            }}
          />
          {/* Con la cantidad aportada por el perfil aprendido no hace falta la IA. */}
          {!recorridoExperimental && estado.resolucionCantidadDocumento?.origen !== RESOLUCION_CANTIDAD_ORIGENES.PERFIL_LOCAL && panelEtapaIA('CANTIDAD')}
        </>
      )}

      {pasoWizardActual === 'CANTIDADES_NO_CONVENCIONALES' && (
        <>
          {seccionEncabezadoSuperior}
          <SESCantidadesNoConvencionalesWizard
            estado={estado}
            onConfirmarCantidad={(numeroLinea, valor) => {
              setEstado((actual) => ({
                ...actual,
                lineas: {
                  ...actual.lineas,
                  [numeroLinea]: editarCantidadSes(actual.lineas[numeroLinea], valor),
                },
                propuestasEconomicas: [],
                conciliacionEconomica: null,
              }))
              setCantidadSesModificada(true)
              setDirty(true)
            }}
          />
        </>
      )}

      {pasoWizardActual === 'BONIFICACION' && (
        <>
          {seccionEncabezadoSuperior}
          {/* Con el precio de costo aportado por el perfil aprendido no hace falta la IA, salvo que su
              evaluación por SES falle de manera explícita. */}
          {(origenReglaEconomicaRevision(estado, 'PRECIO_COSTO') !== ORIGENES_REGLA_ECONOMICA.PERFIL_LOCAL || errorEvaluacionAutomatica !== '')
            && panelEtapaIA('ECONOMIA')}
          {origenReglaEconomicaRevision(estado, 'PRECIO_COSTO') === ORIGENES_REGLA_ECONOMICA.PERFIL_LOCAL && (
            <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status" data-procedencia="PERFIL_LOCAL">
              <p>Precio de costo cargado desde el perfil aprendido del proveedor.</p>
              <p className="mt-1 text-xs">Fórmula: <strong>{descripcionReglaPrecio(estado.reglasEconomicas.PRECIO_COSTO)}</strong>. SES calcula los costos con esta factura.</p>
              {errorEvaluacionAutomatica !== '' && <p className="mt-1 text-xs text-amber-800">{errorEvaluacionAutomatica}</p>}
            </div>
          )}
          {/* La acción independiente «Analizar descuentos con IA» se retiró del recorrido: la etapa
              económica interpreta el detalle completo (descuentos incluidos). El panel sólo muestra una
              asociación de descuentos ya cargada, para revisarla o descartarla. */}
          {estado.datosDraft.interpretacionDescuentosConfirmada != null && (
            <SESSugerenciaDescuentosIA
              datos={estado.datosDraft}
              sugerencia={asistenciaDescuentos.sugerencia}
              interfaz={asistenciaDescuentos.interfaz}
              errorAplicar={asistenciaDescuentos.errorAplicar}
              advertenciasAplicadas={asistenciaDescuentos.advertenciasAplicadas}
              puedeAnalizar={puedeAnalizarDescuentosConIA(estado)}
              iaHabilitada={false}
              onAnalizar={asistenciaDescuentos.analizar}
              onAplicar={asistenciaDescuentos.aplicar}
              onDescartar={asistenciaDescuentos.descartar}
              onCerrarDiagnostico={asistenciaDescuentos.cerrarDiagnostico}
              onDescartarConfirmada={asistenciaDescuentos.descartarConfirmada}
            />
          )}
          <SESBonificacionWizard
            key={`${estado.datosDraft.interpretacionDescuentosConfirmada == null ? 'precio-base' : 'precio-con-descuentos'}-${versionPrecioCosto}`}
            datos={aplicarVistaDerivadaDescuentos(estado.datosDraft).datos}
            renglonesAbsorbidos={renglonesAbsorbidosRevision(estado.datosDraft)}
            reglasEconomicas={estado.reglasEconomicas}
            reglasEconomicasBase={reglasEconomicasBaseRevision(estado)}
            propuestasEconomicas={estado.propuestasEconomicas}
            tiposFiscalesArticulos={Object.fromEntries(
              estado.datosDraft.lineas
                .filter((linea) => linea.tipoLinea === 'ARTICULO')
                .map((linea) => [
                  linea.numeroLinea,
                  estado.lineas[linea.numeroLinea]?.maestroArticuloProveedor?.esCombustible,
                ]),
            )}
            cargandoDatosMaestro={cargandoDatosMaestroParaEconomia}
            onEvaluar={(reglasEconomicas) => evaluarEconomiaRevision(
              documentoId,
              estado.proveedor.seleccionado.id,
              reglasEconomicas,
              construirPacksCompraOperacionales(estado),
              construirContextoOperacionalEconomia(estado),
              construirInterpretacionDetalleEconomia(estado),
              construirInterpretacionDescuentosEconomia(estado),
              construirIvaConceptosEconomia(estado),
            )}
            onEvaluacionCompleta={(evaluacion) => {
              // Evaluación pedida por el operador: la regla pasa a ser suya (procedencia OPERADOR).
              setEstado((actual) => registrarEvaluacionPrecioOperador(actual, evaluacion))
              setEconomiaModificada(true)
              setDirty(true)
            }}
            onResolucionPendiente={(pendiente) => {
              if (!pendiente) return
              setEstado((actual) => ({
                ...actual,
                propuestasEconomicas: [],
                conciliacionEconomica: null,
              }))
            }}
            onCambiarTipoArticulo={(numeroLinea, esCombustible) => {
              setEstado((actual) => establecerTipoFiscalArticuloRevision(
                actual,
                numeroLinea,
                esCombustible,
              ))
              setEconomiaModificada(true)
              setDirty(true)
            }}
            resolucionesConceptos={Object.fromEntries(
              Object.entries(estado.lineas)
                .filter(([, linea]) => linea.tipoLinea === 'CONCEPTO'
                  && linea.resolucionEconomicaConcepto != null)
                .map(([numeroLinea, linea]) => [
                  numeroLinea,
                  linea.resolucionEconomicaConcepto,
                ]),
            )}
            onConfirmarConcepto={(numeroLinea) => {
              setEstado((actual) => confirmarConceptoEconomico(actual, numeroLinea))
              setEconomiaModificada(true)
              setDirty(true)
            }}
          />
        </>
      )}

      {pasoWizardActual === 'TOTALES_COMPROBANTE' && usaPieV2 && (
        <>
          {seccionEncabezadoSuperior}
          <SESPieV2Revision
            estadoPieV2={estadoPieV2}
            errorRevision={revisionPieV2.error}
            tributos={catalogoTributos.datos}
            rolesTributarios={catalogoRolesTributarios.datos}
            disabled={confirmacionRevision.estado === CONFIRMACION_REVISION_ESTADOS.GUARDANDO}
            onCambiarDecision={(id, decision) => {
              coordinadorPieV2.editarDecision(id, decision)
              setPieFacturaModificado(true)
              setDirty(true)
            }}
            onQuitarDecision={(id) => {
              coordinadorPieV2.quitarDecision(id)
              setPieFacturaModificado(true)
              setDirty(true)
            }}
            onElegirTributoLocal={(id, seleccion) => {
              coordinadorPieV2.elegirSeleccionTributaria(id, seleccion)
              setPieFacturaModificado(true)
              setDirty(true)
            }}
            onQuitarTributoLocal={(id) => {
              coordinadorPieV2.quitarSeleccionTributaria(id)
              setPieFacturaModificado(true)
              setDirty(true)
            }}
            onReintentar={() => {
              if (revisionPieV2.revision != null) void coordinadorPieV2.reintentar(revisionPieV2.revision)
            }}
            // «Interpretar con IA»: única forma de consultar la IA con un perfil aprendido aplicado.
            onInterpretarConIA={() => {
              if (revisionPieV2.revision != null) void coordinadorPieV2.interpretarConIA(revisionPieV2.revision)
            }}
            onRecargar={() => { void cargarRevision() }}
            onRevisarDetalle={() => cambiarPasoWizard('COLUMNAS_DETALLE')}
          />
          {seccionContingencia}
        </>
      )}

      {pasoWizardActual === 'TOTALES_COMPROBANTE' && !usaPieV2 && (
        <>
          {seccionEncabezadoSuperior}
          {panelEtapaIA('PIE')}
          {!conceptosMaterialesPieResueltos && <SESInterpretacionPieFactura
            conceptos={conceptosPieFactura}
            tributos={catalogoTributos.datos}
            rolesTributarios={catalogoRolesTributarios.datos}
            cargandoTributos={catalogoTributos.estado === 'CARGANDO'}
            cargandoRolesTributarios={catalogoRolesTributarios.estado === 'CARGANDO'}
            errorTributos={catalogoTributos.error}
            errorRolesTributarios={catalogoRolesTributarios.error}
            disabled={confirmacionRevision.estado === CONFIRMACION_REVISION_ESTADOS.GUARDANDO}
            title="Interpretación de los totales del comprobante"
            subtitle="SES resolvió los totales claros. Revisá solamente lo que necesita tu decisión; estos importes no vuelven a sumarse a las líneas."
            onChange={(claveConcepto, resolucion) => {
              setEstado((actual) => cambiarResolucionConceptoPieFactura(
                actual,
                claveConcepto,
                resolucion,
              ))
              setPieFacturaModificado(true)
              setDirty(true)
            }}
          />}
          {conceptosMaterialesPieResueltos && <SESConceptosPieObservados
            preguntas={preguntasConceptosPieObservados}
            conceptos={conceptosPieFactura}
            tributos={catalogoTributos.datos}
            rolesTributarios={catalogoRolesTributarios.datos}
            disabled={confirmacionRevision.estado === CONFIRMACION_REVISION_ESTADOS.GUARDANDO}
            onChange={decidirConceptoPieImpreso}
          />}
          {seccionContingencia}
        </>
      )}

      {pasoWizardActual === 'RESUMEN_INTERPRETACION' && (
        <>
          {seccionEncabezadoSuperior}
          <SESResumenInterpretacionWizard
            estado={estado}
            columnasDetalleOverrides={columnasDetalleOverrides}
            onCambiarPaso={cambiarPasoWizard}
            pieV2={usaPieV2 ? resumenPieV2(estadoPieV2) : null}
          />
          {confirmacionRevision.estado !== CONFIRMACION_REVISION_ESTADOS.INACTIVA
            && confirmacionRevision.estado !== CONFIRMACION_REVISION_ESTADOS.GUARDANDO
            && confirmacionRevision.estado !== CONFIRMACION_REVISION_ESTADOS.PERSISTIDA
            && (
              <div role="alert" className="sticky bottom-20 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 shadow-lg">
                <div>
                  <p className="text-sm font-semibold text-red-800">No se pudo confirmar la interpretación</p>
                  <p className="text-sm text-red-700">{confirmacionRevision.mensaje}</p>
                </div>
                {confirmacionRevision.estado === CONFIRMACION_REVISION_ESTADOS.CONFLICTO_VERSION && (
                  <SESButton size="sm" variant="secondary" onClick={() => void cargarRevision()}>
                    Recargar revisión
                  </SESButton>
                )}
              </div>
            )}
          <div className="sticky bottom-0 flex items-center justify-end rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
            <div className="text-right">
              <SESButton
                disabled={
                  confirmacionRevision.estado === CONFIRMACION_REVISION_ESTADOS.GUARDANDO
                  || !resumenPuedeConfirmarse
                  || (!puedeContinuarIngreso && !puedeConfirmarCambios)
                }
                onClick={continuar}
              >
                {confirmacionRevision.estado === CONFIRMACION_REVISION_ESTADOS.GUARDANDO
                  ? 'Guardando revisión...'
                  : 'Confirmar interpretación y continuar'}
              </SESButton>
              <p className={`mt-1 text-xs ${resumenPuedeConfirmarse ? 'text-slate-500' : 'text-amber-700'}`}>
                {resumenPuedeConfirmarse
                  ? 'Abrirá el ingreso del comprobante.'
                  : 'Hay datos incompletos. Volvé al bloque marcado para resolverlos.'}
              </p>
            </div>
          </div>
        </>
      )}

      {pasoWizardActual === 'REVIEW_V1_TRANSITORIO' && (
      <>
      {seccionEncabezadoSuperior}

      {renderIdentificacion(false)}

      <SESInterpretacionDocumento
        resolucionCantidadDocumento={estado.resolucionCantidadDocumento}
        edicionCantidadAbierta={edicionCantidadAbierta}
        onCambiarSemanticaCantidad={cambiarSemanticaCantidad}
        onCambiarRecordarSemanticaCantidad={cambiarRecordarSemanticaCantidad}
        onAbrirEdicionCantidad={abrirEdicionCantidad}
        onCerrarEdicionCantidad={cerrarEdicionCantidad}
      />

      {estado.datosDraft.schemaVersion === 'compras_documento_v2' && revisionPersistida && (
        <SESInterpretacionEconomica
          key={`${documento.updatedAt}:${estado.proveedor.seleccionado?.id ?? 'sin-proveedor'}`}
          datos={estado.datosDraft}
          propuestasEconomicas={estado.propuestasEconomicas}
          reglasEconomicas={estado.reglasEconomicas}
          reglasEconomicasBase={reglasEconomicasBaseRevision(estado)}
          proveedorId={estado.proveedor.seleccionado?.id ?? null}
          semanticaCantidad={estado.resolucionCantidadDocumento?.semanticaCantidad ?? null}
          dependenciasLineas={dependenciasEconomicasLineas}
          cargandoDatosMaestro={cargandoDatosMaestroParaEconomia}
          onEvaluar={(reglasEconomicas) => evaluarEconomiaRevision(
            documentoId,
            estado.proveedor.seleccionado.id,
            reglasEconomicas,
            construirPacksCompraOperacionales(estado),
            construirContextoOperacionalEconomia(estado),
            construirInterpretacionDetalleEconomia(estado),
            construirInterpretacionDescuentosEconomia(estado),
            construirIvaConceptosEconomia(estado),
          )}
          onEvaluacionCompleta={(evaluacion) => {
            setEstado((actual) => aplicarEvaluacionEconomicaRevision(actual, evaluacion))
            setEconomiaModificada(true)
            setDirty(true)
          }}
        />
      )}

      <fieldset disabled={revisionPersistida} className="contents">

      {confirmacionRevision.estado !== CONFIRMACION_REVISION_ESTADOS.INACTIVA
        && confirmacionRevision.estado !== CONFIRMACION_REVISION_ESTADOS.GUARDANDO
        && confirmacionRevision.estado !== CONFIRMACION_REVISION_ESTADOS.PERSISTIDA
        && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3">
            <p className="text-sm font-medium text-red-800">{confirmacionRevision.mensaje}</p>
            {confirmacionRevision.estado === CONFIRMACION_REVISION_ESTADOS.CONFLICTO_VERSION && (
              <SESButton size="sm" variant="secondary" onClick={() => void cargarRevision()}>
                Recargar revisión
              </SESButton>
            )}
          </div>
        )}

      {revisionPersistida && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <p className="font-semibold">✓ Documento listo para registrar</p>
        </div>
      )}

      </fieldset>

      <SESSection
        variant="executive"
        title="Artículos y conceptos"
        subtitle={`${progreso.confirmados} de ${progreso.articulos} artículos confirmados`}
      >
        <div className="space-y-3">
          {estado.datosDraft.lineas.map((linea) => {
          const estadoLinea = estado.lineas[linea.numeroLinea]
          const comparacionCodigoProveedor = compararCodigoProveedor({
            codigoDocumento: linea.extraido.codigoProveedor,
            maestroArticuloProveedor: estadoLinea.maestroArticuloProveedor,
          })
            const esConcepto = linea.tipoLinea === 'CONCEPTO'
            const detalleAbierto = Boolean(detalleLineas[linea.numeroLinea])
            const opciones = estadoLinea.seleccionado
              && !estadoLinea.candidatos.some((item) => item.articuloId === estadoLinea.seleccionado.articuloId)
              ? [estadoLinea.seleccionado, ...estadoLinea.candidatos]
              : estadoLinea.candidatos
            return (
              <SESLineaArticuloRevision
                key={linea.numeroLinea}
                linea={linea}
                estadoLinea={estadoLinea}
                comparacionCodigoProveedor={comparacionCodigoProveedor}
                esConcepto={esConcepto}
                detalleAbierto={detalleAbierto}
                opciones={opciones}
                revisionPersistida={revisionPersistida}
                lineaArticuloEnEdicion={lineaArticuloEnEdicion}
                proveedorSeleccionado={proveedorSeleccionado}
                semanticaCantidad={estado.resolucionCantidadDocumento?.semanticaCantidad ?? null}
                onReabrirArticulo={() => reabrirArticulo(linea.numeroLinea)}
                onConfirmarArticulo={() => cambiarEstadoLinea(linea.numeroLinea, confirmarAsociacion)}
                onDescartarSugerencia={() => cambiarEstadoLinea(linea.numeroLinea, (actual) => ({
                  ...reabrirSeleccionArticulo(actual),
                  seleccionado: null,
                }))}
                onSeleccionarArticulo={(articulo) => {
                  setEstado((actual) => seleccionarArticuloRevision(
                    actual,
                    linea.numeroLinea,
                    articulo ?? null,
                    'FUZZY',
                  ))
                  setDirty(true)
                }}
                onAlternarBusquedaManual={() => cambiarEstadoLinea(linea.numeroLinea, (actual) => ({
                  ...actual,
                  buscandoManual: !actual.buscandoManual,
                  confirmado: false,
                }))}
                onSeleccionarArticuloManual={(articulo) => seleccionarArticuloManual(linea.numeroLinea, articulo)}
                onAlternarDetalle={() => setDetalleLineas((actual) => ({
                  ...actual,
                  [linea.numeroLinea]: !actual[linea.numeroLinea],
                }))}
                onActualizarCampoExtraido={(campo, valor) => actualizarLineaExtraida(
                  linea.numeroLinea,
                  campo,
                  valor,
                )}
                onActualizarTributo={(indice, campo, valor) => actualizarTributoLinea(
                  linea.numeroLinea,
                  indice,
                  campo,
                  valor,
                )}
                onCambiarActualizacionCodigoProveedor={(checked) => cambiarEstadoLinea(
                  linea.numeroLinea,
                  (actual) => establecerActualizacionCodigoProveedor(actual, checked),
                )}
                onCambiarPackCompra={(valor) => {
                  setEstado((actual) => cambiarPackCompraRevision(actual, linea.numeroLinea, valor))
                  setCantidadSesModificada(true)
                  setDirty(true)
                }}
                onEditarCantidadSes={(valor) => {
                  cambiarEstadoLinea(
                    linea.numeroLinea,
                    (actual) => editarCantidadSes(actual, valor),
                  )
                  setCantidadSesModificada(true)
                  setDirty(true)
                }}
              />
            )
          })}
        </div>
      </SESSection>

      <fieldset disabled={revisionPersistida} className="contents">

      <SESSection
        variant="executive"
        title="Resumen del documento"
        subtitle={`Total $ ${importeVisible(estado.datosDraft.totalesExtraidos.total)}`}
        actions={(
          <SESButton size="sm" variant="secondary" onClick={() => setResumenAbierto((abierto) => !abierto)}>
            {resumenAbierto ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            {resumenAbierto ? 'Ocultar' : 'Ver resumen'}
          </SESButton>
        )}
      >
        {resumenAbierto && (
          <div className="grid gap-4 lg:grid-cols-3">
            <dl className="grid grid-cols-2 gap-2">
              {TOTALES_DOCUMENTALES.filter(([campo]) => ['netoGravado', 'iva', 'total'].includes(campo)).map(([campo, etiqueta]) => (
                <div key={campo} className="rounded-lg bg-slate-50 px-3 py-2">
                  <dt className="text-xs text-slate-500">{etiqueta}</dt>
                  <dd className="text-sm font-semibold text-slate-900">$ {importeVisible(estado.datosDraft.totalesExtraidos[campo])}</dd>
                </div>
              ))}
            </dl>
            <TributosObservados titulo="Tributos globales observados" tributos={estado.datosDraft.tributosGlobalesExtraidos} />
            <TributosObservados titulo="Tributos / percepciones totales" tributos={estado.datosDraft.totalesExtraidos.tributosTotalesExtraidos} />
          </div>
        )}
      </SESSection>
      </fieldset>

      {estado.datosDraft.schemaVersion === 'compras_documento_v2' && (
        <SESInterpretacionPieFactura
          conceptos={conceptosPieFactura}
          tributos={catalogoTributos.datos}
          rolesTributarios={catalogoRolesTributarios.datos}
          cargandoTributos={catalogoTributos.estado === 'CARGANDO'}
          cargandoRolesTributarios={catalogoRolesTributarios.estado === 'CARGANDO'}
          errorTributos={catalogoTributos.error}
          errorRolesTributarios={catalogoRolesTributarios.error}
          disabled={confirmacionRevision.estado === CONFIRMACION_REVISION_ESTADOS.GUARDANDO}
          onChange={(claveConcepto, resolucion) => {
            setEstado((actual) => cambiarResolucionConceptoPieFactura(
              actual,
              claveConcepto,
              resolucion,
            ))
            setPieFacturaModificado(true)
            setDirty(true)
          }}
        />
      )}
      {estado.datosDraft.schemaVersion === 'compras_documento_v2' && (
        <SESConceptosPieObservados
          preguntas={preguntasConceptosPieObservados}
          conceptos={conceptosPieFactura}
          tributos={catalogoTributos.datos}
          rolesTributarios={catalogoRolesTributarios.datos}
          disabled={confirmacionRevision.estado === CONFIRMACION_REVISION_ESTADOS.GUARDANDO}
          onChange={decidirConceptoPieImpreso}
        />
      )}

      <div className="sticky bottom-0 flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-lg sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2 text-xs">
          <SESBadge variant={estado.proveedor.confirmado ? 'success' : 'warning'}>Proveedor {estado.proveedor.confirmado ? '✓' : 'pendiente'}</SESBadge>
          <SESBadge variant={estado.tipo.confirmado ? 'success' : 'warning'}>Tipo {estado.tipo.confirmado ? '✓' : 'pendiente'}</SESBadge>
          <SESBadge variant={progreso.confirmados === progreso.articulos ? 'success' : 'warning'}>Artículos {progreso.confirmados}/{progreso.articulos}</SESBadge>
          <SESBadge variant={duplicado.estado === DUPLICADO_ESTADOS.SIN_DUPLICADO ? 'success' : duplicado.estado === DUPLICADO_ESTADOS.DUPLICADO ? 'danger' : 'warning'}>
            Duplicado {duplicado.estado === DUPLICADO_ESTADOS.SIN_DUPLICADO ? '✓' : 'pendiente'}
          </SESBadge>
        </div>
        <div className="flex items-center gap-2">
          <SESButton variant="secondary" onClick={cancelar}>{revisionPersistida ? 'Volver' : 'Cancelar'}</SESButton>
          <div className="text-right">
            <SESButton
              disabled={
                !progreso.completa
                || confirmacionRevision.estado === CONFIRMACION_REVISION_ESTADOS.GUARDANDO
                || (!puedeContinuarIngreso && !puedeConfirmarCambios)
              }
              onClick={continuar}
            >
              {confirmacionRevision.estado === CONFIRMACION_REVISION_ESTADOS.GUARDANDO
                ? 'Guardando revisión...'
                : guardandoCambiosRevision
                  ? 'Guardar cambios'
                  : revisionPersistida
                    ? 'Continuar al ingreso'
                    : 'Continuar'}
            </SESButton>
            <p className="mt-1 text-xs text-slate-500">
              {revisionPersistida ? 'Ingreso de comprobantes pendiente' : 'Confirmá la revisión para continuar'}
            </p>
          </div>
        </div>
      </div>
      </>
      )}

      </>
      )}

      <PdfPreviewDialog
        open={pdfAbierto}
        titulo={documento.nombreOriginal || 'Documento de compras'}
        blobUrl={blobUrl}
        loading={cargandoPdf}
        error={errorPdf}
        onClose={cerrarPdf}
      />

      <SESConfirmDialog
        open={cancelacionAbierta}
        title="Salir de la revisión"
        message="Los cambios de esta revisión no fueron guardados. ¿Salir igualmente?"
        confirmLabel="Sí, salir"
        cancelLabel="Continuar revisando"
        confirmVariant="danger"
        onConfirm={() => navigate('/documentos-compras')}
        onCancel={() => setCancelacionAbierta(false)}
      />
    </div>
  )
}
