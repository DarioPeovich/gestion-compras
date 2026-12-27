import { useEffect, useId } from 'react'

export default function VentanaAplicacion({ titulo, onCerrar, ocupado, children, acciones }) {
  const idTitulo = useId()
  useEffect(() => {
    const alPulsar = (evento) => { if (evento.key === 'Escape' && !ocupado) onCerrar() }
    window.addEventListener('keydown', alPulsar)
    return () => window.removeEventListener('keydown', alPulsar)
  }, [ocupado, onCerrar])

  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-950/45 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby={idTitulo} className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <h2 id={idTitulo} className="border-b border-slate-200 px-6 py-4 text-xl font-semibold text-slate-900">{titulo}</h2>
        <div className="min-h-0 space-y-4 overflow-y-auto px-6 py-4">{children}</div>
        <div className="flex flex-col-reverse gap-2 border-t border-slate-200 px-6 py-4 sm:flex-row sm:justify-end">{acciones}</div>
      </div>
    </div>
  )
}
