import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronRight, Eye, FileJson, FolderOpen, Pencil, RefreshCw, Sparkles, Undo2 } from 'lucide-react'
import SESBadge from '../ui/feedback/SESBadge'
import SESButton from '../ui/actions/SESButton'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog'
import SESSection from '../ui/layout/SESSection'
import SESTable from '../ui/data/SESTable'
import { AvisoContratoSinVisualizacion } from './ContratoEjecucion'
import EntradaIntegral5 from './EntradaIntegral5'
import useConsultaIntegral5 from './useConsultaIntegral5'
import { PROMPT_INTEGRAL_5, preparacionVigente, puedeConsultar } from './consultaIntegral5'
import ResultadoIntegral5 from './ResultadoIntegral5'
import { esVisorIntegral5 } from './laboratorioIaIntegral5'
import {
  guardarDecisionesLaboratorio,
  listarEjecucionesLaboratorio,
  obtenerEjecucionLaboratorio,
  reverificarEjecucionLaboratorio,
} from '../../services/laboratorioIaService'
import {
  CAMPOS_DECISION,
  ETIQUETAS_CONDICION,
  ETIQUETAS_ESTADO_COMPONENTE,
  ETIQUETAS_ESTADO_DERIVACION,
  ETIQUETAS_REUTILIZACION,
  ETIQUETAS_RESULTADO,
  ETIQUETAS_TRATAMIENTO,
  ETIQUETAS_VINCULO,
  MODOS_PIE,
  aceptarRenglon,
  aceptarValor,
  corregirValor,
  decisionDe,
  derivacionesDeRenglon,
  descartarDecision,
  contratoSoporta,
  etiquetaContrato,
  etiquetaObjetivo,
  etiquetaSinDerivacion,
  firmaMatching,
  importesDifieren,
  lecturaDePie,
  matchingDeEntrada,
  matchingParaConsulta,
  normalizarDecimalOperador,
  peorResultado,
  referenciaOperando,
  resumenDecisiones,
  resumenDerivaciones,
} from './laboratorioIaInterpretacion'
import { DESCONOCIDO } from './laboratorioIaPresentacion'

// Laboratorio IA — Etapa 2: interpretación integral con UNA consulta a la IA, sólo por acción explícita
// del operador. Muestra lo propuesto por la IA, la verificación independiente de SES y las decisiones
// del operador (aceptar o corregir). Cada ejecución y sus decisiones se guardan en el servidor como
// archivos JSON del laboratorio (nunca en el documento) y se pueden volver a abrir sin consultar.

function Resultado({ resultado }) {
  if (resultado == null) return <span className="text-slate-400">—</span>
  const [etiqueta, variante] = ETIQUETAS_RESULTADO[resultado] ?? [resultado, 'default']
  return <SESBadge variant={variante} size="sm">{etiqueta}</SESBadge>
}

function Valor({ componente, decision }) {
  const final = decision?.estado === 'CORREGIDO' ? decision.valor : componente?.valor
  return (
    <span className="whitespace-nowrap">
      {final ?? <span className="text-xs text-slate-400">{ETIQUETAS_ESTADO_COMPONENTE[componente?.estado] ?? DESCONOCIDO}</span>}
      {decision?.estado === 'ACEPTADO' && <Check className="ml-1 inline h-3.5 w-3.5 text-emerald-600" aria-label="aceptado" />}
      {decision?.estado === 'CORREGIDO' && <Pencil className="ml-1 inline h-3.5 w-3.5 text-blue-600" aria-label="corregido" />}
    </span>
  )
}

function Comprobaciones({ items }) {
  if (items.length === 0) return <p className="text-xs text-slate-500">Sin comprobaciones.</p>
  return (
    <ul className="space-y-1 text-xs">
      {items.map((item, indice) => (
        <li key={`${item.codigo}-${indice}`} className="flex flex-wrap items-center gap-2">
          <Resultado resultado={item.resultado} />
          <span className="text-slate-700">{item.detalle}</span>
          {item.diferencia != null && item.resultado !== 'OK' && (
            <span className="text-slate-500">esperado {item.esperado} · informado {item.informado} · diferencia {item.diferencia} (tolerancia {item.tolerancia}{item.criterio ? `: ${item.criterio}` : ''})</span>
          )}
        </li>
      ))}
    </ul>
  )
}

function EditorDecisiones({ renglon, decisiones, onCambiar }) {
  const [borradores, setBorradores] = useState({})
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-slate-700">Decisión del operador (sólo en el laboratorio)</p>
        <SESButton size="sm" variant="secondary" onClick={() => onCambiar(aceptarRenglon(decisiones, renglon))}>
          <Check className="h-4 w-4" /> Aceptar lo pendiente del renglón
        </SESButton>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {CAMPOS_DECISION.map(([campo, etiqueta]) => {
          const decision = decisionDe(decisiones, renglon.numeroLinea, campo)
          const borrador = borradores[campo] ?? decision?.valor ?? renglon[campo]?.valor ?? ''
          const valido = normalizarDecimalOperador(borrador) != null
          return (
            <div key={campo} className="rounded border border-slate-200 p-2 text-xs">
              <p className="font-medium text-slate-700">{etiqueta}</p>
              <p className="text-slate-500">IA: <Valor componente={renglon[campo]} /></p>
              <input
                aria-label={`${etiqueta} del renglón ${renglon.numeroLinea}`}
                value={borrador}
                onChange={(event) => setBorradores((actual) => ({ ...actual, [campo]: event.target.value }))}
                className={`mt-1 w-full rounded border px-2 py-1 ${valido || borrador === '' ? 'border-slate-300' : 'border-red-400'}`}
              />
              <div className="mt-1 flex flex-wrap gap-1">
                <SESButton size="sm" variant="ghost" onClick={() => onCambiar(aceptarValor(decisiones, renglon, campo))}>Aceptar</SESButton>
                <SESButton size="sm" variant="ghost" disabled={!valido} onClick={() => onCambiar(corregirValor(decisiones, renglon.numeroLinea, campo, borrador))}>Corregir</SESButton>
                {decision && (
                  <SESButton size="sm" variant="ghost" onClick={() => onCambiar(descartarDecision(decisiones, renglon.numeroLinea, campo))}>
                    <Undo2 className="h-3.5 w-3.5" />
                  </SESButton>
                )}
              </div>
              {decision && <p className={decision.estado === 'CORREGIDO' ? 'text-blue-700' : 'text-emerald-700'}>{decision.estado === 'CORREGIDO' ? `Corregido: ${decision.valor}` : 'Aceptado'}</p>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// Derivaciones de la IA (contrato INTEGRAL_3) con el análisis estructural de SES. Plegadas por defecto: los
// valores económicos siguen siendo lo principal. SES no ejecuta las fórmulas ni aprueba su reutilización.
function Derivacion({ item }) {
  const [etiqueta, variante] = ETIQUETAS_ESTADO_DERIVACION[item.analisis.estado] ?? [item.analisis.estado, 'default']
  return (
    <details className="rounded border border-slate-200 bg-white p-2" data-derivacion={etiquetaObjetivo(item.objetivo)}>
      <summary className="flex cursor-pointer flex-wrap items-center gap-2">
        <span className="font-medium text-slate-800">{etiquetaObjetivo(item.objetivo)}</span>
        <span className="text-slate-500">= {item.valorInterpretado ?? '—'}</span>
        <code className="rounded bg-slate-100 px-1 text-slate-800">{item.formula ?? 'sin fórmula'}</code>
        <SESBadge variant={variante} size="sm">{etiqueta}</SESBadge>
        <span className="text-slate-500">{ETIQUETAS_REUTILIZACION[item.reutilizacionPropuesta] ?? item.reutilizacionPropuesta}</span>
        {item.analisis.requiereInterpretacionHumana && <SESBadge variant="warning" size="sm">Requiere interpretación humana</SESBadge>}
      </summary>
      <div className="mt-2 space-y-2">
        {item.operandos.length > 0 && (
          <table className="w-full text-left">
            <thead className="text-slate-500"><tr><th className="pr-2">Operando</th><th className="pr-2">Origen</th><th className="pr-2">Magnitud</th><th className="pr-2 text-right">Valor</th><th>SES</th></tr></thead>
            <tbody>
              {item.operandos.map((operando) => (
                <tr key={operando.identificador} className="align-top">
                  <td className="pr-2 font-mono">{operando.identificador}</td>
                  <td className="pr-2">{referenciaOperando(operando)}</td>
                  <td className="pr-2">{operando.magnitud}{operando.unidad ? ` · ${operando.unidad}` : ''}</td>
                  <td className="pr-2 text-right">{operando.valor ?? '—'}</td>
                  <td>{operando.contraste.estado}{operando.contraste.estado === 'DIFIERE' ? ` (fuente ${operando.contraste.valorFuente})` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {item.condiciones.length > 0 && <ul className="list-disc pl-4">{item.condiciones.map((condicion, indice) => <li key={indice}><strong>{ETIQUETAS_CONDICION[condicion.tipo] ?? condicion.tipo}:</strong> {condicion.descripcion}</li>)}</ul>}
        <p className="text-slate-600">Motivo de la IA: {item.motivo}</p>
        {item.analisis.observaciones.length > 0 && <ul className="list-disc pl-4 text-amber-800">{item.analisis.observaciones.map((observacion, indice) => <li key={indice}>{observacion}</li>)}</ul>}
      </div>
    </details>
  )
}

function Derivaciones({ derivaciones, sinDerivacion = [], titulo = 'Derivaciones matemáticas de la IA' }) {
  const resumen = resumenDerivaciones(derivaciones)
  return (
    <details data-derivaciones>
      <summary className="cursor-pointer font-semibold">
        {titulo} ({resumen.total}): {resumen.completas} con estructura completa, {resumen.conObservaciones} con observaciones, {resumen.noDeterminadas} no determinadas, {resumen.requierenInterpretacion} requieren interpretación humana
      </summary>
      <p className="mt-1 text-slate-500">SES comprueba la estructura y los operandos; no ejecuta las fórmulas. La reutilización es una propuesta de la IA, no una aprobación.</p>
      {sinDerivacion.length > 0 && <p className="mt-1 text-amber-800">Sin derivación: {sinDerivacion.map(etiquetaSinDerivacion).join(', ')}</p>}
      <div className="mt-2 space-y-1">{derivaciones.map((item, indice) => <Derivacion key={indice} item={item} />)}</div>
    </details>
  )
}

function DetalleRenglon({ renglon, documental, verificacion, decisiones, onCambiar, derivaciones, contrato }) {
  return (
    <div className="space-y-3 bg-slate-50 p-3 text-xs text-slate-700">
      <div className="grid gap-3 lg:grid-cols-2">
        <div>
          <p className="font-semibold">Celdas impresas del renglón</p>
          <p>{(documental?.celdas ?? []).filter(({ valorImpreso }) => valorImpreso != null).map(({ ordenColumna, valorImpreso }) => `[${ordenColumna}] ${valorImpreso}`).join(' · ') || DESCONOCIDO}</p>
          <p className="mt-2 font-semibold">Evidencia citada por la IA</p>
          <ul className="list-disc pl-4">{renglon.evidencia.map((item, indice) => <li key={indice}>{item.ordenColumna != null ? `[${item.ordenColumna}] ` : ''}{item.valorImpreso ?? ''} → {item.interpretacion}</li>)}</ul>
          <p className="mt-2">Cantidad documental: {renglon.cantidadDocumental.valor ?? '—'} ({renglon.semanticaCantidadDocumental}) · Unidades por bulto: {renglon.unidadesPorBulto.valor ?? ETIQUETAS_ESTADO_COMPONENTE[renglon.unidadesPorBulto.estado]}</p>
          <p>Precio documental: {renglon.precioDocumental.valor ?? '—'} ({renglon.magnitudPrecioDocumental}{renglon.precioDocumentalIncluye.length > 0 ? `, incluye ${renglon.precioDocumentalIncluye.join(', ')}` : ''})</p>
          {renglon.descuentos.length > 0 && <p>Descuentos: {renglon.descuentos.map((descuento) => `${descuento.descripcion} ${descuento.valor}${descuento.tipo === 'PORCENTAJE' ? ' %' : ''} (${descuento.origen})`).join(' · ')}</p>}
          {renglon.renglonesRelacionados.length > 0 && <p>Renglones relacionados: {renglon.renglonesRelacionados.join(', ')}</p>}
        </div>
        <div>
          <p className="font-semibold">Cálculos de la IA</p>
          <ul className="list-disc pl-4">
            {CAMPOS_DECISION.filter(([campo]) => renglon[campo].calculo).map(([campo, etiqueta]) => <li key={campo}>{etiqueta}: {renglon[campo].calculo}</li>)}
            {renglon.calculos.map((calculo, indice) => <li key={`c-${indice}`}>{calculo.descripcion}: {calculo.expresion}{calculo.resultado != null ? ` = ${calculo.resultado}` : ''}</li>)}
          </ul>
          {renglon.incertidumbres.length > 0 && (<><p className="mt-2 font-semibold">Incertidumbres</p><ul className="list-disc pl-4">{renglon.incertidumbres.map((item, indice) => <li key={indice}>{item}</li>)}</ul></>)}
          {renglon.discrepanciasConMaestro.length > 0 && (<><p className="mt-2 font-semibold">Discrepancias con el maestro</p><ul className="list-disc pl-4">{renglon.discrepanciasConMaestro.map((item, indice) => <li key={indice}>{item}</li>)}</ul></>)}
        </div>
      </div>
      <div>
        <p className="mb-1 font-semibold">Verificación SES</p>
        <Comprobaciones items={verificacion?.comprobaciones ?? []} />
      </div>
      {derivaciones
        ? <Derivaciones derivaciones={derivaciones.derivaciones} sinDerivacion={derivaciones.sinDerivacion} />
        : <p className="text-slate-500">Esta ejecución usa el contrato {contrato ?? 'sin versión'}: no incluye derivaciones.</p>}
      <EditorDecisiones renglon={renglon} decisiones={decisiones} onCambiar={onCambiar} />
    </div>
  )
}

// Pie fiscal: evidencia documental (OCR), interpretación de la IA, su relación y el resultado de SES, en
// columnas separadas. Las líneas se unen por identidad (claveConcepto, orden o vínculo declarado); nunca se
// reemplaza una etiqueta o un importe de la IA por el del OCR de la misma posición.
const celdaEvidencia = (evidencia) => (evidencia == null
  ? <span className="text-slate-400">Sin evidencia</span>
  : <>{evidencia.etiquetaImpresa ?? '—'} · <strong>{evidencia.importe ?? '—'}</strong></>)
const celdaIa = (item, evidencia) => (
  <>
    {item.etiquetaImpresa ?? '—'} · <strong className={importesDifieren(item.importe, evidencia?.importe) ? 'text-red-700' : ''}>{item.importe ?? '—'}</strong>
  </>
)
const tratamientoDe = (item) => `${item.clasificacion} · ${ETIQUETAS_TRATAMIENTO[item.tratamiento] ?? item.tratamiento}`

function PieFiscalInterpretado({ respuesta, verificacion, entrada }) {
  const pie = lecturaDePie({ respuesta, verificacion, entrada })
  const encabezado = (columnas) => (
    <thead className="bg-slate-50 text-left text-xs text-slate-500"><tr>{columnas.map((titulo) => <th key={titulo} className="px-3 py-2">{titulo}</th>)}</tr></thead>
  )
  return (
    <div className="space-y-3" data-pie-fiscal={pie.modo}>
      <h4 className="text-sm font-semibold text-slate-800">Pie fiscal interpretado</h4>
      <p className="text-xs text-slate-500">Contrato de la respuesta: {pie.contrato ?? DESCONOCIDO}. Las columnas «Documento (OCR)» e «Interpretación IA» son independientes: se relacionan sólo por identidad.</p>

      {pie.modo === MODOS_PIE.ANTERIOR_SIN_LECTURA && (
        <>
          <p className="rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
            Respuesta del contrato anterior: una sola lista por «orden» que no distinguía apariciones de conceptos. Se muestra lo que declaró la IA, con sus propios textos e importes, sin cruzarlo con el documento. Usá «Reverificar con SES» para ver cómo se vincula cada ítem con la evidencia.
          </p>
          <SESTable>
            {encabezado(['Orden en la respuesta', 'Etiqueta (IA)', 'Importe (IA)', 'Clasificación (IA)'])}
            <tbody className="divide-y divide-slate-100 text-xs">
              {pie.items.map((item) => (
                <tr key={item.ordenRespuesta} className="text-slate-700">
                  <td className="px-3 py-1.5 text-slate-400">{item.ordenRespuesta}</td>
                  <td className="px-3 py-1.5">{item.etiquetaImpresa ?? '—'}</td>
                  <td className="px-3 py-1.5 text-right">{item.importe ?? '—'}</td>
                  <td className="px-3 py-1.5">{item.clasificacion}{item.distribuidoEnRenglones ? ' · en renglones' : ''}</td>
                </tr>
              ))}
            </tbody>
          </SESTable>
        </>
      )}

      {pie.compatibilidad && (
        <div className="space-y-2">
          <p className="rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
            Lectura de compatibilidad ({pie.compatibilidad.adaptador}): la respuesta es del contrato anterior y no se reinterpretó con el nuevo. {pie.compatibilidad.criterio}
          </p>
          <SESTable>
            {encabezado(['Ítem de la respuesta (IA)', 'Vínculo', 'Referencia', 'Criterio', 'SES'])}
            <tbody className="divide-y divide-slate-100 text-xs">
              {pie.vinculos.map((item) => (
                <tr key={item.ordenRespuesta} className={item.vinculo === 'SIN_VINCULO' ? 'bg-amber-50 text-slate-700' : 'text-slate-700'} data-vinculo={item.vinculo}>
                  <td className="px-3 py-1.5">{item.ordenRespuesta}. {item.etiquetaImpresa ?? '—'} · <strong>{item.importe ?? '—'}</strong></td>
                  <td className="px-3 py-1.5">{ETIQUETAS_VINCULO[item.vinculo] ?? item.vinculo}</td>
                  <td className="px-3 py-1.5">{item.referencia ?? '—'}</td>
                  <td className="px-3 py-1.5">{item.criterio}</td>
                  <td className="px-3 py-1.5"><Resultado resultado={item.vinculo === 'SIN_VINCULO' ? 'NO_VERIFICABLE' : null} /></td>
                </tr>
              ))}
            </tbody>
          </SESTable>
        </div>
      )}

      {pie.apariciones.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-semibold text-slate-700">Apariciones impresas (identificadas por orden)</p>
          <SESTable>
            {encabezado(['Orden', 'Documento (OCR)', 'Interpretación IA', 'Clasificación · tratamiento', 'Concepto que representa', 'SES'])}
            <tbody className="divide-y divide-slate-100 text-xs">
              {pie.apariciones.map((item) => (
                <tr key={item.orden} className="align-top text-slate-700" data-aparicion={item.orden}>
                  <td className="px-3 py-1.5 text-slate-400">{item.orden}</td>
                  <td className="px-3 py-1.5">{celdaEvidencia(item.evidencia)}</td>
                  <td className="px-3 py-1.5">{celdaIa(item, item.evidencia)}</td>
                  <td className="px-3 py-1.5">{tratamientoDe(item)}</td>
                  <td className="px-3 py-1.5">{item.claveConcepto ?? '—'}</td>
                  <td className="px-3 py-1.5"><Resultado resultado={item.resultado} /></td>
                </tr>
              ))}
            </tbody>
          </SESTable>
        </div>
      )}

      {pie.conceptos.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-semibold text-slate-700">Conceptos fiscales (identificados por claveConcepto)</p>
          <SESTable>
            {encabezado(['Concepto', 'Documento (OCR)', 'Interpretación IA', 'Clasificación · tratamiento', 'Resume / representado por', 'SES'])}
            <tbody className="divide-y divide-slate-100 text-xs">
              {pie.conceptos.map((item) => (
                <tr key={item.claveConcepto} className="align-top text-slate-700" data-concepto={item.claveConcepto}>
                  <td className="px-3 py-1.5 text-slate-400">{item.claveConcepto}</td>
                  <td className="px-3 py-1.5">{celdaEvidencia(item.evidencia)}</td>
                  <td className="px-3 py-1.5">{celdaIa(item, item.evidencia)}</td>
                  <td className="px-3 py-1.5">{tratamientoDe(item)}</td>
                  <td className="px-3 py-1.5">
                    {(item.resumeConceptos ?? []).length > 0 && <p>Resume: {item.resumeConceptos.join(', ')}</p>}
                    {(item.representadoPor ?? []).length > 0 && <p>Aparición {item.representadoPor.join(', ')}</p>}
                    {(item.resumeConceptos ?? []).length === 0 && (item.representadoPor ?? []).length === 0 && '—'}
                  </td>
                  <td className="px-3 py-1.5"><Resultado resultado={item.resultado} /></td>
                </tr>
              ))}
            </tbody>
          </SESTable>
        </div>
      )}

      {pie.observaciones.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-slate-600" data-observaciones-pie>
          {pie.observaciones.map((item, indice) => <li key={indice}>{item.detalle}</li>)}
        </ul>
      )}

      {pie.informacionAdicional.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-semibold text-slate-700">Información adicional presente sólo en el PDF (sin orden ni importe del OCR)</p>
          <ul className="list-disc pl-5 text-xs text-slate-700">
            {pie.informacionAdicional.map((item, indice) => <li key={indice}>{item.texto}{item.explicacion ? ` — ${item.explicacion}` : ''}</li>)}
          </ul>
        </div>
      )}
    </div>
  )
}

// Presentación del resultado de una ejecución (sin consultas): interpretación de la IA, verificación
// SES y decisiones del operador.
export function ResultadoInterpretacion({ resultado, matchingCambiado = false, decisiones, onCambiarDecisiones, abiertoInicial = null }) {
  const [abierto, setAbierto] = useState(abiertoInicial)
  const respuesta = resultado?.validacion?.valida ? resultado.respuesta : null
  const verificacion = resultado?.verificacion ?? null
  const documentales = new Map((resultado?.entrada?.observadoEnDocumento?.renglones ?? []).map((renglon) => [renglon.numeroLinea, renglon]))
  const encabezados = new Map((resultado?.entrada?.observadoEnDocumento?.columnas ?? []).map((columna) => [columna.ordenColumna, columna.encabezadoImpreso]))
  const verificacionPorRenglon = new Map((verificacion?.renglones ?? []).map((item) => [item.numeroLinea, item]))
  const resumen = resumenDecisiones(respuesta, decisiones)
  const { ejecucion } = resultado ?? {}

  return (
    <div className="mt-4 space-y-4">
      <dl className="grid gap-2 rounded border border-slate-200 p-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
        <div><dt className="text-xs text-slate-500">Modelo</dt><dd>{ejecucion.modelo ?? DESCONOCIDO}{ejecucion.razonamiento ? ` · ${ejecucion.razonamiento}` : ''}</dd></div>
        <div><dt className="text-xs text-slate-500">Duración</dt><dd>{ejecucion.duracionMs == null ? DESCONOCIDO : `${(ejecucion.duracionMs / 1000).toFixed(1)} s`}</dd></div>
        <div><dt className="text-xs text-slate-500">Tokens entrada / salida</dt><dd>{ejecucion.tokens?.entrada ?? '—'} / {ejecucion.tokens?.salida ?? '—'}</dd></div>
        <div><dt className="text-xs text-slate-500">Razonamiento / total</dt><dd>{ejecucion.tokens?.razonamiento ?? '—'} / {ejecucion.tokens?.total ?? '—'}</dd></div>
        <div><dt className="text-xs text-slate-500">Costo estimado</dt><dd>{ejecucion.costoEstimadoUsd == null ? 'No configurado' : `USD ${ejecucion.costoEstimadoUsd}`}</dd></div>
        <div><dt className="text-xs text-slate-500">Verificación SES</dt><dd>{verificacion ? <SESBadge variant={verificacion.estado === 'CON_DISCREPANCIAS' ? 'danger' : verificacion.estado === 'PARCIAL' ? 'warning' : 'success'} size="sm">{verificacion.estado}</SESBadge> : '—'}</dd></div>
      </dl>
      {matchingCambiado && <p className="text-sm text-amber-800">El matching cambió después de esta interpretación: el resultado corresponde al matching anterior.</p>}

      {!resultado.validacion.valida && (
        <div className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <p className="font-medium">La respuesta de la IA no cumple el contrato del laboratorio; no se verificó.</p>
          <ul className="list-disc pl-5 text-xs">{resultado.validacion.errores.map((item, indice) => <li key={indice}>{item}</li>)}</ul>
          <pre className="mt-2 max-h-64 overflow-auto text-xs">{resultado.respuestaTexto ?? JSON.stringify(resultado.respuesta, null, 2)}</pre>
        </div>
      )}

      {respuesta && (
        <>
          <div className="text-sm">
            <p><strong>Estado de la interpretación:</strong> {respuesta.estado} · <strong>Modalidad:</strong> {respuesta.interpretacionGeneral.modalidadFacturacion}</p>
            {resultado.derivaciones && (
              <p className="text-xs text-slate-600" data-resumen-derivaciones>
                Derivaciones de la IA: {resultado.derivaciones.resumen.derivaciones} ({resultado.derivaciones.resumen.completas} con estructura completa, {resultado.derivaciones.resumen.conObservaciones} con observaciones, {resultado.derivaciones.resumen.noDeterminadas} no determinadas, {resultado.derivaciones.resumen.requierenInterpretacionHumana} requieren interpretación humana); {resultado.derivaciones.resumen.valoresSinDerivacion} valores sin derivación. SES no ejecuta las fórmulas.
              </p>
            )}
            {verificacion && <p className="text-xs text-slate-600">SES: {verificacion.resumen.ok} correctas, {verificacion.resumen.redondeo} por redondeo, {verificacion.resumen.discrepancias} discrepancias, {verificacion.resumen.noVerificables} no verificables, {verificacion.resumen.advertencias} advertencias.</p>}
            {respuesta.interpretacionGeneral.ambiguedades.length > 0 && <ul className="mt-1 list-disc pl-5 text-amber-800">{respuesta.interpretacionGeneral.ambiguedades.map((item, indice) => <li key={indice}>{item}</li>)}</ul>}
          </div>

          <SESTable>
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr><th className="px-3 py-2">Col.</th><th className="px-3 py-2">Encabezado impreso</th><th className="px-3 py-2">Semántica</th><th className="px-3 py-2">Magnitud</th><th className="px-3 py-2">Incluye</th><th className="px-3 py-2">Explicación</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {respuesta.interpretacionGeneral.columnas.map((columna) => (
                <tr key={columna.ordenColumna}><td className="px-3 py-1.5">{columna.ordenColumna}</td><td className="px-3 py-1.5">{encabezados.get(columna.ordenColumna) ?? '—'}</td><td className="px-3 py-1.5">{columna.semantica}</td><td className="px-3 py-1.5">{columna.magnitud}</td><td className="px-3 py-1.5">{columna.incluye.join(', ') || '—'}</td><td className="px-3 py-1.5">{columna.descripcion}</td></tr>
              ))}
            </tbody>
          </SESTable>

          <p className="text-sm text-slate-700">
            Decisiones: {resumen.aceptados} aceptados · {resumen.corregidos} corregidos · {resumen.pendientes} pendientes. Quedan sólo en esta pantalla.
          </p>
          <SESTable>
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-2 py-2" />
                <th className="px-2 py-2">#</th>
                <th className="px-2 py-2">Renglón</th>
                {CAMPOS_DECISION.map(([campo, etiqueta]) => <th key={campo} className="px-2 py-2 text-right">{etiqueta}</th>)}
                <th className="px-2 py-2">Estado</th>
                <th className="px-2 py-2">SES</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {respuesta.renglones.map((renglon) => {
                const verificado = verificacionPorRenglon.get(renglon.numeroLinea)
                const expandido = abierto === renglon.numeroLinea
                return (
                  <Fragment key={renglon.numeroLinea}>
                    <tr className="align-top text-slate-700" data-renglon-ia={renglon.numeroLinea}>
                      <td className="px-2 py-1.5">
                        <button type="button" aria-label={`Detalle del renglón ${renglon.numeroLinea}`} onClick={() => setAbierto(expandido ? null : renglon.numeroLinea)}>
                          {expandido ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </button>
                      </td>
                      <td className="px-2 py-1.5">{renglon.numeroLinea}</td>
                      <td className="px-2 py-1.5">
                        <p className="font-medium text-slate-900">{documentales.get(renglon.numeroLinea)?.descripcionImpresa ?? DESCONOCIDO}</p>
                        <p className="text-slate-500">{renglon.rol}{renglon.articuloSesId != null ? ` · SES ${renglon.articuloSesId}` : ''}</p>
                      </td>
                      {CAMPOS_DECISION.map(([campo]) => (
                        <td key={campo} className="px-2 py-1.5 text-right"><Valor componente={renglon[campo]} decision={decisionDe(decisiones, renglon.numeroLinea, campo)} /></td>
                      ))}
                      <td className="px-2 py-1.5">{renglon.estadoRenglon}</td>
                      <td className="px-2 py-1.5"><Resultado resultado={peorResultado(verificado?.comprobaciones)} /></td>
                    </tr>
                    {expandido && (
                      <tr>
                        <td colSpan={CAMPOS_DECISION.length + 5}>
                          <DetalleRenglon
                            renglon={renglon}
                            documental={documentales.get(renglon.numeroLinea)}
                            verificacion={verificado}
                            decisiones={decisiones}
                            onCambiar={onCambiarDecisiones}
                            derivaciones={derivacionesDeRenglon(resultado?.derivaciones, renglon.numeroLinea)}
                            contrato={respuesta.version}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </SESTable>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-2">
              <PieFiscalInterpretado respuesta={respuesta} verificacion={verificacion} entrada={resultado?.entrada} />
              {resultado?.derivaciones && (
                <div className="text-xs text-slate-700">
                  <Derivaciones derivaciones={resultado.derivaciones.pie.derivaciones} sinDerivacion={[]} titulo="Derivaciones del pie" />
                  {resultado.derivaciones.pie.sinDerivacion.length > 0 && <p className="text-amber-800">Conceptos sin derivación: {resultado.derivaciones.pie.sinDerivacion.join(', ')}</p>}
                </div>
              )}
            </div>
            <div className="space-y-2 text-sm">
              <h4 className="text-sm font-semibold text-slate-800">Conciliación</h4>
              <p className="text-xs text-slate-600">Según la IA: total calculado {respuesta.conciliacion.totalCalculado ?? '—'}, total documental {respuesta.conciliacion.totalDocumental ?? '—'}, diferencia {respuesta.conciliacion.diferencia ?? '—'}.</p>
              <p className="text-xs text-slate-700">{respuesta.conciliacion.explicacion}</p>
              {respuesta.conciliacion.hipotesis.length > 0 && <ul className="list-disc pl-5 text-xs">{respuesta.conciliacion.hipotesis.map((item, indice) => <li key={indice}>{item}</li>)}</ul>}
              <p className="text-xs font-semibold text-slate-800">Verificación SES del documento</p>
              <Comprobaciones items={verificacion?.global ?? []} />
            </div>
          </div>
        </>
      )}
    </div>
  )
}

// Reverificación: conteos de la verificación guardada y de la recalculada con el verificador actual.
const FILAS_COMPARACION = Object.freeze([
  ['ok', 'Correctas (OK)'], ['redondeo', 'Redondeo'], ['discrepancias', 'Discrepancias'], ['noVerificables', 'No verificables'], ['advertencias', 'Advertencias'],
])

function ComparacionVerificaciones({ comparacion, vista, onVista }) {
  const { historica, nueva } = comparacion
  return (
    <div className="mt-2 rounded border border-slate-200 bg-white p-3 text-sm text-slate-800">
      <p className="mb-2 text-xs text-slate-600">
        Reverificado con el verificador SES actual sobre la entrada y la respuesta guardadas. No se consultó a la IA y no se guardó nada.
      </p>
      <SESTable>
        <thead className="bg-slate-50 text-left text-xs text-slate-500">
          <tr><th className="px-3 py-2">Resultado</th><th className="px-3 py-2 text-right">Histórica ({historica?.version ?? 'sin versión'})</th><th className="px-3 py-2 text-right">Nueva ({nueva.version})</th></tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-xs">
          <tr><td className="px-3 py-1.5">Estado</td><td className="px-3 py-1.5 text-right">{historica?.estado ?? '—'}</td><td className="px-3 py-1.5 text-right">{nueva.estado}</td></tr>
          {FILAS_COMPARACION.map(([clave, etiqueta]) => (
            <tr key={clave}><td className="px-3 py-1.5">{etiqueta}</td><td className="px-3 py-1.5 text-right">{historica?.resumen?.[clave] ?? '—'}</td><td className="px-3 py-1.5 text-right">{nueva.resumen[clave]}</td></tr>
          ))}
        </tbody>
      </SESTable>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-slate-600">Detalle por renglón:</span>
        <SESButton size="sm" variant={vista === 'nueva' ? 'primary' : 'secondary'} onClick={() => onVista('nueva')}>Verificación nueva</SESButton>
        <SESButton size="sm" variant={vista === 'historica' ? 'primary' : 'secondary'} onClick={() => onVista('historica')}>Verificación histórica</SESButton>
      </div>
    </div>
  )
}

const ETIQUETAS_EJECUCION = Object.freeze({
  INICIADA: ['Iniciada', 'warning'],
  COMPLETADA: ['Completada', 'success'],
  FALLIDA: ['Fallida', 'danger'],
  REVISADA: ['Revisada', 'info'],
})
const fecha = (iso) => (iso ? new Date(iso).toLocaleString('es-AR') : DESCONOCIDO)

function EjecucionesGuardadas({ ejecuciones, cargando, error, activa, abriendo, onAbrir }) {
  return (
    <div className="mt-4">
      <h4 className="mb-2 text-sm font-semibold text-slate-800">Ejecuciones guardadas de esta factura</h4>
      {cargando && <p className="text-xs text-slate-500">Cargando ejecuciones…</p>}
      {error && <p className="text-xs text-red-700">{error}</p>}
      {!cargando && !error && ejecuciones.length === 0 && <p className="text-xs text-slate-500">Todavía no hay ejecuciones guardadas.</p>}
      {ejecuciones.length > 0 && (
        <SESTable>
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2">Fecha</th><th className="px-3 py-2">Estado</th><th className="px-3 py-2">Contrato</th><th className="px-3 py-2">Entrada</th><th className="px-3 py-2">Modelo</th>
              <th className="px-3 py-2">Tokens</th><th className="px-3 py-2">Costo</th><th className="px-3 py-2">Verificación SES</th>
              <th className="px-3 py-2">Decisiones</th><th className="px-3 py-2 text-right">Acción</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {ejecuciones.map((ejecucion) => {
              const [etiqueta, variante] = ETIQUETAS_EJECUCION[ejecucion.estado] ?? [ejecucion.estado, 'default']
              return (
                <tr key={ejecucion.ejecucionId} className={ejecucion.ejecucionId === activa ? 'bg-blue-50' : ''}>
                  <td className="whitespace-nowrap px-3 py-1.5">{fecha(ejecucion.creadaEn)}</td>
                  <td className="px-3 py-1.5"><SESBadge variant={variante} size="sm">{etiqueta}</SESBadge>{ejecucion.error ? ` ${ejecucion.error}` : ''}</td>
                  <td className="whitespace-nowrap px-3 py-1.5">{etiquetaContrato(ejecucion.contrato)}</td>
                  <td className="px-3 py-1.5">{ejecucion.modalidadEntrada ?? 'Sólo JSON'}</td>
                  <td className="px-3 py-1.5">{ejecucion.modelo ?? '—'}</td>
                  <td className="px-3 py-1.5">{ejecucion.tokens?.total ?? '—'}</td>
                  <td className="px-3 py-1.5">{ejecucion.costoEstimadoUsd == null ? '—' : `USD ${ejecucion.costoEstimadoUsd}`}</td>
                  <td className="px-3 py-1.5">{ejecucion.verificacion ?? (ejecucion.respuestaValida === false ? 'Respuesta fuera de contrato' : '—')}</td>
                  <td className="px-3 py-1.5">{ejecucion.decisiones}</td>
                  <td className="px-3 py-1.5 text-right">
                    <SESButton size="sm" variant="secondary" disabled={abriendo} onClick={() => onAbrir(ejecucion.ejecucionId)}>
                      <FolderOpen className="h-4 w-4" /> Abrir resultado guardado
                    </SESButton>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </SESTable>
      )}
    </div>
  )
}

// `firmaConfirmaciones`: firma de las confirmaciones de la sección C; `confirmacionesPendientes`: hay una operación pendiente o un
// estado desconocido en esa sección. El matching local (`matching`, `correcciones`) sólo se usa para los visores históricos.
export default function InterpretacionIntegralIa({ documentoId, documento = null, matching, correcciones, firmaConfirmaciones = '', confirmacionesPendientes = false, onVerPdf }) {
  const consultaIA = useConsultaIntegral5(documentoId)
  const [verJson, setVerJson] = useState(false)
  const { estado: estadoConsulta } = consultaIA
  const ejecutando = estadoConsulta.ejecutando
  const preparando = estadoConsulta.preparando
  const vigente = preparacionVigente(estadoConsulta, firmaConfirmaciones)
  const [error, setError] = useState('')
  const [resultado, setResultado] = useState(null)
  const [firmaEjecutada, setFirmaEjecutada] = useState(null)
  const [decisiones, setDecisiones] = useState({})
  const [ejecuciones, setEjecuciones] = useState([])
  const [cargandoEjecuciones, setCargandoEjecuciones] = useState(true)
  const [errorEjecuciones, setErrorEjecuciones] = useState('')
  const [abriendo, setAbriendo] = useState(false)
  const [guardado, setGuardado] = useState('')
  const [reverificacion, setReverificacion] = useState(null)
  const [reverificando, setReverificando] = useState(false)
  const [errorReverificacion, setErrorReverificacion] = useState('')
  const [vistaVerificacion, setVistaVerificacion] = useState('nueva')
  const colaGuardado = useRef(Promise.resolve())
  const ejecucionMostrada = useRef(null)

  const consulta = useMemo(() => matchingParaConsulta(matching, correcciones), [matching, correcciones])
  const firma = firmaMatching(consulta)
  const conArticulo = consulta.filter(({ articuloId }) => articuloId != null).length

  // Ejecuciones guardadas: sólo lectura de los archivos del laboratorio; nunca consulta a la IA.
  const cargarEjecuciones = useCallback(async () => {
    setCargandoEjecuciones(true)
    setErrorEjecuciones('')
    try {
      setEjecuciones(await listarEjecucionesLaboratorio(documentoId))
    } catch (causa) {
      setErrorEjecuciones(causa?.message || 'No se pudieron cargar las ejecuciones guardadas.')
    } finally {
      setCargandoEjecuciones(false)
    }
  }, [documentoId])

  useEffect(() => {
    let vigente = true
    listarEjecucionesLaboratorio(documentoId)
      .then((lista) => { if (vigente) setEjecuciones(lista) })
      .catch((causa) => { if (vigente) setErrorEjecuciones(causa?.message || 'No se pudieron cargar las ejecuciones guardadas.') })
      .finally(() => { if (vigente) setCargandoEjecuciones(false) })
    return () => { vigente = false }
  }, [documentoId])

  const mostrar = (ejecucion) => {
    setResultado(ejecucion)
    setFirmaEjecutada(ejecucion.entrada ? firmaMatching(matchingDeEntrada(ejecucion.entrada)) : null)
    setDecisiones(ejecucion.decisiones ?? {})
    setGuardado('')
    setReverificacion(null)
    setErrorReverificacion('')
    ejecucionMostrada.current = ejecucion.ejecucionId ?? null
  }

  // «Ver JSON para la IA»: pide al servidor la entrada INTEGRAL_5 (ENTRADA_2) con las confirmaciones actuales de la sección C.
  const verJsonParaLaIA = async () => {
    setError('')
    setVerJson(true)
    await consultaIA.preparar(firmaConfirmaciones)
  }

  // «Nueva consulta»: antes de abrir el diálogo se vuelve a preparar la entrada; si no está preparada no se puede confirmar.
  const pedirConsulta = async () => {
    setError('')
    setVerJson(false)
    await consultaIA.pedirConfirmacion(firmaConfirmaciones)
  }

  const ejecutar = async () => {
    setError('')
    const salida = await consultaIA.confirmar(firmaConfirmaciones)
    if (salida != null) {
      mostrar(salida.ejecucion)
      if (!salida.guardada) setError('La interpretación se completó, pero no se pudo guardar en el servidor.')
    }
    void cargarEjecuciones()
  }

  const abrirGuardada = async (ejecucionId) => {
    setAbriendo(true)
    setError('')
    try {
      mostrar(await obtenerEjecucionLaboratorio(documentoId, ejecucionId))
    } catch (causa) {
      setError(causa?.message || 'No se pudo abrir la ejecución guardada.')
    } finally {
      setAbriendo(false)
    }
  }

  // Recalcula la verificación SES de la ejecución abierta (sin IA, sin guardar).
  const reverificar = async () => {
    const { ejecucionId } = resultado
    setReverificando(true)
    setErrorReverificacion('')
    try {
      const nueva = await reverificarEjecucionLaboratorio(documentoId, ejecucionId)
      // Una respuesta tardía no se muestra sobre otra ejecución abierta después.
      if (ejecucionMostrada.current === ejecucionId) {
        setReverificacion(nueva)
        setVistaVerificacion('nueva')
      }
    } catch (causa) {
      setErrorReverificacion(causa?.message || 'No se pudo reverificar la ejecución.')
    } finally {
      setReverificando(false)
    }
  }

  // Cada cambio de decisiones se guarda en el archivo de la ejecución, en orden.
  const cambiarDecisiones = (nuevas) => {
    setDecisiones(nuevas)
    if (resultado?.ejecucionId == null || resultado.validacion?.valida !== true) return
    setGuardado('Guardando…')
    const { ejecucionId } = resultado
    colaGuardado.current = colaGuardado.current
      .then(() => guardarDecisionesLaboratorio(documentoId, ejecucionId, nuevas))
      .then(() => setGuardado('Decisiones guardadas'))
      .catch((causa) => setGuardado(causa?.message || 'No se pudieron guardar las decisiones'))
  }

  return (
    <SESSection
      title="D. Interpretación integral IA"
      subtitle="Una consulta a la IA con el PDF original, el JSON OCR V2 y el matching SES de arriba. SES verifica de forma independiente y el operador decide. Cada ejecución y sus decisiones se guardan en archivos del laboratorio, nunca en el documento."
      variant="modern"
    >
      <p className="mb-2 text-sm text-slate-700">
        Entrada de la consulta (PDF_JSON, una sola solicitud): <strong>PDF original</strong> + <strong>entrada INTEGRAL_5</strong> (<code>LABORATORIO_IA_ENTRADA_2</code>: evidencia OCR,
        datos maestros SES y las presentaciones confirmadas en la sección C), con el prompt <code>{PROMPT_INTEGRAL_5}</code>. Si el PDF original no está disponible o hay renglones sin confirmar, la consulta no se ejecuta.
      </p>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-slate-700">
          Confirmaciones de la sección C: {conArticulo} de {consulta.length} renglones con artículo SES.
        </span>
        <SESButton variant="secondary" size="sm" onClick={() => void verJsonParaLaIA()} disabled={preparando || ejecutando || confirmacionesPendientes}>
          <FileJson className="h-4 w-4" /> {preparando ? 'Preparando…' : 'Ver JSON para la IA'}
        </SESButton>
        <SESButton size="sm" onClick={() => void pedirConsulta()} disabled={preparando || ejecutando || confirmacionesPendientes}>
          <Sparkles className="h-4 w-4" /> {ejecutando ? 'Interpretando…' : 'Nueva consulta a la IA'}
        </SESButton>
        <SESButton variant="ghost" size="sm" onClick={onVerPdf}><Eye className="h-4 w-4" /> Ver PDF</SESButton>
      </div>
      {ejecutando && <p className="mt-2 text-sm text-slate-600">Consulta en curso: puede demorar varios minutos. Queda guardada aunque cierres la pantalla. No se reintenta automáticamente.</p>}
      {confirmacionesPendientes && <p className="mt-2 text-sm text-amber-800">Hay confirmaciones de la sección C sincronizándose o con estado desconocido: la consulta y la vista previa se habilitan cuando terminan.</p>}
      {(error || estadoConsulta.error) && <p className="mt-2 text-sm text-red-700">{error || estadoConsulta.error}</p>}

      <EntradaIntegral5 estado={estadoConsulta} vigente={vigente} verJson={verJson} onVerJson={() => setVerJson((actual) => !actual)} />

      <EjecucionesGuardadas
        ejecuciones={ejecuciones}
        cargando={cargandoEjecuciones}
        error={errorEjecuciones}
        activa={resultado?.ejecucionId ?? null}
        abriendo={abriendo}
        onAbrir={(ejecucionId) => void abrirGuardada(ejecucionId)}
      />

      {resultado && (
        <div className="mt-4 rounded border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
          Mostrando la ejecución del {fecha(resultado.creadaEn)} ({resultado.estadoEjecucion}, {String(resultado.ejecucionId ?? '').slice(0, 8)}).
          {' '}Contrato: {etiquetaContrato(resultado.contrato)}.
          {' '}Entrada: {resultado.modalidadEntrada ?? 'Sólo JSON'}
          {resultado.pdfEnviado ? ` · PDF ${resultado.pdfEnviado.nombre ?? ''} (${resultado.pdfEnviado.paginas ?? '?'} pág., sha256 ${String(resultado.pdfEnviado.sha256).slice(0, 12)}…)` : ''}.
          {guardado && <span className="ml-2 text-xs text-slate-600">{guardado}</span>}
          {resultado.error && <p className="text-red-700">Error de la consulta: {resultado.error.mensaje} ({resultado.error.codigo})</p>}
          {resultado.ejecucionId && resultado.validacion?.valida === true && contratoSoporta(resultado.contrato, 'reverificacion') && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <SESButton size="sm" variant="secondary" disabled={reverificando} onClick={() => void reverificar()}>
                <RefreshCw className="h-4 w-4" /> {reverificando ? 'Reverificando…' : 'Reverificar con SES'}
              </SESButton>
              <span className="text-xs text-slate-600">Recalcula la verificación con el verificador actual. No consulta a la IA ni modifica la ejecución.</span>
            </div>
          )}
          {errorReverificacion && <p className="mt-1 text-red-700">{errorReverificacion}</p>}
          {reverificacion && <ComparacionVerificaciones comparacion={reverificacion.comparacion} vista={vistaVerificacion} onVista={setVistaVerificacion} />}
        </div>
      )}
      {resultado && esVisorIntegral5(resultado.contrato) && <ResultadoIntegral5 resultado={resultado} />}
      {resultado && !contratoSoporta(resultado.contrato, 'visualizacion') && !esVisorIntegral5(resultado.contrato) && (
        <AvisoContratoSinVisualizacion resultado={resultado} />
      )}
      {resultado?.ejecucion && resultado.validacion && contratoSoporta(resultado.contrato, 'visualizacion') && (
        <ResultadoInterpretacion
          key={resultado.ejecucionId}
          resultado={reverificacion && vistaVerificacion === 'nueva' ? { ...resultado, verificacion: reverificacion.verificacion } : resultado}
          matchingCambiado={firmaEjecutada !== firma}
          decisiones={decisiones}
          onCambiarDecisiones={cambiarDecisiones}
        />
      )}

      <SESConfirmDialog
        open={estadoConsulta.dialogoAbierto && puedeConsultar(estadoConsulta, firmaConfirmaciones)}
        title="Nueva consulta a la IA"
        message={`Se hará UNA consulta real a OpenAI que envía juntos el PDF original de la factura${documento ? ` (${documento.pdfNombreOriginal ?? 'sin nombre'}, ${documento.pdfPaginas ?? '?'} pág., sha256 ${String(documento.pdfSha256 ?? '').slice(0, 12)}…)` : ''}, la entrada INTEGRAL_5 (LABORATORIO_IA_ENTRADA_2: ${estadoConsulta.preparacion?.confirmados ?? '?'} de ${estadoConsulta.preparacion?.requeridos ?? '?'} renglones con matching y presentación confirmados) y el prompt ${PROMPT_INTEGRAL_5}. Tiene costo y puede demorar varios minutos. Queda guardada como una nueva ejecución y no modifica ningún dato. Cada confirmación hace una sola consulta; si confirmás de nuevo después, se hará otra consulta con costo. Para revisar una ejecución anterior sin pagar otra consulta, usá «Abrir resultado guardado». ¿Continuar?`}
        confirmLabel="Consultar"
        cancelLabel="Cancelar"
        onConfirm={() => void ejecutar()}
        onCancel={() => consultaIA.cancelar()}
      />
    </SESSection>
  )
}
