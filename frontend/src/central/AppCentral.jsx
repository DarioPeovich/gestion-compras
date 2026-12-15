import AdminPage from '../components/admin/AdminPage.jsx'
import LoginPage from '../components/auth/LoginPage.jsx'
import { ESTADOS_AUTH, useAuth } from '../context/AuthContext.jsx'

// SES Central: el mismo ingreso y la misma administración del Supervisor que usa SES Compras, servidos por un proceso propio.
export default function AppCentral() {
  const { estado, usuario, cerrarSesion, revalidarSesion } = useAuth()

  if (estado === ESTADOS_AUTH.NO_AUTENTICADO) return <LoginPage />
  if (estado === ESTADOS_AUTH.AUTENTICADO && usuario?.rol === 'ADMIN_SES') {
    return <AdminPage usuario={usuario} onCerrarSesion={cerrarSesion} />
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
