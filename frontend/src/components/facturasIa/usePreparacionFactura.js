import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { articulosService } from '../../services/articulosService'
import { obtenerCandidatos, obtenerPdf } from '../../services/documentosComprasService'
import { obtenerContextoLaboratorio, obtenerPresentacionesLaboratorio } from '../../services/laboratorioIaService'
import { prepararLabo2 } from '../../services/laboratorio2Service'
import { confirmarRenglonOperativo, incorporarCodigoBarrasOperativo, obtenerRevisionOperativa, procesarFacturaOperativa, reconciliarRenglonOperativo } from '../../services/matchingOperativoService'
import { articuloDesdeBusqueda } from '../laboratorioIa/laboratorioIaEstado'
import { crearSincronizadorPresentaciones, estadoInicialPresentaciones } from '../laboratorioIa/sincronizadorPresentaciones'
import {
  ESTADOS_FILA, VIGENCIA, codigoBarrasDeFicha, exigirEjecucionUtilizable, huellaAsociaciones, vigenciaDeError, construirFilas, crearApiSincronizacion, crearGuardaProcesar, crearIncorporadorCodigoBarras, filasParaGuardadoAutomatico,
} from './preparacionFacturaEstado'

// Familia del circuito operativo: PROMPT_8.8 sin PackCompra (definida en el servidor).
const FAMILIA_SIN_PACK = 'FISCAL_AUTONOMA_SIN_PACK_1'

// Estado de la pantalla de Preparación de factura (circuito operativo). Reutiliza, sin modificarlos, el sincronizador por renglón, el contexto y el
// PDF del Laboratorio IA, los candidatos fuzzy, la ficha del artículo y `prepararLabo2` (autoridad para habilitar «Procesar factura»). Las operaciones
// de escritura van al backend nuevo, que coordina HFSQL → aprendizaje → confirmación por factura bajo la reserva.
//
// Archivo nuevo: las pantallas históricas (Labo2Page, Labo2ReviewPage) se conservan íntegras.

const CONCURRENCIA_RECONCILIACION = 2 // WinDev atiende pocas conexiones simultáneas

const sinClave = (objeto, clave) => Object.fromEntries(Object.entries(objeto).filter(([k]) => k !== String(clave)))

export default function usePreparacionFactura(documentoId, { activa }) {
  const [contexto, setContexto] = useState(null)
  const [errorContexto, setErrorContexto] = useState('')
  const [pdf, setPdf] = useState({ cargando: true, blobUrl: null, error: '' })
  const [sincronizacion, setSincronizacion] = useState(estadoInicialPresentaciones)
  const [reconciliaciones, setReconciliaciones] = useState({})
  const [resultados, setResultados] = useState({})
  const [verificados, setVerificados] = useState({})
  const [articulos, setArticulos] = useState({})
  const [codigosBarras, setCodigosBarras] = useState({}) // { [articuloId]: { guardando, error } }
  const [preparacion, setPreparacion] = useState({ cargando: false, datos: null, error: '' })
  const sincronizador = useRef(null)
  const intentadosAuto = useRef(new Set())
  const reconciliados = useRef(new Set())
  const articulosSolicitados = useRef(new Set())

  const proveedorId = contexto?.documento?.proveedor?.id ?? null

  // Contexto del documento y PDF original (lecturas: no requieren la reserva).
  useEffect(() => {
    let vigente = true
    setContexto(null)
    setErrorContexto('')
    obtenerContextoLaboratorio(documentoId)
      .then((resultado) => { if (vigente) setContexto(resultado) })
      .catch((causa) => { if (vigente) setErrorContexto(causa?.message || 'No se pudo cargar el documento.') })
    return () => { vigente = false }
  }, [documentoId])

  useEffect(() => {
    let vigente = true
    let url = null
    setPdf({ cargando: true, blobUrl: null, error: '' })
    obtenerPdf(documentoId)
      .then((archivo) => {
        url = URL.createObjectURL(archivo)
        if (vigente) setPdf({ cargando: false, blobUrl: url, error: '' })
        else URL.revokeObjectURL(url)
      })
      .catch((causa) => { if (vigente) setPdf({ cargando: false, blobUrl: null, error: causa?.message || 'No se pudo cargar el PDF original.' }) })
    return () => { vigente = false; if (url) URL.revokeObjectURL(url) }
  }, [documentoId])

  // Sincronizador por renglón: sólo existe mientras la reserva está activa (el estado editable no se carga sin ella).
  useEffect(() => {
    if (!activa) return undefined
    const api = crearApiSincronizacion({
      obtener: obtenerPresentacionesLaboratorio,
      confirmar: confirmarRenglonOperativo,
      registrarResultado: (numeroLinea, resultado) => setResultados((actual) => ({ ...actual, [numeroLinea]: resultado })),
      limpiarResultado: (numeroLinea) => setResultados((actual) => sinClave(actual, numeroLinea)),
      registrarVerificado: (numeroLinea, articuloId) => setVerificados((actual) => ({ ...actual, [numeroLinea]: articuloId })),
    })
    const actual = crearSincronizadorPresentaciones({ documentoId, api, alCambiar: setSincronizacion })
    sincronizador.current = actual
    actual.cargar()
    return () => { actual.liberar(); if (sincronizador.current === actual) sincronizador.current = null }
  }, [documentoId, activa])

  const cargado = sincronizacion.cargado && !sincronizacion.cargaFallida

  // Todos los renglones obligatorios se contrastan al cargar (PostgreSQL como acelerador, HFSQL como fuente de verdad), de a 2 por la capacidad de WinDev.
  const reconciliar = useCallback(async (numeros) => {
    const cola = [...numeros]
    for (const n of cola) setReconciliaciones((actual) => ({ ...actual, [n]: { cargando: true } }))
    const trabajador = async () => {
      for (let n = cola.shift(); n != null; n = cola.shift()) {
        try {
          const datos = await reconciliarRenglonOperativo(documentoId, n)
          setReconciliaciones((actual) => ({ ...actual, [n]: { datos } }))
        } catch (causa) {
          setReconciliaciones((actual) => ({ ...actual, [n]: { error: causa?.message || 'No se pudo verificar el artículo del renglón.' } }))
        }
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCIA_RECONCILIACION }, trabajador))
  }, [documentoId])

  useEffect(() => {
    if (!activa || !cargado || contexto == null) return
    const faltantes = contexto.matching
      .filter((renglon) => renglon.tipoLinea !== 'CONCEPTO')
      .map((renglon) => renglon.numeroLinea)
      .filter((n) => !reconciliados.current.has(n))
    if (faltantes.length === 0) return
    for (const n of faltantes) reconciliados.current.add(n)
    void reconciliar(faltantes)
  }, [activa, cargado, contexto, sincronizacion.registros, reconciliar])

  const filas = useMemo(
    () => construirFilas({ matching: contexto?.matching ?? [], sincronizacion, reconciliaciones, resultados, verificados }),
    [contexto, sincronizacion, reconciliaciones, resultados, verificados],
  )

  const guardar = useCallback((numeroLinea, decision) => sincronizador.current?.guardar(numeroLinea, decision) ?? Promise.resolve({ ok: false }), [])

  // Guardado automático de lo que HFSQL ya respalda (una sola vez por renglón; el servidor completa sólo lo que falta).
  useEffect(() => {
    if (!activa || !cargado) return
    for (const { numeroLinea, articuloId } of filasParaGuardadoAutomatico(filas, intentadosAuto.current)) {
      intentadosAuto.current.add(numeroLinea)
      void guardar(numeroLinea, { articuloId })
    }
  }, [activa, cargado, filas, guardar])

  const reintentarRenglon = useCallback((numeroLinea) => {
    intentadosAuto.current.delete(numeroLinea)
    setResultados((actual) => sinClave(actual, numeroLinea))
    if (sincronizacion.lineas?.[numeroLinea]?.desconocido) return sincronizador.current?.reintentar(numeroLinea)
    reconciliados.current.add(numeroLinea)
    return reconciliar([numeroLinea])
  }, [reconciliar, sincronizacion.lineas])
  const reintentarCarga = useCallback(() => sincronizador.current?.reintentarCarga(), [])

  // Datos visibles del artículo (código SES y descripción) con la ficha existente; una sola lectura por artículo. El PackCompra no se lee ni se muestra.
  const cargarArticulo = useCallback((articuloId) => {
    if (!Number.isSafeInteger(articuloId) || articulosSolicitados.current.has(articuloId)) return
    articulosSolicitados.current.add(articuloId)
    setArticulos((actual) => ({ ...actual, [articuloId]: { cargando: true } }))
    articulosService.buscarPorId(articuloId, proveedorId ?? 0)
      .then((respuesta) => {
        const lista = Array.isArray(respuesta?.data) ? respuesta.data : respuesta?.data == null ? [] : [respuesta.data]
        const visual = articuloDesdeBusqueda(lista[0])
        setArticulos((actual) => ({
          ...actual,
          [articuloId]: visual?.articuloId !== articuloId ? { error: 'No se pudo leer el artículo.' } : { ...visual, codBarras: codigoBarrasDeFicha(lista[0]) },
        }))
      })
      .catch(() => setArticulos((actual) => ({ ...actual, [articuloId]: { error: 'No se pudo leer el artículo.' } })))
  }, [proveedorId])
  useEffect(() => {
    if (contexto == null) return
    for (const fila of filas) {
      cargarArticulo(fila.articuloId)
      cargarArticulo(fila.sugerencia?.articuloId)
      for (const id of fila.candidatos) cargarArticulo(id)
    }
  }, [contexto, filas, cargarArticulo])

  // Código de barras faltante: se guarda en el maestro y se refleja en la ficha ya leída, así lo ven todos los renglones del mismo artículo.
  const guardarCodigoBarras = useMemo(() => crearIncorporadorCodigoBarras({
    incorporar: (solicitud) => incorporarCodigoBarrasOperativo(documentoId, solicitud),
    releerCodigo: async (articuloId) => {
      const respuesta = await articulosService.buscarPorId(articuloId, proveedorId ?? 0)
      const lista = Array.isArray(respuesta?.data) ? respuesta.data : respuesta?.data == null ? [] : [respuesta.data]
      return codigoBarrasDeFicha(lista.find((ficha) => Number(ficha?.articulos_id) === articuloId))
    },
    alCambiar: (articuloId, estado, codBarras) => {
      setCodigosBarras((actual) => ({ ...actual, [articuloId]: estado }))
      if (codBarras !== undefined) setArticulos((actual) => ({ ...actual, [articuloId]: { ...actual[articuloId], codBarras } }))
    },
  }), [documentoId, proveedorId])

  // Entrada que recibiría Terra con la familia sin PackCompra del circuito operativo (autoridad: `prepararLabo2`): sólo se consulta cuando el estado está estable y todo está guardado.
  const ocupado = filas.some((fila) => fila.estado === ESTADOS_FILA.GUARDANDO || fila.estado === ESTADOS_FILA.VERIFICANDO)
  const firmaRegistros = JSON.stringify(sincronizacion.registros)
  const sinPendientes = cargado && filas.length > 0 && filas.every((fila) => fila.esConcepto || fila.estado === ESTADOS_FILA.GUARDADO)
  useEffect(() => {
    if (!activa || !sinPendientes || ocupado) { setPreparacion({ cargando: false, datos: null, error: '' }); return undefined }
    let vigente = true
    setPreparacion({ cargando: true, datos: null, error: '' })
    prepararLabo2(documentoId, FAMILIA_SIN_PACK)
      .then((datos) => { if (vigente) setPreparacion({ cargando: false, datos, error: '' }) })
      .catch((causa) => { if (vigente) setPreparacion({ cargando: false, datos: null, error: causa?.message || 'No se pudo preparar la entrada.' }) })
    return () => { vigente = false }
  }, [documentoId, activa, sinPendientes, ocupado, firmaRegistros])

  const candidatosDe = useCallback((numeroLinea) => obtenerCandidatos(documentoId, numeroLinea, proveedorId), [documentoId, proveedorId])

  // Un solo POST por procesamiento exitoso: la guarda ignora toda invocación posterior (devuelve null) y se libera si el servidor falla.
  const procesar = useMemo(() => crearGuardaProcesar(async () => exigirEjecucionUtilizable(await procesarFacturaOperativa(documentoId))), [documentoId])
  // ¿La interpretación guardada sigue correspondiendo a las asociaciones? Se vuelve a preguntar sólo cuando cambia alguna.
  const [vigencia, setVigencia] = useState({ estado: VIGENCIA.VERIFICANDO, huella: null })
  const [intentoVigencia, setIntentoVigencia] = useState(0)
  const asociaciones = huellaAsociaciones(sincronizacion.registros)
  const guardando = Object.values(sincronizacion.lineas ?? {}).some((linea) => linea?.ocupado)
  useEffect(() => {
    if (!activa || !sincronizacion.cargado || guardando) return undefined
    let vigente = true
    setVigencia({ estado: VIGENCIA.VERIFICANDO, huella: asociaciones })
    obtenerRevisionOperativa(documentoId)
      .then(() => { if (vigente) setVigencia({ estado: VIGENCIA.VIGENTE, huella: asociaciones }) })
      .catch((error) => { if (vigente) setVigencia({ estado: vigenciaDeError(error), huella: asociaciones }) })
    return () => { vigente = false }
  }, [documentoId, activa, sincronizacion.cargado, guardando, asociaciones, intentoVigencia])
  const estadoVigencia = vigencia.huella === asociaciones && !guardando ? vigencia.estado : VIGENCIA.VERIFICANDO

  const refrescar = useCallback(() => {
    intentadosAuto.current = new Set()
    reconciliados.current = new Set()
    setReconciliaciones({})
    setResultados({})
    setVerificados({})
    return sincronizador.current?.reintentarCarga()
  }, [])

  return {
    contexto, errorContexto, pdf, sincronizacion, cargado, filas, articulos, preparacion, proveedorId,
    guardar, reintentarRenglon, reintentarCarga, candidatosDe, procesar, refrescar, vigencia: estadoVigencia, reintentarVigencia: () => setIntentoVigencia((n) => n + 1), codigosBarras, guardarCodigoBarras,
  }
}
