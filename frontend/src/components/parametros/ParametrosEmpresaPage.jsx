import { useMemo } from 'react'

import { crearClienteParametrosEmpresa } from '../../services/parametrosService.js'
import PanelParametros from './PanelParametros.jsx'

// ADMIN_EMPRESA: parámetros autorizados de su propia empresa (el backend filtra por nivel de acceso).
export default function ParametrosEmpresaPage() {
  const cliente = useMemo(() => crearClienteParametrosEmpresa(), [])
  return (
    <PanelParametros
      cliente={cliente}
      titulo="Parámetros"
      subtitulo="Configurá el comportamiento de SES Compras para tu empresa. Los cambios se aplican al guardar."
    />
  )
}
