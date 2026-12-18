import { accionMantenimiento } from '../../services/adminService.js'
import SESButton from '../ui/actions/SESButton.jsx'

// Los controles de mantenimiento de una empresa (documento 10, sección 19), los mismos en la tabla de mantenimiento y en el circuito de distribución.
export default function AccionesMantenimiento({ empresa, aviso, ocupado, ejecutar, pedirConfirmacion }) {
  const { empresaId, razonSocial, estado, peticiones } = empresa
  const boton = (texto, accion, props = {}) => (
    <SESButton size="sm" variant="secondary" disabled={ocupado} onClick={accion} {...props}>{texto}</SESButton>
  )
  // La instancia de la empresa no responde: no hay estado ni acciones hasta que vuelva.
  if (estado === 'NO_DISPONIBLE') return null
  if (estado === 'NINGUNO') {
    return empresa.activa ? boton('Anunciar', () => ejecutar(() => accionMantenimiento(empresaId, 'anunciar', { avisoMinutos: aviso })), { title: 'Avisa a sus usuarios; al vencer el plazo se bloquea el ingreso' }) : null
  }
  if (estado === 'LISTO') {
    return boton('Habilitar', () => pedirConfirmacion({
      titulo: 'Habilitar empresa',
      mensaje: `¿Habilitar ${razonSocial}? Se cerrarán las sesiones de sus usuarios y se liberarán las facturas que hayan quedado tomadas.`,
      accion: () => accionMantenimiento(empresaId, 'habilitar'),
    }), { title: 'Termina el mantenimiento y vuelve a permitir el ingreso' })
  }
  return (
    <>
      {estado === 'BLOQUEADO' && boton('Confirmar', () => ejecutar(() => accionMantenimiento(empresaId, 'confirmar')), { disabled: ocupado || peticiones.length > 0, title: 'Confirma que la empresa está disponible para el mantenimiento' })}
      {!empresa.trasladoIniciado && boton('Cancelar', () => ejecutar(() => accionMantenimiento(empresaId, 'cancelar')), { title: 'Anula el mantenimiento anunciado' })}
    </>
  )
}
