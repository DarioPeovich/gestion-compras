import { useCallback, useEffect, useRef, useState } from 'react'
import {
  guardarPresentacionLaboratorio, obtenerPresentacionesLaboratorio, registrarCambioArticuloLaboratorio,
} from '../../services/laboratorioIaService'
import { crearSincronizadorPresentaciones, estadoInicialPresentaciones } from './sincronizadorPresentaciones'

// Laboratorio IA (experimental): estado de las presentaciones confirmadas de la factura abierta, sincronizado con el servidor
// por renglón (ver sincronizadorPresentaciones.js). El estado se asocia al documento: al cambiar de factura no se muestra el
// de la anterior.
const api = {
  obtener: obtenerPresentacionesLaboratorio,
  guardar: guardarPresentacionLaboratorio,
  cambiarArticulo: registrarCambioArticuloLaboratorio,
}
const NO_DISPONIBLE = Promise.resolve({ ok: false, desconocido: true })

export default function usePresentacionesLaboratorio(documentoId) {
  const [instantanea, setInstantanea] = useState({ documentoId, estado: estadoInicialPresentaciones })
  const sincronizador = useRef(null)

  useEffect(() => {
    const actual = crearSincronizadorPresentaciones({
      documentoId,
      api,
      alCambiar: (estado) => setInstantanea({ documentoId, estado }),
    })
    sincronizador.current = actual
    actual.cargar()
    return () => {
      actual.liberar()
      if (sincronizador.current === actual) sincronizador.current = null
    }
  }, [documentoId])

  const guardar = useCallback((numeroLinea, decision) => sincronizador.current?.guardar(numeroLinea, decision) ?? NO_DISPONIBLE, [])
  const cambiarArticulo = useCallback((numeroLinea, articuloSesId, aplicarLocal) => sincronizador.current?.cambiarArticulo(numeroLinea, articuloSesId, aplicarLocal) ?? NO_DISPONIBLE, [])
  const reintentar = useCallback((numeroLinea) => sincronizador.current?.reintentar(numeroLinea) ?? NO_DISPONIBLE, [])
  const reintentarCarga = useCallback(() => sincronizador.current?.reintentarCarga() ?? NO_DISPONIBLE, [])

  return {
    estado: instantanea.documentoId === documentoId ? instantanea.estado : estadoInicialPresentaciones,
    guardar,
    cambiarArticulo,
    reintentar,
    reintentarCarga,
  }
}
