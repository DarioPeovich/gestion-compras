import { useState } from 'react'

import SESButton from '../ui/actions/SESButton.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import SESSelect from '../ui/forms/SESSelect.jsx'
import { ESTADOS_PIE_V2_REVIEW } from './pieV2ReviewState.js'
import {
  JURISDICCIONES_PIE_V2,
  OPCIONES_INTERPRETACION_PIE_V2,
  calculoPieV2,
  efectoSelectorInterpretacionPieV2,
  efectoSelectorTributoLocalPieV2,
  filasPieV2,
  motivoPieV2NoListo,
  TIPOS_PIE_V2_NO_LISTO,
  objetivoTotalPieV2,
  opcionDeDecisionPieV2,
  pendientesGlobalesPieV2,
  perfilPieV2Vista,
  presentarFallaIAPieV2,
  presentarMotivosNoAplicablePieV2,
} from './pieV2RevisionVista.js'

// Panel consolidado del pie v2 (P7C-1): una fila compacta por importe impreso con su interpretación final.
// En rojo sólo lo que ni SES ni el análisis automático pudieron resolver, con los controles mínimos para
// decidirlo. Sin informe del modelo, sin JSON ni códigos internos, sin «aplicar propuesta»: «Siguiente»
// es la aceptación del operador.

// El importe tal como está impreso (la observación conserva su texto documental).
const importeVisible = (valor) => (valor == null || valor === '' ? '—' : String(valor))
// Importe calculado (6 decimales) en formato local con 2 decimales, sólo para mostrar.
const importeCalculado = (valor) => Number(valor).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Vacío o incompleto (p. ej. percepción de IIBB sin provincia) → se quita la decisión: nunca queda
// vigente la anterior detrás de un selector vacío.
const SelectorInterpretacion = ({ fila, filas, disabled, onCambiar, onQuitar }) => {
  // Pendiente: el operador elige explícitamente (aunque haya una propuesta, no se preselecciona).
  const actual = fila.pendiente ? null : opcionDeDecisionPieV2(fila.decision)
  const [clave, setClave] = useState(actual?.clave ?? '')
  const [jurisdiccion, setJurisdiccion] = useState(actual?.jurisdiccion ?? '')
  const objetivoTotal = objetivoTotalPieV2(filas, fila.id)
  const aplicar = (nuevaClave, nuevaJurisdiccion) => {
    const efecto = efectoSelectorInterpretacionPieV2(nuevaClave, { jurisdiccion: nuevaJurisdiccion, objetivoTotal })
    if (efecto.accion === 'EDITAR') onCambiar(fila.id, efecto.decision)
    else onQuitar(fila.id)
  }
  const opcion = OPCIONES_INTERPRETACION_PIE_V2.find((item) => item.clave === clave)
  return (
    <div className="mt-2 grid gap-2 sm:grid-cols-2">
      <SESSelect
        aria-label={`Interpretación de ${fila.etiqueta}`}
        value={clave}
        disabled={disabled}
        error={fila.pendiente && clave === ''}
        onChange={(evento) => { setClave(evento.target.value); aplicar(evento.target.value, jurisdiccion) }}
      >
        <option value="">Elegí qué representa…</option>
        {OPCIONES_INTERPRETACION_PIE_V2
          .filter((item) => !item.requiereTotal || objetivoTotal != null)
          .map((item) => <option key={item.clave} value={item.clave}>{item.etiqueta}</option>)}
      </SESSelect>
      {opcion?.requiereJurisdiccion && (
        <SESSelect
          aria-label={`Provincia de ${fila.etiqueta}`}
          value={jurisdiccion}
          disabled={disabled}
          error={jurisdiccion === ''}
          onChange={(evento) => { setJurisdiccion(evento.target.value); aplicar(clave, evento.target.value) }}
        >
          <option value="">Elegí la provincia…</option>
          {JURISDICCIONES_PIE_V2.map(({ codigo, nombre }) => <option key={codigo} value={codigo}>{nombre}</option>)}
        </SESSelect>
      )}
    </div>
  )
}

// Tributo o rol vacío → se quita la selección local (no queda vigente la anterior).
const SelectorTributoLocal = ({ id, etiqueta, seleccion, tributos, roles, disabled, onElegir, onQuitar }) => {
  const [tributoSesId, setTributoSesId] = useState(seleccion?.tributoSesId ?? '')
  const [tributosRolesID, setTributosRolesID] = useState(seleccion?.tributosRolesID ?? '')
  const elegir = (tributo, rol) => {
    const efecto = efectoSelectorTributoLocalPieV2(tributo, rol)
    if (efecto.accion === 'ELEGIR') onElegir(id, efecto.seleccion)
    else onQuitar(id)
  }
  return (
    <div className="mt-2 grid gap-2 sm:grid-cols-2">
      <SESSelect
        aria-label={`Tributo de SES para ${etiqueta}`}
        value={tributoSesId}
        disabled={disabled}
        error={tributoSesId === ''}
        onChange={(evento) => { setTributoSesId(evento.target.value); elegir(evento.target.value, tributosRolesID) }}
      >
        <option value="">Elegí el tributo de SES…</option>
        {tributos.map((tributo) => (
          <option key={tributo.tributosSubTablaID} value={tributo.tributosSubTablaID}>
            {tributo.tributoNombreAbrev ? `${tributo.tributoNombreAbrev} — ${tributo.tributoNombre}` : tributo.tributoNombre}
          </option>
        ))}
      </SESSelect>
      <SESSelect
        aria-label={`Rol tributario para ${etiqueta}`}
        value={tributosRolesID}
        disabled={disabled}
        error={tributosRolesID === ''}
        onChange={(evento) => { setTributosRolesID(evento.target.value); elegir(tributoSesId, evento.target.value) }}
      >
        <option value="">Elegí el rol…</option>
        {roles.map((rol) => <option key={rol.tributosRolesID} value={rol.tributosRolesID}>{rol.nombre}</option>)}
      </SESSelect>
    </div>
  )
}

export default function SESPieV2Revision({
  estadoPieV2,
  errorRevision = '',
  tributos = [],
  rolesTributarios = [],
  disabled = false,
  onCambiarDecision,
  onQuitarDecision,
  onElegirTributoLocal,
  onQuitarTributoLocal,
  onReintentar,
  onInterpretarConIA,
  onRecargar,
  onRevisarDetalle,
}) {
  const [corrigiendo, setCorrigiendo] = useState({})
  const { estado, preparacion, error } = estadoPieV2
  const filas = filasPieV2(estadoPieV2).filter(({ material }) => material)
  const pendientesGlobales = pendientesGlobalesPieV2(preparacion)
  const pendientesTributarios = new Map((preparacion?.resolucionesTributariasPendientes ?? []).map((item) => [item.id, item]))
  const hayPendientes = filas.some(({ pendiente }) => pendiente) || pendientesGlobales.length > 0
  const cargando = estado === ESTADOS_PIE_V2_REVIEW.CARGANDO
  // Interpretación completa cuya proyección al formato de registración no pudo prepararse (no es una
  // decisión pendiente del operador).
  const noListo = estado === ESTADOS_PIE_V2_REVIEW.LISTA ? motivoPieV2NoListo(estadoPieV2) : null
  const proyeccionV1 = noListo?.tipo === TIPOS_PIE_V2_NO_LISTO.PROYECCION_V1 ? noListo : null
  const fallaIA = presentarFallaIAPieV2(preparacion?.ia)
  // Pie aprendido del proveedor: procedencia, pendientes concretos y la IA sólo como acción explícita.
  const perfil = perfilPieV2Vista(estadoPieV2)
  const calculo = calculoPieV2(estadoPieV2)
  const motivosNoAplicable = presentarMotivosNoAplicablePieV2(preparacion)
  const puedeRevisarDetalle = motivosNoAplicable.some(({ revisarDetalle }) => revisarDetalle)

  return (
    <SESSection variant="executive" title="Totales del comprobante" subtitle="Interpretación de los importes impresos en el pie">
      <div className="space-y-3">
        {errorRevision && (
          <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{errorRevision}</p>
        )}
        {cargando && (
          <p role="status" className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
            SES está interpretando el pie del comprobante…
          </p>
        )}
        {estado === ESTADOS_PIE_V2_REVIEW.CONFLICTO_VERSION && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <span>{error?.mensaje ?? 'El documento fue modificado.'} Recargá la revisión para continuar.</span>
            <SESButton size="sm" variant="secondary" onClick={onRecargar}>Recargar revisión</SESButton>
          </div>
        )}
        {estado === ESTADOS_PIE_V2_REVIEW.ERROR && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <span>{error?.mensaje ?? 'No se pudo preparar la interpretación del pie.'} Tus decisiones se conservan.</span>
            <SESButton size="sm" variant="secondary" disabled={disabled} onClick={onReintentar}>Reintentar</SESButton>
          </div>
        )}
        {preparacion?.estado === 'NO_APLICABLE' && (
          <div role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <p className="font-medium">El análisis automático todavía no se ejecutó porque hay datos previos para corregir.</p>
            {motivosNoAplicable.length > 0 && (
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {motivosNoAplicable.map(({ mensaje }) => <li key={mensaje}>{mensaje}</li>)}
              </ul>
            )}
            {puedeRevisarDetalle && (
              <SESButton className="mt-2" size="sm" variant="secondary" disabled={disabled} onClick={onRevisarDetalle}>
                Volver a Interpretación del detalle
              </SESButton>
            )}
          </div>
        )}
        {perfil.mensaje && (
          <div role="status" data-procedencia="PERFIL_LOCAL" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
            <p>{perfil.mensaje}</p>
            {perfil.pendiente && <p className="mt-1 text-xs">{perfil.pendiente}</p>}
            {perfil.advertencias.length > 0 && (
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-amber-800">
                {perfil.advertencias.map((advertencia) => <li key={advertencia}>{advertencia}</li>)}
              </ul>
            )}
            {perfil.puedeInterpretarConIA && (
              <SESButton className="mt-2" size="sm" variant="secondary" disabled={disabled || cargando} onClick={onInterpretarConIA}>Interpretar con IA</SESButton>
            )}
          </div>
        )}
        {fallaIA != null && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <span>{fallaIA.mensaje}</span>
            {hayPendientes && fallaIA.reintentable && (
              <SESButton size="sm" variant="secondary" disabled={disabled || cargando} onClick={perfil.intentado ? onInterpretarConIA : onReintentar}>Reintentar análisis</SESButton>
            )}
          </div>
        )}
        {proyeccionV1 && (
          <div role="alert" data-motivo="PROYECCION_V1" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <p>{proyeccionV1.mensaje}</p>
            {proyeccionV1.diagnostico.length > 0 && (
              <details className="mt-1 text-xs text-amber-800">
                <summary className="cursor-pointer">Diagnóstico técnico</summary>
                <ul className="mt-1 list-disc pl-5 font-mono">
                  {proyeccionV1.diagnostico.map((linea) => <li key={linea}>{linea}</li>)}
                </ul>
              </details>
            )}
          </div>
        )}
        {pendientesGlobales.map((mensaje) => (
          <p key={mensaje} className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">{mensaje}</p>
        ))}

        {filas.length > 0 && (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {filas.map((fila) => {
              const pendienteTributario = pendientesTributarios.get(fila.id)
              const seleccionLocal = estadoPieV2.resolucionesTributarias[fila.id] ?? null
              const tributoPorElegir = pendienteTributario != null && seleccionLocal == null
              // Una fila sin decisión (p. ej. vaciada por el operador) siempre queda en rojo.
              const enRojo = fila.pendiente && (fila.decision == null || pendienteTributario == null || tributoPorElegir)
              return (
                <li
                  key={fila.id}
                  data-pendiente={enRojo ? 'true' : 'false'}
                  className={enRojo ? 'border-l-4 border-red-500 bg-red-50 px-3 py-2' : 'px-3 py-2'}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-medium text-slate-800">{fila.etiqueta}</span>
                    <span className="font-semibold text-slate-900">$ {importeVisible(fila.importe)}</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className={enRojo ? 'text-red-800' : 'text-slate-600'}>{fila.interpretacion}</span>
                    <span className="flex items-center gap-2">
                      {fila.origen && <span className="text-slate-400">{fila.origen}</span>}
                      {!enRojo && fila.editable && !corrigiendo[fila.id] && (
                        <button type="button" className="text-blue-700 underline disabled:opacity-50" disabled={disabled || cargando}
                          onClick={() => setCorrigiendo((actual) => ({ ...actual, [fila.id]: true }))}
                        >
                          Corregir
                        </button>
                      )}
                    </span>
                  </div>
                  {enRojo && fila.motivo && <p className="mt-1 text-xs font-medium text-red-800">{fila.motivo}</p>}
                  {(enRojo || corrigiendo[fila.id]) && fila.editable && (pendienteTributario == null || !fila.decision) && (
                    <SelectorInterpretacion fila={fila} filas={filas} disabled={disabled || cargando} onCambiar={onCambiarDecision} onQuitar={onQuitarDecision} />
                  )}
                  {pendienteTributario != null && (
                    <SelectorTributoLocal
                      id={fila.id}
                      etiqueta={fila.etiqueta}
                      seleccion={seleccionLocal}
                      tributos={tributos}
                      roles={rolesTributarios}
                      disabled={disabled || cargando}
                      onElegir={onElegirTributoLocal}
                      onQuitar={onQuitarTributoLocal}
                    />
                  )}
                </li>
              )
            })}
          </ul>
        )}

        {calculo.renglones.length > 0 && (
          <div data-calculo-pie="true" className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
            <p className="font-medium text-slate-800">Cálculo con los importes de esta factura</p>
            <dl className="mt-1 space-y-0.5">
              {calculo.renglones.map((renglon) => (
                <div key={renglon.id} className={renglon.origen === 'CALCULO' ? 'flex justify-between font-medium text-slate-900' : 'flex justify-between text-slate-700'}>
                  <dt>{renglon.concepto}</dt>
                  <dd>$ {importeCalculado(renglon.importe)}</dd>
                </div>
              ))}
            </dl>
            <p className={calculo.verificado ? 'mt-1 text-xs text-emerald-800' : 'mt-1 text-xs text-amber-800'}>
              {calculo.verificado ? 'SES verificó todas las identidades del pie con estos importes.' : 'SES todavía no pudo verificar el pie con estos importes.'}
            </p>
          </div>
        )}
      </div>
    </SESSection>
  )
}
