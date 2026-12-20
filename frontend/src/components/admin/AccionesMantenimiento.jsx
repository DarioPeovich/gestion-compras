import { accionMantenimiento } from '../../services/adminService.js'
import SESButton from '../ui/actions/SESButton.jsx'

// Los controles de mantenimiento de una empresa (documento 10, sección 19), en «Mantenimiento por empresa»: detener y rehabilitar temporalmente a una
// empresa por motivos ajenos a una actualización de versión (ésta tiene sus propias acciones en el asistente: AccionesActualizacion).
export default function AccionesMantenimiento({ empresa, aviso, ocupado, ejecutar, pedirConfirmacion }) {
  const { empresaId, razonSocial, estado, peticiones } = empresa
  const boton = (texto, accion, props = {}) => (
    <SESButton size="sm" variant="secondary" disabled={ocupado} onClick={accion} {...props}>{texto}</SESButton>
  )
  // La instancia de la empresa no responde: no hay estado ni acciones hasta que vuelva.
  if (estado === 'NO_DISPONIBLE') return null
  if (estado === 'NINGUNO') {
    return empresa.activa ? boton('Anunciar mantenimiento', () => ejecutar(() => accionMantenimiento(empresaId, 'anunciar', { avisoMinutos: aviso })), { title: 'Avisa a sus usuarios que la empresa va a detenerse temporalmente; al vencer el plazo se bloquea el ingreso' }) : null
  }
  if (estado === 'LISTO') {
    return boton('Habilitar', () => pedirConfirmacion({
      tipo: 'habilitar', // lo usa el panel de restauración para cerrarse al habilitar; el resto lo ignora
      titulo: 'Habilitar empresa',
      mensaje: `¿Habilitar ${razonSocial}? Termina el mantenimiento: se cerrarán las sesiones de sus usuarios, se liberarán las facturas que hayan quedado tomadas y la empresa vuelve a operar.`,
      accion: () => accionMantenimiento(empresaId, 'habilitar'),
    }), { title: 'Termina el mantenimiento y vuelve a permitir el ingreso' })
  }
  return (
    <>
      {estado === 'BLOQUEADO' && boton('Confirmar', () => ejecutar(() => accionMantenimiento(empresaId, 'confirmar')), { disabled: ocupado || peticiones.length > 0, title: 'Confirma que no quedan operaciones en curso: la empresa queda lista para el mantenimiento' })}
      {!empresa.trasladoIniciado && boton('Cancelar', () => ejecutar(() => accionMantenimiento(empresaId, 'cancelar')), { title: 'Anula el mantenimiento anunciado: la empresa sigue operando' })}
    </>
  )
}
