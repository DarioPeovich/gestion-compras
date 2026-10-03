import { useState } from 'react'

import SESButton from '../ui/actions/SESButton.jsx'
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
  if (persistida.reconocida
    && [TIPOS_DESCUENTO_PRECIO.IMPORTE, TIPOS_DESCUENTO_PRECIO.PORCENTAJE]
      .includes(persistida.tipoDescuento)) return persistida

  const columnas = columnasEconomicasRevision(datos)
  const preseleccionada = completarPrecioConColumnaValidadaEnDetalle({
    configuracionPrecio: preseleccionarConfiguracionPrecioDesdeOcr({
      configuracionPrecio: crearConfiguracionPrecioFuncional(null),
      reglaPersistida: null,
      columnas,
    }),
    datos,
  })
  const bonificaciones = columnasBonificacionRevision(datos)
  return {
    ...preseleccionada,
    tipoDescuento: '',
    descuento: {
      encabezado: bonificaciones.length === 1 ? bonificaciones[0].encabezado : '',
      magnitudValor: '',
    },
  }
}

const precioPropuesto = (propuesta) => (
  propuesta?.resolucionEconomica?.precioCosto?.estado === 'PROPUESTA'
    ? propuesta.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto
    : null
)

const formulaVisible = (configuracion) => {
  if (configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.PORCENTAJE) {
    return '(Precio unitario × cantidad facturada) − bonificación porcentual; resultado ÷ unidades SES'
  }
  if (configuracion.descuento.magnitudValor === 'UNITARIO_DOCUMENTAL') {
    return '((Precio unitario − bonificación por unidad) × cantidad facturada) ÷ unidades SES'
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
  const [error, setError] = useState('')
  const [tiposArticuloResueltos, setTiposArticuloResueltos] = useState(() => new Set())
  const [requiereRecalculoTipo, setRequiereRecalculoTipo] = useState(false)

  const evaluarConfiguracion = async (siguiente) => {
    setConfiguracion(siguiente)
    setError('')
    setEvaluacionRealizada(false)
    onResolucionPendiente?.(true)
    let reglaPrecio
    try {
      reglaPrecio = construirReglaPrecioFuncional({ configuracion: siguiente })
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

  const elegirPorcentaje = () => void evaluarConfiguracion({
    ...configuracion,
    reconocida: true,
    tipoDescuento: TIPOS_DESCUENTO_PRECIO.PORCENTAJE,
    descuento: { ...configuracion.descuento, magnitudValor: '' },
  })

  const elegirImporte = () => {
    if (configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.IMPORTE) return
    onResolucionPendiente?.(true)
    setConfiguracion((actual) => ({
      ...actual,
      reconocida: true,
      tipoDescuento: TIPOS_DESCUENTO_PRECIO.IMPORTE,
      descuento: { ...actual.descuento, magnitudValor: '' },
    }))
  }

  const elegirMagnitudImporte = (magnitudValor) => {
    if (configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.IMPORTE
      && configuracion.descuento.magnitudValor === magnitudValor) return
    void evaluarConfiguracion({
      ...configuracion,
      reconocida: true,
      tipoDescuento: TIPOS_DESCUENTO_PRECIO.IMPORTE,
      descuento: { ...configuracion.descuento, magnitudValor },
    })
  }

  const resultados = propuestasEconomicas
    .map((propuesta) => ({
      propuesta,
      precio: precioPropuesto(propuesta),
      linea: datos.lineas.find((linea) => linea.numeroLinea === propuesta.numeroLinea),
    }))
    .filter((resultado) => resultado.precio != null)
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
    && configuracion.descuento.encabezado !== ''
    && (configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.PORCENTAJE
      || (configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.IMPORTE
        && configuracion.descuento.magnitudValor !== ''))

  return (
    <SESSection
      variant="executive"
      title="Interpretación de la bonificación"
      subtitle="Indicá cómo aplica la bonificación para obtener el precio de costo real."
    >
      <div className="mx-auto max-w-4xl space-y-5">
        <div>
          <p className="font-semibold text-slate-800">
            ¿El valor de la bonificación representa un monto o un porcentaje?
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <SESButton
              variant={configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.IMPORTE ? 'primary' : 'secondary'}
              disabled={evaluando || cargandoDatosMaestro}
              onClick={elegirImporte}
            >
              Monto
            </SESButton>
            <SESButton
              variant={configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.PORCENTAJE ? 'primary' : 'secondary'}
              disabled={evaluando || cargandoDatosMaestro}
              onClick={elegirPorcentaje}
            >
              Porcentaje
            </SESButton>
          </div>
        </div>

        {configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.IMPORTE && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <p className="font-semibold text-slate-800">
              ¿El monto es por unidad de facturación o corresponde al total de la línea?
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              <SESButton
                variant={configuracion.descuento.magnitudValor === 'UNITARIO_DOCUMENTAL' ? 'primary' : 'secondary'}
                disabled={evaluando || cargandoDatosMaestro}
                onClick={() => elegirMagnitudImporte('UNITARIO_DOCUMENTAL')}
              >
                Por unidad
              </SESButton>
              <SESButton
                variant={configuracion.descuento.magnitudValor === 'TOTAL_LINEA' ? 'primary' : 'secondary'}
                disabled={evaluando || cargandoDatosMaestro}
                onClick={() => elegirMagnitudImporte('TOTAL_LINEA')}
              >
                Sobre el total de la línea
              </SESButton>
            </div>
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
            Mostrar cálculo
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
