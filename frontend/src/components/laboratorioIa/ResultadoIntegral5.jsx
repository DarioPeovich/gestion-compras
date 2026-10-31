import SESBadge from '../ui/feedback/SESBadge'
import SESSection from '../ui/layout/SESSection'
import {
  AVISO_VERIFICACION_SES, casosDeRenglon, casosDelPie, comparacionDe, conciliacionSesDeRenglon, convertidoDeRenglon, derivacionPorId,
  diagnosticosDeRenglon, etiquetaComparacion, etiquetaDestino, resumenGlobal, varianteDeEstado,
} from './laboratorioIaIntegral5'
import { DESCONOCIDO, valorOVacio } from './laboratorioIaPresentacion'

// Laboratorio IA — Etapa 2.3: detalle de una ejecución guardada INTEGRAL_5. Vista propia (no usa el visor económico de INTEGRAL_3).
// Todo lo económico lo calculó el evaluador existente en el servidor, ejecutando las fórmulas y condiciones ORIGINALES de la
// respuesta guardada; acá sólo se muestra. Es una verificación de SES: no hay controles de confirmación (eso es del operador, después).

const Estado = ({ valor }) => <SESBadge variant={varianteDeEstado(valor)} size="sm">{valor ?? DESCONOCIDO}</SESBadge>
const Comparacion = ({ resultado }) => <SESBadge variant={varianteDeEstado(resultado)} size="sm">{etiquetaComparacion(resultado)}</SESBadge>

// Cabecera de la tabla de destinos (renglones y pie): qué declaró la IA y qué calculó SES ejecutando las fórmulas de la IA.
const CABECERA_DESTINOS = (
  <thead className="text-slate-500">
    <tr><th className="px-2">Destino</th><th className="px-2">Selección</th><th className="px-2">Calculado por SES (fórmulas de la IA)</th><th className="px-2">Declarado por la IA</th><th className="px-2">Declarado vs calculado</th></tr>
  </thead>
)

function Operandos({ lista, titulo }) {
  if (!lista?.length) return null
  return (
    <div>
      <p className="text-slate-500">{titulo}</p>
      <ul className="list-disc pl-5">
        {lista.map((item) => (
          <li key={item.identificador}>
            <code>{item.identificador}</code> · {item.origen}{item.magnitud ? ` · ${item.magnitud}` : ''}{item.tipo ? ` · ${item.tipo}` : ''}{item.valor != null ? ` = ${item.valor}` : ''}
          </li>
        ))}
      </ul>
    </div>
  )
}

// Fórmula y condición ORIGINALES de una derivación de la respuesta guardada.
function Derivacion({ id, respuesta, etiqueta }) {
  const derivacion = derivacionPorId(respuesta, id)
  return (
    <div className="rounded border border-slate-200 p-2" data-derivacion={id}>
      <p className="font-medium">{etiqueta} <code>{id}</code></p>
      {derivacion == null ? <p className="text-slate-500">No figura en la respuesta guardada.</p> : (
        <div className="space-y-1">
          <p>Tipo: {derivacion.tipo}{derivacion.formula ? <> · Fórmula: <code>{derivacion.formula}</code></> : null}</p>
          <Operandos lista={derivacion.operandos} titulo="Operandos" />
          <p>Condición (<code>condicionJs</code>): <code>{derivacion.condicionJs ?? '—'}</code></p>
          <Operandos lista={derivacion.datosCondicion} titulo="Datos de la condición" />
          {derivacion.explicacionCondicionJs && <p className="text-slate-600">Explicación de la IA: {derivacion.explicacionCondicionJs}</p>}
        </div>
      )}
    </div>
  )
}

function FilaDestino({ caso, evaluacion, respuesta }) {
  const comparacion = comparacionDe(evaluacion, caso)
  const alternativas = Object.entries(caso.condiciones ?? {})
  return (
    <>
      <tr className="align-top" data-destino={`${caso.ambito}.${caso.destino}`}>
        <td className="px-2 py-1">{etiquetaDestino(caso.destino)}</td>
        <td className="px-2 py-1"><Estado valor={caso.estado} /></td>
        <td className="px-2 py-1 font-mono">{valorOVacio(caso.valor)}</td>
        <td className="px-2 py-1 font-mono">{valorOVacio(caso.valorDeclaradoIa)}</td>
        <td className="px-2 py-1">
          <Comparacion resultado={comparacion?.resultado ?? 'NO_COMPARABLE'} />
          {comparacion?.diferencia != null && comparacion.diferencia !== '0' && <span className="ml-1 text-slate-500">dif. {comparacion.diferencia} (tolerancia {comparacion.tolerancia})</span>}
        </td>
      </tr>
      <tr>
        <td colSpan={5} className="px-2 pb-2">
          {caso.motivo && <p className="text-xs text-amber-800">{caso.motivo}</p>}
          <details className="text-xs">
            <summary className="cursor-pointer">Fórmula aplicada y alternativas ({alternativas.length})</summary>
            <div className="mt-1 space-y-2">
              {caso.derivacionAplicada
                ? <Derivacion id={caso.derivacionAplicada} respuesta={respuesta} etiqueta="Fórmula seleccionada" />
                : <p className="text-slate-600">Ninguna fórmula quedó seleccionada ({caso.estado}).</p>}
              {alternativas.filter(([id]) => id !== caso.derivacionAplicada).map(([id, estadoCondicion]) => (
                <div key={id} className="space-y-1">
                  <p>Alternativa <code>{id}</code>: condición <Estado valor={estadoCondicion} /> {estadoCondicion === 'FALSA' ? '(descartada)' : ''}</p>
                  <Derivacion id={id} respuesta={respuesta} etiqueta="Alternativa" />
                </div>
              ))}
            </div>
          </details>
        </td>
      </tr>
    </>
  )
}

function Comprobaciones({ comprobaciones }) {
  if (comprobaciones.length === 0) return <p className="text-xs text-slate-500">Sin comprobaciones documentales para este renglón.</p>
  return (
    <details className="text-xs">
      <summary className="cursor-pointer">Comprobaciones documentales ({comprobaciones.length})</summary>
      <ul className="mt-1 space-y-1">
        {comprobaciones.map((item) => (
          <li key={item.codigo}>
            <Estado valor={item.resultado} /> <strong>{item.codigo}</strong>: {item.detalle}
            {item.esperado != null && <span> · esperado {item.esperado} · informado {item.informado} · diferencia {item.diferencia}</span>}
          </li>
        ))}
      </ul>
    </details>
  )
}

function Renglon({ renglon, entrada, respuesta, evaluacion }) {
  const { numeroLinea } = renglon
  const columnas = entrada?.observadoEnDocumento?.columnas ?? []
  const articulo = (entrada?.conocidoPorSes?.articulosPorRenglon ?? []).find((item) => item.numeroLinea === numeroLinea)
  const presentacion = (entrada?.confirmadoPorOperador?.renglones ?? []).find((item) => item.numeroLinea === numeroLinea)
  const declarado = (respuesta?.renglones ?? []).find((item) => item.numeroLinea === numeroLinea)
  const convertido = convertidoDeRenglon(evaluacion, numeroLinea)
  const conciliacion = conciliacionSesDeRenglon(evaluacion, numeroLinea)
  const casos = casosDeRenglon(evaluacion, numeroLinea)
  const componentes = Object.entries(declarado ?? {}).filter(([, valor]) => valor != null && typeof valor === 'object' && !Array.isArray(valor) && 'estado' in valor && 'valor' in valor)
  return (
    <details className="rounded border border-slate-200 p-3" data-renglon={numeroLinea}>
      <summary className="cursor-pointer text-sm font-medium">
        Renglón {numeroLinea} · {valorOVacio(renglon.descripcionImpresa)}
        {' '}· SES {articulo?.articuloSesId ?? '—'} ({valorOVacio(articulo?.maestro?.descripcion)})
        {' '}· {presentacion ? `${presentacion.modoFacturacion}${presentacion.unidadesPorPackConfirmadas ? ` ×${presentacion.unidadesPorPackConfirmadas}` : ''}` : 'sin presentación'}
        {' '}{casos.some((caso) => caso.estado === 'CONTRADICCION') && <Estado valor="CONTRADICCION" />}
        {casos.some((caso) => caso.estado === 'PENDIENTE') && <Estado valor="PENDIENTE" />}
      </summary>
      <div className="mt-2 space-y-3 text-xs">
        <section>
          <h5 className="font-semibold">Evidencia documental</h5>
          <p>Código {valorOVacio(renglon.codigoImpreso)} · Cantidad impresa {valorOVacio(renglon.cantidadImpresa)}</p>
          <p className="text-slate-600">
            {(renglon.celdas ?? []).map((celda) => `${columnas.find((columna) => columna.ordenColumna === celda.ordenColumna)?.encabezadoImpreso ?? `Col ${celda.ordenColumna}`}: ${valorOVacio(celda.valorImpreso)}`).join(' · ')}
          </p>
        </section>
        <section>
          <h5 className="font-semibold">Artículo SES y presentación confirmada</h5>
          <p>
            Artículo {articulo?.articuloSesId ?? '—'} · PackVenta del maestro {valorOVacio(articulo?.maestro?.unidadesPorPackVenta)} · Presentación{' '}
            {presentacion ? `${presentacion.modoFacturacion}${presentacion.unidadesPorPackConfirmadas ? `, ${presentacion.unidadesPorPackConfirmadas} unidades por pack` : ''}` : DESCONOCIDO} (confirmada por el operador)
          </p>
        </section>
        <section>
          <h5 className="font-semibold">Valores declarados por la IA</h5>
          <ul className="list-disc pl-5">
            {componentes.map(([nombre, componente]) => (
              <li key={nombre}>{etiquetaDestino(nombre)}: <span className="font-mono">{valorOVacio(componente.valor)}</span> ({componente.estado}){componente.calculo ? ` · cálculo de la IA: ${componente.calculo}` : ''}</li>
            ))}
          </ul>
        </section>
        <section>
          <h5 className="font-semibold">Cálculo de SES con las fórmulas originales</h5>
          <table className="w-full text-left">
            {CABECERA_DESTINOS}
            <tbody>{casos.map((caso) => <FilaDestino key={caso.destino} caso={caso} evaluacion={evaluacion} respuesta={respuesta} />)}</tbody>
          </table>
        </section>
        <section>
          <h5 className="font-semibold">Conversión por PackVenta a magnitudes SES</h5>
          {convertido == null ? <p>Sin conversión.</p> : (
            <ul className="list-disc pl-5">
              <li>Valores físicos calculados por SES (antes de convertir): cantidad física {valorOVacio(convertido.cantidadFisica)} · costo unitario físico {valorOVacio(convertido.costoUnitarioFisico)}</li>
              <li>PackVenta del maestro {valorOVacio(convertido.unidadesPorPackVenta)} → efectivo {valorOVacio(convertido.packVentaEfectivo)}{convertido.packVentaNullComoUno ? ' (null tratado como 1, regla de SES)' : ''}</li>
              <li>
                Magnitudes SES (después de aplicar PackVenta): cantidad SES <span className="font-mono">{valorOVacio(convertido.cantidadSes?.valor)}</span> <Estado valor={convertido.cantidadSes?.estado} />
                {convertido.cantidadSes?.motivo ? ` (${convertido.cantidadSes.motivo})` : ''} · costo unitario SES <span className="font-mono">{valorOVacio(convertido.precioCostoUnitarioSes?.valor)}</span>{' '}
                <Estado valor={convertido.precioCostoUnitarioSes?.estado} />{convertido.precioCostoUnitarioSes?.motivo ? ` (${convertido.precioCostoUnitarioSes.motivo})` : ''}
              </li>
              {conciliacion && <li>Conciliación en magnitudes SES (cantidad SES × costo SES contra el neto informado por la IA): <Estado valor={conciliacion.resultado} /> recalculado {valorOVacio(conciliacion.netoSes)} · informado {valorOVacio(conciliacion.netoInformado)} · diferencia {valorOVacio(conciliacion.diferencia)}</li>}
            </ul>
          )}
        </section>
        <Comprobaciones comprobaciones={diagnosticosDeRenglon(evaluacion, numeroLinea)} />
      </div>
    </details>
  )
}

function ResumenGlobal({ resumen }) {
  const { validacionEstructural, formulas, condiciones, seleccion, comparaciones, discrepancias, redondeos, conciliacionDocumental, conversion } = resumen
  return (
    <div className="grid gap-2 text-xs md:grid-cols-2" data-resumen-global>
      <div>
        <strong>Validación estructural:</strong> {validacionEstructural == null ? DESCONOCIDO : <Estado valor={validacionEstructural.valida ? 'OK' : 'ERROR'} />}
      </div>
      <div>
        <strong>Ejecución de fórmulas:</strong> {formulas.evaluadas} evaluadas · {formulas.exactas} exactas · {formulas.DIFERENCIA} con diferencia · {formulas.NO_REPRODUCIBLE} no reproducibles
      </div>
      <div>
        <strong>Condiciones:</strong> {condiciones.declaradas} declaradas · {condiciones.ejecutables} ejecutables · {Object.entries(condiciones.evaluaciones).map(([estado, n]) => `${estado} ${n}`).join(' · ') || 'sin evaluaciones'}
        {condiciones.errores.length > 0 && <span> · {condiciones.errores.length} con error</span>}
      </div>
      <div>
        <strong>Selección:</strong> {seleccion.SELECCION_CORRECTA} correctas · {seleccion.CONTRADICCION} contradicciones · {seleccion.PENDIENTE} pendientes · {seleccion.SELECCION_INCORRECTA} incorrectas
      </div>
      <div>
        <strong>Declarado por la IA vs calculado por SES:</strong> {Object.entries(comparaciones).map(([estado, n]) => `${etiquetaComparacion(estado)} ${n}`).join(' · ') || 'sin comparaciones'}
        {discrepancias.length > 0 && <span> · discrepancias: {discrepancias.map(({ ambito, destino }) => `${ambito} ${destino}`).join(', ')}</span>}
        {redondeos.length > 0 && <span> · redondeo admitido: {redondeos.map(({ ambito, destino }) => `${ambito} ${destino}`).join(', ')}</span>}
      </div>
      <div>
        <strong>Conciliación documental y fiscal:</strong> {conciliacionDocumental?.estado ?? DESCONOCIDO}
        {conciliacionDocumental?.resumen && <span> · {conciliacionDocumental.resumen.ok} ok · {conciliacionDocumental.resumen.discrepancias} discrepancias · {conciliacionDocumental.resumen.noVerificables} no verificables</span>}
      </div>
      <div className="md:col-span-2">
        <strong>Conversión por PackVenta y conciliación en magnitudes SES:</strong> {conversion.convertidos} de {conversion.renglones} renglones convertidos · PackVenta null tratado como 1 en {conversion.packVentaNullComoUno} ·{' '}
        {Object.entries(conversion.conciliacion).map(([estado, n]) => `${estado} ${n}`).join(' · ') || 'sin conciliación'}
      </div>
      {conciliacionDocumental?.global?.length > 0 && (
        <details className="md:col-span-2">
          <summary className="cursor-pointer">Conciliación documental y fiscal global ({conciliacionDocumental.global.length} controles)</summary>
          <ul className="mt-1 space-y-1">
            {conciliacionDocumental.global.map((item) => (
              <li key={item.codigo}><Estado valor={item.resultado} /> <strong>{item.codigo}</strong>: {item.detalle}{item.esperado != null ? ` · esperado ${item.esperado} · informado ${item.informado}` : ''}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

export default function ResultadoIntegral5({ resultado }) {
  const evaluacion = resultado?.evaluacionEconomica ?? null
  const validacionEstructural = resultado?.contrato?.validacionEstructural ?? null
  const entrada = resultado?.entrada ?? null
  const respuesta = resultado?.respuesta ?? null
  return (
    <SESSection title="Resultado INTEGRAL_5" subtitle="Fórmulas y condiciones originales de la IA, ejecutadas por SES sobre esta ejecución guardada." variant="modern">
      <div className="space-y-3" data-resultado-integral-5>
        <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-950" role="status">{AVISO_VERIFICACION_SES}</p>
        <p className="text-xs text-slate-700" data-estado-consulta>
          Consulta: <strong>{resultado?.estadoEjecucion ?? DESCONOCIDO}</strong> (la llamada a la IA terminó) · Estructura de la respuesta:{' '}
          <strong>{validacionEstructural == null ? DESCONOCIDO : validacionEstructural.valida ? 'válida' : 'inválida'}</strong> · Interpretación económica:{' '}
          <strong>{evaluacion?.evaluada === true ? 'verificada por SES, pendiente de confirmación del operador' : 'sin verificar'}</strong>.
          Que la consulta esté completada y la estructura sea válida no significa que la interpretación económica esté validada.
        </p>
        {(evaluacion == null || evaluacion.evaluada !== true) && (
          <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900" data-sin-evaluacion>
            <p>{evaluacion?.mensaje ?? 'Esta ejecución no tiene una evaluación económica disponible.'}</p>
            {evaluacion?.errores?.length > 0 && <ul className="list-disc pl-5 text-xs">{evaluacion.errores.map((error, indice) => <li key={indice}>{error}</li>)}</ul>}
            {validacionEstructural?.errores?.length > 0 && <ul className="list-disc pl-5 text-xs">{validacionEstructural.errores.map((error, indice) => <li key={indice}>{error}</li>)}</ul>}
          </div>
        )}
        {evaluacion?.evaluada === true && (
          <>
            <ResumenGlobal resumen={resumenGlobal(evaluacion, validacionEstructural)} />
            <div className="space-y-2">
              {(entrada?.observadoEnDocumento?.renglones ?? []).map((renglon) => (
                <Renglon key={renglon.numeroLinea} renglon={renglon} entrada={entrada} respuesta={respuesta} evaluacion={evaluacion} />
              ))}
            </div>
            {casosDelPie(evaluacion).length > 0 && (
              <details className="text-xs" data-pie>
                <summary className="cursor-pointer">Pie del documento ({casosDelPie(evaluacion).length} destinos)</summary>
                <table className="mt-1 w-full text-left">
                  {CABECERA_DESTINOS}
                  <tbody>
                    {casosDelPie(evaluacion).map((caso) => <FilaDestino key={caso.destino} caso={caso} evaluacion={evaluacion} respuesta={respuesta} />)}
                  </tbody>
                </table>
              </details>
            )}
          </>
        )}
      </div>
    </SESSection>
  )
}
