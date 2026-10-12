import SESButton from '../ui/actions/SESButton.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import { CONCEPTOS_ESTRUCTURALES_CORREGIBLES } from './borradorIntegralEstado.js'

// Editor del borrador de una interpretación integral PARCIAL. Muestra lo que propuso la IA y lo que
// SES bloqueó, y deja corregir sólo lo que SES indicó como corregible: tributo y rol locales por
// tributoLogico (catálogo de la empresa activa) y la clasificación de conceptos o apariciones del
// pie. No preselecciona nada ni calcula importes: los valores mostrados son los que devolvió SES.

const ETIQUETAS_CLASIFICACION = {
  ESTRUCTURAL: 'Estructural',
  TRIBUTO: 'Tributo',
  INFORMACION_ADICIONAL: 'Información adicional (no suma)',
  PENDIENTE: 'Pendiente',
}
const ETIQUETAS_ESTRUCTURAL = {
  NETO_GRAVADO: 'Neto gravado', NETO_NO_GRAVADO: 'Neto no gravado', EXENTO: 'Exento', IVA_TOTAL: 'IVA', TOTAL_COMPROBANTE: 'Total',
}
const decisionVisible = (decision) => (decision.clasificacion === 'ESTRUCTURAL'
  ? `${ETIQUETAS_CLASIFICACION.ESTRUCTURAL} — ${ETIQUETAS_ESTRUCTURAL[decision.conceptoEstructural] ?? decision.conceptoEstructural}`
  : ETIQUETAS_CLASIFICACION[decision.clasificacion] ?? decision.clasificacion)
const importeVisible = (valor) => {
  const numero = Number(valor)
  return valor != null && Number.isFinite(numero)
    ? numero.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 6 })
    : '—'
}
const claseSelect = 'rounded-md border border-slate-300 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500'

function SelectorClasificacion({ etiqueta, valor, opciones, onCambiar }) {
  const clasificacion = valor?.clasificacion ?? ''
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label={etiqueta}
        className={claseSelect}
        value={clasificacion}
        onChange={(evento) => onCambiar(evento.target.value === ''
          ? null
          : { clasificacion: evento.target.value, conceptoEstructural: null })}
      >
        <option value="">Sin corrección (decisión de la IA)</option>
        {opciones.map((opcion) => <option key={opcion} value={opcion}>{ETIQUETAS_CLASIFICACION[opcion]}</option>)}
      </select>
      {clasificacion === 'ESTRUCTURAL' && (
        <select
          aria-label={`${etiqueta}: concepto estructural`}
          className={claseSelect}
          value={valor?.conceptoEstructural ?? ''}
          onChange={(evento) => onCambiar({ clasificacion: 'ESTRUCTURAL', conceptoEstructural: evento.target.value || null })}
        >
          <option value="">Elegí el concepto…</option>
          {CONCEPTOS_ESTRUCTURALES_CORREGIBLES.map((concepto) => (
            <option key={concepto} value={concepto}>{ETIQUETAS_ESTRUCTURAL[concepto]}</option>
          ))}
        </select>
      )}
    </div>
  )
}

export default function SESBorradorIntegral({
  borrador, verificando, incompletas, tributos = [], roles = [], resumenResultado,
  onCambiarTributoLocal, onCambiarConcepto, onCambiarAparicion, onReverificar, onDescartar,
}) {
  const { referencias, correcciones, resultado, error } = borrador
  const seleccion = (tributoLogico) => correcciones.tributosLocales.find((item) => item.tributoLogico === tributoLogico)
  const correccionConcepto = (clave) => correcciones.pieConceptos.find((item) => item.claveConcepto === clave)
  const correccionAparicion = (orden) => correcciones.pieApariciones.find((item) => item.orden === orden)
  const tributosPie = resultado?.conciliacionEconomica?.tributosPie ?? null

  return (
    <div className="space-y-4" data-borrador-integral="">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium text-slate-900">La IA propuso una interpretación</p>
          <SESBadge variant="warning">SES encontró decisiones que requieren revisión</SESBadge>
        </div>
        <p className="text-sm text-slate-700">
          Completá sólo lo que SES marcó. Al volver a verificar, SES recalcula todo con tus decisiones.
          Nada se aplica ni se guarda hasta que lo apliques y confirmes la revisión.
        </p>
      </div>

      {resumenResultado}

      {tributosPie && !tributosPie.concilia && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900" role="alert">
          <p className="font-medium">Los tributos del pie no concilian con el total del documento.</p>
          <ul className="mt-1 space-y-0.5">
            <li>Tributos del pie resueltos: $ {importeVisible(tributosPie.tributosPieResueltos)}</li>
            <li>Residuo esperado sin tributos de línea: $ {importeVisible(tributosPie.residuoSinTributosLinea)}</li>
            <li>Residuo esperado con tributos de línea: $ {importeVisible(tributosPie.residuoConTributosLinea)}</li>
            <li>Diferencia: $ {importeVisible(tributosPie.diferencia)} (tolerancia $ {importeVisible(tributosPie.tolerancia)})</li>
          </ul>
        </div>
      )}

      {referencias.tributos.length > 0 && (
        <section className="space-y-2 rounded-lg border border-slate-200 bg-white p-4 text-sm">
          <p className="font-medium text-slate-900">Tributos sin correspondencia con la empresa</p>
          {referencias.tributos.map((referencia) => {
            const actual = seleccion(referencia.tributoLogico)
            const elegir = (cambio) => onCambiarTributoLocal(referencia.tributoLogico, {
              tributoSesId: actual?.tributoSesId ?? null, tributosRolesID: actual?.tributosRolesID ?? null, ...cambio,
            })
            return (
              <div key={referencia.tributoLogico} className="space-y-1 border-t border-slate-100 pt-2" data-tributo-logico={referencia.tributoLogico}>
                <p className="text-slate-800">
                  <span className="font-medium">{referencia.tributoLogico}</span>
                  {' · conceptos '}{referencia.clavesConcepto.join(', ')}
                  {referencia.aparicionesVinculadas.length > 0 && ` · apariciones ${referencia.aparicionesVinculadas.join(', ')}`}
                </p>
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label={`Tributo para ${referencia.tributoLogico}`}
                    className={claseSelect}
                    value={actual?.tributoSesId ?? ''}
                    onChange={(evento) => elegir({ tributoSesId: evento.target.value === '' ? null : Number(evento.target.value) })}
                  >
                    <option value="">Elegí el tributo…</option>
                    {tributos.map((tributo) => (
                      <option key={tributo.tributosSubTablaID} value={tributo.tributosSubTablaID}>
                        {tributo.tributoNombreAbrev ? `${tributo.tributoNombreAbrev} — ${tributo.tributoNombre}` : tributo.tributoNombre}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={`Rol para ${referencia.tributoLogico}`}
                    className={claseSelect}
                    value={actual?.tributosRolesID ?? ''}
                    onChange={(evento) => elegir({ tributosRolesID: evento.target.value === '' ? null : Number(evento.target.value) })}
                  >
                    <option value="">Elegí el rol…</option>
                    {roles.map((rol) => <option key={rol.tributosRolesID} value={rol.tributosRolesID}>{rol.nombre}</option>)}
                  </select>
                </div>
              </div>
            )
          })}
        </section>
      )}

      {referencias.conceptos.length > 0 && (
        <section className="space-y-2 rounded-lg border border-slate-200 bg-white p-4 text-sm">
          <p className="font-medium text-slate-900">Conceptos del pie a revisar</p>
          {referencias.conceptos.map((referencia) => (
            <div key={referencia.claveConcepto} className="space-y-1 border-t border-slate-100 pt-2" data-concepto-pie={referencia.claveConcepto}>
              <p className="text-slate-800">
                <span className="font-medium">{referencia.claveConcepto}</span>
                {' · la IA lo clasificó como '}<span className="font-medium">{decisionVisible(referencia.decisionIA)}</span>
              </p>
              <SelectorClasificacion
                etiqueta={`Corrección de ${referencia.claveConcepto}`}
                valor={correccionConcepto(referencia.claveConcepto)}
                opciones={['ESTRUCTURAL', 'TRIBUTO', 'INFORMACION_ADICIONAL']}
                onCambiar={(correccion) => onCambiarConcepto(referencia.claveConcepto, correccion)}
              />
            </div>
          ))}
        </section>
      )}

      {referencias.apariciones.length > 0 && (
        <section className="space-y-2 rounded-lg border border-slate-200 bg-white p-4 text-sm">
          <p className="font-medium text-slate-900">Apariciones del pie a revisar</p>
          {referencias.apariciones.map((referencia) => (
            <div key={referencia.orden} className="space-y-1 border-t border-slate-100 pt-2" data-aparicion-pie={referencia.orden}>
              <p className="text-slate-800">
                <span className="font-medium">Aparición {referencia.orden}</span>
                {' · la IA la clasificó como '}<span className="font-medium">{decisionVisible(referencia.decisionIA)}</span>
              </p>
              <SelectorClasificacion
                etiqueta={`Corrección de la aparición ${referencia.orden}`}
                valor={correccionAparicion(referencia.orden)}
                opciones={['ESTRUCTURAL', 'INFORMACION_ADICIONAL']}
                onCambiar={(correccion) => onCambiarAparicion(referencia.orden, correccion)}
              />
            </div>
          ))}
        </section>
      )}

      {resultado === null && !verificando && (
        <p className="text-sm text-slate-600" role="status">Hay cambios sin verificar.</p>
      )}
      {error && (
        <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900" role="alert">{error}</p>
      )}

      <div className="space-y-1">
        <div className="flex flex-wrap gap-3">
          <SESButton variant="primary" disabled={verificando || incompletas} onClick={onReverificar}>
            {verificando ? 'Verificando…' : 'Volver a verificar con SES'}
          </SESButton>
          <SESButton variant="secondary" disabled={verificando} onClick={onDescartar}>Descartar propuesta</SESButton>
        </div>
        <p className="text-xs text-slate-600">Esta acción no vuelve a consultar a la IA.</p>
        {incompletas && <p className="text-xs text-amber-800">Completá tributo y rol (o el concepto estructural) de cada corrección iniciada.</p>}
      </div>
    </div>
  )
}
