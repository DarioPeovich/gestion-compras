import SESSelect from '../ui/forms/SESSelect'
import { catalogoTributarioContingencia } from '../comprobantes/nuevoComprobanteContingencia.js'
import { alicuotasIvaDisponibles, clasificadoComoIva, tributoSinIdentidad } from '../labo2/labo2ReviewEstado.js'
import { formatearImporte, interpretacionTributo } from './revisionFacturaEstado'

// Asociaciones tributarias: lo que interpretó Terra de cada importe del pie y la elección de tributo y rol SES (o su clasificación como IVA), con
// las mismas decisiones del Review existente.
export default function TributosRevision({ fuente, original, aplicado, decisiones, deshabilitado, onTributo, onRol, onIva, onQuitarIva }) {
  const catalogo = catalogoTributarioContingencia(original.metadataDocumental)
  const alicuotas = alicuotasIvaDisponibles(original)
  const aplicados = new Map((aplicado.formulario.tributosAdicionales ?? []).map((tributo) => [tributo.claveConcepto, tributo]))
  const tributos = (original.formulario.tributosAdicionales ?? []).filter((tributo) => Number(tributo.importe) !== 0)
  if (tributos.length === 0) return null
  return (
    <section className="space-y-2" aria-label="Tributos del pie" data-tributos-pie>
      <h2 className="text-sm font-semibold text-slate-900">Tributos del pie</h2>
      {tributos.map((inicial) => {
        const clave = inicial.claveConcepto
        const comoIva = clasificadoComoIva(decisiones, clave) && !aplicados.has(clave)
        const tributo = aplicados.get(clave) ?? inicial
        const pendiente = !comoIva && tributoSinIdentidad(tributo)
        const terra = interpretacionTributo(fuente, clave)
        const decision = decisiones.tributos?.[clave]
        return (
          <div key={clave} className={`rounded-lg border px-3 py-2 text-sm ${pendiente ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-slate-50'}`} data-tributo={clave}>
            <p className="flex flex-wrap justify-between gap-2">
              <span className="font-medium text-slate-900">{terra?.etiqueta ?? 'Concepto del pie'}</span>
              <span className="tabular-nums">{formatearImporte(inicial.importe)}</span>
            </p>
            <p className="text-xs text-slate-600" title={terra?.evidencia ?? ''}>
              {terra?.clase ? `Interpretación: ${terra.clase}` : 'Sin interpretación'}
              {terra?.renglonOrigen != null ? ` · renglón ${terra.renglonOrigen}` : ''}
              {comoIva ? ` · se suma al IVA ${decisiones.iva[clave].alicuota} %` : pendiente ? ' · falta asignar' : ''}
            </p>
            {!comoIva && (
              <div className="mt-1 grid gap-2 sm:grid-cols-2">
                <SESSelect aria-label={`Tributo de SES para ${terra?.etiqueta ?? 'el importe'}`} value={decision?.tributoSesId ?? tributo.tributoSesId ?? ''} disabled={deshabilitado} onChange={(evento) => onTributo(clave, evento.target.value)}>
                  <option value="">Elegí el tributo de SES…</option>
                  {catalogo.tributos.map((item) => (
                    <option key={item.tributosSubTablaID} value={item.tributosSubTablaID}>{item.tributoNombreAbrev ? `${item.tributoNombreAbrev} — ${item.tributoNombre}` : item.tributoNombre}</option>
                  ))}
                </SESSelect>
                <SESSelect aria-label={`Rol tributario para ${terra?.etiqueta ?? 'el importe'}`} value={decision?.tributosRolesID ?? tributo.tributosRolesID ?? ''} disabled={deshabilitado} onChange={(evento) => onRol(clave, evento.target.value)}>
                  <option value="">Elegí el rol…</option>
                  {catalogo.roles.map((rol) => <option key={rol.tributosRolesID} value={rol.tributosRolesID}>{rol.nombre}</option>)}
                </SESSelect>
              </div>
            )}
            {alicuotas.length > 0 && tributoSinIdentidad(inicial) && (
              <label className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <input type="checkbox" checked={comoIva} disabled={deshabilitado} onChange={(evento) => (evento.target.checked ? onIva(clave, String(alicuotas[0].alicuota)) : onQuitarIva(clave))} />
                En realidad es IVA del comprobante
                {comoIva && (
                  <select className="rounded border border-slate-300 bg-white px-1 py-0.5" value={decisiones.iva[clave].alicuota} disabled={deshabilitado} onChange={(evento) => onIva(clave, evento.target.value)} aria-label="Alícuota de IVA">
                    {alicuotas.map((item) => <option key={item.alicuota} value={String(item.alicuota)}>IVA {item.alicuota} %</option>)}
                  </select>
                )}
              </label>
            )}
          </div>
        )
      })}
    </section>
  )
}
