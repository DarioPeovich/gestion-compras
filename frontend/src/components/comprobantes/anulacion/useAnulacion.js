// Envío de una anulación con la recuperación de Nueva Orden de Pago. Fases: 'libre', 'verificando', 'sin-identidad' e 'incierto'.
import { useCallback, useEffect, useRef, useState } from 'react'

import { enviarAnulacion } from '../../../services/ordenesPagoService.js'
import { borrarPendiente, guardarPendiente, leerPendiente, mismoAlcance, obtenerAlcance, permiteCorregir } from '../../pagos/pedidoPendiente.js'
import { clavePendiente, resultadoDeAnulacionValido } from './anulacion.js'

export default function useAnulacion({ ruta, alcanceDetalle, onRegistrada, onInvalidar }) {
  const clave = clavePendiente(ruta)
  const [inicial] = useState(() => leerPendiente(clave))
  const [estado, setEstado] = useState({ fase: inicial ? 'verificando' : 'libre', pedido: inicial })
  const [enviando, setEnviando] = useState(false)
  const enCurso = useRef(false)
  const montado = useRef(true)

  // Un pedido de otra sesión, empresa u operador no se muestra.
  const verificar = useCallback(() => obtenerAlcance()
    .then((alcance) => {
      if (!montado.current) return
      if (!mismoAlcance(alcanceDetalle, alcance)) return onInvalidar()
      setEstado(mismoAlcance(inicial.alcance, alcance) ? { fase: 'incierto', pedido: inicial } : { fase: 'libre' })
    })
    .catch(() => { if (montado.current) setEstado({ fase: 'sin-identidad', pedido: inicial }) }), [alcanceDetalle, inicial, onInvalidar])

  useEffect(() => {
    montado.current = true
    if (inicial) void verificar()
    return () => { montado.current = false }
  }, [inicial, verificar])

  const enviar = async (pedido, reintento) => {
    if (enCurso.current) return
    enCurso.current = true
    setEnviando(true)
    const sinEnviar = (aviso) => setEstado(reintento ? { fase: 'incierto', pedido, aviso } : { fase: 'libre', aviso })
    try {
      let alcance
      try {
        alcance = await obtenerAlcance()
      } catch {
        return sinEnviar('No se pudo verificar la sesión y no se envió el pedido. Vuelva a intentarlo.')
      }
      if (!mismoAlcance(alcanceDetalle, alcance) || !mismoAlcance(pedido.alcance, alcance)) return onInvalidar()
      try {
        guardarPendiente(pedido, clave)
      } catch {
        return sinEnviar('El navegador no permitió guardar el pedido para recuperarlo, por eso no se envió. Revise el almacenamiento del sitio.')
      }

      const respuesta = await enviarAnulacion(ruta, pedido.cuerpo, pedido.alcance).catch(() => null)
      // Si la pantalla ya no está, el pedido queda guardado y se recupera al volver.
      if (!montado.current) return
      if (respuesta?.ok && resultadoDeAnulacionValido(respuesta.data, pedido)) {
        borrarPendiente(clave)
        return onRegistrada()
      }
      if (respuesta?.status === 409 && respuesta.data?.code === 'ALCANCE_CONFIRMACION_CAMBIO') {
        if (!reintento) borrarPendiente(clave)
        return onInvalidar()
      }
      if (respuesta && permiteCorregir(respuesta, reintento)) {
        borrarPendiente(clave)
        return setEstado({ fase: 'libre', aviso: respuesta.data.error, rechazado: true })
      }
      setEstado({ fase: 'incierto', pedido, aviso: respuesta?.data?.error })
    } finally {
      enCurso.current = false
      if (montado.current) setEnviando(false)
    }
  }

  return {
    ...estado,
    enviando,
    verificar: () => { setEstado({ fase: 'verificando', pedido: inicial }); void verificar() },
    registrar: (pedido) => enviar(pedido, false),
    reintentar: () => enviar(estado.pedido, true),
  }
}
