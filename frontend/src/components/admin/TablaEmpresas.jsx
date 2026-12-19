import { formatearCuenta } from '../mantenimiento/mantenimientoEstado.js'
import SESTable from '../ui/data/SESTable.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import AccionesActualizacion from './AccionesActualizacion.jsx'
import { puedeActualizar } from './estadoDistribucion.js'

const MANTENIMIENTO = {
  NINGUNO: ['success', 'Operativa'], AVISO: ['warning', 'Aviso'], BLOQUEADO: ['danger', 'Bloqueada'],
  LISTO: ['danger', 'Lista para actualizar'], NO_DISPONIBLE: ['warning', 'Instancia no disponible'],
}

// Sólo presentación: el estado de una empresa ya actualizada que sigue bloqueada se muestra como «Actualización OK» y «Pendiente de habilitar».
const actualizadaPendiente = (empresa) => empresa.enPiloto && ['BLOQUEADO', 'LISTO'].includes(empresa.mantenimiento.estado)

// ¿Se ofrece «Anunciar actualización» a esta empresa? Sólo entonces tiene sentido elegir el tiempo de aviso.
const anunciable = (empresa) => empresa.activa && !empresa.enPiloto && empresa.mantenimiento.estado === 'NINGUNO'

// Las empresas de una etapa del asistente, con las acciones que corresponden a su estado real (documento 10, sección 21.6).
// `c` es el contexto del asistente: ciclo, aviso, bloqueado, mantener, pedirConfirmacion, actualizar, marcadas y setMarcadas.
export default function TablaEmpresas({ filas, c, seleccionable = false }) {
  const { ciclo, aviso, setAviso, bloqueado, mantener, pedirConfirmacion, actualizar, marcadas, setMarcadas } = c
  return (
    <div className="space-y-2">
      {filas.some(anunciable) && (
        <label className="flex items-center gap-2 text-sm text-slate-600">
          Tiempo de aviso para anunciar una actualización
          <select value={aviso} onChange={(event) => setAviso(Number(event.target.value))} className="rounded-lg border border-slate-300 px-2 py-1 text-sm">
            <option value={5}>5 minutos</option>
            <option value={10}>10 minutos</option>
          </select>
        </label>
      )}
      <SESTable className="rounded-xl">
        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-5 py-3 font-semibold">Empresa</th>
            <th className="px-5 py-3 font-semibold">Instancia</th>
            <th className="px-5 py-3 font-semibold">Estado</th>
            <th className="px-5 py-3 text-right font-semibold">Acciones</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-sm">
          {filas.map((empresa) => {
            const { estado, peticiones, segundosRestantes } = empresa.mantenimiento
            return (
              <tr key={empresa.id} className="align-top text-slate-700">
                <td className="px-5 py-4 font-medium text-slate-900">
                  {seleccionable && ciclo.aprobada && !empresa.enPiloto && (
                    <input
                      type="checkbox"
                      className="mr-2"
                      aria-label={`Seleccionar ${empresa.razonSocial}`}
                      checked={marcadas.includes(empresa.id)}
                      onChange={(event) => setMarcadas((actuales) => (event.target.checked ? [...actuales, empresa.id] : actuales.filter((id) => id !== empresa.id)))}
                    />
                  )}
                  {empresa.razonSocial} {empresa.esPiloto && <SESBadge variant="warning">Empresa piloto</SESBadge>}
                </td>
                <td className="px-5 py-4">{empresa.instanciaId} · {empresa.enPiloto ? 'PILOTO' : 'ESTABLE'}</td>
                <td className="px-5 py-4">
                  {actualizadaPendiente(empresa)
                    ? (
                      <span className="inline-flex flex-wrap items-center gap-1">
                        <SESBadge variant="success">Actualización OK</SESBadge>
                        <SESBadge variant="warning">Pendiente de habilitar</SESBadge>
                      </span>
                    )
                    : <SESBadge variant={MANTENIMIENTO[estado]?.[0]}>{MANTENIMIENTO[estado]?.[1] ?? estado}</SESBadge>}
                  {empresa.enPiloto && estado === 'NINGUNO' && <span className="ml-2 text-xs text-slate-500">Actualizada</span>}
                  {estado === 'AVISO' && <span className="ml-2 tabular-nums">{formatearCuenta(segundosRestantes)}</span>}
                  {peticiones.length > 0 && <p className="mt-1 text-xs">{peticiones.length} operación(es) en curso</p>}
                </td>
                <td className="px-5 py-4">
                  <div className="flex flex-wrap justify-end gap-2">
                    <AccionesActualizacion
                      empresa={empresa}
                      aviso={aviso}
                      ocupado={bloqueado}
                      ejecutar={mantener}
                      pedirConfirmacion={pedirConfirmacion}
                      actualizar={actualizar}
                      permiteActualizar={(empresa.esPiloto || ciclo.aprobada) && puedeActualizar(ciclo, empresa)}
                    />
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </SESTable>
    </div>
  )
}
