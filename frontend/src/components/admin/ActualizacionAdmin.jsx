import { Rocket, Server } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { consultarDistribucion, consultarInfraestructura, listarMantenimientos, operarDistribucion } from '../../services/adminService.js'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog.jsx'
import useSESToast from '../ui/feedback/useSESToast.js'
import SESSection from '../ui/layout/SESSection.jsx'
import EtapasActualizacion from './EtapasActualizacion.jsx'
import { describirInstancias, etapaActualizacion, ETAPAS, notaEstadoActual } from './estadoActualizacion.js'
import { ACCIONES, avanceEmpresas, presentarDistribucion, resumirCiclo } from './estadoDistribucion.js'
import { presentarInstalacion } from './estadoInstalacion.js'
import InformacionActualizacion from './InformacionActualizacion.jsx'
import { PanelDistribuir, PanelEvaluar, PanelFinalizar, PanelInstalar } from './PasosActualizacion.jsx'
import ResumenOperacion from './ResumenOperacion.jsx'
import useOperacion from './useOperacion.js'
import VentanaOperacion from './VentanaOperacion.jsx'
import VersionesAdmin from './VersionesAdmin.jsx'

// Actualización de versiones desde SES Central (documento 10, secciones 21.5 y 21.6): pantalla de información general y asistente por etapas.
// La etapa y el paso salen siempre del estado del servidor; acá sólo se guardan la elección del momento y la ventana abierta.
const PANELES = { instalar: PanelInstalar, evaluar: PanelEvaluar, distribuir: PanelDistribuir, finalizar: PanelFinalizar }
const SITUACION = { Actualizada: 'success', Falló: 'danger', 'Actualizando…': 'warning' }

const Ayuda = () => (
  <details className="border-b border-slate-100 px-5 py-3 text-sm text-slate-600">
    <summary className="cursor-pointer font-medium text-blue-700">¿Cómo se actualiza una versión?</summary>
    <ol className="mt-3 list-decimal space-y-1 pl-5">
      <li><strong>Instalar</strong> la versión nueva en la instancia disponible, la que no tiene empresas.</li>
      <li><strong>Evaluar</strong>: elegir la empresa piloto, anunciar y confirmar su mantenimiento, <strong>actualizarla</strong> y <strong>habilitarla</strong>. Opera con la versión nueva el tiempo que haga falta y se <strong>aprueba</strong> la versión exacta cuando estés conforme.</li>
      <li><strong>Distribuir</strong> a las demás empresas, confirmadas en mantenimiento: de a una, y se detiene en la primera falla. Después, habilitarlas. <strong>Suspender</strong> impide que entren más empresas; para reanudar se aprueba de nuevo.</li>
      <li><strong>Finalizar</strong>: <strong>promover</strong> la versión nueva a oficial (ESTABLE), cuando todas las activas están actualizadas y habilitadas.</li>
    </ol>
    <p className="mt-2">Con una operación en curso no se puede iniciar otra, tampoco suspender.</p>
  </details>
)

export default function ActualizacionAdmin() {
  const { showToast } = useSESToast()
  const hook = useOperacion()
  const { operacion, ventana, enCurso, consultada, lanzar, verDetalle, cerrar } = hook
  const [estado, setEstado] = useState(null)
  const [error, setError] = useState('')
  const [infra, setInfra] = useState(null)
  const [errorInfra, setErrorInfra] = useState('')
  const [consultando, setConsultando] = useState(false)
  const [abierto, setAbierto] = useState(false)
  const [busqueda, setBusqueda] = useState(0)
  const [versionElegida, setVersionElegida] = useState(null)
  // Tras una actualización finalizada, la persona pide expresamente empezar otra (el servidor sólo recuerda la última operación). Se guarda la
  // operación de finalización que descartó, para que valga sólo para ésa y no para una finalización posterior.
  const [descartada, setDescartada] = useState(null)
  const otra = Boolean(operacion?.id) && descartada === operacion.id
  const [eleccion, setEleccion] = useState('')
  const [marcadas, setMarcadas] = useState([])
  const [aviso, setAviso] = useState(5)
  const [ocupado, setOcupado] = useState(false)
  const [confirmacion, setConfirmacion] = useState(null)

  const cargar = useCallback(async () => {
    try {
      const [distribucion, mantenimientos] = await Promise.all([consultarDistribucion(), listarMantenimientos().catch(() => [])])
      setEstado({ distribucion, mantenimientos })
      setError('')
    } catch (causa) {
      // Sin respuesta no se dejan datos ni acciones anteriores.
      setEstado(null)
      setError(causa?.status === 409 ? causa.message : 'No fue posible consultar la distribución.')
    }
  }, [])

  const cargarInfra = useCallback(async () => {
    setConsultando(true)
    try {
      setInfra(await consultarInfraestructura())
      setErrorInfra('')
    } catch (causa) {
      setInfra(null)
      setErrorInfra(causa?.status === 409 ? causa.message : 'No fue posible consultar las versiones.')
    } finally {
      setConsultando(false)
    }
  }, [])

  const recargarTodo = useCallback(() => { cargar(); cargarInfra() }, [cargar, cargarInfra])

  useEffect(() => {
    const inicial = window.setTimeout(cargar, 0)
    const intervalo = window.setInterval(cargar, enCurso ? 3000 : 5000)
    return () => { window.clearTimeout(inicial); window.clearInterval(intervalo) }
  }, [cargar, enCurso, operacion?.estado])

  // Se actualiza mientras la sección está abierta: así vuelve sola cuando el ejecutor o una instancia se restablecen.
  useEffect(() => {
    const inicial = window.setTimeout(cargarInfra, 0)
    const intervalo = window.setInterval(cargarInfra, 15000)
    return () => { window.clearTimeout(inicial); window.clearInterval(intervalo) }
  }, [cargarInfra])

  const ciclo = estado ? resumirCiclo(estado.distribucion, estado.mantenimientos) : null
  const instanciaPiloto = ciclo && infra ? (infra.instancias.find((i) => i.id === ciclo.piloto.id) ?? null) : null
  // Sin la última operación y sin la consulta de las instancias no se decide la etapa: evita mostrar una orientación equivocada al cargar.
  const listo = Boolean(ciclo) && consultada && (infra !== null || errorInfra !== '')
  const etapa = listo ? etapaActualizacion(ciclo, { instancia: instanciaPiloto, operacion, versionElegida, otra }) : null
  const bloqueado = enCurso || ocupado || ventana?.enviando === true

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

  const operar = (pedido) => {
    setConfirmacion(null)
    setMarcadas([])
    lanzar(
      { accion: pedido.accion, version: ciclo.piloto.version, instancia: ciclo.piloto.id, coincide: (o) => o.tipo === 'distribucion' && o.accion === pedido.accion },
      () => operarDistribucion(pedido),
    )
  }

  const confirmar = (titulo, mensaje, pedido, variante) => setConfirmacion({ titulo, mensaje, variante, accion: () => operar(pedido), directa: true })

  const actualizar = (empresas) => confirmar(
    'Actualizar empresas',
    `¿Actualizar ${empresas.map((e) => e.razonSocial).join(', ')} a la versión ${ciclo.piloto.version}? Cada base se respalda, se migra y se verifica. Quedan en mantenimiento hasta que las habilites.`,
    { accion: 'distribuir', empresas: empresas.map((e) => e.id) },
  )

  const utilizar = () => setConfirmacion({
    titulo: 'Utilizar versión ya instalada',
    mensaje: `¿Usar la versión ${ciclo.piloto.version}, que ya está en la instancia ${ciclo.piloto.id}, como la versión nueva a distribuir? No hay evidencia de que se haya instalado para esta actualización: confirmá que es la que querés. No se instala ni se modifica nada; sólo se sigue con la elección de la empresa piloto.`,
    accion: () => { setVersionElegida(ciclo.piloto.version); setConfirmacion(null) },
    directa: true,
  })

  const nueva = () => {
    if (etapa.paso === 'finalizada') setDescartada(operacion.id)
    setBusqueda((veces) => veces + 1)
  }

  const alternar = () => {
    if (!abierto && !etapa.enProceso) nueva()
    setAbierto(!abierto)
  }

  const esDistribucion = Boolean(ventana?.accion)
  const ultimaEsDistribucion = operacion?.tipo === 'distribucion'
  const Panel = etapa ? PANELES[etapa.etapa] : null
  const contexto = etapa && {
    ciclo, etapa, operacion, nueva, bloqueado, enCurso, aviso, setAviso, eleccion, setEleccion, marcadas, setMarcadas, mantener, pedirConfirmacion: setConfirmacion, confirmar, actualizar, utilizar,
    instalacion: { disponible: infra !== null, piloto: instanciaPiloto, alTerminar: recargarTodo, hook, busqueda },
  }

  return (
    <>
      <VentanaOperacion
        ventana={ventana}
        operacion={operacion}
        onCerrar={cerrar}
        titulo={esDistribucion ? ACCIONES[ventana.accion] : 'Instalación de versión'}
        presentar={esDistribucion ? presentarDistribucion : presentarInstalacion}
        datos={(vista) => (esDistribucion
          ? [['Versión', vista?.version ?? ventana?.version], ['Instancia PILOTO', vista?.instancia ?? ventana?.instancia]]
          : [['Versión', ventana?.version], ['Instancia destino', `${vista?.instancia ?? ventana?.instancia ?? ''} (PILOTO)`.trim()]])}
        detalle={esDistribucion ? (vista) => vista.empresas?.length > 0 && (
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
        ) : undefined}
      />

      <SESSection
        title="Actualización de versiones"
        subtitle="Cómo funciona, en qué estado está y cuál es la próxima acción."
        icon={Server}
        contentClassName="p-0"
      >
        <InformacionActualizacion
          listo={listo}
          error={error || (estado && !ciclo ? 'No hay una instancia ESTABLE y otra PILOTO definidas.' : '')}
          etapa={etapa}
          instancias={listo ? describirInstancias(estado.distribucion, etapa) : []}
          abierto={abierto}
          onAlternar={alternar}
          resumen={operacion && (
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Registro de la última operación (así terminó; el estado actual está arriba)</p>
              <ResumenOperacion
                operacion={operacion}
                resultado={(ultimaEsDistribucion ? presentarDistribucion : presentarInstalacion)(operacion)}
                asunto={ultimaEsDistribucion
                  ? `${ACCIONES[operacion.accion] ?? 'Operación'}${operacion.version ? ` · ${operacion.version}` : ''}`
                  : `Instalación de ${operacion.version}${operacion.instancia ? ` en la instancia ${operacion.instancia}` : ''}`}
                nota={notaEstadoActual(operacion, ciclo)}
                alVerDetalle={() => verDetalle({ id: operacion.id, accion: ultimaEsDistribucion ? operacion.accion : undefined, version: operacion.version, instancia: operacion.instancia })}
              />
            </div>
          )}
        />
        <VersionesAdmin infra={{ datos: infra, error: errorInfra, cargando: consultando, recargar: cargarInfra }} />
      </SESSection>

      {abierto && etapa && (
        <SESSection
          title="Asistente de actualización"
          subtitle={`Etapa ${ETAPAS.findIndex((e) => e.id === etapa.etapa) + 1} de ${ETAPAS.length}: ${ETAPAS.find((e) => e.id === etapa.etapa).nombre}`}
          icon={Rocket}
          contentClassName="p-0"
        >
          <Ayuda />
          <div className="space-y-4 px-5 py-4">
            <EtapasActualizacion actual={etapa.etapa} completa={etapa.paso === 'finalizada'} />
            <Panel c={contexto} />
          </div>
        </SESSection>
      )}

      <SESConfirmDialog
        open={confirmacion !== null}
        title={confirmacion?.titulo ?? ''}
        message={confirmacion?.mensaje ?? ''}
        confirmLabel="Confirmar"
        variant={confirmacion?.variante === 'danger' ? 'danger' : 'default'}
        confirmVariant={confirmacion?.variante === 'danger' ? 'danger' : 'primary'}
        loading={ocupado}
        onConfirm={() => (confirmacion.directa ? confirmacion.accion() : mantener(confirmacion.accion))}
        onCancel={() => setConfirmacion(null)}
      />
    </>
  )
}
