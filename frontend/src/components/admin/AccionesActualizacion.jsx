import { accionMantenimiento } from '../../services/adminService.js'
import SESButton from '../ui/actions/SESButton.jsx'

// Las acciones de cada empresa dentro del asistente de actualización (documento 10, sección 21.6). Son las mismas operaciones de mantenimiento de
// siempre (anunciar, confirmar, habilitar, cancelar), con el nombre que corresponde al estado real de la empresa en este procedimiento. Una empresa
// ya actualizada y operando no tiene acciones. Las reglas siguen en el servidor.
//
// «Cancelar actualización» sólo deshace lo anterior a migrar: anula el aviso o habilita la empresa con su versión actual. No cancela el
// procedimiento completo ni restaura ningún respaldo.
// «Confirmar para actualizar» en verde con el SESButton existente (sin variante verde en el Design System): sólo presentación.
const VERDE = 'border-emerald-600 bg-emerald-600 text-white hover:border-emerald-700 hover:bg-emerald-700 focus:ring-emerald-100'

export default function AccionesActualizacion({ empresa, aviso, ocupado, ejecutar, pedirConfirmacion, actualizar, permiteActualizar }) {
  const { mantenimiento: fila, enPiloto, razonSocial } = empresa
  const { empresaId, estado, peticiones, trasladoIniciado } = fila
  const boton = (texto, accion, props = {}) => (
    <SESButton size="sm" variant="secondary" disabled={ocupado} onClick={accion} {...props}>{texto}</SESButton>
  )
  const cancelar = (mensaje, accion, title) => boton('Cancelar actualización', () => pedirConfirmacion({
    titulo: `Cancelar la actualización de ${razonSocial}`,
    mensaje: `${mensaje} No se modifica su base ni se restaura ningún respaldo, y el resto del procedimiento no se cancela.`,
    accion,
  }), { title, variant: 'danger' })

  // La instancia de la empresa no responde: no hay estado ni acciones hasta que vuelva.
  if (estado === 'NO_DISPONIBLE') return null
  if (estado === 'NINGUNO') {
    if (enPiloto || !empresa.activa) return null
    return boton('Anunciar actualización', () => ejecutar(() => accionMantenimiento(empresaId, 'anunciar', { avisoMinutos: aviso })), {
      title: 'Avisa a sus usuarios que la empresa se va a actualizar; al vencer el plazo se bloquea el ingreso hasta habilitarla',
    })
  }
  if (estado === 'AVISO') {
    return cancelar(`¿Cancelar la actualización de ${razonSocial}? Se anula el aviso y la empresa sigue operando con su versión actual.`, () => accionMantenimiento(empresaId, 'cancelar'), 'Anula el aviso: la empresa sigue operando con su versión actual')
  }
  if (estado === 'LISTO') {
    if (enPiloto) {
      return boton('Habilitar empresa', () => pedirConfirmacion({
        titulo: 'Habilitar empresa',
        mensaje: `¿Habilitar ${razonSocial}? Ya está actualizada: sus usuarios vuelven a ingresar y operan con la versión nueva. Se cerrarán las sesiones abiertas y se liberarán las facturas que hayan quedado tomadas.`,
        accion: () => accionMantenimiento(empresaId, 'habilitar'),
      }), { title: 'Permite el ingreso de sus usuarios, ahora con la versión nueva' })
    }
    return (
      <>
        {permiteActualizar && boton('Actualizar', () => actualizar([empresa]), { variant: 'primary', title: 'Respalda la base de la empresa, la migra a la versión nueva y la verifica; queda bloqueada hasta habilitarla' })}
        {cancelar(`¿Cancelar la actualización de ${razonSocial}? La empresa se habilita con su versión actual: sus usuarios vuelven a ingresar sin cambios.`, () => accionMantenimiento(empresaId, 'habilitar'), 'Habilita la empresa con su versión actual, sin actualizarla')}
      </>
    )
  }
  return (
    <>
      {estado === 'BLOQUEADO' && boton('Confirmar para actualizar', () => ejecutar(() => accionMantenimiento(empresaId, 'confirmar')), {
        variant: 'secondary',
        className: VERDE,
        disabled: ocupado || peticiones.length > 0,
        title: peticiones.length > 0 ? 'Hay operaciones en curso: esperar a que terminen' : 'Confirma que no quedan operaciones en curso: la empresa queda lista para actualizarse',
      })}
      {!trasladoIniciado && cancelar(`¿Cancelar la actualización de ${razonSocial}? Se desbloquea la empresa y sigue operando con su versión actual.`, () => accionMantenimiento(empresaId, 'cancelar'), 'Desbloquea la empresa: sigue con su versión actual')}
    </>
  )
}
