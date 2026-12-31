import { Pencil, Plus, Wallet } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import {
  autorizarOperador, crearCuenta, deshabilitarMedio, designarResponsable, habilitarMedio, listarTesorerias, renombrarCuenta, revocarOperador,
} from '../../services/tesoreriaService.js'
import { listarUsuarios } from '../../services/usuariosEmpresaService.js'
import VentanaAplicacion from '../comprobantes/aplicaciones/VentanaAplicacion.jsx'
import SESButton from '../ui/actions/SESButton.jsx'
import SESTable from '../ui/data/SESTable.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog.jsx'
import useSESToast from '../ui/feedback/useSESToast.js'
import SESField from '../ui/forms/SESField.jsx'
import SESInput from '../ui/forms/SESInput.jsx'
import SESSelect from '../ui/forms/SESSelect.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import { nombreDeUsuario, TIPOS_CUENTA } from './tesoreria.js'

// Sólo etiquetas: qué medios admite cada cuenta lo informa el servidor.
const ETIQUETAS_MEDIO = { EFECTIVO: 'Efectivo', TRANSFERENCIA: 'Transferencia' }
const etiquetaMedio = (codigo) => ETIQUETAS_MEDIO[codigo] ?? codigo

function DialogoCuenta({ cuenta, guardando, onCerrar, onGuardar }) {
  const [nombre, setNombre] = useState(cuenta?.nombre ?? '')
  const [tipo, setTipo] = useState('BANCO')
  return (
    <VentanaAplicacion
      titulo={cuenta ? 'Renombrar cuenta' : 'Nueva cuenta'}
      onCerrar={onCerrar}
      ocupado={guardando}
      acciones={(
        <>
          <SESButton variant="secondary" onClick={onCerrar} disabled={guardando}>Cancelar</SESButton>
          <SESButton disabled={guardando || !nombre.trim()} onClick={() => onGuardar({ nombre: nombre.trim(), ...(cuenta ? {} : { tipo }) })}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </SESButton>
        </>
      )}
    >
      <SESField label="Nombre" required>
        <SESInput value={nombre} maxLength={100} disabled={guardando} aria-label="Nombre de la cuenta" onChange={(e) => setNombre(e.target.value)} />
      </SESField>
      {!cuenta && (
        <>
          <SESField label="Tipo" required>
            <SESSelect value={tipo} disabled={guardando} aria-label="Tipo de cuenta" onChange={(e) => setTipo(e.target.value)}>
              {Object.entries(TIPOS_CUENTA).map(([valor, etiqueta]) => <option key={valor} value={valor}>{etiqueta}</option>)}
            </SESSelect>
          </SESField>
          <p className="text-sm text-slate-600">La cuenta es en pesos (ARS). Crearla no registra fondos.</p>
        </>
      )}
    </VentanaAplicacion>
  )
}

export default function TesoreriaConfiguracionPage() {
  const { showToast } = useSESToast()
  const [datos, setDatos] = useState(null)
  const [seleccion, setSeleccion] = useState(null)
  const [responsable, setResponsable] = useState(null)
  const [nuevoOperador, setNuevoOperador] = useState('')
  const [dialogo, setDialogo] = useState(null)
  const [revocacion, setRevocacion] = useState(null)
  const [baja, setBaja] = useState(null)
  const [guardando, setGuardando] = useState(false)

  const cargar = useCallback(() => Promise.all([listarTesorerias(), listarUsuarios()])
    .then(([tesorerias, usuarios]) => setDatos({ tesorerias, usuarios }))
    .catch(() => setDatos({ error: true })), [])
  useEffect(() => { cargar() }, [cargar])

  // Todo cambio se vuelve a leer del servidor, también cuando falla: pudo haberse guardado.
  const guardar = async (accion, mensaje) => {
    setGuardando(true)
    let guardado = false
    try {
      await accion()
      guardado = true
      showToast({ type: 'success', message: mensaje })
    } catch (error) {
      showToast({ type: 'error', message: error.status >= 400 && error.status < 500 ? error.message : 'No fue posible completar la operación. Revise los datos antes de repetirla.' })
    }
    await cargar()
    setGuardando(false)
    return guardado
  }

  if (!datos || datos.error) {
    return (
      <SESSection title="Configuración de Tesorería" icon={Wallet}>
        {datos?.error
          ? (
              <div className="text-center" role="alert">
                <p className="text-sm text-red-700">No fue posible cargar la configuración de Tesorería.</p>
                <SESButton className="mt-4" variant="secondary" onClick={() => { setDatos(null); cargar() }}>Volver a intentar</SESButton>
              </div>
            )
          : <p className="text-center text-sm text-slate-500">Cargando…</p>}
      </SESSection>
    )
  }

  const { tesorerias, usuarios } = datos
  const tesoreria = tesorerias.find((t) => t.id === seleccion) ?? tesorerias[0]
  if (!tesoreria) {
    return (
      <SESSection title="Configuración de Tesorería" icon={Wallet}>
        <p className="text-sm text-slate-600">La Tesorería General todavía no está inicializada para esta empresa.</p>
      </SESSection>
    )
  }

  const operadores = tesoreria.operadores.map((o) => o.usuario_id)
  const activos = usuarios.filter((u) => u.activo)
  const disponibles = activos.filter((u) => !operadores.includes(u.id))
  const actual = tesoreria.responsable_usuario_id ?? ''
  const elegido = responsable ?? actual

  return (
    <>
      <SESSection
        title="Configuración de Tesorería"
        subtitle={tesoreria.nombre}
        icon={Wallet}
        actions={tesorerias.length > 1 && (
          <div className="w-64">
            <SESSelect aria-label="Tesorería" value={tesoreria.id} onChange={(e) => { setSeleccion(Number(e.target.value)); setResponsable(null); setNuevoOperador('') }}>
              {tesorerias.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </SESSelect>
          </div>
        )}
      >
        <div className="flex flex-wrap items-end gap-3">
          <SESField label="Responsable" className="w-full max-w-md">
            <SESSelect aria-label="Responsable" value={elegido} disabled={guardando} onChange={(e) => setResponsable(e.target.value)}>
              <option value="">Sin responsable</option>
              {actual && !activos.some((u) => u.id === actual) && <option value={actual}>{nombreDeUsuario(usuarios, actual)}</option>}
              {activos.map((u) => <option key={u.id} value={u.id}>{nombreDeUsuario(usuarios, u.id)}</option>)}
            </SESSelect>
          </SESField>
          <SESButton
            disabled={guardando || elegido === actual}
            onClick={async () => { if (await guardar(() => designarResponsable(tesoreria.id, elegido || null), 'Responsable guardado.')) setResponsable(null) }}
          >
            Guardar responsable
          </SESButton>
        </div>
        {actual && !operadores.includes(actual) && (
          <p className="mt-2 text-sm text-amber-800">El responsable no está autorizado como operador. Si también va a operar, autorícelo.</p>
        )}
        {!actual && <p className="mt-2 text-sm text-amber-800">Sin un responsable activo no se pueden registrar movimientos.</p>}

        <h3 className="mb-3 mt-8 border-b border-slate-200 pb-2 text-base font-semibold text-slate-800">Operadores autorizados</h3>
        {operadores.length === 0
          ? <p className="text-sm text-slate-600">Todavía no hay operadores autorizados.</p>
          : (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {operadores.map((usuarioId) => (
                  <li key={usuarioId} className="flex items-center justify-between gap-3 px-4 py-2 text-sm text-slate-800">
                    <span>{nombreDeUsuario(usuarios, usuarioId)}</span>
                    <SESButton variant="secondary" size="sm" disabled={guardando} onClick={() => setRevocacion(usuarioId)}>Revocar</SESButton>
                  </li>
                ))}
              </ul>
            )}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <div className="w-full max-w-md">
            <SESSelect aria-label="Usuario a autorizar" value={nuevoOperador} disabled={guardando} onChange={(e) => setNuevoOperador(e.target.value)}>
              <option value="">Seleccione un usuario</option>
              {disponibles.map((u) => <option key={u.id} value={u.id}>{nombreDeUsuario(usuarios, u.id)}</option>)}
            </SESSelect>
          </div>
          <SESButton
            disabled={guardando || !nuevoOperador}
            onClick={async () => { if (await guardar(() => autorizarOperador(tesoreria.id, nuevoOperador), 'Operador autorizado.')) setNuevoOperador('') }}
          >
            Autorizar
          </SESButton>
        </div>

        <div className="mb-3 mt-8 flex items-center justify-between border-b border-slate-200 pb-2">
          <h3 className="text-base font-semibold text-slate-800">Cuentas financieras</h3>
          <SESButton icon={Plus} size="sm" disabled={guardando} onClick={() => setDialogo({ cuenta: null })}>Nueva cuenta</SESButton>
        </div>
        <SESTable>
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr><th className="px-4 py-3">Nombre</th><th className="px-4 py-3">Tipo</th><th className="px-4 py-3">Moneda</th><th className="px-4 py-3">Medios de pago</th><th className="px-4 py-3 text-right">Acciones</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-700">
            {tesoreria.cuentas.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3 font-medium text-slate-900">{c.nombre}</td>
                <td className="px-4 py-3">{TIPOS_CUENTA[c.tipo] ?? c.tipo}</td>
                <td className="px-4 py-3">{c.moneda}</td>
                <td className="px-4 py-3">
                  <ul className="space-y-2">
                    {(c.mediosCompatibles ?? []).map((medio) => {
                      const habilitado = c.medios.includes(medio)
                      const verbo = habilitado ? 'Deshabilitar' : 'Habilitar'
                      return (
                        <li key={medio} className="flex items-center gap-3">
                          <span className="min-w-28">{etiquetaMedio(medio)}</span>
                          <SESBadge variant={habilitado ? 'success' : 'default'} size="sm">{habilitado ? 'Habilitado' : 'Deshabilitado'}</SESBadge>
                          <SESButton
                            variant="secondary"
                            size="sm"
                            disabled={guardando}
                            aria-label={`${verbo} ${etiquetaMedio(medio)} en ${c.nombre}`}
                            onClick={() => (habilitado
                              ? setBaja({ cuenta: c, medio })
                              : guardar(() => habilitarMedio(tesoreria.id, c.id, medio), 'Medio de pago habilitado.'))}
                          >
                            {verbo}
                          </SESButton>
                        </li>
                      )
                    })}
                  </ul>
                </td>
                <td className="px-4 py-3 text-right">
                  <SESButton variant="secondary" size="sm" icon={Pencil} disabled={guardando} onClick={() => setDialogo({ cuenta: c })}>Renombrar</SESButton>
                </td>
              </tr>
            ))}
          </tbody>
        </SESTable>
      </SESSection>

      {dialogo && (
        <DialogoCuenta
          cuenta={dialogo.cuenta}
          guardando={guardando}
          onCerrar={() => setDialogo(null)}
          onGuardar={async (cambios) => {
            const guardado = await guardar(
              () => (dialogo.cuenta ? renombrarCuenta(tesoreria.id, dialogo.cuenta.id, cambios.nombre) : crearCuenta(tesoreria.id, cambios)),
              dialogo.cuenta ? 'Cuenta renombrada.' : 'Cuenta creada.',
            )
            if (guardado) setDialogo(null)
          }}
        />
      )}

      <SESConfirmDialog
        open={baja !== null}
        title="Deshabilitar medio de pago"
        message={baja && `La cuenta ${baja.cuenta.nombre} dejará de estar disponible para nuevas órdenes de pago por ${etiquetaMedio(baja.medio).toLowerCase()}.`}
        confirmLabel="Deshabilitar"
        variant="danger"
        confirmVariant="danger"
        loading={guardando}
        onCancel={() => setBaja(null)}
        onConfirm={async () => {
          await guardar(() => deshabilitarMedio(tesoreria.id, baja.cuenta.id, baja.medio), 'Medio de pago deshabilitado.')
          setBaja(null)
        }}
      />

      <SESConfirmDialog
        open={revocacion !== null}
        title="Revocar operador"
        message={revocacion && `${nombreDeUsuario(usuarios, revocacion)} dejará de ver y operar las cuentas de ${tesoreria.nombre}.`}
        confirmLabel="Revocar"
        variant="danger"
        confirmVariant="danger"
        loading={guardando}
        onCancel={() => setRevocacion(null)}
        onConfirm={async () => {
          await guardar(() => revocarOperador(tesoreria.id, revocacion), 'Autorización revocada.')
          setRevocacion(null)
        }}
      />
    </>
  )
}
