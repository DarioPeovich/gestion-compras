import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import {
  activarSupervisor as activarSupervisorServicio,
  AuthServiceError,
  identificarAcceso,
  login as loginServicio,
  logout as logoutServicio,
  obtenerContextoEmpresa,
  obtenerSesion,
  TIPOS_ERROR_AUTH,
} from '../services/authService.js'
import { suscribirSesionInvalida } from '../services/apiClient.js'

// eslint-disable-next-line react-refresh/only-export-components
export const ESTADOS_AUTH = Object.freeze({
  INICIALIZANDO: 'INICIALIZANDO',
  AUTENTICADO: 'AUTENTICADO',
  NO_AUTENTICADO: 'NO_AUTENTICADO',
  ERROR: 'ERROR',
})

const ESTADO_INICIAL = {
  estado: ESTADOS_AUTH.INICIALIZANDO,
  usuario: null,
  empresa: null,
}

const AuthContext = createContext(null)

const esUsuarioValido = (usuario) => {
  if (
    usuario === null ||
    typeof usuario !== 'object' ||
    usuario.id === undefined ||
    typeof usuario.login !== 'string'
  ) return false

  if (usuario.rol === 'ADMIN_SES') return usuario.empresaId === null
  if (usuario.rol === 'ADMIN_EMPRESA' || usuario.rol === 'USUARIO') {
    return usuario.empresaId !== null && usuario.empresaId !== undefined
  }
  return false
}

const crearErrorRespuestaInvalida = () => new AuthServiceError(
  'El servidor devolvió un usuario inválido',
  { tipo: TIPOS_ERROR_AUTH.RESPUESTA_INVALIDA },
)

const resolverIdentidad = async (usuario, resolverEmpresa) => {
  if (!esUsuarioValido(usuario)) throw crearErrorRespuestaInvalida()

  const empresa = usuario.rol === 'ADMIN_SES'
    ? null
    : await resolverEmpresa()

  return {
    estado: ESTADOS_AUTH.AUTENTICADO,
    usuario,
    empresa,
  }
}

// SES Central pasa otro resolutor: no atiende el contexto de empresa, que es de SES Compras.
export function AuthProvider({ children, resolverEmpresa = obtenerContextoEmpresa }) {
  const [sesion, setSesion] = useState(ESTADO_INICIAL)
  const operacionVigenteRef = useRef(0)
  const montadoRef = useRef(true)
  const revalidacionSesionInvalidaRef = useRef(null)
  const usuarioDeEmpresaRef = useRef(false)

  useEffect(() => { usuarioDeEmpresaRef.current = sesion.usuario?.empresaId != null }, [sesion.usuario])

  const iniciarOperacion = useCallback(() => {
    operacionVigenteRef.current += 1
    return operacionVigenteRef.current
  }, [])

  const aplicarSiVigente = useCallback((operacionId, siguienteSesion) => {
    if (
      montadoRef.current &&
      operacionId === operacionVigenteRef.current
    ) {
      setSesion(siguienteSesion)
      return true
    }
    return false
  }, [])

  const ejecutarRevalidacion = useCallback(async ({ silenciosa = false } = {}) => {
    const operacionId = iniciarOperacion()
    if (!silenciosa) aplicarSiVigente(operacionId, ESTADO_INICIAL)

    try {
      const respuesta = await obtenerSesion({ notificarSesionInvalida: false })
      const identidad = await resolverIdentidad(respuesta.usuario, resolverEmpresa)
      aplicarSiVigente(operacionId, identidad)
      return identidad
    } catch (error) {
      if (
        error instanceof AuthServiceError &&
        error.tipo === TIPOS_ERROR_AUTH.HTTP &&
        (error.status === 401 || error.status === 403)
      ) {
        const noAutenticado = {
          estado: ESTADOS_AUTH.NO_AUTENTICADO,
          usuario: null,
          empresa: null,
        }
        aplicarSiVigente(operacionId, noAutenticado)
        return noAutenticado
      }

      aplicarSiVigente(operacionId, {
        estado: ESTADOS_AUTH.ERROR,
        usuario: null,
        empresa: null,
      })
      throw error
    }
  }, [aplicarSiVigente, iniciarOperacion, resolverEmpresa])

  const revalidarSesion = useCallback(() =>
    ejecutarRevalidacion(), [ejecutarRevalidacion])

  useEffect(() => {
    montadoRef.current = true
    const desuscribir = suscribirSesionInvalida(() => {
      if (revalidacionSesionInvalidaRef.current) return

      // Si un usuario de empresa pierde la sesión (p. ej. tras un mantenimiento), se recarga para no seguir con un frontend anterior.
      const eraDeEmpresa = usuarioDeEmpresaRef.current
      const revalidacion = ejecutarRevalidacion({ silenciosa: true })
      revalidacion.then((identidad) => {
        if (eraDeEmpresa && identidad?.estado === ESTADOS_AUTH.NO_AUTENTICADO) window.location.reload()
      }, () => {})
      revalidacionSesionInvalidaRef.current = revalidacion
      revalidacion.catch(() => {}).finally(() => {
        if (revalidacionSesionInvalidaRef.current === revalidacion) {
          revalidacionSesionInvalidaRef.current = null
        }
      })
    })

    // El bootstrap sincroniza el contexto React con la sesión HTTP-Only externa.
    revalidarSesion().catch(() => {})

    return () => {
      desuscribir()
      montadoRef.current = false
      operacionVigenteRef.current += 1
    }
  }, [ejecutarRevalidacion, revalidarSesion])

  const identificar = useCallback((loginUsuario) =>
    identificarAcceso(loginUsuario), [])

  const activarSupervisor = useCallback((datos) =>
    activarSupervisorServicio(datos), [])

  const iniciarSesion = useCallback(async (loginUsuario, password) => {
    const operacionId = iniciarOperacion()
    const respuesta = await loginServicio(loginUsuario, password)

    try {
      const identidad = await resolverIdentidad(respuesta.usuario, resolverEmpresa)
      aplicarSiVigente(operacionId, identidad)
      return identidad
    } catch (error) {
      aplicarSiVigente(operacionId, {
        estado: ESTADOS_AUTH.ERROR,
        usuario: null,
        empresa: null,
      })
      throw error
    }
  }, [aplicarSiVigente, iniciarOperacion, resolverEmpresa])

  const cerrarSesion = useCallback(async () => {
    const operacionId = iniciarOperacion()
    await logoutServicio()
    // Publicado bajo /compras/, se recarga para que SES Central lleve al ingreso único (documento 10, sección 20.7).
    const base = import.meta.env?.BASE_URL
    if (usuarioDeEmpresaRef.current && base && base !== '/') return window.location.reload()
    aplicarSiVigente(operacionId, {
      estado: ESTADOS_AUTH.NO_AUTENTICADO,
      usuario: null,
      empresa: null,
    })
  }, [aplicarSiVigente, iniciarOperacion])

  const value = useMemo(() => ({
    ...sesion,
    identificar,
    activarSupervisor,
    iniciarSesion,
    cerrarSesion,
    revalidarSesion,
  }), [
    sesion,
    identificar,
    activarSupervisor,
    iniciarSesion,
    cerrarSesion,
    revalidarSesion,
  ])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
  const contexto = useContext(AuthContext)
  if (!contexto) throw new Error('useAuth debe utilizarse dentro de AuthProvider')
  return contexto
}

export default AuthContext
