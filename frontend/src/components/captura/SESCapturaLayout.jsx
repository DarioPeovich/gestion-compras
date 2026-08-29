import { Building2, LogOut, UserRound } from 'lucide-react'
import { useState } from 'react'

import { useAuth } from '../../context/AuthContext.jsx'
import SESButton from '../ui/actions/SESButton.jsx'
import useSESToast from '../ui/feedback/useSESToast.js'

export default function SESCapturaLayout({ children }) {
  const { empresa, usuario, cerrarSesion } = useAuth()
  const { showToast } = useSESToast()
  const [cerrandoSesion, setCerrandoSesion] = useState(false)

  const manejarCerrarSesion = async () => {
    if (cerrandoSesion) return

    setCerrandoSesion(true)
    try {
      await cerrarSesion()
    } catch {
      showToast({
        type: 'error',
        message: 'No se pudo cerrar la sesión. Intentá nuevamente.',
      })
      setCerrandoSesion(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white shadow-sm">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-5 sm:px-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-blue-700">SES ERP</p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight">SES Captura</h1>
            </div>
            <SESButton
              variant="secondary"
              size="sm"
              icon={LogOut}
              onClick={manejarCerrarSesion}
              disabled={cerrandoSesion}
            >
              {cerrandoSesion ? 'Cerrando…' : 'Cerrar sesión'}
            </SESButton>
          </div>

          <div className="flex flex-col gap-2 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700 sm:flex-row sm:items-center sm:gap-6">
            <span className="flex min-w-0 items-center gap-2">
              <Building2 className="h-4 w-4 shrink-0 text-slate-500" />
              <span className="truncate font-medium">
                {empresa?.razonSocial ?? 'Sin empresa operativa'}
              </span>
            </span>
            <span className="flex min-w-0 items-center gap-2">
              <UserRound className="h-4 w-4 shrink-0 text-slate-500" />
              <span className="truncate">{usuario.login}</span>
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
        {children}
      </main>
    </div>
  )
}
