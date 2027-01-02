// Paginación en pantalla de las dos pestañas de Cuenta Corriente: los saldos ya vienen calculados sobre todo el resultado.
import SESButton from '../ui/actions/SESButton.jsx'

export default function Paginacion({ actual, paginas, onPagina }) {
  if (paginas <= 1) return null
  return (
    <div className="mt-3 flex items-center justify-end gap-3 text-sm text-slate-600">
      <SESButton variant="secondary" disabled={actual === 1} onClick={() => onPagina(actual - 1)}>Anterior</SESButton>
      <span>Página {actual} de {paginas}</span>
      <SESButton variant="secondary" disabled={actual === paginas} onClick={() => onPagina(actual + 1)}>Siguiente</SESButton>
    </div>
  )
}
