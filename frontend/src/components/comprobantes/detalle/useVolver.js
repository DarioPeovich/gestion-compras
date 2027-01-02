// Regreso desde un detalle: al listado de Comprobantes o a la pantalla que lo abrió. Se conserva al navegar entre detalles relacionados.
import { useLocation, useNavigate } from 'react-router-dom'

export default function useVolver() {
  const navigate = useNavigate()
  const { state } = useLocation()
  return {
    volver: () => navigate(state?.volverA ?? '/comprobantes'),
    rotulo: state?.volverA ? 'Volver a Cuenta Corriente' : undefined,
    abrir: (ruta) => navigate(ruta, { state }),
  }
}
