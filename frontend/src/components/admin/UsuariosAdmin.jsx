import { Pencil, Plus, Power, Users } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import {
  actualizarUsuario,
  cambiarEstadoUsuario,
  crearUsuario,
  desvincularUsuario,
  listarUsuariosWinDev,
  vincularUsuario,
  listarEmpresas,
  listarUsuarios,
  obtenerUsuario,
} from '../../services/adminService.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESTable from '../ui/data/SESTable.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog.jsx'
import useSESToast from '../ui/feedback/useSESToast.js'
import SESSection from '../ui/layout/SESSection.jsx'
import UsuarioForm from './UsuarioForm.jsx'

const etiquetaRol = (rol) => rol === 'ADMIN_EMPRESA' ? 'Administrador' : 'Usuario'

const mensajeOperacion = (error, fallback) => {
  if (error?.status === 400 || error?.status === 409) return error.message
  return fallback
}

export default function UsuariosAdmin() {
  const { showToast } = useSESToast()
  const [usuarios, setUsuarios] = useState([])
  const [empresas, setEmpresas] = useState([])
  const [cargando, setCargando] = useState(true)
  const [cargandoEmpresas, setCargandoEmpresas] = useState(true)
  const [errorCarga, setErrorCarga] = useState('')
  const [errorEmpresas, setErrorEmpresas] = useState('')
  const [formulario, setFormulario] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const [usuarioEstado, setUsuarioEstado] = useState(null)
  const [cambiandoEstado, setCambiandoEstado] = useState(false)
  const [usuarioDesvincular, setUsuarioDesvincular] = useState(null)
  const [desvinculando, setDesvinculando] = useState(false)

  const cargarUsuarios = useCallback(async () => {
    setCargando(true)
    setErrorCarga('')
    try {
      setUsuarios(await listarUsuarios())
    } catch {
      setErrorCarga('No fue posible cargar los usuarios.')
    } finally {
      setCargando(false)
    }
  }, [])

  const cargarEmpresas = useCallback(async () => {
    setCargandoEmpresas(true)
    setErrorEmpresas('')
    try {
      setEmpresas(await listarEmpresas())
    } catch {
      setErrorEmpresas('No fue posible cargar las empresas disponibles.')
    } finally {
      setCargandoEmpresas(false)
    }
  }, [])

  useEffect(() => {
    let vigente = true
    Promise.allSettled([listarUsuarios(), listarEmpresas()]).then(([resultadoUsuarios, resultadoEmpresas]) => {
      if (!vigente) return
      if (resultadoUsuarios.status === 'fulfilled') setUsuarios(resultadoUsuarios.value)
      else setErrorCarga('No fue posible cargar los usuarios.')
      if (resultadoEmpresas.status === 'fulfilled') setEmpresas(resultadoEmpresas.value)
      else setErrorEmpresas('No fue posible cargar las empresas disponibles.')
      setCargando(false)
      setCargandoEmpresas(false)
    })
    return () => { vigente = false }
  }, [])

  const abrirAlta = () => {
    if (cargandoEmpresas || errorEmpresas || !empresas.some((empresa) => empresa.activa)) return
    setFormulario({ modo: 'crear', usuario: null })
  }

  const editar = async (usuario) => {
    try {
      setFormulario({ modo: 'editar', usuario: await obtenerUsuario(usuario.id) })
    } catch (error) {
      showToast({ type: 'error', message: mensajeOperacion(error, 'No fue posible obtener el usuario.') })
    }
  }

  const confirmarDesvinculo = async () => {
    if (!usuarioDesvincular || desvinculando) return
    setDesvinculando(true)
    try {
      await desvincularUsuario(usuarioDesvincular.id)
      setUsuarioDesvincular(null)
      await cargarUsuarios()
      showToast({ type: 'success', message: 'Usuario WinDev liberado correctamente.' })
    } catch (error) {
      showToast({ type: 'error', message: mensajeOperacion(error, 'No fue posible desvincular el usuario.') })
    } finally {
      setDesvinculando(false)
    }
  }

  const guardar = async (datos, nuevoVinculo) => {
    if (guardando) return
    setGuardando(true)
    try {
      const editando = formulario.modo === 'editar'
      let aviso
      if (editando) {
        await actualizarUsuario(formulario.usuario.id, datos)
        if (nuevoVinculo) await vincularUsuario(formulario.usuario.id, nuevoVinculo)
      } else {
        ({ aviso } = await crearUsuario(datos))
      }
      setFormulario(null)
      await cargarUsuarios()
      showToast({
        type: aviso ? 'error' : 'success',
        message: aviso ?? (editando ? 'Usuario actualizado correctamente.' : 'Usuario creado correctamente.'),
      })
    } catch (error) {
      showToast({ type: 'error', message: mensajeOperacion(error, 'No fue posible guardar el usuario.') })
      await cargarUsuarios()
    } finally {
      setGuardando(false)
    }
  }

  const confirmarEstado = async () => {
    if (!usuarioEstado || cambiandoEstado) return
    setCambiandoEstado(true)
    try {
      const usuario = await cambiarEstadoUsuario(usuarioEstado.id, !usuarioEstado.activo)
      setUsuarioEstado(null)
      await cargarUsuarios()
      showToast({
        type: 'success',
        message: usuario.activo ? 'Usuario activado correctamente.' : 'Usuario desactivado correctamente.',
      })
    } catch (error) {
      showToast({
        type: 'error',
        message: mensajeOperacion(error, 'No fue posible cambiar el estado del usuario.'),
      })
    } finally {
      setCambiandoEstado(false)
    }
  }

  const sinEmpresasActivas = !cargandoEmpresas && !errorEmpresas
    && !empresas.some((empresa) => empresa.activa)

  return (
    <>
      {formulario && (
        <SESSection
          className="mb-6"
          title={formulario.modo === 'editar' ? 'Editar usuario' : 'Nuevo usuario'}
          subtitle="Asigná el usuario a una empresa y definí su rol operativo."
          icon={Users}
        >
          {cargandoEmpresas ? (
            <p className="text-sm text-slate-500">Cargando empresas…</p>
          ) : errorEmpresas ? (
            <div role="alert">
              <p className="text-sm text-red-700">{errorEmpresas}</p>
              <SESButton className="mt-4" variant="secondary" onClick={cargarEmpresas}>
                Volver a intentar
              </SESButton>
            </div>
          ) : (
            <UsuarioForm
              key={formulario.usuario?.id ?? 'nuevo'}
              usuario={formulario.usuario}
              empresas={empresas}
              cargarUsuariosWinDev={listarUsuariosWinDev}
              guardando={guardando}
              onGuardar={guardar}
              onCancelar={() => setFormulario(null)}
            />
          )}
        </SESSection>
      )}

      <SESSection
        title="Usuarios"
        subtitle="Administrá los accesos empresariales y su asignación."
        icon={Users}
        actions={!formulario && (
          <SESButton
            icon={Plus}
            onClick={abrirAlta}
            disabled={cargandoEmpresas || Boolean(errorEmpresas) || sinEmpresasActivas}
          >
            Nuevo usuario
          </SESButton>
        )}
        contentClassName="p-0"
      >
        {!formulario && errorEmpresas && (
          <p className="border-b border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-800">
            No se pudo verificar si hay empresas disponibles para crear usuarios.
          </p>
        )}
        {!formulario && sinEmpresasActivas && (
          <p className="border-b border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-800">
            No hay empresas activas. Activá una empresa antes de crear usuarios.
          </p>
        )}

        {cargando && <p className="p-8 text-center text-sm text-slate-500">Cargando usuarios…</p>}
        {!cargando && errorCarga && (
          <div className="p-8 text-center" role="alert">
            <p className="text-sm text-red-700">{errorCarga}</p>
            <SESButton className="mt-4" variant="secondary" onClick={cargarUsuarios}>
              Volver a intentar
            </SESButton>
          </div>
        )}
        {!cargando && !errorCarga && usuarios.length === 0 && (
          <p className="p-8 text-center text-sm text-slate-500">No hay usuarios empresariales registrados.</p>
        )}
        {!cargando && !errorCarga && usuarios.length > 0 && (
          <SESTable className="rounded-none border-0">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">Login</th>
                <th className="px-5 py-3 font-semibold">Empresa</th>
                <th className="px-5 py-3 font-semibold">Rol</th>
                <th className="px-5 py-3 font-semibold">Usuario WinDev</th>
                <th className="px-5 py-3 font-semibold">Estado</th>
                <th className="px-5 py-3 text-right font-semibold">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {usuarios.map((usuario) => (
                <tr key={usuario.id} className="text-slate-700 hover:bg-slate-50/70">
                  <td className="px-5 py-4 font-medium text-slate-900">{usuario.login}</td>
                  <td className="px-5 py-4">{usuario.empresa?.razonSocial ?? '—'}</td>
                  <td className="px-5 py-4"><SESBadge variant="info">{etiquetaRol(usuario.rol)}</SESBadge></td>
                  <td className="px-5 py-4">
                    {usuario.windevUserId
                      ? [usuario.apellido, usuario.nombre].filter(Boolean).join(', ') || `n.º ${usuario.windevUserId}`
                      : <SESBadge variant="warning">Sin vínculo</SESBadge>}
                  </td>
                  <td className="px-5 py-4">
                    <SESBadge variant={usuario.activo ? 'success' : 'danger'}>
                      {usuario.activo ? 'Activo' : 'Inactivo'}
                    </SESBadge>
                  </td>
                  <td className="px-5 py-4">
                    <div className="flex justify-end gap-2">
                      <SESButton size="sm" variant="secondary" icon={Pencil} onClick={() => editar(usuario)}>
                        Editar
                      </SESButton>
                      {!usuario.activo && usuario.windevUserId && (
                        <SESButton
                          size="sm"
                          variant="secondary"
                          title="Libera el usuario WinDev para que pueda vincularse a otro usuario SES. No elimina el usuario SES."
                          onClick={() => setUsuarioDesvincular(usuario)}
                        >
                          Desvincular
                        </SESButton>
                      )}
                      <SESButton
                        size="sm"
                        variant={usuario.activo ? 'danger' : 'secondary'}
                        icon={Power}
                        title={usuario.activo ? 'Impide el acceso a SES, conservando la vinculación con WinDev.' : undefined}
                        onClick={() => setUsuarioEstado(usuario)}
                      >
                        {usuario.activo ? 'Desactivar' : 'Activar'}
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
        open={usuarioDesvincular !== null}
        title="Desvincular usuario WinDev"
        message={`¿Liberar el usuario WinDev de ${usuarioDesvincular?.login}? Para volver a activarlo habrá que vincularlo de nuevo.`}
        confirmLabel="Desvincular"
        variant="danger"
        loading={desvinculando}
        onConfirm={confirmarDesvinculo}
        onCancel={() => setUsuarioDesvincular(null)}
      />

      <SESConfirmDialog
        open={usuarioEstado !== null}
        title={usuarioEstado?.activo ? 'Desactivar usuario' : 'Activar usuario'}
        message={usuarioEstado?.activo
          ? `¿Desactivar al usuario ${usuarioEstado.login}? El usuario no podrá iniciar sesión ni utilizar SES mientras permanezca inactivo.`
          : `¿Activar al usuario ${usuarioEstado?.login}? El usuario podrá volver a iniciar sesión y utilizar SES.`}
        confirmLabel={usuarioEstado?.activo ? 'Desactivar' : 'Activar'}
        variant={usuarioEstado?.activo ? 'danger' : 'default'}
        loading={cambiandoEstado}
        onConfirm={confirmarEstado}
        onCancel={() => setUsuarioEstado(null)}
      />
    </>
  )
}
