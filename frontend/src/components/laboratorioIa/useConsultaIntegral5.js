import { useCallback, useEffect, useRef, useState } from 'react'
import { interpretarIntegral, obtenerEjecucionLaboratorio, obtenerEntradaIntegral5Laboratorio } from '../../services/laboratorioIaService'
import { crearCoordinadorConsulta, estadoInicialConsulta } from './consultaIntegral5'

// Laboratorio IA (Etapa 2.4): estado de «Nueva consulta IA» con INTEGRAL_5 para la factura abierta (ver consultaIntegral5.js).
const api = { preparar: obtenerEntradaIntegral5Laboratorio, interpretar: interpretarIntegral, abrir: obtenerEjecucionLaboratorio }
const NADA = Promise.resolve(null)

export default function useConsultaIntegral5(documentoId) {
  const [instantanea, setInstantanea] = useState({ documentoId, estado: estadoInicialConsulta })
  const coordinador = useRef(null)

  useEffect(() => {
    const actual = crearCoordinadorConsulta({ documentoId, api, alCambiar: (estado) => setInstantanea({ documentoId, estado }) })
    coordinador.current = actual
    return () => {
      actual.liberar()
      if (coordinador.current === actual) coordinador.current = null
    }
  }, [documentoId])

  const preparar = useCallback((firma) => coordinador.current?.preparar(firma) ?? NADA, [])
  const pedirConfirmacion = useCallback((firma) => coordinador.current?.pedirConfirmacion(firma) ?? Promise.resolve({ abrir: false }), [])
  const confirmar = useCallback((firma) => coordinador.current?.confirmar(firma) ?? NADA, [])
  const cancelar = useCallback(() => coordinador.current?.cancelar(), [])

  return {
    estado: instantanea.documentoId === documentoId ? instantanea.estado : estadoInicialConsulta,
    preparar,
    pedirConfirmacion,
    confirmar,
    cancelar,
  }
}
