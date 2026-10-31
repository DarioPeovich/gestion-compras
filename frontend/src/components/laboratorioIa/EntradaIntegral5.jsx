import SESBadge from '../ui/feedback/SESBadge'
import SESButton from '../ui/actions/SESButton'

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

// Bloque de la sección D con el estado de preparación de la entrada INTEGRAL_5. Es PRESENTACIONAL: el pedido al servidor lo hacen «Ver JSON
// para la IA» y «Nueva consulta IA» (consultaIntegral5.js). `vigente` indica si la preparación mostrada corresponde a las confirmaciones
// actuales de la sección C; si cambiaron, se la marca como desactualizada y no se muestra su JSON.
export default function EntradaIntegral5({ estado, vigente = true, verJson = false, onVerJson = () => {} }) {
  const { preparacion, preparando, errorPreparacion } = estado
  return (
    <div className="mt-4 rounded border border-slate-200 px-3 py-2" data-seccion="entrada-integral-5">
      <p className="text-sm text-slate-700">
        <strong>Entrada INTEGRAL_5</strong> (<code>LABORATORIO_IA_ENTRADA_2</code>): la arma el servidor con el matching y las presentaciones UNIDAD / PACK que confirmaste en la sección C.
        Es la entrada que recibe «Nueva consulta a la IA». No se envía nada desde esta pantalla.
      </p>
      {preparando && <p className="mt-2 text-sm text-slate-600">Consultando al servidor…</p>}
      {errorPreparacion && <p className="mt-2 text-sm text-red-700">{errorPreparacion}</p>}
      {preparacion != null && !vigente && (
        <p className="mt-2 text-sm text-amber-800" data-preparacion-desactualizada>
          La preparación mostrada quedó desactualizada: las confirmaciones de la sección C cambiaron. Volvé a consultarla con «Ver JSON para la IA»; «Nueva consulta a la IA» la renueva antes de pedir confirmación.
        </p>
      )}
      {preparacion != null && vigente && <ResultadoEntradaIntegral5 resultado={preparacion} verJson={verJson} onVerJson={onVerJson} />}
    </div>
  )
}
