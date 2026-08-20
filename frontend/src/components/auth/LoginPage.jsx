import { useRef, useState } from 'react'

import { useAuth } from '../../context/AuthContext.jsx'
import SESButton from '../ui/actions/SESButton.jsx'
import SESField from '../ui/forms/SESField.jsx'
import SESInput from '../ui/forms/SESInput.jsx'

const PASOS = Object.freeze({
  IDENTIFICAR: 'IDENTIFICAR',
  LOGIN: 'LOGIN',
  ACTIVAR: 'ACTIVAR',
})

const mensajeError = (error) => {
  if (
    error?.tipo === 'HTTP' &&
    Number.isInteger(error.status) &&
    error.status >= 400 &&
    error.status < 500 &&
    typeof error.message === 'string'
  ) return error.message

  return 'No fue posible completar la operación. Intentá nuevamente.'
}

export default function LoginPage() {
  const { identificar, activarSupervisor, iniciarSesion } = useAuth()
  const [paso, setPaso] = useState(PASOS.IDENTIFICAR)
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [passwordConfirmacion, setPasswordConfirmacion] = useState('')
  const [procesando, setProcesando] = useState(false)
  const [error, setError] = useState('')
  const [mensaje, setMensaje] = useState('')
  const submitEnCursoRef = useRef(false)

  const cambiarLogin = (event) => {
    setLogin(event.target.value)
    setPaso(PASOS.IDENTIFICAR)
    setPassword('')
    setPasswordConfirmacion('')
    setError('')
    setMensaje('')
  }

  const volverAIdentificar = () => {
    setPaso(PASOS.IDENTIFICAR)
    setPassword('')
    setPasswordConfirmacion('')
    setError('')
    setMensaje('')
  }

  const manejarSubmit = async (event) => {
    event.preventDefault()
    if (submitEnCursoRef.current) return

    const loginActual = login.trim()
    if (!loginActual) {
      setError('Ingresá tu usuario.')
      return
    }

    submitEnCursoRef.current = true
    setProcesando(true)
    setError('')
    setMensaje('')

    try {
      if (paso === PASOS.IDENTIFICAR) {
        const resultado = await identificar(loginActual)
        setLogin(loginActual)
        setPaso(resultado.requiereActivacion ? PASOS.ACTIVAR : PASOS.LOGIN)
        return
      }

      if (paso === PASOS.ACTIVAR) {
        const passwordActual = password
        const confirmacionActual = passwordConfirmacion
        setPassword('')
        setPasswordConfirmacion('')
        await activarSupervisor({
          login: loginActual,
          password: passwordActual,
          passwordConfirmacion: confirmacionActual,
        })
        setPaso(PASOS.LOGIN)
        setMensaje('La activación se completó correctamente. Ya podés iniciar sesión.')
        return
      }

      const passwordActual = password
      setPassword('')
      await iniciarSesion(loginActual, passwordActual)
    } catch (cause) {
      setError(mensajeError(cause))
    } finally {
      submitEnCursoRef.current = false
      setProcesando(false)
    }
  }

  const esActivacion = paso === PASOS.ACTIVAR
  const solicitaPassword = paso !== PASOS.IDENTIFICAR
  const textoBoton = paso === PASOS.IDENTIFICAR
    ? 'Continuar'
    : esActivacion
      ? 'Activar Supervisor'
      : 'Iniciar sesión'

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-xl shadow-slate-200/70">
        <header className="mb-8">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-blue-700">
            SES ERP
          </p>
          <h1 className="mt-2 text-2xl font-bold text-slate-900">
            Acceso a Compras
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Ingresá tus credenciales para continuar.
          </p>
        </header>

        <form className="space-y-5" onSubmit={manejarSubmit}>
          <SESField label="Usuario" required>
            <SESInput
              name="login"
              autoComplete="username"
              value={login}
              onChange={cambiarLogin}
              disabled={procesando}
              autoFocus
            />
          </SESField>

          {solicitaPassword && (
            <SESField label={esActivacion ? 'Nueva contraseña' : 'Contraseña'} required>
              <SESInput
                name="password"
                type="password"
                autoComplete={esActivacion ? 'new-password' : 'current-password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={procesando}
                autoFocus
              />
            </SESField>
          )}

          {esActivacion && (
            <SESField label="Confirmar contraseña" required>
              <SESInput
                name="passwordConfirmacion"
                type="password"
                autoComplete="new-password"
                value={passwordConfirmacion}
                onChange={(event) => setPasswordConfirmacion(event.target.value)}
                disabled={procesando}
              />
            </SESField>
          )}

          {mensaje && (
            <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {mensaje}
            </p>
          )}

          {error && (
            <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </p>
          )}

          <div className="flex flex-col gap-3 pt-1">
            <SESButton type="submit" disabled={procesando} className="w-full">
              {procesando ? 'Procesando...' : textoBoton}
            </SESButton>

            {solicitaPassword && (
              <SESButton
                type="button"
                variant="ghost"
                disabled={procesando}
                onClick={volverAIdentificar}
                className="w-full"
              >
                Cambiar usuario
              </SESButton>
            )}
          </div>
        </form>
      </section>
    </main>
  )
}
