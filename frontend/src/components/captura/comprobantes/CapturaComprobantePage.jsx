import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Camera,
  ImagePlus,
  RefreshCw,
  RotateCw,
  Trash2,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import {
  DocumentosComprasServiceError,
  crearDocumentoDesdeCapturaMovil,
} from '../../../services/documentosComprasService.js'

import {
  ESTADO_ENVIO_CAPTURA,
  MAX_PAGINAS_CAPTURA,
  agregarPaginaCaptura,
  crearPreviewCaptura,
  crearPaginaCaptura,
  eliminarPaginaCaptura,
  ejecutarEnvioCaptura,
  girarPaginaCaptura,
  liberarPreviewCaptura,
  liberarEnvioCaptura,
  liberarPreviewsCaptura,
  moverPaginaCaptura,
  registrarDimensionesCaptura,
  registrarDimensionesNoDisponibles,
  reiniciarPaginasCaptura,
  reemplazarPaginaCaptura,
  reservarEnvioCaptura,
  validarArchivoCaptura,
} from './capturaComprobanteState.js'

const formatearBytes = (bytes) => {
  if (!Number.isFinite(bytes) || bytes < 1) return '0 bytes'
  const unidades = ['bytes', 'KB', 'MB', 'GB']
  const indice = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), unidades.length - 1)
  const valor = bytes / (1024 ** indice)
  return `${valor.toLocaleString('es-AR', { maximumFractionDigits: indice === 0 ? 0 : 1 })} ${unidades[indice]}`
}

const informarErrorCaptura = (error, file) => {
  console.error('[SES Captura] No se pudo preparar la imagen', {
    error,
    nombre: file?.name,
    tipo: file?.type,
    tamanio: file?.size,
  })
}

export default function CapturaComprobantePage() {
  const navigate = useNavigate()
  const [paginas, setPaginas] = useState([])
  const [errorArchivo, setErrorArchivo] = useState('')
  const [errorEnvio, setErrorEnvio] = useState('')
  const [estadoEnvio, setEstadoEnvio] = useState(ESTADO_ENVIO_CAPTURA.CAPTURANDO)
  const [confirmandoSalida, setConfirmandoSalida] = useState(false)
  const paginasRef = useRef(paginas)
  const inputCamaraRef = useRef(null)
  const inputGaleriaRef = useRef(null)
  const reemplazoIdRef = useRef(null)
  const envioEnCursoRef = useRef(false)

  const enviando = estadoEnvio === ESTADO_ENVIO_CAPTURA.ENVIANDO

  useEffect(() => {
    paginasRef.current = paginas
  }, [paginas])

  useEffect(() => () => {
    liberarPreviewsCaptura(paginasRef.current)
  }, [])

  const abrirSelector = (tipo, reemplazoId = null) => {
    if (enviando) return
    if (reemplazoId === null && paginas.length >= MAX_PAGINAS_CAPTURA) return
    reemplazoIdRef.current = reemplazoId
    const input = tipo === 'camara' ? inputCamaraRef.current : inputGaleriaRef.current
    input?.click()
  }

  const procesarSeleccion = (event) => {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) {
      reemplazoIdRef.current = null
      return
    }

    const error = validarArchivoCaptura(file)
    if (error) {
      setErrorArchivo(error)
      reemplazoIdRef.current = null
      return
    }

    setErrorArchivo('')
    const reemplazoId = reemplazoIdRef.current
    reemplazoIdRef.current = null

    let previewUrl
    try {
      previewUrl = crearPreviewCaptura(file)

      if (reemplazoId !== null) {
        const anterior = paginas.find((pagina) => pagina.idLocal === reemplazoId)
        if (!anterior) {
          liberarPreviewCaptura(previewUrl)
          return
        }
        liberarPreviewCaptura(anterior.previewUrl)
        setPaginas((actuales) => reemplazarPaginaCaptura(actuales, reemplazoId, { file, previewUrl }))
        return
      }

      const nuevaPagina = crearPaginaCaptura({ file, previewUrl })
      setPaginas((actuales) => {
        if (actuales.length >= MAX_PAGINAS_CAPTURA) {
          liberarPreviewCaptura(previewUrl)
          return actuales
        }
        return agregarPaginaCaptura(actuales, nuevaPagina)
      })
    } catch (errorPreparacion) {
      if (previewUrl) liberarPreviewCaptura(previewUrl)
      informarErrorCaptura(errorPreparacion, file)
      setErrorArchivo('No pudimos preparar la imagen. Intentá nuevamente.')
    }
  }

  const eliminarPagina = (pagina) => {
    if (enviando) return
    liberarPreviewCaptura(pagina.previewUrl)
    setPaginas((actuales) => eliminarPaginaCaptura(actuales, pagina.idLocal))
  }

  const volver = () => {
    if (enviando) return
    if (paginas.length > 0) {
      setConfirmandoSalida(true)
      return
    }
    navigate('/captura')
  }

  const salir = () => {
    liberarPreviewsCaptura(paginas)
    setPaginas([])
    navigate('/captura')
  }

  const finalizarEnvio = async () => {
    if (paginas.length === 0 || !reservarEnvioCaptura(envioEnCursoRef)) return

    setErrorEnvio('')
    try {
      await ejecutarEnvioCaptura({
        paginas,
        enviar: crearDocumentoDesdeCapturaMovil,
        onEstado: setEstadoEnvio,
      })
    } catch (error) {
      setErrorEnvio(
        error instanceof DocumentosComprasServiceError
          ? error.message
          : 'Revisá la conexión e intentá nuevamente.',
      )
    } finally {
      liberarEnvioCaptura(envioEnCursoRef)
    }
  }

  const capturarOtro = () => {
    setPaginas((actuales) => reiniciarPaginasCaptura(actuales))
    setErrorArchivo('')
    setErrorEnvio('')
    setEstadoEnvio(ESTADO_ENVIO_CAPTURA.CAPTURANDO)
  }

  const limiteAlcanzado = paginas.length >= MAX_PAGINAS_CAPTURA

  if (estadoEnvio === ESTADO_ENVIO_CAPTURA.EXITO) {
    return (
      <section aria-labelledby="captura-enviada-titulo" className="rounded-2xl border border-emerald-200 bg-white px-5 py-8 text-center shadow-sm">
        <h2 id="captura-enviada-titulo" className="text-2xl font-bold tracking-tight text-slate-900">
          Comprobante enviado
        </h2>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          Ya está disponible en Importación de comprobantes para continuar su procesamiento.
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <button type="button" onClick={capturarOtro} className="min-h-12 rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800">
            Capturar otro
          </button>
          <button type="button" onClick={() => navigate('/captura')} className="min-h-12 rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50">
            Volver a Captura
          </button>
        </div>
      </section>
    )
  }

  return (
    <section aria-labelledby="captura-comprobante-titulo">
      <button
        type="button"
        onClick={volver}
        disabled={enviando}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-blue-700 hover:bg-blue-50"
      >
        <ArrowLeft size={18} />
        Volver
      </button>

      <div className="mt-4">
        <p className="text-sm font-medium text-blue-700">Nueva captura</p>
        <h2 id="captura-comprobante-titulo" className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
          Comprobante de Compras
        </h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Fotografiá cada página del comprobante antes de enviarlo a Compras.
        </p>
      </div>

      <input
        ref={inputCamaraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        aria-label="Tomar foto"
        onClick={(event) => { event.currentTarget.value = '' }}
        onChange={procesarSeleccion}
        disabled={enviando}
      />
      <input
        ref={inputGaleriaRef}
        type="file"
        accept="image/*"
        className="sr-only"
        aria-label="Elegir imagen"
        onClick={(event) => { event.currentTarget.value = '' }}
        onChange={procesarSeleccion}
        disabled={enviando}
      />

      <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => abrirSelector('camara')}
          disabled={limiteAlcanzado || enviando}
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          <Camera size={20} />
          {paginas.length > 0 ? 'Agregar página' : 'Tomar foto'}
        </button>
        <button
          type="button"
          onClick={() => abrirSelector('galeria')}
          disabled={limiteAlcanzado || enviando}
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:border-blue-300 hover:bg-blue-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
        >
          <ImagePlus size={20} />
          Elegir imagen
        </button>
      </div>

      {errorArchivo && (
        <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {errorArchivo}
        </p>
      )}

      {limiteAlcanzado && (
        <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800">
          Alcanzaste el máximo de 10 páginas.
        </p>
      )}

      {paginas.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center">
          <Camera className="mx-auto h-9 w-9 text-slate-400" />
          <p className="mt-3 text-sm font-medium text-slate-700">Todavía no capturaste ninguna página.</p>
        </div>
      ) : (
        <ol className="mt-8 space-y-5">
          {paginas.map((pagina, indice) => (
            <li key={pagina.idLocal} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <h3 className="font-semibold text-slate-900">Página {indice + 1}</h3>
                <span className="text-xs font-medium text-slate-500">{indice + 1} de {paginas.length}</span>
              </div>

              <div className="flex h-56 items-center justify-center overflow-hidden bg-slate-100 p-3">
                <img
                  src={pagina.previewUrl}
                  alt={`Página ${indice + 1} del comprobante`}
                  className="h-48 w-48 object-contain transition-transform"
                  style={{ transform: `rotate(${pagina.rotationQuarterTurns * 90}deg)` }}
                  onLoad={(event) => {
                    const { naturalWidth, naturalHeight } = event.currentTarget
                    setPaginas((actuales) => registrarDimensionesCaptura(
                      actuales,
                      pagina.idLocal,
                      naturalWidth,
                      naturalHeight,
                    ))
                  }}
                  onError={() => {
                    setPaginas((actuales) => registrarDimensionesNoDisponibles(actuales, pagina.idLocal))
                  }}
                />
              </div>

              <div className="px-4 py-4">
                <p className="break-words text-xs leading-5 text-slate-500">
                  {pagina.file.type || 'Tipo no informado'} · {formatearBytes(pagina.file.size)}
                  {pagina.dimensiones && typeof pagina.dimensiones === 'object'
                    ? ` · ${pagina.dimensiones.ancho} × ${pagina.dimensiones.alto}`
                    : pagina.dimensiones === false
                      ? ' · Dimensiones no disponibles'
                      : ' · Dimensiones pendientes'}
                </p>

                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <button type="button" disabled={enviando} onClick={() => abrirSelector('camara', pagina.idLocal)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
                    <RefreshCw size={17} /> Repetir
                  </button>
                  <button type="button" disabled={enviando} onClick={() => abrirSelector('galeria', pagina.idLocal)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
                    <ImagePlus size={17} /> Cambiar imagen
                  </button>
                  <button type="button" disabled={enviando} onClick={() => setPaginas((actuales) => girarPaginaCaptura(actuales, pagina.idLocal))} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
                    <RotateCw size={17} /> Girar
                  </button>
                  <button type="button" aria-label={`Mover antes la página ${indice + 1}`} onClick={() => setPaginas((actuales) => moverPaginaCaptura(actuales, indice, -1))} disabled={enviando || indice === 0} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
                    <ArrowUp size={17} /> Mover antes
                  </button>
                  <button type="button" aria-label={`Mover después la página ${indice + 1}`} onClick={() => setPaginas((actuales) => moverPaginaCaptura(actuales, indice, 1))} disabled={enviando || indice === paginas.length - 1} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
                    <ArrowDown size={17} /> Mover después
                  </button>
                  <button type="button" disabled={enviando} onClick={() => eliminarPagina(pagina)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-red-200 px-3 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40">
                    <Trash2 size={17} /> Eliminar
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}

      <div className="mt-8 rounded-2xl border border-slate-200 bg-slate-50 px-5 py-5 text-center">
        <button type="button" onClick={finalizarEnvio} disabled={paginas.length === 0 || enviando} className="min-h-12 w-full rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 sm:w-auto">
          {enviando ? 'Enviando comprobante…' : 'Finalizar y enviar'}
        </button>
        {enviando && <p className="mt-3 text-sm text-slate-600">Preparando y enviando las páginas en el orden actual.</p>}
        {estadoEnvio === ESTADO_ENVIO_CAPTURA.ERROR && (
          <div role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <p className="font-semibold">No pudimos enviar el comprobante.</p>
            {errorEnvio && <p className="mt-1">{errorEnvio}</p>}
          </div>
        )}
      </div>

      {confirmandoSalida && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="confirmar-salida-titulo">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <h3 id="confirmar-salida-titulo" className="text-lg font-semibold text-slate-900">¿Salir de la captura?</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Si volvés ahora, se perderán las páginas capturadas.
            </p>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setConfirmandoSalida(false)} className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-700">
                Seguir capturando
              </button>
              <button type="button" onClick={salir} className="min-h-11 rounded-xl bg-red-700 px-4 text-sm font-semibold text-white">
                Salir
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
