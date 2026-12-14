import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'

import { SIN_MANTENIMIENTO, crearMemoria, debeRecargar, estaBloqueado, formatearCuenta, hayMantenimiento } from '../components/mantenimiento/mantenimientoEstado.js'
import { suscribirMantenimiento } from '../services/apiClient.js'
import { consultarMantenimiento } from '../services/mantenimientoService.js'
import { ESTADOS_AUTH, useAuth } from './AuthContext.jsx'

const INTERVALO_MS = 30_000

const MantenimientoContext = createContext({ enMantenimiento: false, bloqueado: false })

export function MantenimientoProvider({ children }) {
  const { estado: estadoAuth, usuario, empresa } = useAuth()
  const activo = estadoAuth === ESTADOS_AUTH.AUTENTICADO && usuario?.empresaId != null
  const [mantenimiento, setMantenimiento] = useState(SIN_MANTENIMIENTO)
  const memoriaRef = useRef(crearMemoria())
  const sinParametrosRef = useRef(false)

  useEffect(() => { sinParametrosRef.current = empresa != null && empresa.parametros == null }, [empresa])

  const consultar = useCallback(async () => {
    try {
      const datos = await consultarMantenimiento()
      if (debeRecargar(memoriaRef.current, datos, { sinParametros: sinParametrosRef.current })) {
        window.location.reload()
        return
      }
      setMantenimiento({ estado: datos.estado, segundosRestantes: datos.segundosRestantes })
    } catch {
      // Sin respuesta no se cambia lo que se muestra: el bloqueo lo aplica el servidor.
    }
  }, [])

  // Consulta periódica, al volver a la pestaña y ante un rechazo del servidor por mantenimiento. Sin WebSocket.
  useEffect(() => {
    if (!activo) return undefined
    const alVolver = () => { if (document.visibilityState === 'visible') consultar() }
    const inicial = window.setTimeout(consultar, 0)
    const intervalo = window.setInterval(consultar, INTERVALO_MS)
    document.addEventListener('visibilitychange', alVolver)
    const desuscribir = suscribirMantenimiento(() => { consultar() })
    return () => {
      window.clearTimeout(inicial)
      window.clearInterval(intervalo)
      document.removeEventListener('visibilitychange', alVolver)
      desuscribir()
    }
  }, [activo, consultar])

  // Cuenta regresiva a partir de los segundos que informó el servidor (no del reloj del equipo).
  useEffect(() => {
    if (!activo || mantenimiento.estado !== 'AVISO') return undefined
    const tic = window.setTimeout(() => {
      if (mantenimiento.segundosRestantes <= 1) consultar()
      else setMantenimiento((actual) => ({ ...actual, segundosRestantes: actual.segundosRestantes - 1 }))
    }, 1000)
    return () => window.clearTimeout(tic)
  }, [activo, mantenimiento, consultar])

  const estado = activo ? mantenimiento.estado : SIN_MANTENIMIENTO.estado
  const bloqueado = estaBloqueado(estado)

  return (
    <MantenimientoContext.Provider value={{ enMantenimiento: hayMantenimiento(estado), bloqueado }}>
      <div inert={bloqueado}>{children}</div>

      {estado === 'AVISO' && (
        <div role="alert" className="fixed inset-x-4 bottom-4 z-[60] mx-auto max-w-2xl rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 text-sm text-amber-900 shadow-lg">
          <p className="font-semibold">Mantenimiento programado en {formatearCuenta(mantenimiento.segundosRestantes)}</p>
          <p className="mt-1">Finalizá tu trabajo y guardá los cambios antes de que venza el plazo.</p>
        </div>
      )}

      {bloqueado && (
        <div role="alertdialog" aria-label="Empresa en mantenimiento" className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/70 px-6">
          <section className="max-w-md rounded-2xl bg-white p-8 text-center shadow-xl">
            <h2 className="text-xl font-semibold text-slate-900">Empresa en mantenimiento</h2>
            <p className="mt-3 text-sm text-slate-600">No se pueden realizar operaciones en este momento. Cuando termine, la aplicación te pedirá iniciar sesión nuevamente.</p>
          </section>
        </div>
      )}
    </MantenimientoContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export const useMantenimiento = () => useContext(MantenimientoContext)
