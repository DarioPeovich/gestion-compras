import { useEffect, useState } from 'react'

import SESButton from '../ui/actions/SESButton.jsx'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog.jsx'
import SESField from '../ui/forms/SESField.jsx'
import SESInput from '../ui/forms/SESInput.jsx'
import SESSelect from '../ui/forms/SESSelect.jsx'

const ROLES = [
  { value: 'ADMIN_EMPRESA', label: 'Administrador' },
  { value: 'USUARIO', label: 'Usuario' },
]

export default function UsuarioForm({
  usuario,
  empresas = [],
  incluirEmpresa = true,
  bloquearRolAdministrador = false,
  guardando,
  onCancelar,
  onGuardar,
  cargarUsuariosWinDev,
}) {
  const editando = Boolean(usuario)
  const [campos, setCampos] = useState(() => ({
    login: usuario?.login ?? '',
    password: '',
    empresaId: usuario?.empresaId ?? '',
    rol: usuario?.rol ?? 'ADMIN_EMPRESA',
  }))
  const [errores, setErrores] = useState({})
  const vinculoActual = usuario?.windevUserId ?? null
  const [windevUserId, setWindevUserId] = useState(() => String(vinculoActual ?? ''))
  const [windev, setWindev] = useState({ clave: null, usuarios: [], error: '' })
  const [cambioPendiente, setCambioPendiente] = useState(null)

  // Usuarios WinDev de la empresa del formulario ('' mientras no se haya elegido una).
  const claveWinDev = incluirEmpresa ? campos.empresaId : 'actual'
  const cargandoWinDev = Boolean(claveWinDev) && windev.clave !== claveWinDev
  const usuariosWinDev = windev.clave === claveWinDev ? windev.usuarios : []

  useEffect(() => {
    if (!claveWinDev) return undefined
    let vigente = true
    cargarUsuariosWinDev(claveWinDev)
      .then((usuarios) => { if (vigente) setWindev({ clave: claveWinDev, usuarios, error: '' }) })
      .catch((error) => {
        if (vigente) setWindev({ clave: claveWinDev, usuarios: [], error: error.message })
      })
    return () => { vigente = false }
  }, [claveWinDev, cargarUsuariosWinDev])

  const empresasDisponibles = empresas.filter((empresa) =>
    empresa.activa || empresa.id === usuario?.empresaId,
  )

  const cambiarCampo = (nombre) => (event) => {
    setCampos((actuales) => ({ ...actuales, [nombre]: event.target.value }))
    setErrores((actuales) => ({ ...actuales, [nombre]: undefined }))
    if (nombre === 'empresaId') setWindevUserId('')
  }

  const enviar = (event) => {
    event.preventDefault()
    if (guardando) return

    const siguientesErrores = {}
    if (!campos.login.trim()) siguientesErrores.login = 'Este campo es obligatorio.'
    if (incluirEmpresa && !campos.empresaId) siguientesErrores.empresaId = 'Seleccioná una empresa.'
    if (!campos.rol) siguientesErrores.rol = 'Seleccioná un rol.'
    if (!editando && !campos.password) siguientesErrores.password = 'Este campo es obligatorio.'
    if (!editando && campos.password && campos.password.length < 8) {
      siguientesErrores.password = 'La contraseña debe tener al menos 8 caracteres.'
    }

    if (!editando && !windevUserId) siguientesErrores.windevUserId = 'Seleccioná un usuario WinDev.'

    if (Object.keys(siguientesErrores).length > 0) {
      setErrores(siguientesErrores)
      return
    }

    const datos = {
      login: campos.login.trim(),
      rol: campos.rol,
    }
    if (incluirEmpresa) datos.empresaId = campos.empresaId
    if (!editando) {
      onGuardar({ ...datos, password: campos.password, windevUserId: Number(windevUserId) })
      return
    }
    const nuevoVinculo = windevUserId && Number(windevUserId) !== vinculoActual
      ? Number(windevUserId)
      : null
    if (nuevoVinculo && vinculoActual) setCambioPendiente({ datos, nuevoVinculo })
    else onGuardar(datos, nuevoVinculo)
  }

  const confirmarCambio = () => {
    const { datos, nuevoVinculo } = cambioPendiente
    setCambioPendiente(null)
    onGuardar(datos, nuevoVinculo)
  }

  return (
    <form onSubmit={enviar} noValidate className="grid gap-5 md:grid-cols-2">
      <SESField label="Login" required error={errores.login}>
        <SESInput
          value={campos.login}
          onChange={cambiarCampo('login')}
          error={Boolean(errores.login)}
          disabled={guardando}
          autoFocus
          autoComplete="off"
        />
      </SESField>

      {!editando && (
        <SESField
          label="Contraseña"
          required
          hint="Mínimo 8 caracteres."
          error={errores.password}
        >
          <SESInput
            type="password"
            value={campos.password}
            onChange={cambiarCampo('password')}
            error={Boolean(errores.password)}
            disabled={guardando}
            autoComplete="new-password"
          />
        </SESField>
      )}

      {incluirEmpresa && (
        <SESField label="Empresa" required error={errores.empresaId}>
          <SESSelect
            value={campos.empresaId}
            onChange={cambiarCampo('empresaId')}
            error={Boolean(errores.empresaId)}
            disabled={guardando}
          >
            <option value="">Seleccionar empresa</option>
            {empresasDisponibles.map((empresa) => (
              <option key={empresa.id} value={empresa.id}>
                {empresa.razonSocial}{empresa.activa ? '' : ' (inactiva)'}
              </option>
            ))}
          </SESSelect>
        </SESField>
      )}

      <SESField label="Rol" required error={errores.rol}>
        <SESSelect
          value={campos.rol}
          onChange={cambiarCampo('rol')}
          error={Boolean(errores.rol)}
          disabled={guardando || bloquearRolAdministrador}
        >
          {ROLES.filter((rol) => !bloquearRolAdministrador || rol.value === 'ADMIN_EMPRESA').map((rol) => (
            <option key={rol.value} value={rol.value}>{rol.label}</option>
          ))}
        </SESSelect>
      </SESField>

      <SESField
        label="Usuario WinDev"
        required={!editando}
        hint={bloquearRolAdministrador && vinculoActual
          ? 'Tu propio vínculo debe cambiarlo otro administrador.'
          : cargandoWinDev ? 'Consultando WinDev…' : undefined}
        error={errores.windevUserId || windev.error || undefined}
      >
        <SESSelect
          value={windevUserId}
          onChange={(event) => {
            setWindevUserId(event.target.value)
            setErrores((actuales) => ({ ...actuales, windevUserId: undefined }))
          }}
          error={Boolean(errores.windevUserId)}
          disabled={guardando || cargandoWinDev || Boolean(bloquearRolAdministrador && vinculoActual)}
        >
          <option value="">{editando ? 'Sin vínculo' : 'Seleccionar usuario WinDev'}</option>
          {vinculoActual && !usuariosWinDev.some((item) => item.userId === vinculoActual) && (
            <option value={vinculoActual}>Usuario n.º {vinculoActual}</option>
          )}
          {usuariosWinDev.map((item) => {
            const ocupado = Boolean(item.vinculadoA) && item.vinculadoA !== usuario?.id
            return (
              <option key={item.userId} value={item.userId} disabled={ocupado}>
                {[item.apellido, item.nombre].filter(Boolean).join(', ') || item.login}
                {` (${item.login})`}{ocupado ? ' — ocupado' : ''}
              </option>
            )
          })}
        </SESSelect>
      </SESField>

      <SESConfirmDialog
        open={cambioPendiente !== null}
        title="Cambiar el usuario WinDev"
        message="Se cerrarán las sesiones abiertas de este usuario. Si el cambio no se completa, quedará inactivo hasta que lo vincules y actives. Las operaciones ya registradas no cambian."
        confirmLabel="Cambiar vínculo"
        variant="danger"
        onConfirm={confirmarCambio}
        onCancel={() => setCambioPendiente(null)}
      />

      <div className="flex flex-col-reverse gap-2 md:col-span-2 sm:flex-row sm:justify-end">
        <SESButton variant="secondary" onClick={onCancelar} disabled={guardando}>
          Cancelar
        </SESButton>
        <SESButton type="submit" disabled={guardando}>
          {guardando ? 'Guardando…' : editando ? 'Guardar cambios' : 'Crear usuario'}
        </SESButton>
      </div>
    </form>
  )
}
