import { Archive, Building2, LogOut, Pencil, Plus, Power, Rocket, Server, SlidersHorizontal, Users, Wrench } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import {
  actualizarEmpresa,
  cambiarEstadoEmpresa,
  crearEmpresa,
  listarEmpresas,
  obtenerEmpresa,
} from '../../services/adminService.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESTable from '../ui/data/SESTable.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog.jsx'
import useSESToast from '../ui/feedback/useSESToast.js'
import SESPage from '../ui/layout/SESPage.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import ActualizacionAdmin from './ActualizacionAdmin.jsx'
import ActualizacionCentral from './ActualizacionCentral.jsx'
import EmpresaForm from './EmpresaForm.jsx'
import MantenimientoAdmin from './MantenimientoAdmin.jsx'
import ParametrosAdmin from './ParametrosAdmin.jsx'
import RespaldosAdmin from './RespaldosAdmin.jsx'
import UsuariosAdmin from './UsuariosAdmin.jsx'

const mensajeOperacion = (error, fallback) => {
  if (error?.status === 400 || error?.status === 409) return error.message
  return fallback
}

// «conVersiones»: sólo SES Central consulta versiones e infraestructura; la pantalla de una instancia comercial no tiene esa consulta.
export default function AdminPage({ usuario, onCerrarSesion, conVersiones = false }) {
  const { showToast } = useSESToast()
  const [seccion, setSeccion] = useState('empresas')
  const [empresas, setEmpresas] = useState([])
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState('')
  const [formulario, setFormulario] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const [empresaEstado, setEmpresaEstado] = useState(null)
  const [cambiandoEstado, setCambiandoEstado] = useState(false)
  const [cerrando, setCerrando] = useState(false)

  const cargarEmpresas = useCallback(async () => {
    setCargando(true)
    setErrorCarga('')
    try {
      setEmpresas(await listarEmpresas())
    } catch {
      setErrorCarga('No fue posible cargar las empresas.')
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    let vigente = true
    listarEmpresas()
      .then((resultado) => {
        if (vigente) setEmpresas(resultado)
      })
      .catch(() => {
        if (vigente) setErrorCarga('No fue posible cargar las empresas.')
      })
      .finally(() => {
        if (vigente) setCargando(false)
      })
    return () => { vigente = false }
  }, [])

  const editar = async (empresa) => {
    try {
      setFormulario({ modo: 'editar', empresa: await obtenerEmpresa(empresa.id) })
    } catch (error) {
      showToast({
        type: 'error',
        message: mensajeOperacion(error, 'No fue posible obtener la empresa.'),
      })
    }
  }

  const guardar = async (datos) => {
    if (guardando) return
    setGuardando(true)
    try {
      const editando = formulario.modo === 'editar'
      if (editando) {
        await actualizarEmpresa(formulario.empresa.id, datos)
      } else {
        await crearEmpresa(datos)
      }
      setFormulario(null)
      await cargarEmpresas()
      showToast({
        type: 'success',
        message: editando ? 'Empresa actualizada correctamente.' : 'Empresa creada correctamente.',
      })
    } catch (error) {
      showToast({
        type: 'error',
        message: mensajeOperacion(error, 'No fue posible guardar la empresa.'),
      })
    } finally {
      setGuardando(false)
    }
  }

  const confirmarEstado = async () => {
    if (!empresaEstado || cambiandoEstado) return
    setCambiandoEstado(true)
    try {
      const empresa = await cambiarEstadoEmpresa(empresaEstado.id, !empresaEstado.activa)
      setEmpresaEstado(null)
      await cargarEmpresas()
      showToast({
        type: 'success',
        message: empresa.activa ? 'Empresa activada correctamente.' : 'Empresa desactivada correctamente.',
      })
    } catch (error) {
      showToast({
        type: 'error',
        message: mensajeOperacion(error, 'No fue posible cambiar el estado de la empresa.'),
      })
    } finally {
      setCambiandoEstado(false)
    }
  }

  const cerrarSesion = async () => {
    if (cerrando) return
    setCerrando(true)
    try {
      await onCerrarSesion()
    } catch {
      showToast({ type: 'error', message: 'No fue posible cerrar la sesión. Intentá nuevamente.' })
      setCerrando(false)
    }
  }

  const cambiarSeccion = (siguiente) => {
    setFormulario(null)
    setEmpresaEstado(null)
    setSeccion(siguiente)
  }

  return (
    <SESPage>
      <header className="mb-6 flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white px-6 py-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-blue-700">SES ERP</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Administración del sistema</h1>
          <p className="mt-1 text-sm text-slate-500">Usuario: <span className="font-medium text-slate-700">{usuario.login}</span></p>
        </div>
        <SESButton variant="secondary" icon={LogOut} onClick={cerrarSesion} disabled={cerrando}>
          {cerrando ? 'Cerrando…' : 'Cerrar sesión'}
        </SESButton>
      </header>

      <nav aria-label="Administración" className="mb-6 flex flex-wrap gap-1 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm [&>button]:px-3">
        <SESButton
          variant={seccion === 'empresas' ? 'primary' : 'ghost'}
          icon={Building2}
          onClick={() => cambiarSeccion('empresas')}
          aria-current={seccion === 'empresas' ? 'page' : undefined}
        >
          Empresas
        </SESButton>
        <SESButton
          variant={seccion === 'usuarios' ? 'primary' : 'ghost'}
          icon={Users}
          onClick={() => cambiarSeccion('usuarios')}
          aria-current={seccion === 'usuarios' ? 'page' : undefined}
        >
          Usuarios
        </SESButton>
        <SESButton
          variant={seccion === 'parametros' ? 'primary' : 'ghost'}
          icon={SlidersHorizontal}
          onClick={() => cambiarSeccion('parametros')}
          aria-current={seccion === 'parametros' ? 'page' : undefined}
        >
          Parámetros
        </SESButton>
        {conVersiones && (
          <SESButton
            variant={seccion === 'actualizacion' ? 'primary' : 'ghost'}
            icon={Rocket}
            onClick={() => cambiarSeccion('actualizacion')}
            aria-current={seccion === 'actualizacion' ? 'page' : undefined}
          >
            Actualización de versiones
          </SESButton>
        )}
        <SESButton
          variant={seccion === 'mantenimiento' ? 'primary' : 'ghost'}
          icon={Wrench}
          onClick={() => cambiarSeccion('mantenimiento')}
          aria-current={seccion === 'mantenimiento' ? 'page' : undefined}
        >
          {conVersiones ? 'Mantenimiento por empresa' : 'Mantenimiento'}
        </SESButton>
        {conVersiones && (
          <SESButton
            variant={seccion === 'central' ? 'primary' : 'ghost'}
            icon={Server}
            onClick={() => cambiarSeccion('central')}
            aria-current={seccion === 'central' ? 'page' : undefined}
          >
            Actualización de SES Central
          </SESButton>
        )}
        {conVersiones && (
          <SESButton
            variant={seccion === 'respaldos' ? 'primary' : 'ghost'}
            icon={Archive}
            onClick={() => cambiarSeccion('respaldos')}
            aria-current={seccion === 'respaldos' ? 'page' : undefined}
          >
            Respaldos y restauración
          </SESButton>
        )}
      </nav>

      {seccion === 'empresas' && <>
        {formulario && (
        <SESSection
          className="mb-6"
          title={formulario.modo === 'editar' ? 'Editar empresa' : 'Nueva empresa'}
          subtitle="Completá los datos de conexión y la identificación de la empresa."
          icon={Building2}
        >
          <EmpresaForm
            key={formulario.empresa?.id ?? 'nueva'}
            empresa={formulario.empresa}
            guardando={guardando}
            onGuardar={guardar}
            onCancelar={() => setFormulario(null)}
          />
        </SESSection>
        )}

        <SESSection
        title="Empresas"
        subtitle="Administrá las empresas habilitadas para operar en SES."
        icon={Building2}
        actions={!formulario && (
          <SESButton icon={Plus} onClick={() => setFormulario({ modo: 'crear', empresa: null })}>
            Nueva empresa
          </SESButton>
        )}
        contentClassName="p-0"
      >
        {cargando && <p className="p-8 text-center text-sm text-slate-500">Cargando empresas…</p>}

        {!cargando && errorCarga && (
          <div className="p-8 text-center" role="alert">
            <p className="text-sm text-red-700">{errorCarga}</p>
            <SESButton className="mt-4" variant="secondary" onClick={cargarEmpresas}>
              Volver a intentar
            </SESButton>
          </div>
        )}

        {!cargando && !errorCarga && empresas.length === 0 && (
          <p className="p-8 text-center text-sm text-slate-500">No hay empresas registradas.</p>
        )}

        {!cargando && !errorCarga && empresas.length > 0 && (
          <SESTable className="rounded-none border-0">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">Razón social</th>
                <th className="px-5 py-3 font-semibold">CUIT</th>
                <th className="px-5 py-3 font-semibold">Base PostgreSQL</th>
                <th className="px-5 py-3 font-semibold">URL WinDev</th>
                <th className="px-5 py-3 font-semibold">Estado</th>
                <th className="px-5 py-3 text-right font-semibold">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {empresas.map((empresa) => (
                <tr key={empresa.id} className="text-slate-700 hover:bg-slate-50/70">
                  <td className="px-5 py-4 font-medium text-slate-900">{empresa.razonSocial}</td>
                  <td className="px-5 py-4 whitespace-nowrap">{empresa.cuit}</td>
                  <td className="px-5 py-4 font-mono text-xs">{empresa.postgresDatabase}</td>
                  <td className="max-w-xs truncate px-5 py-4" title={empresa.windevApiUrl}>{empresa.windevApiUrl}</td>
                  <td className="px-5 py-4">
                    <SESBadge variant={empresa.activa ? 'success' : 'danger'}>
                      {empresa.activa ? 'Activa' : 'Inactiva'}
                    </SESBadge>
                  </td>
                  <td className="px-5 py-4">
                    <div className="flex justify-end gap-2">
                      <SESButton size="sm" variant="secondary" icon={Pencil} onClick={() => editar(empresa)}>
                        Editar
                      </SESButton>
                      <SESButton
                        size="sm"
                        variant={empresa.activa ? 'danger' : 'secondary'}
                        icon={Power}
                        onClick={() => setEmpresaEstado(empresa)}
                      >
                        {empresa.activa ? 'Desactivar' : 'Activar'}
                      </SESButton>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </SESTable>
        )}
        </SESSection>

        <SESConfirmDialog
          open={empresaEstado !== null}
          title={empresaEstado?.activa ? 'Desactivar empresa' : 'Activar empresa'}
          message={empresaEstado?.activa
            ? `¿Desactivar la empresa ${empresaEstado.razonSocial}? Sus usuarios no podrán utilizar el contexto empresarial mientras permanezca inactiva.`
            : `¿Activar la empresa ${empresaEstado?.razonSocial}? Sus usuarios podrán volver a utilizar el contexto empresarial.`}
          confirmLabel={empresaEstado?.activa ? 'Desactivar' : 'Activar'}
          variant={empresaEstado?.activa ? 'danger' : 'default'}
          loading={cambiandoEstado}
          onConfirm={confirmarEstado}
          onCancel={() => setEmpresaEstado(null)}
        />
      </>}

      {seccion === 'usuarios' && <UsuariosAdmin />}

      {seccion === 'parametros' && <ParametrosAdmin />}

      {conVersiones && seccion === 'actualizacion' && <ActualizacionAdmin />}

      {seccion === 'mantenimiento' && <MantenimientoAdmin conVersiones={conVersiones} />}

      {conVersiones && seccion === 'central' && <ActualizacionCentral />}
      {conVersiones && seccion === 'respaldos' && <RespaldosAdmin />}
    </SESPage>
  )
}
