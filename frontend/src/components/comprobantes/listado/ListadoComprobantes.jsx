import { useCallback, useEffect, useImperativeHandle, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FileText } from 'lucide-react'
import SESSection from '../../ui/layout/SESSection'
import { useAuth } from '../../../context/AuthContext.jsx'
import { listarComprobantes, listarTiposComprobante } from '../../../services/comprobantesService.js'
import {
  ORDEN_INICIAL,
  criteriosRecordados,
  elegirPeriodo,
  esTipoDelListado,
  filtrosIniciales,
  ordenarPor,
  parametrosConsulta,
  recargarCriterios,
  recordarCriterios,
  rutaDetalle,
  sincronizarBorrador,
} from './listadoComprobantes.js'
import PestanasComprobantes from '../PestanasComprobantes.jsx'
import { AvisoPendientes, BarraOrden, FiltrosComprobantes, ResultadoComprobantes } from './ListadoComprobantesVista.jsx'

export default function ListadoComprobantes({ acciones, ref }) {
  const { usuario } = useAuth()
  const navigate = useNavigate()
  const clave = `${usuario?.empresaId}:${usuario?.id}`
  // Cada cambio de `criterios` (un objeto nuevo) vuelve a consultar. Sus fechas son el rango aplicado:
  // un período relativo se recalcula al entrar, buscar o recargar, nunca al ordenar o paginar.
  const [criterios, setCriterios] = useState(() => recargarCriterios(criteriosRecordados(clave)))
  const [filtros, setFiltros] = useState(criterios.filtros)
  const [tipos, setTipos] = useState([])
  const [respuesta, setRespuesta] = useState(null)
  const [pendientes, setPendientes] = useState([])

  useEffect(() => {
    let vigente = true
    listarTiposComprobante()
      .then((lista) => { if (vigente) setTipos(lista.filter(esTipoDelListado)) })
      .catch(() => {}) // Sin catálogo queda «Todos».
    return () => { vigente = false }
  }, [])

  useEffect(() => {
    const control = new AbortController()
    recordarCriterios(clave, criterios)
    listarComprobantes(parametrosConsulta(criterios), { signal: control.signal })
      .then((data) => {
        if (control.signal.aborted) return
        setPendientes(data.pendientes)
        setRespuesta({ criterios, filas: data.data, paginacion: data.paginacion })
      })
      .catch((error) => {
        if (control.signal.aborted) return
        const mensaje = error?.name === 'ComprobantesServiceError' ? error.message : 'No se pudieron consultar los comprobantes.'
        setRespuesta({ criterios, error: mensaje })
      })
    return () => control.abort()
  }, [clave, criterios])

  const consulta = respuesta?.criterios === criterios ? respuesta : { cargando: true }

  const actualizar = useCallback(() => {
    const recargados = recargarCriterios(criterios)
    setCriterios(recargados)
    setFiltros((borrador) => sincronizarBorrador(borrador, recargados.filtros))
  }, [criterios])
  useImperativeHandle(ref, () => ({ recargar: actualizar }), [actualizar])
  const buscar = () => {
    const aplicados = elegirPeriodo(filtros, filtros.periodo)
    setFiltros(aplicados)
    setCriterios((actual) => ({ ...actual, filtros: aplicados, pagina: 1 }))
  }
  const restablecer = () => {
    const iniciales = filtrosIniciales()
    setFiltros(iniciales)
    setCriterios((actual) => ({ ...actual, filtros: iniciales, pagina: 1 }))
  }

  return (
    <SESSection title="Comprobantes" subtitle="Comprobantes, órdenes de pago y anticipos registrados." icon={FileText} actions={acciones}>
      <PestanasComprobantes />
      <AvisoPendientes pendientes={pendientes} />
      <FiltrosComprobantes etiquetaPeriodo="Período" filtros={filtros} tipos={tipos} onCambiar={setFiltros} onBuscar={buscar} onRestablecer={restablecer} />
      <BarraOrden
        criterios={criterios}
        cargando={consulta.cargando === true}
        textoIngresados="Ordenar por Últimos ingresados"
        onOrdenInicial={() => setCriterios((actual) => ({ ...actual, ...ORDEN_INICIAL, pagina: 1 }))}
        onActualizar={actualizar}
      />
      <ResultadoComprobantes
        consulta={consulta}
        criterios={criterios}
        onVer={(fila) => navigate(rutaDetalle(fila))}
        onOrdenar={(orden) => setCriterios((actual) => ordenarPor(actual, orden))}
        onPagina={(pagina) => setCriterios((actual) => ({ ...actual, pagina }))}
        onPorPagina={(porPagina) => setCriterios((actual) => ({ ...actual, porPagina, pagina: 1 }))}
        onReintentar={actualizar}
      />
    </SESSection>
  )
}
