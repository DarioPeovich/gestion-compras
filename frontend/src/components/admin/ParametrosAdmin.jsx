import { SlidersHorizontal } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { listarEmpresas } from '../../services/adminService.js'
import { crearClienteParametrosAdminSes } from '../../services/parametrosService.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESField from '../ui/forms/SESField.jsx'
import SESSelect from '../ui/forms/SESSelect.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import PanelParametros from '../parametros/PanelParametros.jsx'

// ADMIN_SES: elige la empresa y administra TODOS sus parámetros. El acceso a la base de la empresa lo resuelve el backend sólo para esta ruta.
export default function ParametrosAdmin() {
  const [empresas, setEmpresas] = useState([])
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState('')
  const [empresaId, setEmpresaId] = useState('')
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    let vigente = true
    listarEmpresas()
      .then((resultado) => { if (vigente) { setEmpresas(resultado); setErrorCarga('') } })
      .catch(() => { if (vigente) setErrorCarga('No fue posible cargar las empresas.') })
      .finally(() => { if (vigente) setCargando(false) })
    return () => { vigente = false }
  }, [intento])

  const empresaSeleccionada = empresas.find((empresa) => empresa.id === empresaId) ?? null
  const cliente = useMemo(() => (empresaId ? crearClienteParametrosAdminSes(empresaId) : null), [empresaId])

  return (
    <>
      <SESSection
        className="mb-6"
        title="Parámetros por empresa"
        subtitle="Elegí la empresa para ver y modificar todos sus parámetros, incluidos los exclusivos del Supervisor."
        icon={SlidersHorizontal}
      >
        {cargando && <p className="text-sm text-slate-500">Cargando empresas…</p>}
        {!cargando && errorCarga && (
          <div role="alert">
            <p className="text-sm text-red-700">{errorCarga}</p>
            <SESButton className="mt-3" variant="secondary" onClick={() => { setCargando(true); setIntento((n) => n + 1) }}>Volver a intentar</SESButton>
          </div>
        )}
        {!cargando && !errorCarga && empresas.length === 0 && <p className="text-sm text-slate-500">No hay empresas registradas.</p>}
        {!cargando && !errorCarga && empresas.length > 0 && (
          <SESField label="Empresa" hint="Las empresas inactivas no se pueden administrar por ahora.">
            <SESSelect aria-label="Empresa" value={empresaId} onChange={(evento) => setEmpresaId(evento.target.value)}>
              <option value="">Elegí una empresa</option>
              {empresas.map((empresa) => (
                <option key={empresa.id} value={empresa.id} disabled={!empresa.activa}>
                  {empresa.razonSocial}{empresa.activa ? '' : ' (inactiva)'}
                </option>
              ))}
            </SESSelect>
          </SESField>
        )}
      </SESSection>

      {cliente && (
        <PanelParametros
          key={empresaId}
          cliente={cliente}
          titulo={`Parámetros de ${empresaSeleccionada?.razonSocial ?? 'la empresa'}`}
          subtitulo="Los cambios se aplican al guardar y rigen para esa empresa."
          mostrarNivel
        />
      )}
    </>
  )
}
