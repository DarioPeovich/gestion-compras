import { useState } from 'react'

import SESButton from '../ui/actions/SESButton.jsx'
import SESField from '../ui/forms/SESField.jsx'
import SESSelect from '../ui/forms/SESSelect.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import {
  columnasBonificacionRevision,
  columnasEconomicasRevision,
  completarPrecioConColumnaValidadaEnDetalle,
  construirReglaPrecioFuncional,
  crearConfiguracionPrecioFuncional,
  extraerOverridesEconomicos,
  importeEconomicoVisible,
  preseleccionarConfiguracionPrecioDesdeOcr,
  TIPOS_DESCUENTO_PRECIO,
} from './revisionDocumentoComprasState.js'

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
}) {
  const [configuracion, setConfiguracion] = useState(() => configuracionInicial({
    datos, reglasEconomicas,
  }))
  const [evaluando, setEvaluando] = useState(false)
  const [evaluacionRealizada, setEvaluacionRealizada] = useState(false)
  const [tipoDescuentoConfirmadoPorOperador, setTipoDescuentoConfirmadoPorOperador] = useState(false)
  const [error, setError] = useState('')
  const [tiposArticuloResueltos, setTiposArticuloResueltos] = useState(() => new Set())
  const [requiereRecalculoTipo, setRequiereRecalculoTipo] = useState(false)
  const columnas = columnasEconomicasRevision(datos)
  const hayBonificacionDocumental = columnasBonificacionRevision(datos).length > 0
  const muestraOpcionesBonificacion = hayBonificacionDocumental
    || [TIPOS_DESCUENTO_PRECIO.IMPORTE, TIPOS_DESCUENTO_PRECIO.PORCENTAJE]
      .includes(configuracion.tipoDescuento)

  const actualizarConfiguracion = (siguiente) => {
    setConfiguracion(siguiente)
    setError('')
    setEvaluacionRealizada(false)
    onResolucionPendiente?.(true)
  }

  const evaluarConfiguracion = async (siguiente) => {
    setConfiguracion(siguiente)
    setError('')
    setEvaluacionRealizada(false)
    onResolucionPendiente?.(true)
    let reglaPrecio
    try {
      reglaPrecio = construirReglaPrecioFuncional({
        configuracion: siguiente,
        reglaOriginal: reglasEconomicas?.PRECIO_COSTO,
      })
    } catch (errorValidacion) {
      setError(errorValidacion.message)
      return
    }
    const reglasEditadas = { ...reglasEconomicas, PRECIO_COSTO: reglaPrecio }
    const reglasEconomicasTransitorias = extraerOverridesEconomicos({
      reglasBase: reglasEconomicasBase,
      reglasEditadas,
    })
    setEvaluando(true)
    try {
      const nuevasPropuestas = await onEvaluar(reglasEconomicasTransitorias)
      setEvaluacionRealizada(true)
      setRequiereRecalculoTipo(false)
      onEvaluacionCompleta({ reglasEconomicasTransitorias, propuestasEconomicas: nuevasPropuestas })
      onResolucionPendiente?.(false)
    } catch (errorEvaluacion) {
      setError(errorEvaluacion.message || 'No se pudo calcular el precio de costo.')
    } finally {
      setEvaluando(false)
    }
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

  const resultados = propuestasEconomicas
    .map((propuesta) => ({
      propuesta,
      precio: precioPropuesto(propuesta),
      linea: datos.lineas.find((linea) => linea.numeroLinea === propuesta.numeroLinea),
    }))
    .filter((resultado) => resultado.precio != null)
  const hayRelacionPresentacion = datos.lineas.some((linea) => {
    const documental = Number(linea.extraido?.cantidad)
    const ses = Number(linea.resolucionCantidad?.cantidadSesConfirmada
      ?? linea.resolucionCantidad?.cantidadSesPropuesta)
    return Number.isFinite(documental) && Number.isFinite(ses) && documental > 0
      && Math.abs(documental - ses) > 0.000001
  })
  const tiposArticuloPendientes = propuestasEconomicas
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
  const requiereRecalculoWinDev = propuestasEconomicas.some((propuesta) => (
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

  return (
    <SESSection
      variant="executive"
      title="Precio de costo"
      subtitle="Confirmá cómo se obtiene el precio de costo de cada artículo SES."
    >
      <div className="mx-auto max-w-4xl space-y-5">
        {!configuracion.reconocida && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            La regla histórica tiene una fórmula válida que no coincide con las opciones guiadas.
            Se conservará mientras no elijas una nueva configuración.
          </div>
        )}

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
                <option value="UNITARIO_DOCUMENTAL">Por unidad facturada (regla histórica)</option>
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
                  ¿El monto es por unidad de facturación o corresponde al total de la línea?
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
            onClick={() => void evaluarConfiguracion(configuracion)}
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
              onClick={() => void evaluarConfiguracion(configuracion)}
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

        {configuracionCompleta && resultados.length === 0 && !evaluando && (
          <SESButton
            disabled={cargandoDatosMaestro}
            onClick={() => void evaluarConfiguracion(configuracion)}
          >
            Calcular precio de costo
          </SESButton>
        )}

        {resultados.length > 0 && (
          <div className="space-y-3">
            <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3">
              <p className="text-xs font-semibold uppercase text-blue-700">Fórmula aplicada</p>
              <p className="mt-1 text-sm font-medium text-slate-800">
                {formulaVisible(configuracion)}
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
                  <p className="mt-1 text-sm text-emerald-700">
                    Precio de costo por artículo SES: $ {importeEconomicoVisible(precio)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </SESSection>
  )
}
