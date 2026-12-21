import { useCallback, useEffect, useRef, useState } from 'react'

import { consultarInstalacion } from '../../services/adminService.js'

// La operación que ejecuta el servidor (instalar o distribuir, una a la vez) y la ventana que la muestra (documento 10, secciones 21.4 y 21.5).
// `consultarOperacion` elige cuál: la de instalación y distribución, o la última de respaldo (sección 21.7).
export default function useOperacion(consultarOperacion = consultarInstalacion) {
  const [operacion, setOperacion] = useState(null)
  const [ventana, setVentana] = useState(null)
  // Hasta la primera consulta no se sabe cuál fue la última operación: no se decide nada con ella.
  const [consultada, setConsultada] = useState(false)
  // Aditivo (6D.3): la última consulta no obtuvo respuesta. Con SES Central reiniciándose es lo esperado y no es un fallo de la operación.
  const [sinConexion, setSinConexion] = useState(false)
  // Descarta una consulta que salió antes del último pedido y vuelve después.
  const pedidos = useRef(0)

  const consultar = useCallback(async () => {
    const pedido = pedidos.current
    try {
      const recibida = await consultarOperacion()
      if (pedido === pedidos.current) setOperacion(recibida)
      setSinConexion(false)
    } catch {
      setSinConexion(true)
      // Sin respuesta se conserva lo último visto: la operación sigue en el servidor.
    } finally {
      setConsultada(true)
    }
  }, [consultarOperacion])

  const enCurso = operacion?.estado === 'EN_CURSO'

  useEffect(() => {
    const inicial = window.setTimeout(consultar, 0)
    const intervalo = window.setInterval(consultar, enCurso ? 3000 : 15000)
    return () => { window.clearTimeout(inicial); window.clearInterval(intervalo) }
  }, [consultar, enCurso])

  const cerrar = useCallback(() => setVentana(null), [])

  // Abre la ventana y envía el pedido. Devuelve el mensaje de error, si lo hubo.
  const lanzar = useCallback(async (datos, enviar) => {
    setVentana({ ...datos, enviando: true })
    pedidos.current += 1
    try {
      const iniciada = await enviar()
      pedidos.current += 1
      setOperacion(iniciada)
      // Si la ventana se ocultó mientras se enviaba, no se vuelve a abrir.
      setVentana((actual) => actual && { ...datos, id: iniciada.id })
      return ''
    } catch (causa) {
      const mensaje = causa?.status ? causa.message : 'No se recibió respuesta del servidor.'
      // Un rechazo (4xx) no inició nada; en los demás casos no se sabe, y se consulta.
      const titulo = causa?.status >= 400 && causa.status < 500 ? 'La operación no se inició' : 'No se pudo confirmar el inicio'
      setVentana((actual) => actual && { ...datos, error: { titulo, mensaje } })
      consultar()
      return mensaje
    }
  }, [consultar])

  const verDetalle = useCallback((datos) => setVentana(datos), [])

  return { operacion, ventana, enCurso, consultada, sinConexion, lanzar, verDetalle, cerrar }
}
