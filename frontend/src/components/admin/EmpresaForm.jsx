import { useState } from 'react'

import SESButton from '../ui/actions/SESButton.jsx'
import SESField from '../ui/forms/SESField.jsx'
import SESInput from '../ui/forms/SESInput.jsx'

const CAMPOS_INICIALES = {
  razonSocial: '',
  cuit: '',
  postgresDatabase: '',
  windevApiUrl: '',
}

export default function EmpresaForm({ empresa, guardando, onCancelar, onGuardar }) {
  const [campos, setCampos] = useState(() => empresa ? {
    razonSocial: empresa.razonSocial ?? '',
    cuit: empresa.cuit ?? '',
    postgresDatabase: empresa.postgresDatabase ?? '',
    windevApiUrl: empresa.windevApiUrl ?? '',
  } : CAMPOS_INICIALES)
  const [errores, setErrores] = useState({})

  const cambiarCampo = (nombre) => (event) => {
    setCampos((actuales) => ({ ...actuales, [nombre]: event.target.value }))
    setErrores((actuales) => ({ ...actuales, [nombre]: undefined }))
  }

  const enviar = (event) => {
    event.preventDefault()
    if (guardando) return

    const siguientesErrores = Object.fromEntries(
      Object.entries(campos)
        .filter(([, valor]) => !valor.trim())
        .map(([nombre]) => [nombre, 'Este campo es obligatorio.']),
    )

    if (Object.keys(siguientesErrores).length > 0) {
      setErrores(siguientesErrores)
      return
    }

    onGuardar(Object.fromEntries(
      Object.entries(campos).map(([nombre, valor]) => [nombre, valor.trim()]),
    ))
  }

  return (
    <form onSubmit={enviar} noValidate className="grid gap-5 md:grid-cols-2">
      <SESField label="Razón social" required error={errores.razonSocial}>
        <SESInput
          value={campos.razonSocial}
          onChange={cambiarCampo('razonSocial')}
          error={Boolean(errores.razonSocial)}
          disabled={guardando}
          autoFocus
        />
      </SESField>
      <SESField label="CUIT" required error={errores.cuit}>
        <SESInput
          value={campos.cuit}
          onChange={cambiarCampo('cuit')}
          error={Boolean(errores.cuit)}
          disabled={guardando}
          inputMode="numeric"
        />
      </SESField>
      <SESField label="Base PostgreSQL" required error={errores.postgresDatabase}>
        <SESInput
          value={campos.postgresDatabase}
          onChange={cambiarCampo('postgresDatabase')}
          error={Boolean(errores.postgresDatabase)}
          disabled={guardando}
        />
      </SESField>
      <SESField label="URL WinDev" required error={errores.windevApiUrl}>
        <SESInput
          value={campos.windevApiUrl}
          onChange={cambiarCampo('windevApiUrl')}
          error={Boolean(errores.windevApiUrl)}
          disabled={guardando}
          type="url"
        />
      </SESField>
      <div className="flex flex-col-reverse gap-2 md:col-span-2 sm:flex-row sm:justify-end">
        <SESButton variant="secondary" onClick={onCancelar} disabled={guardando}>
          Cancelar
        </SESButton>
        <SESButton type="submit" disabled={guardando}>
          {guardando ? 'Guardando…' : empresa ? 'Guardar cambios' : 'Crear empresa'}
        </SESButton>
      </div>
    </form>
  )
}
