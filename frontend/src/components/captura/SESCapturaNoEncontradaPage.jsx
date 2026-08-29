import { Link } from 'react-router-dom'

export default function SESCapturaNoEncontradaPage() {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8">
      <p className="text-sm font-semibold uppercase tracking-[0.16em] text-blue-700">SES Captura</p>
      <h2 className="mt-2 text-2xl font-bold text-slate-900">Página no encontrada</h2>
      <p className="mt-2 text-sm text-slate-600">
        La pantalla de captura solicitada no existe.
      </p>
      <Link
        to="/captura"
        className="mt-6 inline-flex min-h-11 items-center justify-center rounded-xl border border-blue-700 bg-blue-700 px-4 text-sm font-medium text-white transition hover:bg-blue-800"
      >
        Volver a SES Captura
      </Link>
    </section>
  )
}
