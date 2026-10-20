import { Check, RefreshCw, Search } from 'lucide-react'

import BuscadorArticulos from '../comprobantes/BuscadorArticulos.jsx'
import SESButton from '../ui/actions/SESButton.jsx'
import SESField from '../ui/forms/SESField.jsx'
import SESSelect from '../ui/forms/SESSelect.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import { renglonReclasificadoPorOperador } from './clasificacionRenglonOperador.js'
import { correspondenciaArticuloResuelta } from './revisionDocumentoComprasState.js'

const valorVisible = (valor) => valor == null || valor === '' ? '—' : String(valor)

const MENSAJE_ARTICULO_INEXISTENTE = 'No se encontró el artículo en SES. Si no existe, dalo de alta en WinDev y luego tocá «Actualizar búsqueda».'

// Relación del artículo SES elegido con el proveedor del documento (dato maestro de WinDev). Un
// artículo existente sin relación con el proveedor no es lo mismo que un artículo inexistente.
const estadoRelacionProveedor = (estadoLinea) => {
  const relacion = estadoLinea?.maestroArticuloProveedor?.relacionExiste
  if (relacion === true) return 'ASOCIADO'
  if (relacion === false) return 'SIN_ASOCIACION'
  return 'DESCONOCIDO'
}

export default function SESCorrespondenciaArticulosRevision({
  datos,
  lineas,
  proveedorSeleccionado,
  actualizandoCatalogo = false,
  errorActualizacion = '',
  onReabrirArticulo,
  onConfirmarArticulo,
  onSeleccionarArticulo,
  onAlternarBusquedaManual,
  onSeleccionarArticuloManual,
  onMarcarConcepto,
  onMarcarArticulo,
  onActualizarBusqueda,
}) {
  const renglones = datos.lineas

  return (
    <SESSection
      variant="premium"
      title="Correspondencia de artículos"
      subtitle="Relacioná cada artículo informado por el proveedor con su artículo en SES. Si un renglón no es mercadería (por ejemplo, un servicio o un cargo), marcalo como concepto: se interpreta más adelante."
    >
      <div className="mx-auto mb-3 flex max-w-[1100px] flex-wrap items-center justify-end gap-2">
        {errorActualizacion && <span className="text-xs text-red-700">{errorActualizacion}</span>}
        <SESButton size="sm" variant="secondary" disabled={actualizandoCatalogo} onClick={() => onActualizarBusqueda()}>
          <RefreshCw className="h-4 w-4" /> {actualizandoCatalogo ? 'Actualizando…' : 'Actualizar búsqueda'}
        </SESButton>
      </div>
      <div className="mx-auto max-w-[1100px] overflow-hidden rounded-lg border border-slate-200">
        <div className="hidden grid-cols-[minmax(0,1.5fr)_minmax(120px,0.55fr)_minmax(0,1.5fr)_minmax(90px,0.45fr)_auto] gap-3 bg-slate-50 px-4 py-3 text-xs font-semibold uppercase text-slate-500 lg:grid">
          <span>Descripción</span>
          <span>Código</span>
          <span>Artículo SES</span>
          <span>Cód. SES</span>
          <span className="sr-only">Acción</span>
        </div>

        {renglones.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-slate-500">
            El documento no contiene renglones para relacionar.
          </p>
        ) : renglones.map((linea) => {
          const estadoLinea = lineas[linea.numeroLinea]
          const esConcepto = linea.tipoLinea === 'CONCEPTO'
          // El OCR puede equivocarse: el operador reclasifica en ambos sentidos.
          const reclasificado = renglonReclasificadoPorOperador(datos, linea.numeroLinea)
          const marcadoPorOperador = esConcepto && reclasificado
          const correspondenciaResuelta = !esConcepto && correspondenciaArticuloResuelta(estadoLinea)
          const opciones = esConcepto ? [] : estadoLinea.seleccionado
            && !estadoLinea.candidatos.some(
              (item) => item.articuloId === estadoLinea.seleccionado.articuloId,
            )
            ? [estadoLinea.seleccionado, ...estadoLinea.candidatos]
            : estadoLinea.candidatos
          const sinCandidatos = !esConcepto && !correspondenciaResuelta && !estadoLinea.cargando
            && estadoLinea.solicitado && opciones.length === 0
          const relacion = correspondenciaResuelta ? estadoRelacionProveedor(estadoLinea) : null

          return (
            <div
              key={linea.numeroLinea}
              data-renglon={linea.numeroLinea}
              className="border-t border-slate-200 px-4 py-4 first:border-t-0 lg:grid lg:grid-cols-[minmax(0,1.5fr)_minmax(120px,0.55fr)_minmax(0,1.5fr)_minmax(90px,0.45fr)_auto] lg:items-center lg:gap-3"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase text-slate-400 lg:hidden">Descripción</p>
                <p className="truncate text-sm font-medium text-slate-900">
                  {valorVisible(linea.extraido.descripcion)}
                </p>
              </div>

              <div className="mt-2 lg:mt-0">
                <p className="text-xs font-semibold uppercase text-slate-400 lg:hidden">Código</p>
                <p className="text-sm text-slate-700">{valorVisible(linea.extraido.codigoProveedor)}</p>
              </div>

              {esConcepto ? (
                <>
                  <p className="mt-3 text-sm font-semibold text-slate-700 lg:mt-0">
                    {marcadoPorOperador ? 'Concepto (marcado por vos)' : 'Concepto según el documento'}
                    <span className="block text-xs font-normal text-slate-500">
                      No requiere artículo SES. Su interpretación económica se completa más adelante.
                    </span>
                  </p>
                  <p className="mt-1 text-sm text-slate-500 lg:mt-0">—</p>
                  <SESButton size="sm" variant="secondary" onClick={() => onMarcarArticulo(linea.numeroLinea)}>
                    Es un artículo
                  </SESButton>
                </>
              ) : correspondenciaResuelta ? (
                <>
                  <div className="mt-3 min-w-0 lg:mt-0">
                    <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-emerald-700">
                      <Check className="h-4 w-4 shrink-0" />
                      <span className="truncate">{estadoLinea.seleccionado.descripcion}</span>
                    </div>
                    {relacion === 'SIN_ASOCIACION' && (
                      <p className="mt-1 text-xs text-amber-700">
                        Existe en SES, pero todavía no está asociado a este proveedor.
                      </p>
                    )}
                  </div>
                  <p className="mt-1 text-sm font-semibold text-emerald-700 lg:mt-0">
                    {estadoLinea.seleccionado.codigoSes}
                  </p>
                  <SESButton size="sm" variant="secondary" onClick={() => onReabrirArticulo(linea.numeroLinea)}>
                    Cambiar
                  </SESButton>
                </>
              ) : (
                <>
                  <div className="mt-3 min-w-0 lg:mt-0">
                    <SESField label="Artículo SES" className="lg:[&>div:first-child]:sr-only">
                      <SESSelect
                        value={estadoLinea.seleccionado?.articuloId ?? ''}
                        disabled={estadoLinea.cargando || opciones.length === 0}
                        onChange={(event) => {
                          const articulo = opciones.find(
                            (item) => String(item.articuloId) === event.target.value,
                          )
                          onSeleccionarArticulo(linea.numeroLinea, articulo ?? null)
                        }}
                      >
                        <option value="">
                          {estadoLinea.cargando
                            ? 'Buscando sugerencias…'
                            : opciones.length === 0
                              ? 'Sin sugerencias automáticas'
                              : 'Seleccioná un artículo…'}
                        </option>
                        {opciones.map((candidato) => (
                          <option key={candidato.articuloId} value={candidato.articuloId}>
                            {candidato.descripcion} · Código SES {candidato.codigoSes}
                          </option>
                        ))}
                      </SESSelect>
                    </SESField>
                    {reclasificado && (
                      <p className="mt-1 text-xs text-slate-500">El documento lo informó como concepto; lo marcaste como artículo.</p>
                    )}
                    {estadoLinea.error && (
                      <p className="mt-1 text-xs text-red-700">{estadoLinea.error}</p>
                    )}
                    {sinCandidatos && !estadoLinea.error && (
                      <p className="mt-1 text-xs text-slate-600">
                        Sin sugerencias. Buscalo por descripción, código SES o código de barras; si no existe en SES, dalo de alta en WinDev.
                      </p>
                    )}
                  </div>
                  <p className="mt-1 text-sm font-semibold text-slate-700 lg:mt-0">
                    {estadoLinea.seleccionado?.codigoSes ?? '—'}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2 lg:mt-0">
                    <SESButton
                      size="sm"
                      disabled={!estadoLinea.seleccionado}
                      onClick={() => onConfirmarArticulo(linea.numeroLinea)}
                    >
                      Confirmar
                    </SESButton>
                    <SESButton
                      size="sm"
                      variant="secondary"
                      onClick={() => onAlternarBusquedaManual(linea.numeroLinea)}
                    >
                      <Search className="h-4 w-4" /> Buscar
                    </SESButton>
                    <SESButton
                      size="sm"
                      variant="secondary"
                      onClick={() => onMarcarConcepto(linea.numeroLinea)}
                    >
                      No es un artículo
                    </SESButton>
                  </div>
                </>
              )}

              {!esConcepto && !correspondenciaResuelta && estadoLinea.buscandoManual && (
                <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3 lg:col-span-5">
                  <BuscadorArticulos
                    proveedorId={proveedorSeleccionado.id}
                    mostrarCosto={false}
                    mensajeSinResultados={MENSAJE_ARTICULO_INEXISTENTE}
                    onSeleccionar={(articulo) => onSeleccionarArticuloManual(
                      linea.numeroLinea,
                      articulo,
                    )}
                  />
                </div>
              )}
            </div>
          )
        })}
      </div>
    </SESSection>
  )
}
