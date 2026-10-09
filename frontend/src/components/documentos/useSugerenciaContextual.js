import { useCallback, useEffect, useRef, useState } from 'react'

import { sugerirInterpretacionEconomica } from '../../services/documentosComprasService.js'
import {
  aceptarSugerenciaContextual,
  advertenciasAplicadasVigentes,
  construirClaveInsumosSugerencia,
  construirContextoOperacionalEconomia,
  construirInterpretacionDetalleEconomia,
  construirPacksCompraOperacionales,
  descartarInterpretacionDescuentosConfirmada,
  descartarSugerenciaContextual,
  invalidarSugerenciaContextualObsoleta,
  registrarSugerenciaContextualVigente,
  sugerenciaContextualVigente,
  verificarCoherenciaSugerenciaAplicable,
} from './revisionDocumentoComprasState.js'
import {
  ErrorLocalAnalisis,
  MENSAJE_SUGERENCIA_OBSOLETA,
  crearControladorSugerenciaContextual,
} from './sugerenciaContextualFlujo.js'

const INTERFAZ_INICIAL = Object.freeze({
  solicitando: false, error: null, obsoleta: false, diagnostico: null,
})

// Conecta la pantalla de revisión con el flujo de la sugerencia contextual. La solicitud ocurre
// únicamente al invocar `analizar` (acción expresa del operador): ningún efecto la dispara.
export const useSugerenciaContextual = ({ documentoId, estado, setEstado, alCambiarEconomia }) => {
  const estadoRef = useRef(estado)
  const documentoIdRef = useRef(documentoId)
  const controladorRef = useRef(null)
  const [interfaz, setInterfaz] = useState(INTERFAZ_INICIAL)
  const [errorAplicar, setErrorAplicar] = useState(null)

  useEffect(() => {
    estadoRef.current = estado
    documentoIdRef.current = documentoId
  }, [estado, documentoId])

  // El controlador se crea al primer clic (nunca durante el render) y se cancela al desmontar.
  const obtenerControlador = useCallback(() => {
    if (controladorRef.current === null) {
      controladorRef.current = crearControladorSugerenciaContextual({
        solicitar: () => {
          const actual = estadoRef.current
          return sugerirInterpretacionEconomica(
            documentoIdRef.current,
            actual.proveedor.seleccionado.id,
            actual.reglasEconomicasTransitorias ?? {},
            construirPacksCompraOperacionales(actual),
            construirContextoOperacionalEconomia(actual),
            construirInterpretacionDetalleEconomia(actual),
          )
        },
        obtenerClaveVigente: () => construirClaveInsumosSugerencia(
          estadoRef.current, documentoIdRef.current,
        ),
        validarRespuesta: (respuesta) => {
          const coherencia = verificarCoherenciaSugerenciaAplicable({
            datos: estadoRef.current.datosDraft, sugerencia: respuesta,
          })
          if (!coherencia.coherente) {
            throw new ErrorLocalAnalisis(`La respuesta del análisis no es coherente (${coherencia.motivo}) y se descartó. Volvé a solicitarla.`)
          }
        },
        alRegistrar: (respuesta, clave) => {
          setEstado((actual) => registrarSugerenciaContextualVigente(
            actual, respuesta, clave, documentoIdRef.current,
          ))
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

  // Una sugerencia pendiente deja de ser vigente si cambian proveedor, documento, cantidades,
  // reglas, packs, contexto o interpretación de columnas. La vista deja de mostrarla al instante
  // (derivado) y el estado la descarta de forma diferida avisando al operador.
  const hayPendiente = estado?.sugerenciaContextual != null
  const vigente = hayPendiente && sugerenciaContextualVigente(estado, documentoId)
  const obsoletaPendiente = hayPendiente && !vigente
  useEffect(() => {
    if (!obsoletaPendiente) return undefined
    const inicio = setTimeout(() => {
      setEstado((actual) => invalidarSugerenciaContextualObsoleta(actual, documentoIdRef.current))
      setInterfaz((previo) => ({ ...previo, obsoleta: true }))
    }, 0)
    return () => clearTimeout(inicio)
  }, [obsoletaPendiente, setEstado])

  const analizar = useCallback(() => {
    setErrorAplicar(null)
    obtenerControlador().iniciar().catch(() => {})
  }, [obtenerControlador])

  const aplicar = useCallback(() => {
    setErrorAplicar(null)
    const actual = estadoRef.current
    try {
      if (!sugerenciaContextualVigente(actual, documentoIdRef.current)) {
        throw new Error(MENSAJE_SUGERENCIA_OBSOLETA)
      }
      const siguiente = aceptarSugerenciaContextual(actual, undefined, { documentoId: documentoIdRef.current })
      setEstado(siguiente)
      setInterfaz(INTERFAZ_INICIAL)
      alCambiarEconomia?.()
    } catch (error) {
      setErrorAplicar(error?.message || 'No se pudo aplicar la propuesta.')
    }
  }, [alCambiarEconomia, setEstado])

  const descartar = useCallback(() => {
    setErrorAplicar(null)
    setEstado((actual) => descartarSugerenciaContextual(actual))
    setInterfaz(INTERFAZ_INICIAL)
  }, [setEstado])

  const cerrarDiagnostico = useCallback(() => {
    setInterfaz((previo) => ({ ...previo, diagnostico: null, obsoleta: false, error: null }))
  }, [])

  const descartarConfirmada = useCallback(() => {
    setErrorAplicar(null)
    setEstado((actual) => descartarInterpretacionDescuentosConfirmada(actual))
    alCambiarEconomia?.()
  }, [alCambiarEconomia, setEstado])

  return {
    interfaz: { ...interfaz, obsoleta: interfaz.obsoleta || obsoletaPendiente },
    sugerencia: vigente ? estado.sugerenciaContextual : null,
    errorAplicar,
    advertenciasAplicadas: advertenciasAplicadasVigentes(estado, documentoId),
    analizar,
    aplicar,
    descartar,
    cerrarDiagnostico,
    descartarConfirmada,
  }
}
