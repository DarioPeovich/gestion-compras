import { useCallback, useEffect, useRef, useState } from 'react'

import {
  sugerirInterpretacionIntegral,
  verificarInterpretacionIntegral,
} from '../../services/documentosComprasService.js'
import {
  ESTADO_INTEGRAL_PARCIAL,
  borradorIntegralVigente,
  cambiarCorreccionAparicionBorrador,
  cambiarCorreccionConceptoBorrador,
  cambiarTributoLocalBorrador,
  construirPayloadReverificacionIntegral,
  descartarBorradorIntegral,
  invalidarBorradorIntegralObsoleto,
  registrarBorradorIntegral,
  registrarErrorReverificacion,
  registrarResultadoReverificacion,
} from './borradorIntegralEstado.js'
import {
  MENSAJE_SUGERENCIA_OBSOLETA,
  crearControladorSugerenciaContextual,
} from './sugerenciaContextualFlujo.js'
import {
  ESTADO_INTEGRAL_APLICABLE,
  aceptarSugerenciaIntegral,
  advertenciasIntegralesVigentes,
  construirClaveInsumosIntegral,
  construirPayloadInterpretacionIntegral,
  descartarSugerenciaIntegral,
  invalidarSugerenciaIntegralObsoleta,
  registrarSugerenciaIntegralVigente,
  sugerenciaIntegralVigente,
} from './sugerenciaIntegralEstado.js'

const INTERFAZ_INICIAL = Object.freeze({
  solicitando: false, error: null, obsoleta: false, diagnostico: null,
})

const esIntegralAplicable = (respuesta) => respuesta?.estado === ESTADO_INTEGRAL_APLICABLE && respuesta?.aplicable === true
// Una PARCIAL con borrador queda registrada como borrador editable (no como sugerencia aplicable).
const esRegistrableIntegral = (respuesta) => esIntegralAplicable(respuesta)
  || (respuesta?.estado === ESTADO_INTEGRAL_PARCIAL && respuesta?.borrador != null)

// Conecta Review con la interpretación integral. La solicitud ocurre únicamente al invocar
// `analizar` (clic del operador): ningún efecto la dispara y no se reintenta. Una propuesta PARCIAL
// sin borrador o NO_APLICABLE sólo se muestra como diagnóstico; una PARCIAL con borrador queda como
// borrador transitorio que el operador corrige y reverifica (`reverificar`, otro clic): la
// reverificación usa sólo el endpoint determinístico de SES, nunca la IA.
export const useSugerenciaIntegral = ({ documentoId, estado, setEstado, alCambiarEconomia }) => {
  const estadoRef = useRef(estado)
  const documentoIdRef = useRef(documentoId)
  const controladorRef = useRef(null)
  const [interfaz, setInterfaz] = useState(INTERFAZ_INICIAL)
  const [errorAplicar, setErrorAplicar] = useState(null)

  useEffect(() => {
    estadoRef.current = estado
    documentoIdRef.current = documentoId
  }, [estado, documentoId])

  const obtenerControlador = useCallback(() => {
    if (controladorRef.current === null) {
      controladorRef.current = crearControladorSugerenciaContextual({
        solicitar: () => sugerirInterpretacionIntegral(
          documentoIdRef.current,
          construirPayloadInterpretacionIntegral(estadoRef.current),
        ),
        obtenerClaveVigente: () => construirClaveInsumosIntegral(estadoRef.current, documentoIdRef.current),
        esRegistrable: esRegistrableIntegral,
        alRegistrar: (respuesta, clave) => {
          setEstado((actual) => (esIntegralAplicable(respuesta)
            ? registrarSugerenciaIntegralVigente(actual, respuesta, clave, documentoIdRef.current)
            : registrarBorradorIntegral(actual, respuesta, clave, documentoIdRef.current)))
        },
        alCambio: (cambio) => setInterfaz((previo) => ({ ...previo, ...cambio })),
      })
    }
    return controladorRef.current
  }, [setEstado])

  const activarControlador = useCallback(() => controladorRef.current?.activar(), [])
  const cancelarControlador = useCallback(() => controladorRef.current?.cancelar(), [])
  useEffect(() => {
    activarControlador()
    return cancelarControlador
  }, [activarControlador, cancelarControlador])

  // Si cambian los insumos, la propuesta pendiente deja de mostrarse y se descarta (sin red).
  const hayPendiente = estado?.sugerenciaIntegral != null
  const vigente = hayPendiente && sugerenciaIntegralVigente(estado, documentoId)
  const obsoletaPendiente = hayPendiente && !vigente
  useEffect(() => {
    if (!obsoletaPendiente) return undefined
    const inicio = setTimeout(() => {
      setEstado((actual) => invalidarSugerenciaIntegralObsoleta(actual, documentoIdRef.current))
      setInterfaz((previo) => ({ ...previo, obsoleta: true }))
    }, 0)
    return () => clearTimeout(inicio)
  }, [obsoletaPendiente, setEstado])

  // Igual con el borrador: si cambian los insumos queda obsoleto y se descarta (sin red).
  const hayBorrador = estado?.borradorIntegral != null
  const borradorVigente = hayBorrador && borradorIntegralVigente(estado, documentoId)
  const borradorObsoleto = hayBorrador && !borradorVigente
  useEffect(() => {
    if (!borradorObsoleto) return undefined
    const inicio = setTimeout(() => {
      setEstado((actual) => invalidarBorradorIntegralObsoleto(actual, documentoIdRef.current))
      setInterfaz((previo) => ({ ...previo, obsoleta: true }))
    }, 0)
    return () => clearTimeout(inicio)
  }, [borradorObsoleto, setEstado])

  const [verificando, setVerificando] = useState(false)
  const verificandoRef = useRef(false)
  // Reverificación expresa (clic): sólo el endpoint determinístico, una a la vez.
  const reverificar = useCallback(async () => {
    const actual = estadoRef.current
    const documento = documentoIdRef.current
    if (verificandoRef.current || !borradorIntegralVigente(actual, documento)) return
    verificandoRef.current = true
    setVerificando(true)
    const clave = construirClaveInsumosIntegral(actual, documento)
    try {
      const respuesta = await verificarInterpretacionIntegral(documento, construirPayloadReverificacionIntegral(actual))
      setEstado((siguiente) => registrarResultadoReverificacion(siguiente, respuesta, clave, documento))
    } catch (error) {
      setEstado((siguiente) => registrarErrorReverificacion(
        siguiente, error?.message || 'No se pudo volver a verificar la interpretación.',
      ))
    } finally {
      verificandoRef.current = false
      setVerificando(false)
    }
  }, [setEstado])
  const cambiarTributoLocal = useCallback((tributoLogico, seleccion) => {
    setEstado((actual) => cambiarTributoLocalBorrador(actual, tributoLogico, seleccion))
  }, [setEstado])
  const cambiarConcepto = useCallback((claveConcepto, correccion) => {
    setEstado((actual) => cambiarCorreccionConceptoBorrador(actual, claveConcepto, correccion))
  }, [setEstado])
  const cambiarAparicion = useCallback((orden, correccion) => {
    setEstado((actual) => cambiarCorreccionAparicionBorrador(actual, orden, correccion))
  }, [setEstado])

  const analizar = useCallback(() => {
    setErrorAplicar(null)
    obtenerControlador().iniciar().catch(() => {})
  }, [obtenerControlador])

  const aplicar = useCallback(() => {
    setErrorAplicar(null)
    const actual = estadoRef.current
    try {
      if (!sugerenciaIntegralVigente(actual, documentoIdRef.current)) throw new Error(MENSAJE_SUGERENCIA_OBSOLETA)
      const siguiente = descartarBorradorIntegral(
        aceptarSugerenciaIntegral(actual, undefined, { documentoId: documentoIdRef.current }),
      )
      setEstado(siguiente)
      setInterfaz(INTERFAZ_INICIAL)
      alCambiarEconomia?.(siguiente)
    } catch (error) {
      setErrorAplicar(error?.message || 'No se pudo aplicar la interpretación.')
    }
  }, [alCambiarEconomia, setEstado])

  const descartar = useCallback(() => {
    setErrorAplicar(null)
    setEstado((actual) => descartarBorradorIntegral(descartarSugerenciaIntegral(actual)))
    setInterfaz(INTERFAZ_INICIAL)
  }, [setEstado])

  const cerrarDiagnostico = useCallback(() => {
    setInterfaz((previo) => ({ ...previo, diagnostico: null, obsoleta: false, error: null }))
  }, [])

  return {
    interfaz: { ...interfaz, obsoleta: interfaz.obsoleta || obsoletaPendiente },
    sugerencia: vigente ? estado.sugerenciaIntegral : null,
    errorAplicar,
    advertenciasAplicadas: advertenciasIntegralesVigentes(estado, documentoId),
    borrador: borradorVigente ? estado.borradorIntegral : null,
    verificando,
    analizar,
    aplicar,
    descartar,
    cerrarDiagnostico,
    reverificar,
    cambiarTributoLocal,
    cambiarConcepto,
    cambiarAparicion,
  }
}
