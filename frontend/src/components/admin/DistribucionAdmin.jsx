import { Rocket } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { consultarDistribucion, listarMantenimientos, operarDistribucion } from '../../services/adminService.js'
import { formatearCuenta } from '../mantenimiento/mantenimientoEstado.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESTable from '../ui/data/SESTable.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog.jsx'
import useSESToast from '../ui/feedback/useSESToast.js'
import SESSection from '../ui/layout/SESSection.jsx'
import AccionesMantenimiento from './AccionesMantenimiento.jsx'
import { ACCIONES, avanceEmpresas, presentarDistribucion, puedeActualizar, resumirCiclo } from './estadoDistribucion.js'
import ResumenOperacion from './ResumenOperacion.jsx'
import useOperacion from './useOperacion.js'
import VentanaOperacion from './VentanaOperacion.jsx'

// Circuito de distribución de la versión PILOTO (documento 10, sección 21.5). Cada decisión la toma el Supervisor.
const MANTENIMIENTO = {
  NINGUNO: ['success', 'Operativa'], AVISO: ['warning', 'Aviso'], BLOQUEADO: ['danger', 'Bloqueada'],
  LISTO: ['danger', 'Lista para mantenimiento'], NO_DISPONIBLE: ['warning', 'Instancia no disponible'],
}
const SITUACION = { Actualizada: 'success', Falló: 'danger', 'Actualizando…': 'warning' }

const Ayuda = () => (
  <details className="border-b border-slate-100 px-5 py-3 text-sm text-slate-600">
    <summary className="cursor-pointer font-medium text-blue-700">¿Cómo se distribuye una versión?</summary>
    <ol className="mt-3 list-decimal space-y-1 pl-5">
      <li><strong>Elegir la piloto</strong>: la empresa que recibe primero la versión. Desde ese momento no se instala otra en PILOTO.</li>
      <li><strong>Anunciar y confirmar</strong> su mantenimiento, con los mismos controles de siempre.</li>
      <li><strong>Actualizar</strong>: respalda su base, la migra, verifica y la pasa a PILOTO. Después, <strong>Habilitar</strong>.</li>
      <li><strong>Aprobar</strong> la versión exacta, sólo después de comprobar que funciona con la piloto.</li>
      <li><strong>Distribuir</strong> a las demás, confirmadas en mantenimiento: de a una, y se detiene en la primera falla. Después, habilitarlas.</li>
      <li><strong>Suspender</strong> impide que entren más empresas; para reanudar se aprueba de nuevo.</li>
      <li><strong>Promover</strong>: PILOTO pasa a ser ESTABLE, cuando todas las activas están actualizadas y habilitadas.</li>
    </ol>
    <p className="mt-2">Con una operación en curso no se puede iniciar otra, tampoco suspender.</p>
  </details>
)

export default function DistribucionAdmin() {
  const { showToast } = useSESToast()
  const { operacion, ventana, enCurso, lanzar, verDetalle, cerrar } = useOperacion()
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [eleccion, setEleccion] = useState('')
  const [marcadas, setMarcadas] = useState([])
  const [aviso, setAviso] = useState(5)
  const [ocupado, setOcupado] = useState(false)
  const [confirmacion, setConfirmacion] = useState(null)

  const cargar = useCallback(async () => {
    try {
      const [estado, mantenimientos] = await Promise.all([consultarDistribucion(), listarMantenimientos().catch(() => [])])
      setDatos({ estado, mantenimientos })
      setError('')
    } catch (causa) {
      // Sin respuesta no se dejan datos ni acciones anteriores.
      setDatos(null)
      setError(causa?.status === 409 ? causa.message : 'No fue posible consultar la distribución.')
    }
  }, [])

  useEffect(() => {
    const inicial = window.setTimeout(cargar, 0)
    const intervalo = window.setInterval(cargar, enCurso ? 3000 : 5000)
    return () => { window.clearTimeout(inicial); window.clearInterval(intervalo) }
  }, [cargar, enCurso, operacion?.estado])

  const ciclo = datos ? resumirCiclo(datos.estado, datos.mantenimientos) : null
  const propia = operacion?.tipo === 'distribucion' ? operacion : null
  const bloqueado = enCurso || ocupado || ventana?.enviando === true
  const elegidas = ciclo ? ciclo.restantes.filter((e) => marcadas.includes(e.id)) : []

  const mantener = async (accion) => {
    if (ocupado) return
    setOcupado(true)
    try {
      await accion()
    } catch (causa) {
      showToast({ type: 'error', message: [400, 409, 503].includes(causa?.status) ? causa.message : 'No fue posible completar la operación.' })
    } finally {
      setConfirmacion(null)
      await cargar()
      setOcupado(false)
    }
  }

  const operar = (pedido, { version = ciclo.piloto.version } = {}) => {
    setConfirmacion(null)
    setMarcadas([])
    lanzar(
      { accion: pedido.accion, version, instancia: ciclo.piloto.id, coincide: (o) => o.tipo === 'distribucion' && o.accion === pedido.accion },
      () => operarDistribucion(pedido),
    )
  }

  const confirmar = (titulo, mensaje, pedido) => setConfirmacion({ titulo, mensaje, accion: () => operar(pedido), operacion: true })

  const actualizar = (empresas) => confirmar(
    'Actualizar empresas',
    `¿Actualizar ${empresas.map((e) => e.razonSocial).join(', ')} a la versión ${ciclo.piloto.version}? Cada base se respalda, se migra y se verifica. Quedan en mantenimiento hasta que las habilites.`,
    { accion: 'distribuir', empresas: empresas.map((e) => e.id) },
  )

  const boton = (texto, accion, { habilitado, ayuda, variant = 'secondary' }) => (
    <SESButton size="sm" variant={variant} disabled={bloqueado || !habilitado} onClick={accion} title={ayuda}>{texto}</SESButton>
  )

  return (
    <>
      <VentanaOperacion
        ventana={ventana}
        operacion={operacion}
        onCerrar={cerrar}
        titulo={ACCIONES[ventana?.accion] ?? 'Distribución'}
        presentar={presentarDistribucion}
        datos={(vista) => [['Versión', vista?.version ?? ventana?.version], ['Instancia PILOTO', vista?.instancia ?? ventana?.instancia]]}
        detalle={(vista) => vista.empresas?.length > 0 && (
          <div className="mt-4">
            <p className="font-medium text-slate-900">Empresas</p>
            <ul className="mt-1 space-y-1">
              {avanceEmpresas(vista, ciclo).map((empresa) => (
                <li key={empresa.id}>
                  <div className="flex items-center justify-between gap-3">
                    <span>{empresa.razonSocial}</span>
                    {vista.accion === 'distribuir' && <SESBadge variant={SITUACION[empresa.situacion] ?? 'warning'}>{empresa.situacion}</SESBadge>}
                  </div>
                  {empresa.respaldo && <p className="text-xs text-slate-500 [overflow-wrap:anywhere]">Respaldo previo: {empresa.respaldo}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}
      />

      <SESSection
        title="Distribución de la versión PILOTO"
        subtitle="Elegir la piloto, actualizarla, aprobar, distribuir y promover."
        icon={Rocket}
        actions={(
          <label className="flex items-center gap-2 text-sm text-slate-600">
            Aviso
            <select value={aviso} onChange={(event) => setAviso(Number(event.target.value))} className="rounded-lg border border-slate-300 px-2 py-1 text-sm">
              <option value={5}>5 minutos</option>
              <option value={10}>10 minutos</option>
            </select>
          </label>
        )}
        contentClassName="p-0"
      >
        <Ayuda />
        {!datos && !error && <p className="p-6 text-center text-sm text-slate-500">Consultando…</p>}
        {error && <p className="p-6 text-center text-sm text-red-700" role="alert">{error}</p>}

        <div className="space-y-3 px-5 py-4 text-sm text-slate-700 empty:hidden">
          {ciclo && (
            <>
              <p>
                PILOTO: instancia <strong>{ciclo.piloto.id}</strong>, versión <span className="font-mono text-xs">{ciclo.piloto.version ?? '—'}</span>
                {' '}<SESBadge variant={ciclo.aprobada ? 'success' : 'warning'}>{ciclo.aprobada ? 'Aprobada' : 'Sin aprobar'}</SESBadge>
                {ciclo.empresaPiloto && <> · piloto: <strong>{ciclo.empresaPiloto.razonSocial}</strong></>}
              </p>
              <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-blue-900">
                <p className="font-semibold">Siguiente paso: {enCurso ? 'Esperar el resultado' : ciclo.titulo}</p>
                <p>{enCurso ? 'Hay una operación en curso en el servidor.' : ciclo.texto}</p>
              </div>
            </>
          )}
          {operacion?.estado === 'EN_CURSO' && !propia && <p className="text-amber-800">Hay una instalación en curso: esperar a que termine.</p>}
          {propia && (
            <ResumenOperacion
              operacion={propia}
              resultado={presentarDistribucion(propia)}
              asunto={`${ACCIONES[propia.accion]}${propia.version ? ` · ${propia.version}` : ''}`}
              alVerDetalle={() => verDetalle({ id: propia.id, accion: propia.accion, version: propia.version, instancia: propia.instancia })}
            />
          )}
          {ciclo?.permitido.elegirPiloto && !ciclo.aprobada && (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="empresa-piloto">Empresa piloto</label>
              <select id="empresa-piloto" value={eleccion} onChange={(event) => setEleccion(event.target.value)} className="rounded-lg border border-slate-300 px-2 py-1">
                <option value="">Elegir…</option>
                {ciclo.restantes.filter((e) => !e.esPiloto).map((e) => <option key={e.id} value={e.id}>{e.razonSocial}</option>)}
              </select>
              {boton(ciclo.empresaPiloto ? 'Cambiar piloto' : 'Elegir como piloto', () => confirmar(
                'Elegir la empresa piloto',
                `¿Elegir ${ciclo.restantes.find((e) => e.id === eleccion)?.razonSocial} como piloto? Desde ahora no se puede instalar otra versión en PILOTO hasta promover ésta. Se puede cambiar de piloto sólo antes de empezar a actualizarla.`,
                { accion: 'piloto', empresas: [eleccion] },
              ), { habilitado: ciclo.restantes.some((e) => e.id === eleccion), ayuda: 'Elige la empresa que recibe primero la versión' })}
            </div>
          )}
        </div>

        {ciclo && (
          <>
            <SESTable className="rounded-none border-0">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-semibold">Empresa</th>
                  <th className="px-5 py-3 font-semibold">Instancia</th>
                  <th className="px-5 py-3 font-semibold">Mantenimiento</th>
                  <th className="px-5 py-3 text-right font-semibold">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {ciclo.activas.map((empresa) => {
                  const { estado, peticiones, segundosRestantes } = empresa.mantenimiento
                  return (
                    <tr key={empresa.id} className="align-top text-slate-700">
                      <td className="px-5 py-4 font-medium text-slate-900">
                        {ciclo.aprobada && !empresa.enPiloto && (
                          <input
                            type="checkbox"
                            className="mr-2"
                            aria-label={`Seleccionar ${empresa.razonSocial}`}
                            checked={marcadas.includes(empresa.id)}
                            onChange={(event) => setMarcadas((actuales) => (event.target.checked ? [...actuales, empresa.id] : actuales.filter((id) => id !== empresa.id)))}
                          />
                        )}
                        {empresa.razonSocial} {empresa.esPiloto && <SESBadge variant="warning">Piloto</SESBadge>}
                      </td>
                      <td className="px-5 py-4">{empresa.instanciaId} · {empresa.enPiloto ? 'PILOTO' : 'ESTABLE'}</td>
                      <td className="px-5 py-4">
                        <SESBadge variant={MANTENIMIENTO[estado]?.[0]}>{MANTENIMIENTO[estado]?.[1] ?? estado}</SESBadge>
                        {estado === 'AVISO' && <span className="ml-2 tabular-nums">{formatearCuenta(segundosRestantes)}</span>}
                        {peticiones.length > 0 && <p className="mt-1 text-xs">{peticiones.length} operación(es) en curso</p>}
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex flex-wrap justify-end gap-2">
                          <AccionesMantenimiento empresa={empresa.mantenimiento} aviso={aviso} ocupado={bloqueado} ejecutar={mantener} pedirConfirmacion={setConfirmacion} />
                          {!empresa.enPiloto && (empresa.esPiloto || ciclo.aprobada) && boton(
                            empresa.esPiloto ? 'Actualizar piloto' : 'Actualizar',
                            () => actualizar([empresa]),
                            { habilitado: puedeActualizar(ciclo, empresa), ayuda: puedeActualizar(ciclo, empresa) ? 'Respalda, migra, verifica y pasa la empresa a PILOTO' : 'Primero anunciar y confirmar su mantenimiento', variant: 'primary' },
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </SESTable>

            <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-5 py-4">
              {boton('Aprobar versión', () => confirmar(
                'Aprobar la versión',
                `¿Aprobar la versión ${ciclo.piloto.version} para distribuirla? Hacelo sólo después de comprobar su funcionamiento con la empresa piloto.`,
                { accion: 'aprobar', version: ciclo.piloto.version },
              ), { habilitado: ciclo.permitido.aprobar, ayuda: ciclo.permitido.aprobar ? 'Autoriza distribuir esta versión exacta' : 'La piloto tiene que estar actualizada y habilitada' })}
              {boton('Suspender distribución', () => confirmar(
                'Suspender la distribución',
                '¿Suspender la distribución? No entran más empresas a PILOTO hasta volver a aprobar. Las ya actualizadas no cambian.',
                { accion: 'suspender' },
              ), { habilitado: ciclo.permitido.suspender, ayuda: 'Retira la aprobación de la versión' })}
              {boton('Distribuir seleccionadas', () => actualizar(elegidas), {
                habilitado: elegidas.length > 0 && elegidas.every((e) => puedeActualizar(ciclo, e)), ayuda: 'Actualiza de a una las marcadas, ya confirmadas en mantenimiento',
              })}
              {boton('Distribuir todas las restantes', () => confirmar(
                'Distribuir a las restantes',
                `¿Actualizar de a una a la versión ${ciclo.piloto.version}: ${ciclo.restantes.map((e) => e.razonSocial).join(', ')}? Se detiene en la primera falla.`,
                { accion: 'distribuir', todas: true },
              ), { habilitado: ciclo.permitido.todas, ayuda: ciclo.permitido.todas ? 'Actualiza todas las que faltan' : 'Requiere versión aprobada y todas las restantes confirmadas en mantenimiento' })}
              {boton('Promover a ESTABLE', () => confirmar(
                'Promover a ESTABLE',
                `¿Promover la versión ${ciclo.piloto.version}? La instancia ${ciclo.piloto.id} pasa a ESTABLE y la ${ciclo.estable.id} queda como PILOTO.`,
                { accion: 'promover' },
              ), { habilitado: ciclo.permitido.promover, ayuda: ciclo.permitido.promover ? 'Convierte PILOTO en ESTABLE' : 'Requiere versión aprobada y todas las activas actualizadas y habilitadas', variant: 'primary' })}
            </div>
            {ciclo.inactivas > 0 && <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">Las empresas inactivas ({ciclo.inactivas}) no participan: se actualizan antes de reactivarlas, con el procedimiento de consola.</p>}
          </>
        )}
      </SESSection>

      <SESConfirmDialog
        open={confirmacion !== null}
        title={confirmacion?.titulo ?? ''}
        message={confirmacion?.mensaje ?? ''}
        confirmLabel="Confirmar"
        loading={ocupado}
        onConfirm={() => (confirmacion.operacion ? confirmacion.accion() : mantener(confirmacion.accion))}
        onCancel={() => setConfirmacion(null)}
      />
    </>
  )
}
