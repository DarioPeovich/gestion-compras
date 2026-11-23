import { useCallback, useEffect, useState } from 'react'
import { FlaskConical } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import SESBadge from '../ui/feedback/SESBadge'
import SESButton from '../ui/actions/SESButton'
import SESSection from '../ui/layout/SESSection'
import { componerImagenDirectaLabo2, estadoImagenDirectaLabo2, interpretarImagenDirectaLabo2 } from '../../services/laboratorio2Service'

// Recorrido EXPERIMENTAL «imagen directa» de Laboratorio 2 (separado del OCR actual). Terra Low recibe el comprobante original (imagen o PDF) sin OCR, sin
// matching y sin Pack Compra; el documento se crea con su lectura documental. Después de confirmar artículos y Pack Compra, SES incorpora sus datos internos y
// compone la ejecución «Fiscal completo». Ningún valor de Terra (cantidad física incluida) se recalcula ni se corrige; no se registra ningún comprobante.

const usd = (valor) => (valor == null ? 'sin tarifa' : `USD ${Number(valor).toFixed(4)}`)

// Página de entrada: sube el original y hace UNA llamada a Terra Low.
export default function Labo2ImagenDirectaPage() {
  const navigate = useNavigate()
  const [archivo, setArchivo] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')
  const interpretar = async () => {
    if (archivo == null || enviando) return
    if (!window.confirm('EXPERIMENTAL: se hará UNA consulta real a Terra Low (gpt-6.1-terra, razonamiento low) con el archivo original, sin OCR previo, y se creará un documento nuevo. No se registra ningún comprobante. ¿Continuar?')) return
    setEnviando(true)
    setError('')
    try {
      const resultado = await interpretarImagenDirectaLabo2(archivo)
      navigate(`/documentos-compras/${resultado.documentoId}/labo-2`)
    } catch (causa) {
      setError(causa?.message || 'La interpretación no se completó.')
      setEnviando(false)
    }
  }
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4" data-imagen-directa-pagina>
      <SESSection title="Laboratorio 2 — imagen directa (experimental)" variant="modern" subtitle="Terra Low interpreta el comprobante original, sin OCR previo, y SES continúa con el matching, el Pack Compra y Review.">
        <div className="space-y-3 text-sm text-slate-700">
          <p><SESBadge variant="warning">Experimental</SESBadge> Se conserva el original, la respuesta completa, el tiempo, los tokens y el costo estimado. El recorrido con OCR no se modifica.</p>
          <input type="file" accept="image/jpeg,image/png,application/pdf" data-imagen-directa-archivo onChange={(evento) => setArchivo(evento.target.files?.[0] ?? null)} disabled={enviando} />
          <div>
            <SESButton variant="primary" size="sm" disabled={archivo == null || enviando} onClick={interpretar}>
              <FlaskConical size={14} /> {enviando ? 'Consultando… (puede tardar un minuto)' : 'Interpretar con Terra (imagen directa)'}
            </SESButton>
          </div>
          {error && <p className="text-red-800" role="alert">{error}</p>}
        </div>
      </SESSection>
    </div>
  )
}

// Panel dentro de Laboratorio 2: sólo aparece si el documento tiene una interpretación de imagen directa guardada.
export function Labo2ImagenDirectaPanel({ documentoId, onComponer }) {
  const [estado, setEstado] = useState(null)
  const [componiendo, setComponiendo] = useState(false)
  const [resultado, setResultado] = useState(null)
  const [error, setError] = useState('')
  const cargar = useCallback(() => {
    let vigente = true
    estadoImagenDirectaLabo2(documentoId).then((valor) => { if (vigente) setEstado(valor) }).catch(() => { if (vigente) setEstado({ disponible: false }) })
    return () => { vigente = false }
  }, [documentoId])
  useEffect(() => cargar(), [cargar])
  if (estado?.disponible !== true) return null
  const componer = async () => {
    if (componiendo) return
    if (!window.confirm('Se compondrá la interpretación «Fiscal completo» con los artículos y el Pack Compra confirmados. Los valores de Terra no se modifican. No consulta a la IA. ¿Continuar?')) return
    setComponiendo(true)
    setError('')
    try {
      setResultado(await componerImagenDirectaLabo2(documentoId))
      onComponer?.()
    } catch (causa) {
      setError(causa?.message || 'No se pudo componer la interpretación.')
    } finally {
      setComponiendo(false)
    }
  }
  const { metricas } = estado
  return (
    <div className="mb-3 space-y-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950" data-imagen-directa-panel>
      <p><SESBadge variant="warning" size="sm">Imagen directa (experimental)</SESBadge> Terra Low leyó el original sin OCR: {estado.renglones} renglones · {metricas?.tokens?.total ?? '—'} tokens · {metricas?.duracionMs == null ? '—' : `${(metricas.duracionMs / 1000).toFixed(1)} s`} · costo estimado {usd(metricas?.costoEstimadoUsd)} (no facturado).</p>
      <p className="text-xs">Confirmá el artículo y el Pack Compra de cada renglón y después componé la interpretación. La cantidad física que entregó Terra se conserva tal cual: revisala en Review; no se recalcula ni se corrige.</p>
      <div className="flex flex-wrap items-center gap-2">
        <SESButton variant="primary" size="sm" disabled={componiendo} onClick={componer}>{componiendo ? 'Componiendo…' : 'Componer interpretación (Fiscal completo)'}</SESButton>
        {resultado != null && <Link className="underline" to={`/documentos-compras/${documentoId}/labo-2/review`} data-imagen-directa-review>Revisar y continuar a NuevoComprobante</Link>}
      </div>
      {resultado != null && <p data-imagen-directa-resultado>Interpretación compuesta ({resultado.estructura?.valida ? 'estructura válida' : 'estructura con problemas'}). Es la vigente de este documento.</p>}
      {error && <p className="text-red-800" role="alert">{error}</p>}
    </div>
  )
}
