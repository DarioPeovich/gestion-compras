import { useState } from 'react'

import SESButton from '../ui/actions/SESButton.jsx'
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
}) {
  const editando = Boolean(usuario)
  const [campos, setCampos] = useState(() => ({
    login: usuario?.login ?? '',
    password: '',
    empresaId: usuario?.empresaId ?? '',
    rol: usuario?.rol ?? 'ADMIN_EMPRESA',
  }))
  const [errores, setErrores] = useState({})

  const empresasDisponibles = empresas.filter((empresa) =>
    empresa.activa || empresa.id === usuario?.empresaId,
  )

  const cambiarCampo = (nombre) => (event) => {
    setCampos((actuales) => ({ ...actuales, [nombre]: event.target.value }))
    setErrores((actuales) => ({ ...actuales, [nombre]: undefined }))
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

    if (Object.keys(siguientesErrores).length > 0) {
      setErrores(siguientesErrores)
      return
    }

    const datos = {
      login: campos.login.trim(),
      rol: campos.rol,
    }
    if (incluirEmpresa) datos.empresaId = campos.empresaId
    if (!editando) datos.password = campos.password
    onGuardar(datos)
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
