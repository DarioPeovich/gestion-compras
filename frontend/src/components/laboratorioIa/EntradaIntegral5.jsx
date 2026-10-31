import { useState } from 'react'
import { FileJson } from 'lucide-react'
import SESBadge from '../ui/feedback/SESBadge'
import SESButton from '../ui/actions/SESButton'
import { obtenerEntradaIntegral5Laboratorio } from '../../services/laboratorioIaService'

// Laboratorio IA (Paso 2.1): estado de preparación de la entrada INTEGRAL_5 (LABORATORIO_IA_ENTRADA_2) y su JSON. El servidor la
// arma sólo con las presentaciones confirmadas que guardó (sección C); acá no se envía matching ni presentaciones. No consulta a
// la IA ni guarda nada: es para revisar lo que recibiría INTEGRAL_5 antes de autorizar cualquier consulta.
export function ResultadoEntradaIntegral5({ resultado, verJson, onVerJson }) {
  const { preparada, confirmados, requeridos, problemas, advertencias, entrada } = resultado
  return (
    <div className="mt-2 space-y-2 text-sm" data-entrada-integral-5={preparada ? 'preparada' : 'no-preparada'}>
      <div className="flex flex-wrap items-center gap-2">
        <SESBadge variant={preparada ? 'success' : 'warning'} size="sm">{preparada ? 'Entrada preparada' : 'Entrada no preparada'}</SESBadge>
        <span className="text-slate-700">
          {requeridos == null ? '' : `${confirmados} de ${requeridos} renglones con confirmación vigente.`}
        </span>
        {preparada && (
          <SESButton variant="ghost" size="sm" onClick={onVerJson}>{verJson ? 'Ocultar JSON INTEGRAL_5' : 'Ver JSON INTEGRAL_5'}</SESButton>
        )}
      </div>
      {!preparada && (
        <div>
          <p className="text-slate-700">No se arma una entrada parcial. Renglones que requieren atención:</p>
          <ul className="list-disc pl-5 text-slate-800">
            {problemas.map((problema) => (
              <li key={`${problema.numeroLinea}-${problema.codigo}`}>
                <strong>{problema.numeroLinea == null ? 'Documento' : `Renglón ${problema.numeroLinea}`}</strong> · {problema.codigo}: {problema.mensaje}
              </li>
            ))}
          </ul>
        </div>
      )}
      {advertencias.length > 0 && (
        <ul className="list-disc pl-5 text-amber-800">
          {advertencias.map((advertencia) => <li key={`${advertencia.numeroLinea}-${advertencia.codigo}`}>Renglón {advertencia.numeroLinea}: {advertencia.mensaje}</li>)}
        </ul>
      )}
      {preparada && verJson && (
        <pre className="max-h-96 overflow-auto rounded border border-slate-200 bg-slate-50 p-3 text-xs">{JSON.stringify(entrada, null, 2)}</pre>
      )}
    </div>
  )
}

export default function EntradaIntegral5({ documentoId }) {
  const [resultado, setResultado] = useState(null)
  const [verJson, setVerJson] = useState(false)
  const [consultando, setConsultando] = useState(false)
  const [error, setError] = useState('')

  const consultar = async () => {
    setConsultando(true)
    setError('')
    try {
      setResultado(await obtenerEntradaIntegral5Laboratorio(documentoId))
      setVerJson(false)
    } catch (causa) {
      setResultado(null)
      setError(causa?.message || 'No se pudo preparar la entrada INTEGRAL_5.')
    } finally {
      setConsultando(false)
    }
  }

  return (
    <div className="mt-4 rounded border border-slate-200 px-3 py-2" data-seccion="entrada-integral-5">
      <p className="text-sm text-slate-700">
        <strong>Entrada INTEGRAL_5</strong> (<code>LABORATORIO_IA_ENTRADA_2</code>): se arma con las presentaciones UNIDAD / PACK que confirmaste en la sección C.
        Sólo permite revisar el JSON: no consulta a la IA ni cambia la consulta actual.
      </p>
      <div className="mt-2">
        <SESButton variant="secondary" size="sm" onClick={() => void consultar()} disabled={consultando}>
          <FileJson className="h-4 w-4" /> {consultando ? 'Consultando…' : 'Consultar entrada INTEGRAL_5'}
        </SESButton>
      </div>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      {resultado && <ResultadoEntradaIntegral5 resultado={resultado} verJson={verJson} onVerJson={() => setVerJson((actual) => !actual)} />}
    </div>
  )
}
