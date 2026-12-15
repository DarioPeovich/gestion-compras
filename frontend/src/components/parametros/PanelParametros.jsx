import { RotateCcw, Save, SlidersHorizontal } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import SESButton from '../ui/actions/SESButton.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import useSESToast from '../ui/feedback/useSESToast.js'
import SESCheckbox from '../ui/forms/SESCheckbox.jsx'
import SESField from '../ui/forms/SESField.jsx'
import SESInput from '../ui/forms/SESInput.jsx'
import SESSelect from '../ui/forms/SESSelect.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import {
  TIPOS,
  agruparPorSeccion,
  calcularCambios,
  describirErrorGuardado,
  entradaInicial,
  puedeEditarse,
} from './parametrosAdminLogica.js'

// Pantalla dinámica de administración de parámetros: se genera por completo a partir de lo que informa el backend (secciones, tipos, opciones,
// valores y versiones). La reutilizan ADMIN_EMPRESA y ADMIN_SES; sólo cambia el `cliente` (ruta) y `mostrarNivel`. No crea ni elimina parámetros.
// Guardado explícito: nada se envía hasta pulsar «Guardar cambios»; cada parámetro viaja con la versión leída (control de concurrencia).

function ControlParametro({ parametro, entrada, deshabilitado, error, onCambiar }) {
  const comunes = { id: `parametro-${parametro.clave}`, 'aria-label': parametro.nombre, disabled: deshabilitado, error: Boolean(error) }
  if (parametro.tipo === TIPOS.BOOLEANO) {
    return (
      <SESCheckbox
        id={comunes.id}
        aria-label={parametro.nombre}
        label={entrada ? 'Activado' : 'Desactivado'}
        checked={entrada === true}
        disabled={deshabilitado}
        onChange={(evento) => onCambiar(evento.target.checked)}
      />
    )
  }
  if (parametro.tipo === TIPOS.SELECCION) {
    return (
      <SESSelect {...comunes} value={entrada} onChange={(evento) => onCambiar(evento.target.value)}>
        {!parametro.opciones?.includes(entrada) && <option value={entrada}>{entrada === '' ? 'Elegí una opción' : parametro.fueraDeOpciones || parametro.opciones === null ? `${entrada} (guardado)` : `${entrada} (no válido)`}</option>}
        {(parametro.opciones ?? []).map((opcion) => <option key={opcion} value={opcion}>{opcion}</option>)}
      </SESSelect>
    )
  }
  return (
    <SESInput
      {...comunes}
      type="text"
      inputMode={parametro.tipo === TIPOS.ENTERO ? 'numeric' : parametro.tipo === TIPOS.DECIMAL ? 'decimal' : 'text'}
      value={entrada}
      onChange={(evento) => onCambiar(evento.target.value)}
    />
  )
}

const mensajeCarga = (error) => (error?.status === 503 ? error.message : 'No fue posible cargar los parámetros.')

export default function PanelParametros({ cliente, titulo = 'Parámetros', subtitulo, mostrarNivel = false }) {
  const { showToast } = useSESToast()
  const [parametros, setParametros] = useState([])
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState('')
  const [borradores, setBorradores] = useState({})
  const [erroresServidor, setErroresServidor] = useState({})
  const [hayConflicto, setHayConflicto] = useState(false)
  const [guardando, setGuardando] = useState(false)

  const cargar = useCallback(async () => {
    setCargando(true)
    setErrorCarga('')
    try {
      setParametros(await cliente.listar())
      setBorradores({})
      setErroresServidor({})
      setHayConflicto(false)
    } catch (error) {
      setErrorCarga(mensajeCarga(error))
    } finally {
      setCargando(false)
    }
  }, [cliente])

  useEffect(() => {
    let vigente = true
    cliente.listar()
      .then((resultado) => { if (vigente) setParametros(resultado) })
      .catch((error) => { if (vigente) setErrorCarga(mensajeCarga(error)) })
      .finally(() => { if (vigente) setCargando(false) })
    return () => { vigente = false }
  }, [cliente])

  const { cambios, errores: erroresLocales } = useMemo(() => calcularCambios(parametros, borradores), [parametros, borradores])
  const secciones = useMemo(() => agruparPorSeccion(parametros), [parametros])
  const hayErroresLocales = Object.keys(erroresLocales).length > 0

  const cambiar = (clave, entrada) => {
    setBorradores((anterior) => ({ ...anterior, [clave]: entrada }))
    setErroresServidor((anterior) => Object.fromEntries(Object.entries(anterior).filter(([otra]) => otra !== clave)))
  }

  const descartar = () => {
    setBorradores({})
    setErroresServidor({})
  }

  const guardar = async () => {
    if (guardando || cambios.length === 0 || hayErroresLocales) return
    setGuardando(true)
    const fallidos = {}
    let conflicto = false
    let guardados = 0
    const actualizados = new Map()
    for (const cambio of cambios) {
      try {
        const resultado = await cliente.guardar(cambio.clave, cambio.valor, cambio.version)
        actualizados.set(cambio.clave, resultado)
        guardados += 1
      } catch (error) {
        const descripcion = describirErrorGuardado(error)
        fallidos[cambio.clave] = descripcion.mensaje
        conflicto = conflicto || descripcion.conflicto
      }
    }
    setParametros((anterior) => anterior.map((parametro) => {
      const resultado = actualizados.get(parametro.clave)
      return resultado ? { ...parametro, valor: resultado.valor, version: resultado.version, estado: 'VALIDO', motivo: undefined } : parametro
    }))
    setBorradores((anterior) => Object.fromEntries(Object.entries(anterior).filter(([clave]) => !actualizados.has(clave))))
    setErroresServidor(fallidos)
    setHayConflicto(conflicto)
    setGuardando(false)
    const cantidadFallidos = Object.keys(fallidos).length
    if (cantidadFallidos === 0) {
      showToast({ type: 'success', message: guardados === 1 ? 'Parámetro guardado correctamente.' : `${guardados} parámetros guardados correctamente.` })
    } else {
      showToast({ type: 'error', message: guardados > 0 ? `Se guardaron ${guardados} y ${cantidadFallidos} no se pudieron guardar. Revisá los avisos.` : 'No se guardaron los cambios. Revisá los avisos.' })
    }
  }

  return (
    <SESSection
      title={titulo}
      subtitle={subtitulo}
      icon={SlidersHorizontal}
      contentClassName="p-0"
    >
      {!cargando && !errorCarga && parametros.length > 0 && (
        <div className="flex flex-wrap justify-end gap-2 border-b border-slate-100 px-8 py-4">
          <SESButton variant="secondary" icon={RotateCcw} onClick={descartar} disabled={guardando || Object.keys(borradores).length === 0}>
            Descartar
          </SESButton>
          <SESButton icon={Save} onClick={guardar} disabled={guardando || cambios.length === 0 || hayErroresLocales}>
            {guardando ? 'Guardando…' : `Guardar cambios${cambios.length > 0 ? ` (${cambios.length})` : ''}`}
          </SESButton>
        </div>
      )}

      {cargando && <p className="p-8 text-center text-sm text-slate-500">Cargando parámetros…</p>}

      {!cargando && errorCarga && (
        <div className="p-8 text-center" role="alert">
          <p className="text-sm text-red-700">{errorCarga}</p>
          <SESButton className="mt-4" variant="secondary" onClick={cargar}>Volver a intentar</SESButton>
        </div>
      )}

      {!cargando && !errorCarga && parametros.length === 0 && (
        <p className="p-8 text-center text-sm text-slate-500">No hay parámetros configurables.</p>
      )}

      {!cargando && !errorCarga && hayConflicto && (
        <div className="flex flex-col gap-2 border-b border-amber-200 bg-amber-50 px-8 py-4 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between" role="alert">
          <span>Otro usuario modificó uno o más parámetros mientras editabas. Recargá los valores para ver los vigentes (se descartan los cambios sin guardar).</span>
          <SESButton size="sm" variant="secondary" icon={RotateCcw} onClick={cargar}>Recargar valores</SESButton>
        </div>
      )}

      {!cargando && !errorCarga && secciones.map(({ seccion, parametros: items }) => (
        <section key={seccion} aria-label={seccion} className="border-b border-slate-100 last:border-b-0">
          <h3 className="bg-slate-50 px-8 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500">{seccion}</h3>
          <div className="divide-y divide-slate-100">
            {items.map((parametro) => {
              const editable = puedeEditarse(parametro)
              const editado = Object.hasOwn(borradores, parametro.clave)
              const entrada = editado ? borradores[parametro.clave] : entradaInicial(parametro)
              const error = erroresLocales[parametro.clave] ?? erroresServidor[parametro.clave]
              return (
                <div key={parametro.clave} className="grid gap-3 px-8 py-5 md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] md:items-start" data-parametro={parametro.clave}>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-slate-900">{parametro.nombre}</p>
                      {mostrarNivel && parametro.nivelAcceso === 'SUPERVISOR' && <SESBadge variant="warning" size="sm">Sólo Supervisor</SESBadge>}
                      {parametro.estado === 'AUSENTE' && <SESBadge variant="danger" size="sm">No inicializado</SESBadge>}
                      {parametro.estado === 'INVALIDO' && <SESBadge variant="danger" size="sm">Valor inválido</SESBadge>}
                      {editado && !error && <SESBadge variant="info" size="sm">Modificado</SESBadge>}
                    </div>
                    <p className="mt-1 text-sm text-slate-500">{parametro.descripcion}</p>
                    <p className="mt-1 font-mono text-xs text-slate-400">{parametro.clave}</p>
                    {parametro.estado === 'AUSENTE' && (
                      <p className="mt-2 text-xs text-slate-500">Este parámetro todavía no fue inicializado en la base de la empresa; no se puede editar desde acá.</p>
                    )}
                    {parametro.opcionesError && (
                      <p className="mt-2 text-xs text-red-700">No se pudo consultar el catálogo de opciones de la empresa (por ejemplo, el de IVA); no se puede modificar este parámetro ahora. Reintentá más tarde.</p>
                    )}
                    {parametro.fueraDeOpciones && (
                      <p className="mt-2 text-xs text-amber-800">El valor guardado ({parametro.valor}) ya no existe en el catálogo de la empresa. No se reemplazó: elegí una opción vigente y guardá.</p>
                    )}
                    {parametro.estado === 'INVALIDO' && parametro.motivo && (
                      <p className="mt-2 text-xs text-red-700">El valor guardado no es válido: {parametro.motivo} Corregilo y guardá.</p>
                    )}
                  </div>
                  <SESField error={error}>
                    <ControlParametro
                      parametro={parametro}
                      entrada={entrada}
                      deshabilitado={!editable || guardando}
                      error={error}
                      onCambiar={(valor) => cambiar(parametro.clave, valor)}
                    />
                  </SESField>
                </div>
              )
            })}
          </div>
        </section>
      ))}
    </SESSection>
  )
}
