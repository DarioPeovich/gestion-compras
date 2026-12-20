import { useCallback, useEffect, useState } from 'react'

import { listarMantenimientos } from '../../services/adminService.js'
import { formatearCuenta } from '../mantenimiento/mantenimientoEstado.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog.jsx'
import useSESToast from '../ui/feedback/useSESToast.js'
import AccionesMantenimiento from './AccionesMantenimiento.jsx'
import { guiaRestauracion } from './estadoRespaldos.js'
import { fechaHora24 } from './formatoFecha.js'

// Restauración de una empresa desde «Respaldos y restauración» (documento 10, sección 21.8, 6D.2). Reúne en una pantalla el recorrido: anunciar y confirmar el
// mantenimiento (los controles de «Mantenimiento por empresa»), restaurar y habilitar. Las reglas las exige el servidor; acá sólo se guía y se confirma.
const ESTADOS = {
  NINGUNO: ['success', 'Operativa'],
  AVISO: ['warning', 'Aviso'],
  BLOQUEADO: ['danger', 'Bloqueada'],
  LISTO: ['danger', 'Lista para mantenimiento'],
  NO_DISPONIBLE: ['warning', 'Instancia no disponible'],
}
const PASOS = ['Anunciar el mantenimiento', 'Confirmarlo', 'Restaurar', 'Habilitar la empresa']

export default function RestauracionPanel({ respaldo, empresa, operacion, enCurso, enviando, alRestaurar, alHabilitar, alCerrar }) {
  const { showToast } = useSESToast()
  const [fila, setFila] = useState(null)
  const [errorCarga, setErrorCarga] = useState('')
  const [aviso, setAviso] = useState(5)
  const [ocupado, setOcupado] = useState(false)
  const [confirmacion, setConfirmacion] = useState(null)
  const [confirmaRestauracion, setConfirmaRestauracion] = useState(false)

  const cargar = useCallback(async () => {
    try {
      setFila((await listarMantenimientos()).find((e) => e.empresaId === empresa.id) ?? null)
      setErrorCarga('')
    } catch (error) {
      setFila(null)
      setErrorCarga(error?.status === 503 ? error.message : 'No fue posible consultar el estado de mantenimiento.')
    }
  }, [empresa.id])

  // Se actualiza mientras el panel está abierto.
  useEffect(() => {
    const inicial = window.setTimeout(cargar, 0)
    const intervalo = window.setInterval(cargar, 5000)
    return () => { window.clearTimeout(inicial); window.clearInterval(intervalo) }
  }, [cargar])

  // Al terminar una operación el estado de mantenimiento pudo cambiar (la restauración devuelve una nueva confirmación): se consulta enseguida.
  const idOperacion = operacion?.estado === 'EN_CURSO' ? null : operacion?.id
  useEffect(() => {
    const inmediata = window.setTimeout(cargar, 0)
    return () => window.clearTimeout(inmediata)
  }, [cargar, idOperacion])

  const restaurada = operacion?.tipo === 'restauracion' && operacion.estado === 'COMPLETADA' && operacion.empresa?.id === empresa.id

  // `habilita`: la acción es la habilitación de la empresa. Si el servidor la acepta y la empresa venía de ser restaurada, el procedimiento terminó: el panel se cierra
  // (la última operación y el estado actual de la empresa quedan a la vista fuera de él). Si falla, el panel sigue abierto.
  const ejecutar = async (accion, habilita = false) => {
    if (ocupado) return
    setOcupado(true)
    let exito = false
    try {
      await accion()
      exito = true
    } catch (error) {
      showToast({ type: 'error', message: [400, 409, 503].includes(error?.status) ? error.message : 'No fue posible completar la operación.' })
    } finally {
      setConfirmacion(null)
      await cargar()
      setOcupado(false)
    }
    if (exito && habilita && restaurada) alHabilitar?.()
  }

  const estado = fila?.estado ?? 'NO_DISPONIBLE'
  const guia = guiaRestauracion(estado, { enCurso, restaurada })
  const bloqueado = enCurso || enviando || ocupado

  return (
    <section className="space-y-4 rounded-xl border-2 border-blue-200 bg-blue-50/40 p-5" aria-label={`Restaurar ${empresa.razonSocial}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Restaurar {empresa.razonSocial}</h3>
          <p className="mt-1 text-sm text-slate-600">
            Reemplaza la base de la empresa por la de este respaldo. Mientras tanto la empresa está detenida; las demás siguen operando.
          </p>
        </div>
        <SESButton size="sm" variant="secondary" onClick={alCerrar} disabled={enCurso} title="Cierra este panel; no cancela ni deshace nada">Cerrar</SESButton>
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-slate-500">Empresa</dt><dd className="font-semibold text-slate-900">{empresa.razonSocial}</dd>
        <dt className="text-slate-500">Respaldo</dt><dd className="font-semibold text-slate-900 [overflow-wrap:anywhere]">{respaldo.archivo}</dd>
        <dt className="text-slate-500">Fecha del respaldo</dt><dd className="font-semibold text-slate-900">{fechaHora24(respaldo.creadoEn)}</dd>
        <dt className="text-slate-500">Instancia asignada</dt><dd className="font-semibold text-slate-900">{fila?.instanciaId ? `Instancia ${fila.instanciaId}` : '—'}</dd>
      </dl>

      <ol className="flex flex-wrap gap-2 text-xs" aria-label="Pasos del procedimiento">
        {PASOS.map((texto, indice) => (
          <li key={texto} className={`rounded-full border px-3 py-1 ${guia.paso === indice + 1 ? 'border-blue-600 bg-blue-600 font-semibold text-white' : guia.paso > indice + 1 ? 'border-green-300 bg-green-50 text-green-800' : 'border-slate-300 bg-white text-slate-600'}`}>
            {indice + 1}. {texto}
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 text-sm">
        <span className="font-medium text-slate-900">Estado de la empresa:</span>
        <SESBadge variant={ESTADOS[estado]?.[0]}>{ESTADOS[estado]?.[1] ?? estado}</SESBadge>
        {estado === 'AVISO' && <span className="tabular-nums">{formatearCuenta(fila.segundosRestantes)}</span>}
        {estado === 'BLOQUEADO' && fila.peticiones?.length > 0 && <span className="text-slate-600">{fila.peticiones.length} petición(es) en ejecución: esperá a que terminen para confirmar.</span>}
        <span className="text-slate-600">{guia.texto}</span>
      </div>
      {errorCarga && <p className="text-sm text-red-700" role="alert">{errorCarga}</p>}

      <div className="flex flex-wrap items-center gap-2">
        {estado === 'NINGUNO' && (
          <>
            <label className="text-sm text-slate-600" htmlFor="aviso-restauracion">Aviso</label>
            <select id="aviso-restauracion" value={aviso} onChange={(evento) => setAviso(Number(evento.target.value))} className="rounded-lg border border-slate-300 px-2 py-1 text-sm">
              <option value={5}>5 minutos</option>
              <option value={10}>10 minutos</option>
            </select>
          </>
        )}
        {fila && <AccionesMantenimiento empresa={fila} aviso={aviso} ocupado={bloqueado} ejecutar={ejecutar} pedirConfirmacion={setConfirmacion} />}
        <SESButton
          size="sm"
          variant="danger"
          disabled={!guia.puede || bloqueado}
          onClick={() => setConfirmaRestauracion(true)}
          title={guia.puede ? 'Reemplaza la base de la empresa por la de este respaldo' : 'Sólo con la empresa confirmada para mantenimiento y sin otra operación en curso'}
        >
          Restaurar este respaldo
        </SESButton>
      </div>

      <SESConfirmDialog
        open={confirmacion !== null}
        title={confirmacion?.titulo ?? ''}
        message={confirmacion?.mensaje ?? ''}
        confirmLabel="Confirmar"
        loading={ocupado}
        onConfirm={() => ejecutar(confirmacion.accion, confirmacion.tipo === 'habilitar')}
        onCancel={() => setConfirmacion(null)}
      />
      <SESConfirmDialog
        open={confirmaRestauracion}
        variant="danger"
        confirmVariant="danger"
        title={`Restaurar ${empresa.razonSocial}`}
        message={`¿Reemplazar la base de ${empresa.razonSocial} por la del respaldo del ${fechaHora24(respaldo.creadoEn)}? Todo lo registrado después de esa fecha dejará de figurar en la base operativa; `
          + 'la base actual queda conservada en PostgreSQL como una copia «previa» que no se elimina. Los documentos PDF no se borran. HFSQL (WinDev) no se restaura. '
          + 'La empresa seguirá detenida hasta que la habilites.'}
        confirmLabel="Restaurar"
        loading={enviando}
        onConfirm={() => { setConfirmaRestauracion(false); alRestaurar() }}
        onCancel={() => setConfirmaRestauracion(false)}
      />
    </section>
  )
}
