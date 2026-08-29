import { Building2 } from 'lucide-react'
import { Link } from 'react-router-dom'

export default function SESCapturaSinEmpresaPage() {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
        <Building2 size={26} />
      </span>
      <h2 className="mt-5 text-xl font-semibold text-slate-900">Se requiere una empresa</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
        Esta función requiere un usuario asociado a una empresa. Supervisor no tiene una empresa operativa.
      </p>
      <Link
        to="/"
        className="mt-6 inline-flex min-h-11 items-center justify-center rounded-xl border border-blue-700 bg-blue-700 px-4 text-sm font-medium text-white transition hover:bg-blue-800"
      >
        Volver a Administración
      </Link>
    </section>
  )
}
