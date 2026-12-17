import { useEffect } from 'react'

import AdminPage from '../components/admin/AdminPage.jsx'
import LoginPage from '../components/auth/LoginPage.jsx'
import { ESTADOS_AUTH, useAuth } from '../context/AuthContext.jsx'
import { destinoCompras } from './destino.js'

// SES Central: ingreso único. El Supervisor administra acá; el usuario de empresa pasa a SES Compras (documento 10, sección 20.7).
export default function AppCentral() {
  const { estado, usuario, cerrarSesion, revalidarSesion } = useAuth()
  const vaACompras = estado === ESTADOS_AUTH.AUTENTICADO && usuario?.rol !== 'ADMIN_SES'

  useEffect(() => {
    if (vaACompras) window.location.replace(destinoCompras(window.location.search, window.location.origin))
  }, [vaACompras])

  if (estado === ESTADOS_AUTH.NO_AUTENTICADO) return <LoginPage />
  if (estado === ESTADOS_AUTH.AUTENTICADO && usuario?.rol === 'ADMIN_SES') {
    return <AdminPage usuario={usuario} onCerrarSesion={cerrarSesion} conVersiones />
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 px-6 text-center">
      {estado === ESTADOS_AUTH.ERROR ? (
        <section className="max-w-md rounded-2xl border border-red-100 bg-white p-8 shadow-lg">
          <h1 className="text-xl font-semibold text-slate-900">No fue posible iniciar SES Central</h1>
          <p className="mt-3 text-sm text-slate-600">No se pudo verificar la sesión. Revisá la conexión e intentá nuevamente.</p>
          <button type="button" onClick={() => revalidarSesion().catch(() => {})} className="mt-6 rounded-xl bg-blue-700 px-5 py-3 text-sm font-medium text-white hover:bg-blue-800">
            Volver a intentar
          </button>
        </section>
      ) : (
        <p className="text-sm font-medium text-slate-600">Iniciando SES Central...</p>
      )}
    </main>
  )
}
