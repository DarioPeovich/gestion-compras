import { useLayoutEffect, useRef, useState } from 'react'
import { Check, TriangleAlert } from 'lucide-react'

import SESButton from '../ui/actions/SESButton.jsx'
import SESField from '../ui/forms/SESField.jsx'
import SESSelect from '../ui/forms/SESSelect.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import {
  columnasEconomicasRevision,
  construirEvaluationKeyEconomica,
  construirReglaPrecioFuncional,
  construirReglasEconomicasTransitorias,
  crearBorradorReglasEconomicas,
  crearConfiguracionPrecioFuncional,
  debeAplicarseEvaluacionEconomica,
  descripcionReglaPrecio,
  descripcionReglaTributo,
  destinosTributariosRevision,
  extraerOverridesEconomicos,
  importeEconomicoVisible,
  interpretacionEconomicaResuelta,
  mensajeAmbiguedadEconomica,
  preseleccionarConfiguracionPrecioDesdeOcr,
  TIPOS_DESCUENTO_PRECIO,
} from './revisionDocumentoComprasState.js'

const DESTINOS = {
  IMP_INTERNO: { etiqueta: 'Impuesto interno', campo: 'impInterno' },
  ICL: { etiqueta: 'ICL', campo: 'icl' },
  IDC: { etiqueta: 'IDC', campo: 'idc' },
}

const motivoPropuesta = (propuesta) => propuesta?.motivo
  ?? Object.values(propuesta?.resolucionEconomica ?? {})
    .find((resolucion) => resolucion?.estado === 'AMBIGUA')?.motivo
  ?? null

const identidadLinea = (datos, numeroLinea) => {
  const linea = datos.lineas.find((item) => item.numeroLinea === numeroLinea)
  return {
    codigo: linea?.resolucionArticulo?.codigoSes ?? linea?.extraido?.codigoProveedor ?? '—',
    descripcion: linea?.resolucionArticulo?.descripcionSes ?? linea?.extraido?.descripcion ?? 'Artículo',
  }
}

const PreviewEconomico = ({ datos, propuestas }) => {
  if (!Array.isArray(propuestas) || propuestas.length === 0) return null
  const resueltas = propuestas.filter((propuesta) => propuesta.estado === 'PROPUESTA').length
  const ambiguas = propuestas.length - resueltas

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div>
        <h3 className="font-semibold text-slate-800">Vista previa</h3>
        <p className="text-sm text-slate-600">
          {propuestas.length} líneas evaluadas · {resueltas} resueltas · {ambiguas} requieren revisión
        </p>
      </div>
      <div className="space-y-2">
        {propuestas.map((propuesta) => {
          const identidad = identidadLinea(datos, propuesta.numeroLinea)
          const resuelta = propuesta.estado === 'PROPUESTA'
          const economia = propuesta.resolucionEconomica
          return (
            <div key={propuesta.numeroLinea} className="rounded-lg border border-slate-200 bg-white p-3 text-sm">
              <div className="flex items-start gap-2">
                {resuelta
                  ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  : <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />}
                <div>
                  <p className="font-medium text-slate-800">{identidad.codigo} — {identidad.descripcion}</p>
                  {resuelta ? (
                    <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-slate-600">
                      <span>Precio costo: $ {importeEconomicoVisible(economia?.precioCosto?.valorUnitarioSesPropuesto)}</span>
                      {Object.entries(DESTINOS).map(([destino, definicion]) => {
                        const resolucion = economia?.[definicion.campo]
                        return resolucion == null ? null : (
                          <span key={destino}>
                            {definicion.etiqueta}: $ {importeEconomicoVisible(resolucion.valorUnitarioSesPropuesto)}
                          </span>
                        )
                      })}
                    </div>
                  ) : (
                    <p className="mt-1 text-amber-700">
                      {mensajeAmbiguedadEconomica(motivoPropuesta(propuesta))}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default function SESInterpretacionEconomica({
  datos,
  propuestasEconomicas = [],
  reglasEconomicas = {},
  reglasEconomicasBase = {},
  proveedorId = null,
  semanticaCantidad = null,
  dependenciasLineas = [],
  cargandoDatosMaestro = false,
  onEvaluar,
  onEvaluacionCompleta,
}) {
  const columnas = columnasEconomicasRevision(datos)
  const destinos = destinosTributariosRevision({ datos, propuestasEconomicas })
  const resueltaInicial = interpretacionEconomicaResuelta({
    reglasEconomicas,
    propuestasEconomicas,
  })
  const [editando, setEditando] = useState(!resueltaInicial)
  const [borrador, setBorrador] = useState(() => crearBorradorReglasEconomicas(reglasEconomicas))
  const [configuracionPrecio, setConfiguracionPrecio] = useState(() => (
    preseleccionarConfiguracionPrecioDesdeOcr({
      configuracionPrecio: crearConfiguracionPrecioFuncional(borrador.PRECIO_COSTO),
      reglaPersistida: borrador.PRECIO_COSTO,
      columnas,
    })
  ))
  const [preview, setPreview] = useState(propuestasEconomicas)
  const [evaluando, setEvaluando] = useState(false)
  const [error, setError] = useState('')

  // Protección de concurrencia: requestId identifica cuál solicitud es la vigente (gana la
  // última emitida, sin importar el orden de resolución); evaluationKeyRef refleja las
  // dependencias económicas vigentes en todo momento, incluso sin una solicitud nueva en curso.
  // Ambos refs se sincronizan con useLayoutEffect (no useEffect): el callback corre de forma
  // síncrona durante la fase de commit, antes de que la pila de JS se desenrede y el navegador
  // pueda drenar microtasks pendientes (como la continuación de una Promise de evaluar()). Con
  // useEffect esa sincronización queda en una macrotask posterior, dejando una ventana en la que
  // una respuesta tardía puede leer un valor todavía no actualizado.
  const solicitudEconomicaRef = useRef(0)
  const montadoRef = useRef(true)
  // El setup debe reponer montadoRef.current = true explícitamente: en desarrollo, StrictMode
  // ejecuta setup → cleanup → setup de nuevo apenas montado el componente, para simular un
  // remonte. Si el setup no hiciera nada más que devolver el cleanup, ese cleanup simulado
  // dejaría montadoRef.current en false para siempre, aunque el componente sigue montado — que
  // es exactamente lo que demostró el log temporal (montadoRefActual: false con el componente
  // visible). Al reponerlo en cada setup, sólo el cleanup real (desmontaje verdadero, sin un
  // setup posterior) lo deja en false.
  useLayoutEffect(() => {
    montadoRef.current = true
    return () => { montadoRef.current = false }
  }, [])

  const evaluationKeyVigente = construirEvaluationKeyEconomica({
    proveedorId,
    semanticaCantidad,
    dependenciasLineas,
    borradorReglas: borrador,
    configuracionPrecio,
  })
  const evaluationKeyRef = useRef(evaluationKeyVigente)
  useLayoutEffect(() => {
    evaluationKeyRef.current = evaluationKeyVigente
  })

  const cambiarPrecio = (seccion, campo, valor) => setConfiguracionPrecio((actual) => ({
    ...actual,
    reconocida: true,
    [seccion]: { ...actual[seccion], [campo]: valor },
  }))

  const cambiarTipoDescuento = (tipoDescuento) => setConfiguracionPrecio((actual) => ({
    ...actual,
    reconocida: true,
    tipoDescuento,
  }))

  const cambiarTributo = (destino, campo, valor) => setBorrador((actual) => ({
    ...actual,
    [destino]: { ...actual[destino], [campo]: valor },
  }))

  const evaluar = async () => {
    setError('')
    let reglas
    try {
      const reglaPrecio = construirReglaPrecioFuncional({
        configuracion: configuracionPrecio,
        reglaOriginal: borrador.PRECIO_COSTO,
      })
      const reglasEditadas = construirReglasEconomicasTransitorias({
        borrador: { ...borrador, PRECIO_COSTO: reglaPrecio },
        destinosTributarios: destinos,
      })
      reglas = extraerOverridesEconomicos({ reglasBase: reglasEconomicasBase, reglasEditadas })
    } catch (errorValidacion) {
      setError(errorValidacion.message)
      return
    }
    solicitudEconomicaRef.current += 1
    const requestId = solicitudEconomicaRef.current
    const evaluationKey = evaluationKeyVigente
    const vigente = () => debeAplicarseEvaluacionEconomica({
      montado: montadoRef.current,
      requestId,
      requestIdVigente: solicitudEconomicaRef.current,
      evaluationKey,
      evaluationKeyVigente: evaluationKeyRef.current,
    })

    setEvaluando(true)
    try {
      const propuestas = await onEvaluar(reglas)
      // Una respuesta obsoleta nunca se aplica (protección de concurrencia intacta), pero esta
      // ejecución de evaluar() ya terminó de todos modos: evaluando debe liberarse igual, o el
      // botón queda deshabilitado para siempre esperando una respuesta que ya no se va a usar.
      if (!vigente()) {
        setEvaluando(false)
        return
      }
      setPreview(propuestas)
      onEvaluacionCompleta?.({
        reglasEconomicasTransitorias: reglas,
        propuestasEconomicas: propuestas,
      })
      setEvaluando(false)
    } catch (errorEvaluacion) {
      if (!vigente()) {
        setEvaluando(false)
        return
      }
      setError(errorEvaluacion.message || 'No se pudo evaluar la interpretación económica.')
      setEvaluando(false)
    }
  }

  const descripcionesTributos = destinos
    .map((destino) => descripcionReglaTributo(destino, reglasEconomicas[destino]))
    .filter(Boolean)

  return (
    <SESSection
      variant="executive"
      title="Interpretación económica"
      subtitle="Definí cómo leer los importes de las líneas del documento"
    >
      {!editando ? (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="flex items-center gap-2 font-semibold text-emerald-700">
              <Check className="h-5 w-5" /> Interpretación económica resuelta
            </p>
            <p className="mt-1 text-sm text-slate-600">
              {propuestasEconomicas.length} líneas evaluadas correctamente
            </p>
            <div className="mt-3 space-y-1 text-sm text-slate-700">
              <p>Precio costo: {descripcionReglaPrecio(reglasEconomicas.PRECIO_COSTO)}</p>
              {descripcionesTributos.map((descripcion) => <p key={descripcion}>{descripcion}</p>)}
            </div>
          </div>
          <SESButton variant="secondary" onClick={() => setEditando(true)}>
            Modificar interpretación
          </SESButton>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="space-y-3">
            <h3 className="font-semibold text-slate-800">¿Cómo se obtiene Precio de Costo?</h3>
            {!configuracionPrecio.reconocida && (
              <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  La interpretación guardada no coincide con las opciones guiadas. Se conservará
                  sin cambios mientras no elijas una nueva configuración.
                </p>
              </div>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              <SESField label="Columna">
                <SESSelect
                  value={configuracionPrecio.precio.encabezado}
                  onChange={(event) => cambiarPrecio('precio', 'encabezado', event.target.value)}
                >
                  <option value="">Seleccioná una columna…</option>
                  {columnas.map((columna, indice) => (
                    <option key={`${columna.ordenColumna}:${indice}`} value={columna.encabezado}>
                      {columna.encabezado}
                    </option>
                  ))}
                </SESSelect>
              </SESField>
              <SESField label="Este valor representa">
                <SESSelect
                  value={configuracionPrecio.precio.magnitudValor}
                  onChange={(event) => cambiarPrecio('precio', 'magnitudValor', event.target.value)}
                >
                  <option value="">Seleccioná una magnitud…</option>
                  <option value="UNITARIO_DOCUMENTAL">Por unidad de facturación</option>
                  <option value="UNITARIO_SES">Por artículo</option>
                  <option value="TOTAL_LINEA">Total de línea</option>
                </SESSelect>
              </SESField>
            </div>
            <SESField label="¿El artículo tiene descuento o bonificación?">
              <SESSelect
                value={configuracionPrecio.tipoDescuento}
                onChange={(event) => cambiarTipoDescuento(event.target.value)}
              >
                {!configuracionPrecio.reconocida && <option value="">Elegí una opción…</option>}
                <option value={TIPOS_DESCUENTO_PRECIO.NO}>No</option>
                <option value={TIPOS_DESCUENTO_PRECIO.IMPORTE}>Sí, como importe</option>
                <option value={TIPOS_DESCUENTO_PRECIO.PORCENTAJE}>Sí, como porcentaje</option>
              </SESSelect>
            </SESField>
            {[TIPOS_DESCUENTO_PRECIO.IMPORTE, TIPOS_DESCUENTO_PRECIO.PORCENTAJE]
              .includes(configuracionPrecio.tipoDescuento) && (
              <div className={`grid gap-2 ${configuracionPrecio.tipoDescuento === TIPOS_DESCUENTO_PRECIO.IMPORTE ? 'sm:grid-cols-2' : ''}`}>
                <SESField label="¿En qué columna está?">
                  <SESSelect
                    value={configuracionPrecio.descuento.encabezado}
                    onChange={(event) => cambiarPrecio('descuento', 'encabezado', event.target.value)}
                  >
                    <option value="">Seleccioná una columna…</option>
                    {columnas.map((columna, indice) => (
                      <option key={`${columna.ordenColumna}:${indice}`} value={columna.encabezado}>
                        {columna.encabezado}
                      </option>
                    ))}
                  </SESSelect>
                </SESField>
                {configuracionPrecio.tipoDescuento === TIPOS_DESCUENTO_PRECIO.IMPORTE && (
                  <SESField label="¿Cómo está expresado el descuento?">
                    <SESSelect
                      value={configuracionPrecio.descuento.magnitudValor}
                      onChange={(event) => cambiarPrecio(
                        'descuento', 'magnitudValor', event.target.value,
                      )}
                    >
                      <option value="">Seleccioná una magnitud…</option>
                      <option value="UNITARIO_DOCUMENTAL">Por unidad de facturación</option>
                      <option value="UNITARIO_SES">Por artículo</option>
                      <option value="TOTAL_LINEA">Total de línea</option>
                    </SESSelect>
                  </SESField>
                )}
              </div>
            )}
          </div>

          {destinos.length > 0 && (
            <div className="grid gap-4 border-t border-slate-200 pt-5 lg:grid-cols-3">
              {destinos.map((destino) => (
                <div key={destino} className="space-y-3 rounded-lg border border-slate-200 p-4">
                  <h3 className="font-semibold text-slate-800">{DESTINOS[destino].etiqueta}</h3>
                  <SESField label="Columna">
                    <SESSelect
                      value={borrador[destino].encabezado}
                      onChange={(event) => cambiarTributo(destino, 'encabezado', event.target.value)}
                    >
                      <option value="">Usar información del artículo SES</option>
                      {columnas.map((columna, indice) => (
                        <option key={`${columna.ordenColumna}:${indice}`} value={columna.encabezado}>
                          {columna.encabezado}
                        </option>
                      ))}
                    </SESSelect>
                  </SESField>
                  <SESField label="Expresado">
                    <SESSelect
                      value={borrador[destino].magnitud}
                      onChange={(event) => cambiarTributo(destino, 'magnitud', event.target.value)}
                    >
                      <option value="">Seleccioná una magnitud…</option>
                      <option value="UNITARIO_DOCUMENTAL">Por unidad de facturación</option>
                      <option value="UNITARIO_SES">Por artículo</option>
                      <option value="TOTAL_LINEA">Total de línea</option>
                    </SESSelect>
                  </SESField>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <SESButton disabled={evaluando || cargandoDatosMaestro} onClick={() => void evaluar()}>
              {cargandoDatosMaestro
                ? 'Cargando datos de artículos…'
                : evaluando ? 'Evaluando interpretación…' : 'Evaluar interpretación'}
            </SESButton>
            {error && <p className="text-sm text-red-700">{error}</p>}
          </div>
          <PreviewEconomico datos={datos} propuestas={preview} />
        </div>
      )}
    </SESSection>
  )
}
