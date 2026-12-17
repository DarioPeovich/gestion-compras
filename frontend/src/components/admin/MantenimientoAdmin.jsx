import { Wrench } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { accionMantenimiento, anunciarMantenimientoATodas, listarMantenimientos } from '../../services/adminService.js'
import { formatearCuenta } from '../mantenimiento/mantenimientoEstado.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESTable from '../ui/data/SESTable.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog.jsx'
import useSESToast from '../ui/feedback/useSESToast.js'
import SESSection from '../ui/layout/SESSection.jsx'

const ESTADOS = {
  NINGUNO: ['success', 'Operativa'],
  AVISO: ['warning', 'Aviso'],
  BLOQUEADO: ['danger', 'Bloqueada'],
  LISTO: ['danger', 'Lista para mantenimiento'],
  NO_DISPONIBLE: ['warning', 'Instancia no disponible'],
}

const AyudaMantenimiento = () => (
  <details className="border-b border-slate-100 px-5 py-3 text-sm text-slate-600">
    <summary className="cursor-pointer font-medium text-blue-700">¿Qué hace cada acción y cuándo usarla?</summary>
    <dl className="mt-3 space-y-2">
      <div><dt className="font-semibold text-slate-800">Anunciar</dt><dd>Antes de actualizar o intervenir la base de una empresa. Sus usuarios ven la cuenta regresiva y, al vencer, no pueden operar.</dd></div>
      <div><dt className="font-semibold text-slate-800">Confirmar</dt><dd>Cuando la empresa está bloqueada y no quedan operaciones en curso. La deja lista para el mantenimiento y libera sus conexiones a la base.</dd></div>
      <div><dt className="font-semibold text-slate-800">Habilitar</dt><dd>Al terminar el trabajo. Cierra las sesiones, libera las facturas tomadas y permite ingresar otra vez.</dd></div>
      <div><dt className="font-semibold text-slate-800">Cancelar</dt><dd>Anula un anuncio si no se va a intervenir. No está disponible una vez iniciado un traslado.</dd></div>
      <div><dt className="font-semibold text-slate-800">Anunciar a todas</dt><dd>El mismo anuncio para todas las empresas activas, antes de un cambio de versión general.</dd></div>
    </dl>
  </details>
)

export default function MantenimientoAdmin() {
  const { showToast } = useSESToast()
  const [empresas, setEmpresas] = useState([])
  const [aviso, setAviso] = useState(5)
  const [ocupado, setOcupado] = useState(false)
  const [confirmacion, setConfirmacion] = useState(null)
  const [errorCarga, setErrorCarga] = useState('')

  const cargar = useCallback(async () => {
    try {
      setEmpresas(await listarMantenimientos())
      setErrorCarga('')
    } catch (error) {
      // Sin SES Compras no hay estado que mostrar: no se dejan filas ni acciones anteriores.
      if (error?.status === 503) setEmpresas([])
      setErrorCarga(error?.status === 503 ? error.message : 'No fue posible consultar el estado de mantenimiento.')
    }
  }, [])

  // Se actualiza mientras esta sección está abierta.
  useEffect(() => {
    const inicial = window.setTimeout(cargar, 0)
    const intervalo = window.setInterval(cargar, 5000)
    return () => { window.clearTimeout(inicial); window.clearInterval(intervalo) }
  }, [cargar])

  const ejecutar = async (accion) => {
    if (ocupado) return
    setOcupado(true)
    try {
      await accion()
    } catch (error) {
      showToast({ type: 'error', message: [400, 409, 503].includes(error?.status) ? error.message : 'No fue posible completar la operación.' })
    } finally {
      setConfirmacion(null)
      await cargar()
      setOcupado(false)
    }
  }

  const boton = (texto, accion, props = {}) => (
    <SESButton size="sm" variant="secondary" disabled={ocupado} onClick={accion} {...props}>{texto}</SESButton>
  )

  const acciones = (empresa) => {
    const { empresaId, razonSocial, estado, peticiones } = empresa
    // La instancia de la empresa no responde: no hay estado ni acciones hasta que vuelva.
    if (estado === 'NO_DISPONIBLE') return null
    if (estado === 'NINGUNO') {
      return empresa.activa && boton('Anunciar', () => ejecutar(() => accionMantenimiento(empresaId, 'anunciar', { avisoMinutos: aviso })), { title: 'Avisa a sus usuarios; al vencer el plazo se bloquea el ingreso' })
    }
    if (estado === 'LISTO') {
      return boton('Habilitar', () => setConfirmacion({
        titulo: 'Habilitar empresa',
        mensaje: `¿Habilitar ${razonSocial}? Se cerrarán las sesiones de sus usuarios y se liberarán las facturas que hayan quedado tomadas.`,
        accion: () => accionMantenimiento(empresaId, 'habilitar'),
      }), { title: 'Termina el mantenimiento y vuelve a permitir el ingreso' })
    }
    return (
      <>
        {estado === 'BLOQUEADO' && boton('Confirmar', () => ejecutar(() => accionMantenimiento(empresaId, 'confirmar')), { disabled: ocupado || peticiones.length > 0, title: 'Confirma que la empresa está disponible para el mantenimiento' })}
        {!empresa.trasladoIniciado && boton('Cancelar', () => ejecutar(() => accionMantenimiento(empresaId, 'cancelar')), { title: 'Anula el mantenimiento anunciado' })}
      </>
    )
  }

  return (
    <SESSection
      title="Mantenimiento por empresa"
      subtitle="Anunciá, esperá las operaciones en curso, confirmá, actualizá con los scripts y habilitá."
      icon={Wrench}
      actions={(
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-sm text-slate-600" htmlFor="aviso-mantenimiento">Aviso</label>
          <select id="aviso-mantenimiento" value={aviso} onChange={(event) => setAviso(Number(event.target.value))} className="rounded-lg border border-slate-300 px-2 py-1 text-sm">
            <option value={5}>5 minutos</option>
            <option value={10}>10 minutos</option>
          </select>
          {boton('Anunciar a todas', () => setConfirmacion({
            titulo: 'Anunciar a todas las empresas',
            mensaje: `¿Anunciar mantenimiento a todas las empresas activas con ${aviso} minutos de aviso? Es el paso previo a un cambio de versión.`,
            accion: () => anunciarMantenimientoATodas(aviso),
          }))}
        </div>
      )}
      contentClassName="p-0"
    >
      <AyudaMantenimiento />
      {errorCarga && <p className="p-6 text-center text-sm text-red-700" role="alert">{errorCarga}</p>}
      <SESTable className="rounded-none border-0">
        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-5 py-3 font-semibold">Empresa</th>
            <th className="px-5 py-3 font-semibold">Estado</th>
            <th className="px-5 py-3 font-semibold">Peticiones en ejecución</th>
            <th className="px-5 py-3 text-right font-semibold">Acciones</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {empresas.map((empresa) => (
            <tr key={empresa.empresaId} className="align-top text-slate-700">
              <td className="px-5 py-4 font-medium text-slate-900">{empresa.razonSocial}</td>
              <td className="px-5 py-4 whitespace-nowrap">
                <SESBadge variant={ESTADOS[empresa.estado]?.[0]}>{ESTADOS[empresa.estado]?.[1] ?? empresa.estado}</SESBadge>
                {empresa.estado === 'AVISO' && <span className="ml-2 text-sm tabular-nums">{formatearCuenta(empresa.segundosRestantes)}</span>}
              </td>
              <td className="px-5 py-4 text-sm">
                {['NINGUNO', 'NO_DISPONIBLE'].includes(empresa.estado) && '—'}
                {!['NINGUNO', 'NO_DISPONIBLE'].includes(empresa.estado) && empresa.peticiones.length === 0 && 'Ninguna'}
                {empresa.peticiones.map((peticion, indice) => (
                  <div key={`${peticion.inicio}-${indice}`}>
                    <span className="font-medium">{peticion.login}</span>{peticion.nombre ? ` (${peticion.nombre})` : ''} · <span className="font-mono text-xs">{peticion.metodo} {peticion.ruta}</span> · {formatearCuenta(peticion.segundos)}
                  </div>
                ))}
              </td>
              <td className="px-5 py-4"><div className="flex justify-end gap-2">{acciones(empresa)}</div></td>
            </tr>
          ))}
        </tbody>
      </SESTable>

      <SESConfirmDialog
        open={confirmacion !== null}
        title={confirmacion?.titulo ?? ''}
        message={confirmacion?.mensaje ?? ''}
        confirmLabel="Confirmar"
        loading={ocupado}
        onConfirm={() => ejecutar(confirmacion.accion)}
        onCancel={() => setConfirmacion(null)}
      />
    </SESSection>
  )
}
