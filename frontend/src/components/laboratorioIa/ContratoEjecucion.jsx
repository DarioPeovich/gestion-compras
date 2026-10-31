import SESBadge from '../ui/feedback/SESBadge'
import { etiquetaContrato } from './laboratorioIaInterpretacion'

// Laboratorio IA (Etapa 2.2): una ejecución guardada con un contrato que el laboratorio todavía no sabe mostrar (INTEGRAL_5 o una
// versión no admitida). Se informa la versión y el resultado de la validación estructural, y se deja ver la respuesta original
// tal cual. No se interpreta con el contrato de INTEGRAL_3 ni se calcula nada: la visualización económica es de la Etapa 2.3.
export function AvisoContratoSinVisualizacion({ resultado }) {
  const { contrato, respuesta } = resultado
  const validacion = contrato?.validacionEstructural ?? null
  return (
    <div className="mt-4 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950" data-contrato-sin-visualizacion={contrato?.version ?? 'sin-version'}>
      <p>
        <strong>Contrato {etiquetaContrato(contrato)}</strong>
        {contrato?.version ? ` · ${contrato.version}` : ''}: esta ejecución se guardó con un contrato que Laboratorio 1 todavía no muestra en detalle.
        No se interpreta con el contrato vigente (INTEGRAL_3) y por ahora no admite reverificación ni decisiones.
      </p>
      {validacion != null && (
        <div className="mt-2">
          <SESBadge variant={validacion.valida ? 'success' : 'danger'} size="sm">
            {validacion.valida ? 'Estructura válida' : 'Estructura inválida'}
          </SESBadge>
          {!validacion.valida && (
            <ul className="mt-1 list-disc pl-5 text-xs">{validacion.errores.map((error, indice) => <li key={indice}>{error}</li>)}</ul>
          )}
        </div>
      )}
      {respuesta != null && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs">Respuesta original de la IA (sin modificar)</summary>
          <pre className="mt-1 max-h-96 overflow-auto rounded border border-slate-200 bg-white p-2 text-xs">{JSON.stringify(respuesta, null, 2)}</pre>
        </details>
      )}
    </div>
  )
}
