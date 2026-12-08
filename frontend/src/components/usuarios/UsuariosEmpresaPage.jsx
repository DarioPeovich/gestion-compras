import { Pencil, Plus, Power, Users } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { useAuth } from '../../context/AuthContext.jsx'
import {
  actualizarUsuario,
  cambiarEstadoUsuario,
  crearUsuario,
  desvincularUsuario,
  listarUsuarios,
  listarUsuariosWinDev,
  vincularUsuario,
  obtenerUsuario,
} from '../../services/usuariosEmpresaService.js'
import UsuarioForm from '../admin/UsuarioForm.jsx'
import SESButton from '../ui/actions/SESButton.jsx'
import SESTable from '../ui/data/SESTable.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog.jsx'
import useSESToast from '../ui/feedback/useSESToast.js'
import SESSection from '../ui/layout/SESSection.jsx'

const etiquetaRol = (rol) => rol === 'ADMIN_EMPRESA' ? 'Administrador' : 'Usuario'

const mensajeOperacion = (error, fallback) => {
  if ([400, 404, 409].includes(error?.status)) return error.message
  return fallback
}

export default function UsuariosEmpresaPage() {
  const { usuario: usuarioAutenticado } = useAuth()
  const { showToast } = useSESToast()
  const [usuarios, setUsuarios] = useState([])
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState('')
  const [formulario, setFormulario] = useState(null)
  const [cargandoUsuarioId, setCargandoUsuarioId] = useState(null)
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

  useEffect(() => {
    let vigente = true
    listarUsuarios()
      .then((resultado) => { if (vigente) setUsuarios(resultado) })
      .catch(() => { if (vigente) setErrorCarga('No fue posible cargar los usuarios.') })
      .finally(() => { if (vigente) setCargando(false) })
    return () => { vigente = false }
  }, [])

  const editar = async (usuario) => {
    if (cargandoUsuarioId) return
    setCargandoUsuarioId(usuario.id)
    try {
      setFormulario({ modo: 'editar', usuario: await obtenerUsuario(usuario.id) })
    } catch (error) {
      showToast({ type: 'error', message: mensajeOperacion(error, 'No fue posible obtener el usuario.') })
    } finally {
      setCargandoUsuarioId(null)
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

  return (
    <>
      {formulario && (
        <SESSection
          className="mb-6"
          title={formulario.modo === 'editar' ? 'Editar usuario' : 'Nuevo usuario'}
          subtitle="Administrá los accesos de la empresa actual."
          icon={Users}
        >
          <UsuarioForm
            key={formulario.usuario?.id ?? 'nuevo-empresa'}
            usuario={formulario.usuario}
            incluirEmpresa={false}
            cargarUsuariosWinDev={listarUsuariosWinDev}
            bloquearRolAdministrador={formulario.usuario?.id === usuarioAutenticado.id}
            guardando={guardando}
            onGuardar={guardar}
            onCancelar={() => setFormulario(null)}
          />
        </SESSection>
      )}

      <SESSection
        title="Usuarios"
        subtitle="Administrá los usuarios y administradores de tu empresa."
        icon={Users}
        actions={!formulario && (
          <SESButton icon={Plus} onClick={() => setFormulario({ modo: 'crear', usuario: null })}>
            Nuevo usuario
          </SESButton>
        )}
        contentClassName="p-0"
      >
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
          <p className="p-8 text-center text-sm text-slate-500">No hay usuarios registrados.</p>
        )}
        {!cargando && !errorCarga && usuarios.length > 0 && (
          <SESTable className="rounded-none border-0">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">Login</th>
                <th className="px-5 py-3 font-semibold">Rol</th>
                <th className="px-5 py-3 font-semibold">Usuario WinDev</th>
                <th className="px-5 py-3 font-semibold">Estado</th>
                <th className="px-5 py-3 text-right font-semibold">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {usuarios.map((usuario) => {
                const esPropio = usuario.id === usuarioAutenticado.id
                return (
                  <tr key={usuario.id} className="text-slate-700 hover:bg-slate-50/70">
                    <td className="px-5 py-4 font-medium text-slate-900">{usuario.login}</td>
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
                        <SESButton
                          size="sm"
                          variant="secondary"
                          icon={Pencil}
                          disabled={Boolean(cargandoUsuarioId)}
                          onClick={() => editar(usuario)}
                        >
                          {cargandoUsuarioId === usuario.id ? 'Cargando…' : 'Editar'}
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
                        {!esPropio && (
                          <SESButton
                            size="sm"
                            variant={usuario.activo ? 'danger' : 'secondary'}
                            icon={Power}
                            title={usuario.activo ? 'Impide el acceso a SES, conservando la vinculación con WinDev.' : undefined}
                            onClick={() => setUsuarioEstado(usuario)}
                          >
                            {usuario.activo ? 'Desactivar' : 'Activar'}
                          </SESButton>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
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
