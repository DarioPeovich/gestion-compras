// Envío de la confirmación conjunta. Fases: 'libre', 'verificando', 'sin-identidad', 'incierto' y 'registrada'.
import { useCallback, useEffect, useRef, useState } from 'react'

import { enviarConfirmacion } from '../../services/ordenesPagoService.js'
import { borrarPendiente, guardarPendiente, leerPendiente, mismoAlcance, obtenerAlcance, permiteCorregir, resultadoValido } from './pedidoPendiente.js'

export default function useConfirmacion({ alRechazar }) {
  const [inicial] = useState(leerPendiente)
  const [estado, setEstado] = useState({ fase: inicial ? 'verificando' : 'libre', pedido: inicial })
  const [enviando, setEnviando] = useState(false)
  const enCurso = useRef(false)
  const montado = useRef(true)

  // Un pedido de otra sesión, empresa u operador no se muestra.
  const verificar = useCallback(() => obtenerAlcance()
    .then((alcance) => { if (montado.current) setEstado(mismoAlcance(inicial.alcance, alcance) ? { fase: 'incierto', pedido: inicial } : { fase: 'libre' }) })
    .catch(() => { if (montado.current) setEstado({ fase: 'sin-identidad', pedido: inicial }) }), [inicial])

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
      if (!mismoAlcance(pedido.alcance, alcance)) {
        return setEstado({ fase: 'libre', aviso: 'Cambió la sesión, la empresa o el operador. No se envió el pedido.' })
      }
      try {
        guardarPendiente(pedido)
      } catch {
        return sinEnviar('El navegador no permitió guardar el pedido para recuperarlo, por eso no se envió. Revise el almacenamiento del sitio.')
      }

      const respuesta = await enviarConfirmacion(pedido.cuerpo, pedido.alcance).catch(() => null)
      // Si la pantalla ya no está, el pedido queda guardado y se recupera al volver.
      if (!montado.current) return
      if (respuesta?.ok && resultadoValido(respuesta.data, pedido)) {
        borrarPendiente()
        return setEstado({ fase: 'registrada', pedido, resultado: respuesta.data })
      }
      if (respuesta && permiteCorregir(respuesta, reintento)) {
        borrarPendiente()
        if (respuesta.data.code === 'CONFIRMAR_SALDO_NEGATIVO') {
          // Contrato de varios medios: la lista de cuentas; cada una se acepta por separado.
          return setEstado({ fase: 'libre', negativo: { pedido, cuentas: respuesta.data.cuentas ?? [] } })
        }
        setEstado({ fase: 'libre' })
        return alRechazar({ code: respuesta.data.code, status: respuesta.status, message: respuesta.data.error, detalle: respuesta.data }, pedido)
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
    // Misma operación, con las cuentas que el operador aceptó; el servidor recalcula bajo bloqueo.
    aceptarNegativo: () => {
      const { pedido, cuentas } = estado.negativo
      const cuerpo = JSON.parse(pedido.cuerpo)
      cuerpo.confirmarSaldosNegativos = [...new Set([...(cuerpo.confirmarSaldosNegativos ?? []), ...cuentas.map((c) => c.cuentaId)])]
      return enviar({ ...pedido, cuerpo: JSON.stringify(cuerpo) }, false)
    },
    reiniciar: () => setEstado({ fase: 'libre' }),
  }
}
