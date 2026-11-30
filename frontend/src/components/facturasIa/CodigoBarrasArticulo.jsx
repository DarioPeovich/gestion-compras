import { useState } from 'react'

import SESButton from '../ui/actions/SESButton'

// Código de barras del artículo SES de un renglón (`vista` la decide `vistaCodigoBarras`). Admite teclado o lector convencional, que termina con
// Enter. Sin foco automático (el lector no debe escribir en un renglón que el operador no eligió) y sin `maxLength` (cortaría en silencio una
// lectura larga y se guardaría un código distinto): la longitud se valida y se informa.
export default function CodigoBarrasArticulo({ vista, numeroLinea, deshabilitado, estado, onGuardar }) {
  const [codigo, setCodigo] = useState('')
  if (vista == null) return null
  const error = estado?.error ?? ''
  const guardando = estado?.guardando === true
  const enviar = (evento) => {
    evento.preventDefault()
    if (!deshabilitado && !guardando) onGuardar(codigo)
  }
  return (
    <div data-codigo-barras-renglon={numeroLinea}>
      {vista.tipo === 'CODIGO' ? (
        <p className="truncate text-[11px] text-slate-500">Código de barras: {vista.codigo}</p>
      ) : (
        <form className="mt-1 flex flex-wrap items-center gap-2" onSubmit={enviar}>
          <label className="flex items-center gap-2 text-[11px] text-slate-600">
            Código de barras
            <input
              type="text"
              value={codigo}
              onChange={(evento) => setCodigo(evento.target.value)}
              disabled={deshabilitado}
              readOnly={guardando}
              autoComplete="off"
              className="w-32 rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-50"
            />
          </label>
          <SESButton type="submit" variant="secondary" size="sm" disabled={deshabilitado || guardando || codigo.trim() === ''}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </SESButton>
        </form>
      )}
      {error && <p className="text-[11px] text-red-700" role="alert">{error}</p>}
    </div>
  )
}
