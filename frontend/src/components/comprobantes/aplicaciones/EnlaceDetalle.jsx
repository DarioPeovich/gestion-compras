// Enlace a otro detalle. Sin destino, o si es el que se está viendo, queda como texto.
export default function EnlaceDetalle({ ruta, actual, onAbrir, children }) {
  if (!ruta || ruta === actual) return <span>{children}</span>
  return (
    <button type="button" className="text-left font-medium text-blue-700 hover:underline" onClick={() => onAbrir(ruta)}>{children}</button>
  )
}
