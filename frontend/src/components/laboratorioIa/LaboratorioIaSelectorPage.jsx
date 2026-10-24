import { useEffect, useState } from 'react'
import { ArrowLeft, FlaskConical } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import SESBadge from '../ui/feedback/SESBadge'
import SESButton from '../ui/actions/SESButton'
import SESSection from '../ui/layout/SESSection'
import SESTable from '../ui/data/SESTable'
import { formatearFecha } from '../documentos/documentosPresentacion'
import { listarDocumentosLaboratorio } from '../../services/laboratorioIaService'
import { etiquetaComprobante, etiquetaProveedor } from './laboratorioIaPresentacion'

// Selector experimental del Laboratorio IA: pendientes y procesados, sin tocar la bandeja operativa.
export default function LaboratorioIaSelectorPage() {
  const navigate = useNavigate()
  const [documentos, setDocumentos] = useState([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [filtro, setFiltro] = useState('TODOS')

  useEffect(() => {
    let vigente = true
    listarDocumentosLaboratorio()
      .then((lista) => { if (vigente) setDocumentos(lista) })
      .catch((causa) => { if (vigente) setError(causa?.message || 'No se pudieron cargar los documentos.') })
      .finally(() => { if (vigente) setCargando(false) })
    return () => { vigente = false }
  }, [])

  const visibles = documentos.filter((documento) => filtro === 'TODOS' || documento.estado === filtro)

  return (
    <SESSection
      title="Laboratorio IA"
      subtitle="Experimental y de sólo lectura: elegí una factura para revisar el contexto que recibiría la IA."
      icon={FlaskConical}
      actions={(
        <SESButton variant="secondary" onClick={() => navigate('/documentos-compras')}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Volver a Documentos
        </SESButton>
      )}
    >
      <div className="mb-4 flex items-center gap-2 text-sm">
        <label htmlFor="filtro-laboratorio" className="text-slate-600">Estado</label>
        <select
          id="filtro-laboratorio"
          value={filtro}
          onChange={(event) => setFiltro(event.target.value)}
          className="rounded border border-gray-300 px-2 py-1.5 text-sm text-gray-700"
        >
          <option value="TODOS">Pendientes y procesados</option>
          <option value="PENDIENTE">Pendientes</option>
          <option value="PROCESADO">Procesados</option>
        </select>
      </div>

      {cargando && <p className="py-10 text-center text-sm text-slate-600">Cargando documentos…</p>}
      {!cargando && error && <p className="py-10 text-center text-sm text-red-700">{error}</p>}
      {!cargando && !error && visibles.length === 0 && (
        <p className="py-10 text-center text-sm text-slate-600">No hay documentos para mostrar.</p>
      )}
      {!cargando && !error && visibles.length > 0 && (
        <SESTable>
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 font-semibold">Proveedor</th>
              <th className="px-4 py-3 font-semibold">Comprobante</th>
              <th className="px-4 py-3 font-semibold">Fecha de carga</th>
              <th className="px-4 py-3 font-semibold">Estado</th>
              <th className="px-4 py-3 font-semibold">OCR</th>
              <th className="px-4 py-3 text-right font-semibold">Acción</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {visibles.map((documento) => (
              <tr key={documento.id} className="text-sm text-slate-700">
                <td className="px-4 py-3">{etiquetaProveedor(documento.proveedor)}</td>
                <td className="px-4 py-3">{etiquetaComprobante(documento.comprobante)}</td>
                <td className="whitespace-nowrap px-4 py-3">{formatearFecha(documento.createdAt)}</td>
                <td className="px-4 py-3">
                  <SESBadge variant={documento.estado === 'PROCESADO' ? 'success' : 'warning'}>
                    {documento.estado === 'PROCESADO' ? 'Procesado' : 'Pendiente'}
                  </SESBadge>
                </td>
                <td className="px-4 py-3">{documento.versionOcr === 'compras_documento_v2' ? 'V2' : documento.versionOcr ?? 'Sin OCR'}</td>
                <td className="px-4 py-3 text-right">
                  <SESButton size="sm" onClick={() => navigate(`/documentos-compras/${documento.id}/laboratorio-ia`)}>
                    Abrir laboratorio
                  </SESButton>
                </td>
              </tr>
            ))}
          </tbody>
        </SESTable>
      )}
    </SESSection>
  )
}
