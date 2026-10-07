import { useState } from 'react'

import SESButton from '../ui/actions/SESButton.jsx'
import SESField from '../ui/forms/SESField.jsx'
import SESSelect from '../ui/forms/SESSelect.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import SESCalculadoraPrecioCosto from './SESCalculadoraPrecioCosto.jsx'
import {
  columnasBonificacionRevision,
  columnasCalculadoraPrecio,
  columnasEconomicasRevision,
  completarPrecioConColumnaValidadaEnDetalle,
  conceptoTieneContratoLegacySuficiente,
  construirReglaFormulaPrecio,
  construirReglaPrecioFuncional,
  crearConfiguracionPrecioFuncional,
  descripcionReglaPrecio,
  evaluacionPrecioCostoConfirmable,
  extraerOverridesEconomicos,
  importeEconomicoVisible,
  mensajeAmbiguedadEconomica,
  preseleccionarConfiguracionPrecioDesdeOcr,
  TIPOS_DESCUENTO_PRECIO,
  validarTokensFormulaPrecio,
} from './revisionDocumentoComprasState.js'

const MODOS_PRECIO = Object.freeze({ SIMPLE: 'SIMPLE', FORMULA: 'FORMULA' })

const configuracionInicial = ({ datos, reglasEconomicas }) => {
  const regla = reglasEconomicas?.PRECIO_COSTO
  const persistida = crearConfiguracionPrecioFuncional(regla)
  if (regla) return persistida

  const columnas = columnasEconomicasRevision(datos)
  const preseleccionada = preseleccionarConfiguracionPrecioDesdeOcr({
    configuracionPrecio: completarPrecioConColumnaValidadaEnDetalle({
      configuracionPrecio: crearConfiguracionPrecioFuncional(null),
      datos,
    }),
    reglaPersistida: null,
    columnas,
  })
  const bonificaciones = columnasBonificacionRevision(datos)
  if (bonificaciones.length === 0) {
    return { ...preseleccionada, tipoDescuento: TIPOS_DESCUENTO_PRECIO.NO }
  }
  if (bonificaciones.length === 1) {
    const bonificacion = bonificaciones[0]
    return {
      ...preseleccionada,
      tipoDescuento: bonificacion.semantica === 'DESCUENTO_PORCENTAJE'
        ? TIPOS_DESCUENTO_PRECIO.PORCENTAJE
        : TIPOS_DESCUENTO_PRECIO.IMPORTE,
      descuento: {
        encabezado: bonificacion.encabezado,
        magnitudValor: bonificacion.semantica === 'DESCUENTO_IMPORTE'
          ? preseleccionada.descuento.magnitudValor : '',
      },
    }
  }
  return {
    ...preseleccionada,
    tipoDescuento: '',
    descuento: { encabezado: '', magnitudValor: '' },
  }
}

const precioPropuesto = (propuesta) => (
  propuesta?.resolucionEconomica?.precioCosto?.estado === 'PROPUESTA'
    ? propuesta.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto
    : null
)

const motivoPropuesta = (propuesta) => propuesta?.motivo
  ?? Object.values(propuesta?.resolucionEconomica ?? {})
    .find((resolucion) => resolucion?.estado === 'AMBIGUA')?.motivo
  ?? null

const formulaVisible = (configuracion) => {
  if (configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.NO) {
    if (configuracion.precio.magnitudValor === 'UNITARIO_SES') return 'Precio por unidad SES'
    if (configuracion.precio.magnitudValor === 'UNITARIO_PRESENTACION') {
      return 'Precio por Presentación (Pack) convertido a Precio Unitario SES'
    }
    if (configuracion.precio.magnitudValor === 'TOTAL_LINEA') {
      return 'Precio total de la línea ÷ unidades SES'
    }
    return '(Precio unitario × cantidad facturada) ÷ unidades SES'
  }
  if (configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.PORCENTAJE) {
    return '(Precio unitario × cantidad facturada) − bonificación porcentual; resultado ÷ unidades SES'
  }
  if (configuracion.descuento.magnitudValor === 'UNITARIO_DOCUMENTAL') {
    return '((Precio unitario − bonificación por unidad) × cantidad facturada) ÷ unidades SES'
  }
  if (configuracion.descuento.magnitudValor === 'UNITARIO_SES') {
    return 'Precio por artículo SES − bonificación por artículo SES'
  }
  if (configuracion.descuento.magnitudValor === 'TOTAL_LINEA') {
    return '((Precio unitario × cantidad facturada) − bonificación total de la línea) ÷ unidades SES'
  }
  return ''
}

export default function SESBonificacionWizard({
  datos,
  reglasEconomicas,
  reglasEconomicasBase,
  propuestasEconomicas = [],
  tiposFiscalesArticulos = {},
  cargandoDatosMaestro = false,
  onEvaluar,
  onEvaluacionCompleta,
  onResolucionPendiente,
  onCambiarTipoArticulo,
  resolucionesConceptos = {},
  onConfirmarConcepto,
}) {
  const [configuracion, setConfiguracion] = useState(() => configuracionInicial({
    datos, reglasEconomicas,
  }))
  const [modo, setModo] = useState(() => (
    crearConfiguracionPrecioFuncional(reglasEconomicas?.PRECIO_COSTO).reconocida
      ? MODOS_PRECIO.SIMPLE
      : MODOS_PRECIO.FORMULA
  ))
  const [tokensFormula, setTokensFormula] = useState(
    () => structuredClone(reglasEconomicas?.PRECIO_COSTO?.tokens ?? []),
  )
  const [evaluando, setEvaluando] = useState(false)
  const [evaluacionRealizada, setEvaluacionRealizada] = useState(false)
  const [evaluacionDesactualizada, setEvaluacionDesactualizada] = useState(false)
  const [evaluacionFormulaPendiente, setEvaluacionFormulaPendiente] = useState(null)
  const [tipoDescuentoConfirmadoPorOperador, setTipoDescuentoConfirmadoPorOperador] = useState(false)
  const [error, setError] = useState('')
  const [tiposArticuloResueltos, setTiposArticuloResueltos] = useState(() => new Set())
  const [requiereRecalculoTipo, setRequiereRecalculoTipo] = useState(false)
  const columnas = columnasEconomicasRevision(datos)
  const columnasFormula = columnasCalculadoraPrecio(datos)
  const hayBonificacionDocumental = columnasBonificacionRevision(datos).length > 0
  const muestraOpcionesBonificacion = hayBonificacionDocumental
    || [TIPOS_DESCUENTO_PRECIO.IMPORTE, TIPOS_DESCUENTO_PRECIO.PORCENTAJE]
      .includes(configuracion.tipoDescuento)

  const actualizarConfiguracion = (siguiente) => {
    setConfiguracion(siguiente)
    setEvaluacionFormulaPendiente(null)
    setError('')
    setEvaluacionRealizada(false)
    setEvaluacionDesactualizada(true)
    onResolucionPendiente?.(true)
  }

  const evaluarReglaPrecio = async (reglaPrecio, { requiereConfirmacion = false } = {}) => {
    setError('')
    setEvaluacionRealizada(false)
    setEvaluacionFormulaPendiente(null)
    onResolucionPendiente?.(true)
    const reglasEditadas = { ...reglasEconomicas, PRECIO_COSTO: reglaPrecio }
    const reglasEconomicasTransitorias = extraerOverridesEconomicos({
      reglasBase: reglasEconomicasBase,
      reglasEditadas,
    })
    setEvaluando(true)
    try {
      const nuevasPropuestas = await onEvaluar(reglasEconomicasTransitorias)
      setEvaluacionRealizada(true)
      setEvaluacionDesactualizada(false)
      setRequiereRecalculoTipo(false)
      const evaluacion = {
        reglasEconomicasTransitorias,
        propuestasEconomicas: nuevasPropuestas,
      }
      if (requiereConfirmacion) {
        setEvaluacionFormulaPendiente(evaluacion)
      } else {
        onEvaluacionCompleta(evaluacion)
        onResolucionPendiente?.(false)
      }
    } catch (errorEvaluacion) {
      setError(errorEvaluacion.message || 'No se pudo calcular el precio de costo.')
    } finally {
      setEvaluando(false)
    }
  }

  const evaluarConfiguracion = async (siguiente) => {
    setConfiguracion(siguiente)
    try {
      await evaluarReglaPrecio(construirReglaPrecioFuncional({
        configuracion: siguiente,
        reglaOriginal: reglasEconomicas?.PRECIO_COSTO,
      }))
    } catch (errorValidacion) {
      setError(errorValidacion.message)
    }
  }

  const evaluarFormula = async () => {
    try {
      await evaluarReglaPrecio(
        construirReglaFormulaPrecio(tokensFormula),
        { requiereConfirmacion: true },
      )
    } catch (errorValidacion) {
      setError(errorValidacion.message)
    }
  }

  const cambiarFormula = (tokens) => {
    setTokensFormula(tokens)
    setEvaluacionFormulaPendiente(null)
    setError('')
    setEvaluacionRealizada(false)
    setEvaluacionDesactualizada(true)
    onResolucionPendiente?.(true)
  }

  const cambiarModo = (siguiente) => {
    if (siguiente === modo) return
    setModo(siguiente)
    setEvaluacionFormulaPendiente(null)
    setError('')
    setEvaluacionRealizada(false)
    setEvaluacionDesactualizada(true)
    onResolucionPendiente?.(true)
  }

  const cambiarPrecio = (campo, valor) => actualizarConfiguracion({
    ...configuracion,
    reconocida: true,
    precio: { ...configuracion.precio, [campo]: valor },
  })

  const elegirTipoDescuento = (tipoDescuento) => {
    setTipoDescuentoConfirmadoPorOperador(true)
    actualizarConfiguracion({
      ...configuracion,
      reconocida: true,
      tipoDescuento,
      ...(tipoDescuento === TIPOS_DESCUENTO_PRECIO.NO
        ? { descuento: { encabezado: '', magnitudValor: '' } }
        : {}),
    })
  }

  const cambiarDescuento = (campo, valor) => actualizarConfiguracion({
    ...configuracion,
    reconocida: true,
    descuento: { ...configuracion.descuento, [campo]: valor },
  })

  const propuestasVigentes = evaluacionDesactualizada
    ? []
    : evaluacionFormulaPendiente?.propuestasEconomicas ?? propuestasEconomicas
  const resultados = propuestasVigentes
    .map((propuesta) => ({
      propuesta,
      precio: precioPropuesto(propuesta),
      linea: datos.lineas.find((linea) => linea.numeroLinea === propuesta.numeroLinea),
    }))
    .filter(({ linea }) => linea?.tipoLinea === 'ARTICULO')
  const conceptos = datos.lineas
    .filter((linea) => linea.tipoLinea === 'CONCEPTO'
      && !conceptoTieneContratoLegacySuficiente(linea))
    .map((linea) => ({
      linea,
      propuesta: propuestasVigentes.find(
        (actual) => actual.numeroLinea === linea.numeroLinea,
      ) ?? null,
      resolucionConfirmada: resolucionesConceptos[linea.numeroLinea]
        ?? linea.resolucionEconomica
        ?? null,
    }))
  const hayRelacionPresentacion = datos.lineas.some((linea) => {
    const documental = Number(linea.extraido?.cantidad)
    const ses = Number(linea.resolucionCantidad?.cantidadSesConfirmada
      ?? linea.resolucionCantidad?.cantidadSesPropuesta)
    return Number.isFinite(documental) && Number.isFinite(ses) && documental > 0
      && Math.abs(documental - ses) > 0.000001
  })
  const tiposArticuloPendientes = propuestasVigentes
    .filter((propuesta) => (
      propuesta.estado === 'AMBIGUA'
      && propuesta.motivo === 'TIPO_ARTICULO_NO_RESUELTO'
    ))
    .map((propuesta) => ({
      numeroLinea: propuesta.numeroLinea,
      linea: datos.lineas.find((linea) => linea.numeroLinea === propuesta.numeroLinea),
    }))
    .filter(({ numeroLinea }) => typeof tiposFiscalesArticulos[numeroLinea] !== 'boolean')
    .filter(({ numeroLinea }) => !tiposArticuloResueltos.has(numeroLinea))
  const requiereRecalculoWinDev = propuestasVigentes.some((propuesta) => (
    propuesta.estado === 'AMBIGUA'
    && propuesta.motivo === 'TIPO_ARTICULO_NO_RESUELTO'
    && typeof tiposFiscalesArticulos[propuesta.numeroLinea] === 'boolean'
  ))
  const resolverTipoArticulo = (numeroLinea, esCombustible) => {
    onCambiarTipoArticulo?.(numeroLinea, esCombustible)
    setTiposArticuloResueltos((actual) => new Set([...actual, numeroLinea]))
    setRequiereRecalculoTipo(true)
  }
  const configuracionCompleta = configuracion.precio.encabezado !== ''
    && configuracion.precio.magnitudValor !== ''
    && (configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.NO
      || (configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.PORCENTAJE
        && configuracion.descuento.encabezado !== '')
      || (configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.IMPORTE
        && configuracion.descuento.encabezado !== ''
        && configuracion.descuento.magnitudValor !== ''))
  const sinDescuentoDerivado = !hayBonificacionDocumental
    && configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.NO
    && !tipoDescuentoConfirmadoPorOperador
  const formulaCompleta = validarTokensFormulaPrecio(tokensFormula)
  const formulaPendienteConfirmable = evaluacionFormulaPendiente != null
    && evaluacionPrecioCostoConfirmable({
      datosDraft: datos,
      propuestasEconomicas: evaluacionFormulaPendiente.propuestasEconomicas,
    })
  const confirmarFormula = () => {
    if (!formulaPendienteConfirmable) return
    onEvaluacionCompleta(evaluacionFormulaPendiente)
    setEvaluacionFormulaPendiente(null)
    onResolucionPendiente?.(false)
  }
  const reevaluarActual = () => (modo === MODOS_PRECIO.FORMULA
    ? evaluarFormula()
    : evaluarConfiguracion(configuracion))

  return (
    <SESSection
      variant="executive"
      title="Precio de costo"
      subtitle="Confirmá cómo se obtiene el precio de costo de cada artículo SES."
    >
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex flex-wrap gap-3 rounded-lg border border-slate-200 bg-slate-50 p-2">
          <SESButton
            variant={modo === MODOS_PRECIO.SIMPLE ? 'primary' : 'secondary'}
            disabled={evaluando || cargandoDatosMaestro}
            onClick={() => cambiarModo(MODOS_PRECIO.SIMPLE)}
          >
            Forma simple
          </SESButton>
          <SESButton
            variant={modo === MODOS_PRECIO.FORMULA ? 'primary' : 'secondary'}
            disabled={evaluando || cargandoDatosMaestro}
            onClick={() => cambiarModo(MODOS_PRECIO.FORMULA)}
          >
            Construir fórmula
          </SESButton>
        </div>

        {!configuracion.reconocida && modo === MODOS_PRECIO.SIMPLE && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            La regla histórica tiene una fórmula válida que no coincide con las opciones guiadas.
            Sigue preservada en Construir fórmula y sólo se reemplazará si calculás una nueva
            configuración simple.
          </div>
        )}

        {modo === MODOS_PRECIO.SIMPLE ? <>
          <div className="grid gap-4 sm:grid-cols-2">
          <SESField label="Columna de precio">
            <SESSelect
              value={configuracion.precio.encabezado}
              disabled={evaluando || cargandoDatosMaestro}
              onChange={(event) => cambiarPrecio('encabezado', event.target.value)}
            >
              <option value="">Seleccioná una columna…</option>
              {columnas.map((columna, indice) => (
                <option key={`${columna.ordenColumna}:${indice}`} value={columna.encabezado}>
                  {columna.encabezado}
                </option>
              ))}
            </SESSelect>
          </SESField>
          <SESField label="¿Cómo está expresado el precio?">
            <SESSelect
              value={configuracion.precio.magnitudValor}
              disabled={evaluando || cargandoDatosMaestro}
              onChange={(event) => cambiarPrecio('magnitudValor', event.target.value)}
            >
              <option value="">Seleccioná una magnitud…</option>
              <option value="UNITARIO_SES">Precio por unidad</option>
              <option value="UNITARIO_PRESENTACION">Precio por Presentación (Pack)</option>
              <option value="TOTAL_LINEA">Precio por el total de la línea</option>
              {configuracion.precio.magnitudValor === 'UNITARIO_DOCUMENTAL' && (
                <option value="UNITARIO_DOCUMENTAL">Por unidad impresa (regla histórica)</option>
              )}
            </SESSelect>
          </SESField>
          </div>

          <div>
          <p className="font-semibold text-slate-800">
            ¿El artículo tiene descuento o bonificación?
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <SESButton
              variant={configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.NO && !sinDescuentoDerivado
                ? 'primary' : 'secondary'}
              disabled={evaluando || cargandoDatosMaestro}
              onClick={() => elegirTipoDescuento(TIPOS_DESCUENTO_PRECIO.NO)}
            >
              Sin descuento/bonificación
            </SESButton>
            {muestraOpcionesBonificacion && (
              <>
                <SESButton
                  variant={configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.IMPORTE ? 'primary' : 'secondary'}
                  disabled={evaluando || cargandoDatosMaestro}
                  onClick={() => elegirTipoDescuento(TIPOS_DESCUENTO_PRECIO.IMPORTE)}
                >
                  Monto
                </SESButton>
                <SESButton
                  variant={configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.PORCENTAJE ? 'primary' : 'secondary'}
                  disabled={evaluando || cargandoDatosMaestro}
                  onClick={() => elegirTipoDescuento(TIPOS_DESCUENTO_PRECIO.PORCENTAJE)}
                >
                  Porcentaje
                </SESButton>
              </>
            )}
          </div>
          {sinDescuentoDerivado && (
            <p className="mt-2 text-sm text-sky-800">
              No se detectó una columna de descuento en este comprobante. SES propone calcular
              sin descuento; esta derivación no se presenta como una decisión del operador ni se
              aprende como regla general del proveedor.
            </p>
          )}
          </div>

          {[TIPOS_DESCUENTO_PRECIO.IMPORTE, TIPOS_DESCUENTO_PRECIO.PORCENTAJE]
            .includes(configuracion.tipoDescuento) && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <SESField label="Columna de descuento o bonificación">
              <SESSelect
                value={configuracion.descuento.encabezado}
                disabled={evaluando || cargandoDatosMaestro}
                onChange={(event) => cambiarDescuento('encabezado', event.target.value)}
              >
                <option value="">Seleccioná una columna…</option>
                {columnas.map((columna, indice) => (
                  <option key={`${columna.ordenColumna}:${indice}`} value={columna.encabezado}>
                    {columna.encabezado}
                  </option>
                ))}
              </SESSelect>
            </SESField>
            {configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.IMPORTE && (
              <div className="mt-4">
                <p className="font-semibold text-slate-800">
                  ¿El monto es por unidad impresa o corresponde al total de la línea?
                </p>
                <div className="mt-3 flex flex-wrap gap-3">
                  <SESButton
                    variant={configuracion.descuento.magnitudValor === 'UNITARIO_DOCUMENTAL' ? 'primary' : 'secondary'}
                    disabled={evaluando || cargandoDatosMaestro}
                    onClick={() => cambiarDescuento('magnitudValor', 'UNITARIO_DOCUMENTAL')}
                  >
                    Por unidad
                  </SESButton>
                  {hayRelacionPresentacion && (
                    <SESButton
                      variant={configuracion.descuento.magnitudValor === 'UNITARIO_SES' ? 'primary' : 'secondary'}
                      disabled={evaluando || cargandoDatosMaestro}
                      onClick={() => cambiarDescuento('magnitudValor', 'UNITARIO_SES')}
                    >
                      Por cada unidad SES contenida en la presentación
                    </SESButton>
                  )}
                  <SESButton
                    variant={configuracion.descuento.magnitudValor === 'TOTAL_LINEA' ? 'primary' : 'secondary'}
                    disabled={evaluando || cargandoDatosMaestro}
                    onClick={() => cambiarDescuento('magnitudValor', 'TOTAL_LINEA')}
                  >
                    Sobre el total de la línea
                  </SESButton>
                </div>
              </div>
            )}
            </div>
          )}
        </> : (
          <SESCalculadoraPrecioCosto
            columnas={columnasFormula}
            tokens={tokensFormula}
            disabled={evaluando || cargandoDatosMaestro}
            onChange={cambiarFormula}
          />
        )}

        {(evaluando || cargandoDatosMaestro) && (
          <p className="text-sm text-slate-600">
            {cargandoDatosMaestro ? 'Cargando datos de artículos…' : 'Calculando precios de costo…'}
          </p>
        )}
        {error && <p className="text-sm text-red-700">{error}</p>}
        {tiposArticuloPendientes.length > 0 && (
          <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4">
            <div>
              <p className="font-semibold text-amber-900">Falta identificar el tipo de artículo</p>
              <p className="mt-1 text-sm text-amber-800">
                Esta información define qué impuestos corresponden antes de confirmar el precio.
              </p>
            </div>
            {tiposArticuloPendientes.map(({ numeroLinea, linea }) => (
              <div key={numeroLinea} className="rounded-lg border border-amber-200 bg-white p-3">
                <p className="text-sm font-medium text-slate-900">
                  {linea?.extraido?.descripcion || `Línea ${numeroLinea}`}
                </p>
                <p className="mt-2 text-sm font-semibold text-slate-800">
                  ¿Este artículo es combustible?
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <SESButton
                    size="sm"
                    variant="secondary"
                    onClick={() => resolverTipoArticulo(numeroLinea, true)}
                  >
                    Sí, combustible
                  </SESButton>
                  <SESButton
                    size="sm"
                    variant="secondary"
                    onClick={() => resolverTipoArticulo(numeroLinea, false)}
                  >
                    No combustible
                  </SESButton>
                </div>
              </div>
            ))}
          </div>
        )}

        {requiereRecalculoTipo && tiposArticuloPendientes.length === 0 && (
          <SESButton
            disabled={evaluando || cargandoDatosMaestro}
            onClick={() => void reevaluarActual()}
          >
            Recalcular con los tipos indicados
          </SESButton>
        )}

        {!requiereRecalculoTipo && requiereRecalculoWinDev && !cargandoDatosMaestro && (
          <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
            <p className="text-sm text-blue-900">
              WinDev ya informó el tipo fiscal de los artículos. Actualizá el cálculo para continuar.
            </p>
            <SESButton
              className="mt-3"
              disabled={evaluando}
              onClick={() => void reevaluarActual()}
            >
              Recalcular con datos de WinDev
            </SESButton>
          </div>
        )}
        {evaluacionRealizada && resultados.length === 0 && !error && (
          <p className="text-sm text-amber-700">
            No se pudo obtener el cálculo con los artículos y cantidades actuales. Revisá los pasos anteriores.
          </p>
        )}

        {modo === MODOS_PRECIO.FORMULA && tokensFormula.length > 0 && !formulaCompleta && (
          <p className="text-sm text-amber-700">
            Completá la fórmula antes de calcular. Revisá operadores y paréntesis.
          </p>
        )}

        {((modo === MODOS_PRECIO.SIMPLE && configuracionCompleta)
          || (modo === MODOS_PRECIO.FORMULA && formulaCompleta))
          && resultados.length === 0 && !evaluando && (
          <SESButton
            disabled={cargandoDatosMaestro}
            onClick={() => void reevaluarActual()}
          >
            Calcular precio de costo
          </SESButton>
        )}

        {resultados.length > 0 && (
          <div className="space-y-3">
            <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3">
              <p className="text-xs font-semibold uppercase text-blue-700">
                {evaluacionFormulaPendiente ? 'Previsualización de fórmula' : 'Fórmula aplicada'}
              </p>
              <p className="mt-1 text-sm font-medium text-slate-800">
                {modo === MODOS_PRECIO.FORMULA
                  ? descripcionReglaPrecio(construirReglaFormulaPrecio(tokensFormula))
                  : formulaVisible(configuracion)}
              </p>
            </div>
            <div className="overflow-hidden rounded-lg border border-slate-200">
              <div className="bg-slate-50 px-4 py-2 text-xs font-semibold uppercase text-slate-500">
                Cálculo resultante
              </div>
              {resultados.map(({ propuesta, precio, linea }) => (
                <div key={propuesta.numeroLinea} className="border-t border-slate-200 px-4 py-3 first:border-t-0">
                  <p className="text-sm font-medium text-slate-900">
                    {linea?.extraido?.descripcion || `Línea ${propuesta.numeroLinea}`}
                  </p>
                  {precio != null ? (
                    <p className="mt-1 text-sm text-emerald-700">
                      Precio de Costo Unitario SES: $ {importeEconomicoVisible(precio)}
                    </p>
                  ) : (
                    <p className="mt-1 text-sm text-amber-700">
                      {mensajeAmbiguedadEconomica(motivoPropuesta(propuesta))}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {modo === MODOS_PRECIO.FORMULA && formulaPendienteConfirmable && (
          <SESButton
            disabled={evaluando || cargandoDatosMaestro}
            onClick={confirmarFormula}
          >
            Confirmar fórmula
          </SESButton>
        )}

        {conceptos.length > 0 && (
          <div className="space-y-3 border-t border-slate-200 pt-5">
            <div>
              <h3 className="font-semibold text-slate-900">Conceptos</h3>
              <p className="mt-1 text-sm text-slate-600">
                SES reconstruye estos renglones directamente desde su evidencia documental.
              </p>
            </div>
            {conceptos.map(({ linea, propuesta, resolucionConfirmada }) => {
              const economia = propuesta?.resolucionEconomica
              const confirmada = resolucionConfirmada?.precioCosto?.estado === 'CONFIRMADA'
                && resolucionConfirmada?.iva?.estado === 'CONFIRMADA'
              return (
                <div key={linea.numeroLinea} className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <p className="font-medium text-slate-900">
                    {linea.extraido?.descripcion || `Línea ${linea.numeroLinea}`}
                  </p>
                  {propuesta?.estado === 'PROPUESTA' && economia != null ? (
                    <>
                      <div className="mt-3 grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
                        <p>Cantidad: {linea.extraido?.cantidad}</p>
                        <p>Valor unitario: $ {importeEconomicoVisible(
                          economia.precioCosto?.valorUnitarioSesPropuesto,
                        )}</p>
                        <p>IVA: {importeEconomicoVisible(economia.iva?.alicuotaPropuesta)}% — $ {importeEconomicoVisible(
                          economia.iva?.importeDocumental,
                        )}</p>
                        <p>Total: $ {importeEconomicoVisible(linea.extraido?.importeTotalLinea)}</p>
                      </div>
                      {confirmada ? (
                        <p className="mt-3 text-sm font-medium text-emerald-700">Concepto confirmado</p>
                      ) : (
                        <SESButton
                          className="mt-3"
                          size="sm"
                          disabled={evaluando}
                          onClick={() => onConfirmarConcepto?.(linea.numeroLinea)}
                        >
                          Confirmar concepto
                        </SESButton>
                      )}
                    </>
                  ) : (
                    <p className="mt-2 text-sm text-amber-700">
                      Pendiente: {mensajeAmbiguedadEconomica(propuesta?.motivo)}
                    </p>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </SESSection>
  )
}
