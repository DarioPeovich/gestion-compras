import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronUp, FileSearch, FileText, Search } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'

import BuscadorArticulos from '../comprobantes/BuscadorArticulos.jsx'
import SESProveedorSection from '../comprobantes/SESProveedorSection.jsx'
import SESButton from '../ui/actions/SESButton.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog.jsx'
import useSESToast from '../ui/feedback/useSESToast.js'
import SESField from '../ui/forms/SESField.jsx'
import SESCheckbox from '../ui/forms/SESCheckbox.jsx'
import SESFormRow from '../ui/forms/SESFormRow.jsx'
import SESInput from '../ui/forms/SESInput.jsx'
import SESSelect from '../ui/forms/SESSelect.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import PdfPreviewDialog from './PdfPreviewDialog.jsx'
import SESInterpretacionEconomica from './SESInterpretacionEconomica.jsx'
import SESInterpretacionPieFactura from './SESInterpretacionPieFactura.jsx'
import { articulosService } from '../../services/articulosService.js'
import { obtenerTributos, obtenerTributosRoles } from '../../services/tributosService.js'
import {
  confirmarRevision,
  evaluarCantidadDocumento,
  evaluarEconomiaRevision,
  obtenerCandidatos,
  obtenerPdf,
  obtenerRevision,
  verificarDuplicadoDocumento,
} from '../../services/documentosComprasService.js'
import {
  calcularProgresoRevision,
  cambiarArticuloLocal,
  cambiarResolucionConceptoPieFactura,
  cambiarProveedorLocal,
  cambiarTipoLocal,
  clasificarErrorConfirmacion,
  COMPARACION_CODIGO_PROVEEDOR_ESTADOS,
  compararCodigoProveedor,
  CONFIRMACION_REVISION_ESTADOS,
  confirmarAsociacion,
  completarCargaMaestroArticuloProveedor,
  continuarRevisionDocumentoCompras,
  construirPacksCompraOperacionales,
  construirConceptosPieFactura,
  construirPayloadConfirmacion,
  crearEstadoDuplicado,
  crearEstadoRevision,
  crearLectorMaestroArticuloProveedor,
  debeConfirmarSalida,
  DUPLICADO_ESTADOS,
  etiquetaTributoObservado,
  establecerActualizacionCodigoProveedor,
  fallarCargaMaestroArticuloProveedor,
  incorporarCandidatos,
  iniciarCargaMaestroArticuloProveedor,
  iniciarCambioProveedorLocal,
  liberarConfirmacion,
  MAESTRO_ARTICULO_PROVEEDOR_ESTADOS,
  permiteActualizarCodigoProveedor,
  resolverEstadoDuplicado,
  reservarConfirmacion,
  reiniciarActualizacionArticuloProveedor,
  seleccionarSemanticaCantidadLocal,
  seleccionarAsociacion,
  establecerRecordarSemanticaCantidadLocal,
  aplicarEvaluacionCantidad,
  aplicarEvaluacionEconomicaRevision,
  actualizarCampoExtraidoLinea,
  editarCantidadSes,
  editarPackCompra,
  economiaPendienteDePersistir,
  establecerActualizacionPackCompra,
  obtenerPackCompraEfectivo,
  packCompraMaestroValido,
  cantidadSesValida,
  entradaEvaluacionCantidad,
  puedeConfirmarCambiosRevision,
  TOTALES_DOCUMENTALES,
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

const mensajeCantidadAmbigua = (motivo) => ({
  SEMANTICA_NO_DEFINIDA: 'Definí si la factura expresa unidades o packs.',
  CANTIDAD_DOCUMENTAL_INVALIDA: 'La cantidad de factura no es válida.',
  PACK_VENTA_INVALIDO: 'No hay una presentación de venta válida.',
  PACK_COMPRA_INVALIDO: 'No hay una presentación de compra válida.',
  RELACION_PROVEEDOR_NO_DISPONIBLE: 'No está disponible la relación con este proveedor.',
  RESULTADO_NO_REPRESENTABLE: 'El resultado no puede representarse con la precisión admitida.',
  REQUIERE_REVISION_OPERADOR: 'Revisá la Cantidad SES antes de continuar.',
}[motivo] ?? 'Informá una Cantidad SES válida para continuar.')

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

const etiquetaOrigen = (origen) => ({
  CODIGO_PROVEEDOR: 'Coincidencia aprendida por código',
  DESCRIPCION_APRENDIDA: 'Coincidencia aprendida por descripción',
}[origen] ?? 'Artículo propuesto por SES')

const ResumenTributos = ({ tributos }) => {
  if (tributos.length === 0) return null
  return (
    <span className="flex flex-wrap gap-x-2 gap-y-1">
      {tributos.map((tributo, indice) => (
        <span key={`${tributo.codigoObservado ?? ''}:${indice}`}>
          {etiquetaTributoObservado(tributo)} $ {importeVisible(tributo.importe)}
        </span>
      ))}
    </span>
  )
}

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

const BadgeEstado = ({ linea, estado }) => {
  if (linea.tipoLinea === 'CONCEPTO') return <SESBadge variant="default">Concepto</SESBadge>
  if (estado.confirmado) return <SESBadge variant="success">Confirmado</SESBadge>
  if (estado.seleccionado || estado.sugerencia) return <SESBadge variant="info">Sugerido</SESBadge>
  if (estado.error) return <SESBadge variant="danger">Requiere revisión</SESBadge>
  return <SESBadge variant="warning">Pendiente</SESBadge>
}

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
  const lectorMaestroRef = useRef(null)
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
  const [selectorProveedorAbierto, setSelectorProveedorAbierto] = useState(false)
  const [avisoProveedor, setAvisoProveedor] = useState('')
  const [detalleLineas, setDetalleLineas] = useState({})
  const [datosAbiertos, setDatosAbiertos] = useState(false)
  const [resumenAbierto, setResumenAbierto] = useState(false)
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

  const cargarRevision = useCallback(async () => {
    setCargando(true)
    setErrorCarga('')
    try {
      const resultado = await obtenerRevision(documentoId)
      lectorMaestroRef.current.limpiar()
      setDocumento(resultado.documento)
      setEstado(crearEstadoRevision(resultado))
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
  }, [documentoId])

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
      const maestro = estadoLinea.maestroArticuloProveedor
      const key = [
        semanticaCantidad,
        linea.extraido.cantidad,
        maestro.packCantidad,
        obtenerPackCompraEfectivo(estadoLinea),
        maestro.relacionExiste,
      ].join(':')
      return estadoLinea.evaluacionCantidadKey !== key
    })
    if (pendientes.length === 0) return

    const inicio = setTimeout(() => {
      for (const linea of pendientes) {
        const estadoLinea = estado.lineas[linea.numeroLinea]
        const maestro = estadoLinea.maestroArticuloProveedor
        const evaluacionCantidadKey = [
          semanticaCantidad,
          linea.extraido.cantidad,
          maestro.packCantidad,
          obtenerPackCompraEfectivo(estadoLinea),
          maestro.relacionExiste,
        ].join(':')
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
        evaluarCantidadDocumento(entradaEvaluacionCantidad(linea, estadoLinea, semanticaCantidad))
          .then((resolucionCantidad) => setEstado((actual) => {
          const vigente = actual.lineas[linea.numeroLinea]
          if (
            vigente.evaluacionCantidadKey !== evaluacionCantidadKey
            || vigente.evaluacionCantidadRequestId !== evaluacionCantidadRequestId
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
    setEstado((actual) => cambiarProveedorLocal(actual, proveedorParaSelector(proveedor)))
    setSelectorProveedorAbierto(false)
    setAvisoProveedor('Al cambiar el proveedor deben revisarse nuevamente las asociaciones de artículos.')
    setDirty(true)
  }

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

  const reabrirArticulo = (numeroLinea) => {
    lectorMaestroRef.current.limpiar()
    cambiarEstadoLinea(numeroLinea, cambiarArticuloLocal)
    setLineaArticuloEnEdicion(numeroLinea)
  }

  const progreso = useMemo(
    () => estado ? calcularProgresoRevision(estado, duplicado) : null,
    [duplicado, estado],
  )
  const conceptosPieFactura = useMemo(
    () => estado ? construirConceptosPieFactura(estado.datosDraft) : [],
    [estado],
  )
  const catalogosTributariosListos = estado != null
    && (estado.datosDraft.schemaVersion !== 'compras_documento_v2'
      || (catalogoTributos.estado === 'CARGADO'
        && catalogoRolesTributarios.estado === 'CARGADO'))
  const puedeContinuarIngreso = catalogosTributariosListos && puedeContinuarIngresoDocumento({
    documento,
    revisionPersistida,
    dirty,
    progreso,
  })
  const economiaPendientePersistencia = estado != null && economiaPendienteDePersistir({
    datos: estado.datosDraft,
    propuestasEconomicas: estado.propuestasEconomicas,
  })

  const cancelar = () => {
    if (debeConfirmarSalida(dirty)) setCancelacionAbierta(true)
    else navigate('/documentos-compras')
  }

  const puedeConfirmarCambios = catalogosTributariosListos && puedeConfirmarCambiosRevision({
    revisionPersistida,
    semanticaCantidadModificada,
    cantidadSesModificada,
    articuloModificado: lineaArticuloEnEdicion != null,
    datosExtraidosModificados,
    economiaModificada,
    economiaPendienteDePersistir: economiaPendientePersistencia,
    pieFacturaModificado,
  })
  const guardandoCambiosRevision = revisionPersistida
    && puedeConfirmarCambios
    && !puedeContinuarIngreso

  const confirmarRevisionActual = async () => {
    if (
      !puedeConfirmarCambios
      || !reservarConfirmacion(confirmacionEnCursoRef)
    ) return false

    let payload
    try {
      payload = construirPayloadConfirmacion({ documento, estado, duplicado })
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
        ...actual,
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
      setConfirmacionRevision(clasificado)
      if (clasificado.estado === CONFIRMACION_REVISION_ESTADOS.DUPLICADO) {
        setDuplicado(crearEstadoDuplicado(DUPLICADO_ESTADOS.DUPLICADO))
      }
      return false
    } finally {
      liberarConfirmacion(confirmacionEnCursoRef)
    }
  }

  const continuar = () => {
    void continuarRevisionDocumentoCompras({
      puedeContinuarIngreso,
      confirmarRevision: confirmarRevisionActual,
      recargarRevision: cargarRevision,
      navegarIngreso: () => navigate(rutaIngresoDocumentoCompras(documentoId)),
    })
  }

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

  return (
    <div className="space-y-4">
      <SESSection
        variant="premium"
        icon={FileSearch}
        title="Revisar documento"
        subtitle={documento.nombreOriginal || 'Documento de compras'}
        actions={(
          <div className="flex items-center gap-2">
            <SESBadge variant="warning">En revisión</SESBadge>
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
      </SESSection>

      <SESSection variant="executive" title="Identificación" subtitle="Confirmá tipo y proveedor antes de validar el comprobante">
        <fieldset disabled={revisionPersistida} className="contents">
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-lg border border-slate-100 bg-slate-50/30 p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase text-slate-500">Tipo documental</p>
                {estado.tipo.confirmado ? (
                  <p className="mt-1 flex items-center gap-2 font-semibold text-emerald-700">
                    <Check className="h-4 w-4" /> {estado.tipo.seleccionado?.descripcion}
                  </p>
                ) : (
                  <>
                    <p className="mt-1 text-sm text-slate-600">PDF: {tipoExtraido || 'No identificado'}</p>
                    <p className="font-semibold text-slate-900">
                      SES: {estado.tipo.seleccionado?.descripcion || 'Sin sugerencia'}
                    </p>
                  </>
                )}
              </div>
              <SESBadge variant={estado.tipo.confirmado ? 'success' : 'info'}>
                {estado.tipo.confirmado ? 'Confirmado' : 'Pendiente'}
              </SESBadge>
            </div>
            <div className="mt-3 flex gap-2">
              {!estado.tipo.confirmado && (
                <SESButton
                  size="sm"
                  disabled={!estado.tipo.seleccionado || estado.tipo.resolucionPersistidaInconsistente}
                  onClick={() => {
                    setEstado((actual) => ({ ...actual, tipo: { ...actual.tipo, confirmado: true } }))
                    setDirty(true)
                  }}
                >
                  Confirmar tipo
                </SESButton>
              )}
              <SESButton
                size="sm"
                variant="secondary"
                onClick={() => {
                  setEstado(cambiarTipoLocal)
                  setDirty(true)
                }}
              >
                Cambiar
              </SESButton>
            </div>
            {!estado.tipo.seleccionado && (
              <p className="mt-2 text-xs text-amber-700">La selección manual completa del tipo queda pendiente.</p>
            )}
            {estado.tipo.resolucionPersistidaInconsistente && (
              <p className="mt-2 text-xs text-amber-700">El tipo persistido no coincide con la ficha SES disponible. Revisalo mediante Cambiar.</p>
            )}
          </div>

          <div className="rounded-lg border border-slate-100 bg-slate-50/30 p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase text-slate-500">Proveedor</p>
                {estado.proveedor.confirmado ? (
                  <p className="mt-1 flex items-center gap-2 font-semibold text-emerald-700">
                    <Check className="h-4 w-4 shrink-0" />
                    <span className="truncate">{proveedorSeleccionado?.razon_social} — CUIT {proveedorSeleccionado?.cuit}</span>
                  </p>
                ) : (
                  <>
                    <p className="mt-1 truncate text-sm text-slate-600">
                      PDF: {valorVisible(estado.datosDraft.proveedorExtraido.razonSocial)} — CUIT {valorVisible(estado.datosDraft.proveedorExtraido.cuit)}
                    </p>
                    <p className="truncate font-semibold text-slate-900">
                      SES: {proveedorSeleccionado?.razon_social || 'Sin sugerencia'}
                    </p>
                  </>
                )}
              </div>
              <SESBadge variant={estado.proveedor.confirmado ? 'success' : 'info'}>
                {estado.proveedor.confirmado ? 'Confirmado' : 'Pendiente'}
              </SESBadge>
            </div>
            <div className="mt-3 flex gap-2">
              {!estado.proveedor.confirmado && (
                <SESButton
                  size="sm"
                  disabled={!proveedorSeleccionado || estado.proveedor.resolucionPersistidaInconsistente}
                  onClick={() => {
                    setEstado((actual) => ({
                      ...actual,
                      proveedor: { ...actual.proveedor, confirmado: true },
                    }))
                    setDirty(true)
                  }}
                >
                  Confirmar proveedor
                </SESButton>
              )}
              <SESButton
                size="sm"
                variant="secondary"
                onClick={() => {
                  setEstado(iniciarCambioProveedorLocal)
                  setDirty(true)
                  setSelectorProveedorAbierto((abierto) => !abierto)
                }}
              >
                Cambiar
              </SESButton>
            </div>
            {estado.proveedor.resolucionPersistidaInconsistente && (
              <p className="mt-2 text-xs text-amber-700">El proveedor persistido no coincide con la ficha SES disponible. Revisalo mediante Cambiar.</p>
            )}
          </div>
        </div>

        {avisoProveedor && (
          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {avisoProveedor}
          </p>
        )}
        {selectorProveedorAbierto && (
          <div className="mt-3 rounded-lg border border-slate-100 bg-slate-50/30 p-3">
            <SESFormRow>
              <SESProveedorSection
                proveedorId={proveedorSeleccionado?.id ? String(proveedorSeleccionado.id) : ''}
                proveedorSeleccionado={proveedorSeleccionado}
                onSeleccionarProveedor={cambiarProveedor}
                errores={{}}
                ErrMsg={() => null}
              />
            </SESFormRow>
          </div>
        )}
        </fieldset>

        <fieldset className="mt-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
          <legend className="px-1 text-sm font-semibold text-slate-800">
            ¿Cómo expresa las cantidades este proveedor?
          </legend>
          <div className="mt-1 flex flex-wrap items-center gap-x-6 gap-y-3">
            {[
              ['UNIDADES', 'Unidades'],
              ['PACK', 'Pack'],
            ].map(([valor, etiqueta]) => (
              <label key={valor} className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input
                  type="radio"
                  name="semantica-cantidad-documento"
                  value={valor}
                  checked={estado.resolucionCantidadDocumento?.semanticaCantidad === valor}
                  onChange={() => {
                    setEstado((actual) => seleccionarSemanticaCantidadLocal(actual, valor))
                    setSemanticaCantidadModificada(true)
                    setDirty(true)
                  }}
                  className="h-4 w-4 border-slate-300 text-blue-600 focus:ring-2 focus:ring-blue-100"
                />
                {etiqueta}
              </label>
            ))}
            <SESCheckbox
              label="Recordar para este proveedor"
              checked={
                estado.resolucionCantidadDocumento?.guardarComoDefaultProveedor === true
              }
              disabled={estado.resolucionCantidadDocumento == null}
              onChange={(event) => {
                const recordar = event.target.checked
                setEstado((actual) => establecerRecordarSemanticaCantidadLocal(actual, recordar))
                setSemanticaCantidadModificada(true)
                setDirty(true)
              }}
            />
          </div>
        </fieldset>

        <fieldset disabled={revisionPersistida} className="contents">
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
          <span className="font-medium text-slate-700">Duplicado:</span>
          {duplicado.estado === DUPLICADO_ESTADOS.SIN_DATOS && <span className="text-slate-500">Confirmá tipo, proveedor, PV y número.</span>}
          {duplicado.estado === DUPLICADO_ESTADOS.VERIFICANDO && <span className="text-blue-700">Verificando…</span>}
          {duplicado.estado === DUPLICADO_ESTADOS.SIN_DUPLICADO && <span className="text-emerald-700">✓ No se encontró un comprobante duplicado.</span>}
          {duplicado.estado === DUPLICADO_ESTADOS.DUPLICADO && (
            <span className="font-medium text-red-700">
              ⚠ Este comprobante ya está registrado{duplicado.comprobanteId ? ` (#${duplicado.comprobanteId})` : ''}.
            </span>
          )}
          {duplicado.estado === DUPLICADO_ESTADOS.ERROR && (
            <>
              <span className="text-red-700">{duplicado.error}</span>
              <SESButton size="sm" variant="secondary" onClick={() => setReintentoDuplicado((valor) => valor + 1)}>
                Reintentar
              </SESButton>
            </>
          )}
        </div>
        </fieldset>
      </SESSection>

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

      <SESSection
        variant="executive"
        title="Datos del documento"
        subtitle={`${valorVisible(encabezado.fechaEmision)} · PV ${valorVisible(encabezado.puntoVenta)} · N.º ${valorVisible(encabezado.numero)}`}
        actions={(
          <SESButton size="sm" variant="secondary" onClick={() => setDatosAbiertos((abierto) => !abierto)}>
            {datosAbiertos ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            {datosAbiertos ? 'Ocultar edición' : 'Editar datos'}
          </SESButton>
        )}
      >
        {datosAbiertos && (
          <SESFormRow>
            {[
              ['fechaEmision', 'Fecha de emisión', 'date'],
              ['fechaVencimiento', 'Vencimiento', 'date'],
              ['puntoVenta', 'Punto de venta', 'number'],
              ['numero', 'Número', 'number'],
              ['periodoFiscal', 'Período fiscal', 'text'],
              ['moneda', 'Moneda', 'text'],
            ].map(([campo, etiqueta, tipo]) => (
              <SESField key={campo} label={etiqueta} className="col-span-12 md:col-span-4">
                <SESInput
                  type={tipo}
                  value={encabezado[campo] ?? ''}
                  onChange={(event) => actualizarEncabezado(campo, event.target.value || null)}
                />
              </SESField>
            ))}
          </SESFormRow>
        )}
      </SESSection>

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
              <article key={linea.numeroLinea} className="rounded-lg border border-slate-100 bg-slate-50/30 px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase text-slate-500">
                      Línea {linea.numeroLinea} · {esConcepto ? 'Concepto' : 'Artículo'}
                    </p>
                    <p className="mt-0.5 truncate font-semibold text-slate-900">{valorVisible(linea.extraido.descripcion)}</p>
                    <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-sm text-slate-600">
                      <span>{valorVisible(linea.extraido.cantidad)} {valorVisible(linea.extraido.unidad)} × $ {importeVisible(linea.extraido.precioUnitarioFinal)}</span>
                      <span>IVA {valorVisible(linea.extraido.ivaAlicuota)}%</span>
                      <ResumenTributos tributos={linea.extraido.tributosExtraidos} />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <BadgeEstado linea={linea} estado={estadoLinea} />
                    {revisionPersistida && estadoLinea.confirmado && !esConcepto && (
                      <SESButton
                        size="sm"
                        variant="secondary"
                        disabled={lineaArticuloEnEdicion != null
                          && lineaArticuloEnEdicion !== linea.numeroLinea}
                        onClick={() => reabrirArticulo(linea.numeroLinea)}
                      >
                        Cambiar
                      </SESButton>
                    )}
                  </div>
                </div>

                <fieldset
                  disabled={revisionPersistida && lineaArticuloEnEdicion !== linea.numeroLinea}
                  className="contents"
                >
                {esConcepto ? (
                  <p className="mt-2 text-sm font-medium text-slate-600">Concepto — no requiere artículo.</p>
                ) : (
                  <div className="mt-3 border-t border-slate-100 pt-3">
                    {estadoLinea.confirmado ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-emerald-800">
                            ✓ Código SES {estadoLinea.seleccionado.codigoSes} — {estadoLinea.seleccionado.descripcion}
                          </p>
                          {estadoLinea.mappingAprendido && (
                            <p className="mt-0.5 text-xs font-medium text-emerald-700">Asociación aprendida</p>
                          )}
                        </div>
                        {!revisionPersistida && (
                          <SESButton size="sm" variant="secondary" onClick={() => reabrirArticulo(linea.numeroLinea)}>
                            Cambiar
                          </SESButton>
                        )}
                      </div>
                    ) : estadoLinea.sugerencia && !estadoLinea.mostrarAlternativas ? (
                      <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg bg-blue-50 px-3 py-2">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-blue-700">{etiquetaOrigen(estadoLinea.sugerencia.origen)}</p>
                          <p className="truncate text-sm font-semibold text-slate-900">
                            Código SES {estadoLinea.seleccionado?.codigoSes} — {estadoLinea.seleccionado?.descripcion}
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <SESButton size="sm" onClick={() => cambiarEstadoLinea(linea.numeroLinea, confirmarAsociacion)}>
                            Confirmar artículo
                          </SESButton>
                          <SESButton size="sm" variant="secondary" onClick={() => cambiarEstadoLinea(linea.numeroLinea, (actual) => ({ ...cambiarArticuloLocal(actual), seleccionado: null }))}>
                            Cambiar
                          </SESButton>
                        </div>
                      </div>
                    ) : (
                      <div className="grid items-end gap-2 lg:grid-cols-[minmax(0,1fr)_auto]">
                        <SESField label="Artículo SES">
                          <SESSelect
                            value={estadoLinea.seleccionado?.articuloId ?? ''}
                            disabled={estadoLinea.cargando || opciones.length === 0}
                            onChange={(event) => {
                              const articulo = opciones.find((item) => String(item.articuloId) === event.target.value)
                              cambiarEstadoLinea(
                                linea.numeroLinea,
                                (actual) => seleccionarAsociacion(actual, articulo ?? null, 'FUZZY'),
                              )
                            }}
                          >
                            <option value="">
                              {estadoLinea.cargando
                                ? 'Buscando sugerencias…'
                                : opciones.length === 0
                                  ? 'Sin sugerencias automáticas'
                                  : 'Seleccioná un artículo sugerido…'}
                            </option>
                            {opciones.map((candidato) => (
                              <option key={candidato.articuloId} value={candidato.articuloId}>
                                Código SES {candidato.codigoSes} — {candidato.descripcion}
                              </option>
                            ))}
                          </SESSelect>
                        </SESField>
                        <div className="flex flex-wrap gap-2">
                          <SESButton
                            size="sm"
                            disabled={!estadoLinea.seleccionado}
                            onClick={() => cambiarEstadoLinea(linea.numeroLinea, confirmarAsociacion)}
                          >
                            Confirmar artículo
                          </SESButton>
                          <SESButton
                            size="sm"
                            variant="secondary"
                            onClick={() => cambiarEstadoLinea(linea.numeroLinea, (actual) => ({
                              ...actual,
                              buscandoManual: !actual.buscandoManual,
                              confirmado: false,
                            }))}
                          >
                            <Search className="h-4 w-4" /> Buscar otro artículo
                          </SESButton>
                        </div>
                      </div>
                    )}

                    {estadoLinea.error && <p className="mt-2 text-sm text-red-700">{estadoLinea.error}</p>}


                    {estadoLinea.buscandoManual && proveedorSeleccionado?.id && (
                      <div className="mt-3 rounded-lg border border-slate-100 bg-white p-3">
                        <BuscadorArticulos
                          proveedorId={proveedorSeleccionado.id}
                          onSeleccionar={(articulo) => cambiarEstadoLinea(
                            linea.numeroLinea,
                            (actual) => ({
                              ...seleccionarAsociacion(
                                actual,
                                articuloDesdeBusqueda(articulo),
                                'BUSQUEDA_MANUAL',
                              ),
                              buscandoManual: false,
                              mostrarAlternativas: true,
                            }),
                          )}
                        />
                      </div>
                    )}
                    {estadoLinea.buscandoManual && !proveedorSeleccionado?.id && (
                      <p className="mt-2 text-sm text-amber-700">Seleccioná primero un proveedor.</p>
                    )}
                  </div>
                )}

                </fieldset>

                <button
                  type="button"
                  className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900"
                  onClick={() => setDetalleLineas((actual) => ({
                    ...actual,
                    [linea.numeroLinea]: !actual[linea.numeroLinea],
                  }))}
                >
                  {detalleAbierto ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  {detalleAbierto ? 'Ocultar datos extraídos' : 'Ver / editar datos extraídos'}
                </button>

                {detalleAbierto && (
                  <div className="mt-3 border-t border-slate-100 pt-3">
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      {[
                        ['descripcion', 'Descripción'],
                        ['codigoProveedor', 'Código proveedor'],
                        ['unidad', 'Unidad'],
                        ['cantidad', 'Cantidad'],
                        ['precioUnitarioLista', 'Precio lista'],
                        ['descuentoPorcentaje', 'Descuento %'],
                        ['descuentoImporte', 'Descuento importe'],
                        ['precioUnitarioFinal', 'Precio final'],
                        ['netoLinea', 'Neto línea'],
                        ['ivaAlicuota', 'IVA %'],
                        ['ivaImporte', 'IVA importe'],
                      ].map(([campo, etiqueta]) => (
                        <SESField key={campo} label={etiqueta}>
                          <SESInput
                            value={linea.extraido[campo] ?? ''}
                            onChange={(event) => actualizarLineaExtraida(
                              linea.numeroLinea,
                              campo,
                              event.target.value,
                            )}
                          />
                        </SESField>
                      ))}
                    </div>
                    {linea.extraido.tributosExtraidos.length > 0 && (
                      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {linea.extraido.tributosExtraidos.map((tributo, indice) => (
                          <div key={`${tributo.codigoObservado ?? ''}:${indice}`} className="rounded-lg border border-slate-200 p-3">
                            <p className="mb-2 text-xs font-semibold uppercase text-slate-500">Tributo {indice + 1}</p>
                            <div className="space-y-2">
                              {[
                                ['codigoObservado', 'Código observado'],
                                ['descripcionObservada', 'Descripción observada'],
                                ['importe', 'Importe'],
                              ].map(([campo, etiqueta]) => (
                                <SESField key={campo} label={etiqueta}>
                                  <SESInput
                                    value={tributo[campo] ?? ''}
                                    onChange={(event) => actualizarTributoLinea(
                                      linea.numeroLinea,
                                      indice,
                                      campo,
                                      event.target.value || null,
                                    )}
                                  />
                                </SESField>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <fieldset
                  disabled={revisionPersistida && lineaArticuloEnEdicion !== linea.numeroLinea}
                  className="contents"
                >
                    {!esConcepto && estadoLinea.seleccionado && (
                      <div className="mt-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                        {estadoLinea.maestroArticuloProveedor.estado === MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGANDO && (
                          <p>Cargando datos registrados...</p>
                        )}
                        {estadoLinea.maestroArticuloProveedor.estado === MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.ERROR && (
                          <p className="text-red-700">No se pudo consultar el código registrado.</p>
                        )}
                        {estadoLinea.maestroArticuloProveedor.estado === MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO && (
                          <div className="space-y-2">
                            <p className="font-semibold text-slate-700">Código del proveedor</p>
                            {comparacionCodigoProveedor === COMPARACION_CODIGO_PROVEEDOR_ESTADOS.COINCIDE && (
                              <p className="text-emerald-700">{valorVisible(linea.extraido.codigoProveedor)} ✓</p>
                            )}
                            {comparacionCodigoProveedor === COMPARACION_CODIGO_PROVEEDOR_ESTADOS.DIFERENTE && (
                              <div>
                                <p>Factura: {valorVisible(linea.extraido.codigoProveedor)}</p>
                                <p>Registrado: {valorVisible(estadoLinea.maestroArticuloProveedor.codigoProveedor)}</p>
                              </div>
                            )}
                            {comparacionCodigoProveedor === COMPARACION_CODIGO_PROVEEDOR_ESTADOS.RELACION_INEXISTENTE && (
                              <div>
                                <p>Factura: {valorVisible(linea.extraido.codigoProveedor)}</p>
                                <p>Este artículo todavía no tiene un código registrado para este proveedor.</p>
                              </div>
                            )}
                            {comparacionCodigoProveedor === COMPARACION_CODIGO_PROVEEDOR_ESTADOS.MAESTRO_SIN_CODIGO && (
                              <div>
                                <p>Factura: {valorVisible(linea.extraido.codigoProveedor)}</p>
                                <p>Registrado: —</p>
                              </div>
                            )}
                            {comparacionCodigoProveedor === COMPARACION_CODIGO_PROVEEDOR_ESTADOS.SIN_CODIGO_DOCUMENTO && (
                              <p>Código del proveedor: —</p>
                            )}
                            {permiteActualizarCodigoProveedor(comparacionCodigoProveedor) && (
                              <label className="flex items-center gap-2 text-slate-700">
                                <input
                                  type="checkbox"
                                  disabled={revisionPersistida}
                                  checked={estadoLinea.actualizacionArticuloProveedor.actualizarCodigoProveedor}
                                  onChange={(event) => cambiarEstadoLinea(
                                    linea.numeroLinea,
                                    (actual) => establecerActualizacionCodigoProveedor(actual, event.target.checked),
                                  )}
                                />
                                Guardar el código {valorVisible(linea.extraido.codigoProveedor)}
                              </label>
                            )}
                            <div className="flex flex-wrap gap-x-4 gap-y-1">
                              <span>Presentación de compra: {valorVisible(estadoLinea.maestroArticuloProveedor.packCompra)}</span>
                              <span>Unidades por artículo SES: {valorVisible(estadoLinea.maestroArticuloProveedor.packCantidad)}</span>
                            </div>
                            {estado.resolucionCantidadDocumento?.semanticaCantidad === 'PACK'
                              && (!packCompraMaestroValido(estadoLinea)
                                || estadoLinea.actualizacionArticuloProveedor.usarPackCompra === true) && (
                              <div className="space-y-2">
                                <SESField label="Pack Compra para esta factura">
                                  <SESInput
                                    inputMode="decimal"
                                    value={estadoLinea.actualizacionArticuloProveedor.packCompra ?? ''}
                                    onChange={(event) => {
                                      cambiarEstadoLinea(linea.numeroLinea,
                                        (actual) => editarPackCompra(actual, event.target.value))
                                      setCantidadSesModificada(true)
                                    }}
                                  />
                                </SESField>
                                {!cantidadSesValida(estadoLinea.actualizacionArticuloProveedor.packCompra) && (
                                  <p>Informá un decimal positivo de hasta 6 decimales.</p>
                                )}
                                <label className="flex items-center gap-2 text-slate-700">
                                  <input
                                    type="checkbox"
                                    checked={estadoLinea.actualizacionArticuloProveedor.actualizarPackCompra === true}
                                    disabled={!cantidadSesValida(estadoLinea.actualizacionArticuloProveedor.packCompra)}
                                    onChange={(event) => {
                                      cambiarEstadoLinea(linea.numeroLinea,
                                        (actual) => establecerActualizacionPackCompra(actual, event.target.checked))
                                      setCantidadSesModificada(true)
                                    }}
                                  />
                                  Guardar Pack Compra para este proveedor
                                </label>
                                <p>Se usa al confirmar esta revisión. Guardar registra la intención para el envío posterior.</p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                {!esConcepto && (
                  <div className="mt-3 grid gap-3 border-t border-slate-200 pt-3 sm:grid-cols-2">
                    <div>
                      <p className="text-xs font-semibold uppercase text-slate-500">Cantidad factura</p>
                      <p className="mt-1 font-medium text-slate-800">{valorVisible(linea.extraido.cantidad)}</p>
                    </div>
                    <SESField label="Cantidad SES">
                      <SESInput
                        inputMode="decimal"
                        value={
                          estadoLinea.resolucionCantidad?.cantidadSesConfirmada
                          ?? estadoLinea.resolucionCantidad?.cantidadSesPropuesta
                          ?? ''
                        }
                        onChange={(event) => {
                          cambiarEstadoLinea(
                            linea.numeroLinea,
                            (actual) => editarCantidadSes(actual, event.target.value),
                          )
                          setCantidadSesModificada(true)
                          setDirty(true)
                        }}
                      />
                    </SESField>
                    <div className="sm:col-span-2">
                      {estadoLinea.evaluandoCantidad && (
                        <p className="text-xs text-blue-700">Evaluando Cantidad SES…</p>
                      )}
                      {estadoLinea.errorCantidad && (
                        <p className="text-xs text-red-700">{estadoLinea.errorCantidad}</p>
                      )}
                      {estadoLinea.resolucionCantidad?.estado === 'PROPUESTA' && (
                        <p className="text-xs text-emerald-700">Propuesta calculada automáticamente.</p>
                      )}
                      {estadoLinea.resolucionCantidad?.estado === 'AMBIGUA' && (
                        <p className="text-xs text-amber-700">
                          {mensajeCantidadAmbigua(estadoLinea.resolucionCantidad.motivo)}
                        </p>
                      )}
                      {estadoLinea.resolucionCantidad?.origen === 'OPERADOR' && (
                        <p className="text-xs text-slate-600">Cantidad indicada por el operador.</p>
                      )}
                    </div>
                  </div>
                )}
                </fieldset>
              </article>
            )
          })}
        </div>
      </SESSection>

      {estado.datosDraft.schemaVersion === 'compras_documento_v2' && revisionPersistida && (
        <SESInterpretacionEconomica
          key={documento.updatedAt}
          datos={estado.datosDraft}
          propuestasEconomicas={estado.propuestasEconomicas}
          reglasEconomicas={estado.reglasEconomicas}
          onEvaluar={(reglasEconomicas) => evaluarEconomiaRevision(
            documentoId,
            reglasEconomicas,
            construirPacksCompraOperacionales(estado),
          )}
          onEvaluacionCompleta={(evaluacion) => {
            setEstado((actual) => aplicarEvaluacionEconomicaRevision(actual, evaluacion))
            setEconomiaModificada(true)
            setDirty(true)
          }}
        />
      )}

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
