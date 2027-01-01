import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FileText } from 'lucide-react'
import SESSection from '../../ui/layout/SESSection'
import { useAuth } from '../../../context/AuthContext.jsx'
import { listarRemitos } from '../../../services/remitosService.js'
import {
  ORDEN_INICIAL,
  elegirPeriodo,
  filtrosIniciales,
  ordenarPor,
  parametrosConsulta,
  recargarCriterios,
  sincronizarBorrador,
} from '../listado/listadoComprobantes.js'
import { BarraOrden, FiltrosComprobantes } from '../listado/ListadoComprobantesVista.jsx'
import PestanasComprobantes from '../PestanasComprobantes.jsx'
import ResultadoRemitos from './ResultadoRemitos.jsx'
import { COLUMNAS_REMITOS, criteriosRemitosRecordados, recordarCriteriosRemitos } from './criteriosRemitos.js'

export default function ListadoRemitos({ acciones }) {
  const { usuario } = useAuth()
  const navigate = useNavigate()
  const clave = `${usuario?.empresaId}:${usuario?.id}`
  const [criterios, setCriterios] = useState(() => recargarCriterios(criteriosRemitosRecordados(clave)))
  const [filtros, setFiltros] = useState(criterios.filtros)
  const [respuesta, setRespuesta] = useState(null)

  useEffect(() => {
    const control = new AbortController()
    recordarCriteriosRemitos(clave, criterios)
    listarRemitos(parametrosConsulta(criterios), { signal: control.signal })
      .then((data) => {
        if (!control.signal.aborted) setRespuesta({ criterios, filas: data.data, paginacion: data.paginacion })
      })
      .catch((error) => {
        if (control.signal.aborted) return
        const mensaje = error?.name === 'RemitosServiceError' ? error.message : 'No se pudieron consultar los remitos.'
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
    <SESSection title="Comprobantes" subtitle="Remitos registrados." icon={FileText} actions={acciones}>
      <PestanasComprobantes />
      <FiltrosComprobantes filtros={filtros} onCambiar={setFiltros} onBuscar={buscar} onRestablecer={restablecer} />
      <BarraOrden
        criterios={criterios}
        columnas={COLUMNAS_REMITOS}
        cargando={consulta.cargando === true}
        onOrdenInicial={() => setCriterios((actual) => ({ ...actual, ...ORDEN_INICIAL, pagina: 1 }))}
        onActualizar={actualizar}
      />
      <ResultadoRemitos
        consulta={consulta}
        criterios={criterios}
        onVer={(id) => navigate(`/comprobantes/remitos/${id}`)}
        onOrdenar={(orden) => setCriterios((actual) => ordenarPor(actual, orden))}
        onPagina={(pagina) => setCriterios((actual) => ({ ...actual, pagina }))}
        onPorPagina={(porPagina) => setCriterios((actual) => ({ ...actual, porPagina, pagina: 1 }))}
        onReintentar={actualizar}
      />
    </SESSection>
  )
}
