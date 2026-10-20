import { Sparkles } from 'lucide-react'

import SESButton from '../ui/actions/SESButton.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import {
  descripcionReglaPrecio,
  descripcionReglaTributo,
  etiquetaSemanticaColumnaDetalle,
} from './revisionDocumentoComprasState.js'

// Panel de una etapa de IA contextual de Review V2. La inferencia se inicia sólo con el botón; el
// resultado (verificado por SES) se muestra con sus explicaciones, ambigüedades, pendientes y
// contradicciones; el operador decide si lo aplica. Aplicar no confirma el paso: lo confirma el
// operador como siempre.

const TITULOS_ETAPA_IA = Object.freeze({
  COLUMNAS: '¿Qué representa cada columna?',
  CANTIDAD: '¿Cómo se convierte la cantidad impresa a unidades SES?',
  ECONOMIA: '¿Cómo se obtiene el costo unitario SES y la economía de cada renglón?',
  PIE: '¿Qué significa cada importe impreso en el pie?',
})

const ETIQUETAS_ESTADO = Object.freeze({
  VERIFICADA: ['Verificada por SES', 'success'],
  CON_PENDIENTES: ['Con decisiones pendientes', 'warning'],
  NO_APLICABLE: ['No aplicable', 'danger'],
})

const ETIQUETAS_DESTINO = Object.freeze({ IMP_INTERNO: 'Impuesto interno', ICL: 'ICL', IDC: 'IDC', OTRO: 'Otro tributo' })
const ETIQUETAS_MAGNITUD = Object.freeze({
  UNITARIO_DOCUMENTAL: 'por unidad impresa', TOTAL_LINEA: 'por el total de la línea', UNITARIO_SES: 'por unidad SES',
})
const ETIQUETAS_SEMANTICA_CANTIDAD = Object.freeze({
  UNIDADES: 'La cantidad impresa ya está en unidades SES',
  PRESENTACION: 'La cantidad impresa está en presentaciones',
})
const ETIQUETAS_ORIGEN_UNIDADES = Object.freeze({
  COLUMNA_DOCUMENTO: 'columna del documento', MAESTRO_PROVEEDOR_ARTICULO: 'maestro del proveedor',
})
const ETIQUETAS_EFECTO_PIE = Object.freeze({
  COMPONE_TOTAL: 'Control de conciliación: no se vuelve a sumar',
  SUMA_AL_TOTAL: 'Integra el total del comprobante',
  INFORMATIVO: 'Sólo informativo: no se registra',
  NO_DETERMINABLE: 'Efecto pendiente de decisión',
})

const numeroVisible = (valor) => {
  const numero = Number(valor)
  return valor == null || !Number.isFinite(numero)
    ? '—'
    : numero.toLocaleString('es-AR', { maximumFractionDigits: 6 })
}

function ListaDiagnosticos({ titulo, items, variante }) {
  if (!items?.length) return null
  const clases = variante === 'error'
    ? 'border-red-200 bg-red-50 text-red-900'
    : variante === 'info'
      ? 'border-sky-200 bg-sky-50 text-sky-900'
      : 'border-amber-200 bg-amber-50 text-amber-900'
  return (
    <div className={`rounded-lg border p-3 text-sm ${clases}`}>
      <p className="font-medium">{titulo}</p>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        {items.map((item, indice) => (
          <li key={`${item.codigo ?? 'item'}-${indice}`}>{item.mensaje ?? item.descripcion}</li>
        ))}
      </ul>
    </div>
  )
}

function PropuestaColumnas({ resultado, datos }) {
  const encabezados = new Map((datos?.estructuraColumnasDetalle ?? []).map((columna) => [columna.ordenColumna, columna.encabezadoObservado]))
  const explicaciones = new Map(resultado.explicaciones.map((item) => [item.ordenColumna, item.texto]))
  return (
    <ul className="divide-y divide-slate-100 text-sm">
      {resultado.propuesta.columnas.map((columna) => (
        <li key={columna.ordenColumna} className="py-2">
          <p>
            <strong>{encabezados.get(columna.ordenColumna) ?? `Columna ${columna.ordenColumna}`}</strong>
            {' → '}{etiquetaSemanticaColumnaDetalle(columna.semantica)}
            {columna.tributo && ` · ${ETIQUETAS_DESTINO[columna.tributo.destino]}${columna.tributo.magnitud ? ` ${ETIQUETAS_MAGNITUD[columna.tributo.magnitud]}` : ' (magnitud pendiente)'}`}
          </p>
          {explicaciones.get(columna.ordenColumna) && (
            <p className="text-xs text-slate-500">{explicaciones.get(columna.ordenColumna)}</p>
          )}
        </li>
      ))}
    </ul>
  )
}

function PropuestaCantidad({ resultado, datos }) {
  const resolucion = resultado.propuesta.resolucionCantidadDocumento
  const descripciones = new Map((datos?.lineas ?? []).map((linea) => [linea.numeroLinea, linea.extraido?.descripcion]))
  const general = resultado.explicaciones.find((item) => item.numeroLinea == null)?.texto
  return (
    <div className="space-y-2 text-sm">
      <p>
        {resolucion ? ETIQUETAS_SEMANTICA_CANTIDAD[resolucion.semanticaCantidad] : 'Sin una interpretación de la cantidad'}
        {resolucion?.ordenColumnaUnidadesPorPresentacion != null && ` (unidades por presentación: columna ${resolucion.ordenColumnaUnidadesPorPresentacion})`}
      </p>
      {general && <p className="text-xs text-slate-500">{general}</p>}
      {resultado.calculos?.lineas?.length > 0 && (
        <table className="w-full text-left text-xs">
          <thead className="text-slate-500">
            <tr><th className="py-1">Renglón</th><th>Cantidad impresa</th><th>Conversión</th><th>Cantidad SES (calculada por SES)</th></tr>
          </thead>
          <tbody>
            {resultado.calculos.lineas.map((linea) => (
              <tr key={linea.numeroLinea} className="border-t border-slate-100">
                <td className="py-1">{linea.numeroLinea} — {descripciones.get(linea.numeroLinea) ?? ''}</td>
                <td>{numeroVisible(linea.cantidadImpresa)}</td>
                <td>{linea.unidadesPorPresentacion
                  ? `× ${numeroVisible(linea.unidadesPorPresentacion)} (${ETIQUETAS_ORIGEN_UNIDADES[linea.origenUnidades] ?? ''})`
                  : resolucion?.semanticaCantidad === 'UNIDADES' ? 'sin conversión' : 'falta dato'}</td>
                <td><strong>{numeroVisible(linea.cantidadSes)}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

function PropuestaEconomia({ resultado, datos }) {
  const { reglasEconomicas, roles } = resultado.propuesta
  const ivaConceptos = new Map((resultado.propuesta.ivaConceptos ?? []).map((item) => [item.numeroLinea, item.alicuota]))
  const descripciones = new Map((datos?.lineas ?? []).map((linea) => [linea.numeroLinea, linea.extraido?.descripcion]))
  const general = resultado.explicaciones.find((item) => item.numeroLinea == null)?.texto
  const explicaciones = new Map(resultado.explicaciones.filter((item) => item.numeroLinea != null).map((item) => [item.numeroLinea, item.texto]))
  const costos = (resultado.calculos?.propuestasEconomicas ?? [])
    .filter((propuesta) => propuesta.resolucionEconomica?.precioCosto?.valorUnitarioSesPropuesto != null)
  return (
    <div className="space-y-2 text-sm">
      <p><strong>Costo unitario SES:</strong> {descripcionReglaPrecio(reglasEconomicas.PRECIO_COSTO) ?? 'sin regla propuesta'}</p>
      {['IMP_INTERNO', 'ICL', 'IDC'].map((destino) => {
        const texto = descripcionReglaTributo(destino, reglasEconomicas[destino])
        return texto ? <p key={destino}>{texto}</p> : null
      })}
      {general && <p className="text-xs text-slate-500">{general}</p>}
      {roles.length > 0 && (
        <ul className="list-disc pl-5 text-xs">
          {roles.map((rol) => (
            <li key={rol.numeroLinea}>
              Renglón {rol.numeroLinea} ({descripciones.get(rol.numeroLinea) ?? ''}):{' '}
              {rol.rol === 'DESCUENTO_COMERCIAL' ? `descuento del artículo del renglón ${rol.articuloAsociado}` : 'concepto independiente'}
              {ivaConceptos.has(rol.numeroLinea) && ` · IVA ${numeroVisible(ivaConceptos.get(rol.numeroLinea))} % (verificado por SES)`}
              {explicaciones.get(rol.numeroLinea) && ` — ${explicaciones.get(rol.numeroLinea)}`}
            </li>
          ))}
        </ul>
      )}
      {costos.length > 0 && (
        <p className="text-xs text-slate-600">
          Costo calculado por SES: {costos.map((propuesta) => `renglón ${propuesta.numeroLinea}: ${numeroVisible(propuesta.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto)}`).join(' · ')}
        </p>
      )}
      {resultado.calculos?.conciliacionEconomica && (
        <p className="text-xs text-slate-600">Conciliación con el documento: {resultado.calculos.conciliacionEconomica.estado === 'CONCILIADA' ? 'cierra' : 'no cierra'}</p>
      )}
    </div>
  )
}

function PropuestaPie({ resultado, datos }) {
  const observados = new Map((datos?.conceptosPieObservados ?? []).map((item) => [item.orden, item]))
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {(resultado.propuesta.tarjetas ?? []).map((tarjeta) => {
        const observado = observados.get(tarjeta.orden)
        return (
          <article key={tarjeta.orden} className="rounded-lg border border-slate-200 p-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs text-slate-500">{observado?.etiquetaObservada ?? `Importe impreso ${tarjeta.orden}`}</p>
                <p className="font-semibold text-slate-900">{tarjeta.etiquetaSemantica}</p>
              </div>
              {observado?.valorDecimal != null && <strong>$ {numeroVisible(observado.valorDecimal)}</strong>}
            </div>
            <p className="mt-2 text-xs font-medium text-slate-700">{ETIQUETAS_EFECTO_PIE[tarjeta.efecto] ?? tarjeta.efecto}</p>
            {tarjeta.explicacion && <p className="mt-1 text-xs text-slate-500">{tarjeta.explicacion}</p>}
          </article>
        )
      })}
    </div>
  )
}

export default function SESEtapaIA({
  etapa,
  datos,
  motivoNoDisponible = null,
  registrado = null,
  vigente = false,
  solicitando = false,
  error = '',
  avisoAplicacion = '',
  onInterpretar,
  onAplicar,
  onDescartar,
}) {
  const resultado = registrado?.resultado ?? null
  const [etiqueta, variante] = resultado ? ETIQUETAS_ESTADO[resultado.estado] ?? ['', 'default'] : ['', 'default']
  const aplicable = resultado?.propuesta != null && resultado.estado !== 'NO_APLICABLE' && vigente
  return (
    <SESSection variant="executive" title="Interpretación con IA" subtitle={TITULOS_ETAPA_IA[etapa]}>
      <div className="space-y-3" data-etapa-ia={etapa}>
        {!resultado && (
          <div className="flex flex-wrap items-center gap-3">
            <SESButton size="sm" disabled={solicitando || motivoNoDisponible != null} onClick={onInterpretar}>
              <Sparkles className="h-4 w-4" /> {solicitando ? 'Interpretando…' : 'Interpretar con IA'}
            </SESButton>
            {motivoNoDisponible && <span className="text-xs text-slate-500">{motivoNoDisponible}</span>}
            {solicitando && <span className="text-xs text-slate-500">Puede demorar varios minutos.</span>}
          </div>
        )}
        {error && <p className="text-sm text-red-700">{error}</p>}
        {resultado && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <SESBadge variant={variante}>{etiqueta}</SESBadge>
              {!vigente && <span className="text-xs text-amber-700">Cambió una decisión anterior: esta propuesta ya no puede aplicarse. Volvé a interpretar.</span>}
            </div>
            {resultado.propuesta && etapa === 'COLUMNAS' && <PropuestaColumnas resultado={resultado} datos={datos} />}
            {resultado.propuesta && etapa === 'CANTIDAD' && <PropuestaCantidad resultado={resultado} datos={datos} />}
            {resultado.propuesta && etapa === 'ECONOMIA' && <PropuestaEconomia resultado={resultado} datos={datos} />}
            {resultado.propuesta && etapa === 'PIE' && <PropuestaPie resultado={resultado} datos={datos} />}
            <ListaDiagnosticos titulo="Contradice decisiones que ya confirmaste (no se reemplazan)" items={resultado.contradicciones} variante="error" />
            <ListaDiagnosticos titulo="La IA no pudo resolver" items={resultado.incoherencias} variante="error" />
            <ListaDiagnosticos titulo="Queda para decidir" items={resultado.pendientes} variante="warning" />
            <ListaDiagnosticos titulo="Ambigüedades explicadas por la IA" items={resultado.ambiguedades} variante="info" />
            {avisoAplicacion && <p className="text-sm text-amber-800">{avisoAplicacion}</p>}
            <div className="flex flex-wrap gap-2">
              <SESButton size="sm" disabled={!aplicable} onClick={onAplicar}>Aplicar propuesta</SESButton>
              {!vigente && (
                <SESButton size="sm" onClick={onInterpretar} disabled={solicitando || motivoNoDisponible != null}>
                  <Sparkles className="h-4 w-4" /> {solicitando ? 'Interpretando…' : 'Volver a interpretar'}
                </SESButton>
              )}
              <SESButton size="sm" variant="secondary" onClick={onDescartar}>Descartar</SESButton>
            </div>
            <p className="text-xs text-slate-500">Aplicar carga la propuesta en este paso; nada se guarda hasta confirmar la revisión.</p>
          </>
        )}
      </div>
    </SESSection>
  )
}
