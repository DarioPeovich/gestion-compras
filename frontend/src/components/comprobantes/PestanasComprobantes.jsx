import { NavLink } from 'react-router-dom'

// Cada pestaña es una ruta: volver desde una consulta individual regresa a la pestaña de origen.
const PESTANAS = [['/comprobantes', 'Facturas y notas'], ['/comprobantes/remitos', 'Remitos']]

export default function PestanasComprobantes() {
  return (
    <nav aria-label="Tipo de registración" className="mb-5 flex gap-1 border-b border-slate-200">
      {PESTANAS.map(([ruta, etiqueta]) => (
        <NavLink
          key={ruta}
          to={ruta}
          end
          className={({ isActive }) => `-mb-px border-b-2 px-4 py-2 text-sm font-semibold ${isActive ? 'border-blue-700 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
        >
          {etiqueta}
        </NavLink>
      ))}
    </nav>
  )
}
