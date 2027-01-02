// Búsqueda por razón social o CUIT sobre el maestro local: no sincroniza y admite inactivos con historial.
import { useEffect, useState } from 'react'

import { buscarProveedoresCuentaCorriente } from '../../services/cuentaCorrienteService.js'
import SESField from '../ui/forms/SESField.jsx'
import SESSearchBox from '../ui/forms/SESSearchBox.jsx'

const MINIMO = 2

export default function BuscadorProveedorLocal({ nombre, onElegir, onLimpiar }) {
  // `escrito` es null mientras se muestra el proveedor elegido.
  const [escrito, setEscrito] = useState(null)
  const [respuesta, setRespuesta] = useState(null)
  const termino = (escrito ?? '').trim()

  useEffect(() => {
    if (termino.length < MINIMO) return undefined
    const control = new AbortController()
    const espera = setTimeout(() => {
      buscarProveedoresCuentaCorriente(termino, { signal: control.signal })
        .then((filas) => { if (!control.signal.aborted) setRespuesta({ termino, filas }) })
        .catch(() => { if (!control.signal.aborted) setRespuesta({ termino, error: true }) })
    }, 300)
    return () => { clearTimeout(espera); control.abort() }
  }, [termino])

  const vigente = termino.length >= MINIMO && respuesta?.termino === termino ? respuesta : null
  const elegir = (proveedor) => {
    setEscrito(null)
    onElegir(proveedor)
  }

  return (
    <SESField label="Proveedor" className="relative w-full max-w-xl">
      <SESSearchBox
        aria-label="Proveedor"
        placeholder="Buscar por razón social o CUIT"
        value={escrito ?? nombre}
        onChange={(e) => {
          setEscrito(e.target.value)
          if (!e.target.value) onLimpiar()
        }}
      />
      {vigente?.error && <p role="alert" className="text-sm text-red-700">No se pudo buscar proveedores.</p>}
      {vigente?.filas?.length === 0 && <p role="status" className="text-sm text-slate-600">No hay proveedores que coincidan.</p>}
      {vigente?.filas?.length > 0 && (
        <ul className="absolute top-full z-10 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
          {vigente.filas.map((p) => (
            <li key={p.id}>
              <button type="button" className="w-full px-4 py-2 text-left text-sm hover:bg-slate-50" onClick={() => elegir(p)}>
                {[p.razon_social, p.cuit, p.activo === false ? 'Inactivo' : null].filter(Boolean).join(' · ')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </SESField>
  )
}
