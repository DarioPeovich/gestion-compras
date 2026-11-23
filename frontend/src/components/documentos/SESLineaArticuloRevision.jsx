import { ChevronDown, ChevronUp, Search } from 'lucide-react'

import BuscadorArticulos from '../comprobantes/BuscadorArticulos.jsx'
import SESButton from '../ui/actions/SESButton.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESField from '../ui/forms/SESField.jsx'
import SESInput from '../ui/forms/SESInput.jsx'
import SESSelect from '../ui/forms/SESSelect.jsx'
import {
  COMPARACION_CODIGO_PROVEEDOR_ESTADOS,
  MAESTRO_ARTICULO_PROVEEDOR_ESTADOS,
  cantidadSesValida,
  etiquetaTributoObservado,
  modoPackCompraRevision,
  packCompraMaestroValido,
  permiteActualizarCodigoProveedor,
} from './revisionDocumentoComprasState.js'

const valorVisible = (valor) => valor == null || valor === '' ? '—' : String(valor)

const importeVisible = (valor) => {
  const numero = Number(valor)
  if (!Number.isFinite(numero)) return valorVisible(valor)
  return numero.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 6 })
}

const mensajeCantidadAmbigua = (motivo) => ({
  SEMANTICA_NO_DEFINIDA: 'Definí si la factura expresa unidades o packs.',
  CANTIDAD_DOCUMENTAL_INVALIDA: 'La cantidad de factura no es válida.',
  PACK_VENTA_INVALIDO: 'No hay una presentación de venta válida.',
  PACK_COMPRA_INVALIDO: 'No hay una presentación de compra válida.',
  RELACION_PROVEEDOR_NO_DISPONIBLE: 'No está disponible la relación con este proveedor.',
  RESULTADO_NO_REPRESENTABLE: 'El resultado no puede representarse con la precisión admitida.',
  REQUIERE_REVISION_OPERADOR: 'Revisá la Cantidad SES antes de continuar.',
}[motivo] ?? 'Informá una Cantidad SES válida para continuar.')

const etiquetaOrigen = (origen) => ({
  CODIGO_PROVEEDOR: 'Coincidencia aprendida por código',
  DESCRIPCION_APRENDIDA: 'Coincidencia aprendida por descripción',
}[origen] ?? 'Artículo propuesto por SES')

const ResumenTributos = ({ tributos }) => {
  if (tributos.length === 0) return null
  return (
    <span className="flex flex-wrap gap-x-2 gap-y-1">
      {tributos.map((tributo, indice) => (
        <span key={`${tributo.codigoObservado ?? ''}:${indice}`}>
          {etiquetaTributoObservado(tributo)} $ {importeVisible(tributo.importe)}
        </span>
      ))}
    </span>
  )
}

const BadgeEstado = ({ linea, estado }) => {
  if (linea.tipoLinea === 'CONCEPTO') return <SESBadge variant="default">Concepto</SESBadge>
  if (estado.confirmado) return <SESBadge variant="success">Confirmado</SESBadge>
  if (estado.seleccionado || estado.sugerencia) return <SESBadge variant="info">Sugerido</SESBadge>
  if (estado.error) return <SESBadge variant="danger">Requiere revisión</SESBadge>
  return <SESBadge variant="warning">Pendiente</SESBadge>
}

export default function SESLineaArticuloRevision({
  linea,
  estadoLinea,
  comparacionCodigoProveedor,
  esConcepto,
  detalleAbierto,
  opciones,
  revisionPersistida,
  lineaArticuloEnEdicion,
  proveedorSeleccionado,
  onReabrirArticulo,
  onConfirmarArticulo,
  onDescartarSugerencia,
  onSeleccionarArticulo,
  onAlternarBusquedaManual,
  onSeleccionarArticuloManual,
  onAlternarDetalle,
  onActualizarCampoExtraido,
  onActualizarTributo,
  onCambiarActualizacionCodigoProveedor,
  onCambiarPackCompra,
  onEditarCantidadSes,
}) {
  return (
    <article className="rounded-lg border border-slate-100 bg-slate-50/30 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase text-slate-500">
            Línea {linea.numeroLinea} · {esConcepto ? 'Concepto' : 'Artículo'}
          </p>
          <p className="mt-0.5 truncate font-semibold text-slate-900">{valorVisible(linea.extraido.descripcion)}</p>
          <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-sm text-slate-600">
            <span>{valorVisible(linea.extraido.cantidad)} {valorVisible(linea.extraido.unidad)} × $ {importeVisible(linea.extraido.precioUnitarioFinal)}</span>
            <span>IVA {valorVisible(linea.extraido.ivaAlicuota)}%</span>
            <ResumenTributos tributos={linea.extraido.tributosExtraidos} />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <BadgeEstado linea={linea} estado={estadoLinea} />
          {revisionPersistida && estadoLinea.confirmado && !esConcepto && (
            <SESButton
              size="sm"
              variant="secondary"
              disabled={lineaArticuloEnEdicion != null
                && lineaArticuloEnEdicion !== linea.numeroLinea}
              onClick={onReabrirArticulo}
            >
              Cambiar
            </SESButton>
          )}
        </div>
      </div>

      <fieldset
        disabled={revisionPersistida && lineaArticuloEnEdicion !== linea.numeroLinea}
        className="contents"
      >
      {esConcepto ? (
        <p className="mt-2 text-sm font-medium text-slate-600">Concepto — no requiere artículo.</p>
      ) : (
        <div className="mt-3 border-t border-slate-100 pt-3">
          {estadoLinea.confirmado ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-emerald-800">
                  ✓ Código SES {estadoLinea.seleccionado.codigoSes} — {estadoLinea.seleccionado.descripcion}
                </p>
                {estadoLinea.mappingAprendido && (
                  <p className="mt-0.5 text-xs font-medium text-emerald-700">Asociación aprendida</p>
                )}
              </div>
              {!revisionPersistida && (
                <SESButton size="sm" variant="secondary" onClick={onReabrirArticulo}>
                  Cambiar
                </SESButton>
              )}
            </div>
          ) : estadoLinea.sugerencia && !estadoLinea.mostrarAlternativas ? (
            <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg bg-blue-50 px-3 py-2">
              <div className="min-w-0">
                <p className="text-xs font-medium text-blue-700">{etiquetaOrigen(estadoLinea.sugerencia.origen)}</p>
                <p className="truncate text-sm font-semibold text-slate-900">
                  Código SES {estadoLinea.seleccionado?.codigoSes} — {estadoLinea.seleccionado?.descripcion}
                </p>
              </div>
              <div className="flex gap-2">
                <SESButton size="sm" onClick={onConfirmarArticulo}>
                  Confirmar artículo
                </SESButton>
                <SESButton size="sm" variant="secondary" onClick={onDescartarSugerencia}>
                  Cambiar
                </SESButton>
              </div>
            </div>
          ) : (
            <div className="grid items-end gap-2 lg:grid-cols-[minmax(0,1fr)_auto]">
              <SESField label="Artículo SES">
                <SESSelect
                  value={estadoLinea.seleccionado?.articuloId ?? ''}
                  disabled={estadoLinea.cargando || opciones.length === 0}
                  onChange={(event) => {
                    const articulo = opciones.find((item) => String(item.articuloId) === event.target.value)
                    onSeleccionarArticulo(articulo ?? null)
                  }}
                >
                  <option value="">
                    {estadoLinea.cargando
                      ? 'Buscando sugerencias…'
                      : opciones.length === 0
                        ? 'Sin sugerencias automáticas'
                        : 'Seleccioná un artículo sugerido…'}
                  </option>
                  {opciones.map((candidato) => (
                    <option key={candidato.articuloId} value={candidato.articuloId}>
                      Código SES {candidato.codigoSes} — {candidato.descripcion}
                    </option>
                  ))}
                </SESSelect>
              </SESField>
              <div className="flex flex-wrap gap-2">
                <SESButton
                  size="sm"
                  disabled={!estadoLinea.seleccionado}
                  onClick={onConfirmarArticulo}
                >
                  Confirmar artículo
                </SESButton>
                <SESButton
                  size="sm"
                  variant="secondary"
                  onClick={onAlternarBusquedaManual}
                >
                  <Search className="h-4 w-4" /> Buscar otro artículo
                </SESButton>
              </div>
            </div>
          )}

          {estadoLinea.error && <p className="mt-2 text-sm text-red-700">{estadoLinea.error}</p>}


          {estadoLinea.buscandoManual && proveedorSeleccionado?.id && (
            <div className="mt-3 rounded-lg border border-slate-100 bg-white p-3">
              <BuscadorArticulos
                proveedorId={proveedorSeleccionado.id}
                onSeleccionar={onSeleccionarArticuloManual}
              />
            </div>
          )}
          {estadoLinea.buscandoManual && !proveedorSeleccionado?.id && (
            <p className="mt-2 text-sm text-amber-700">Seleccioná primero un proveedor.</p>
          )}
        </div>
      )}

      </fieldset>

      <button
        type="button"
        className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900"
        onClick={onAlternarDetalle}
      >
        {detalleAbierto ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        {detalleAbierto ? 'Ocultar datos extraídos' : 'Ver / editar datos extraídos'}
      </button>

      {detalleAbierto && (
        <div className="mt-3 border-t border-slate-100 pt-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['descripcion', 'Descripción'],
              ['codigoProveedor', 'Código proveedor'],
              ['unidad', 'Unidad'],
              ['cantidad', 'Cantidad'],
              ['precioUnitarioLista', 'Precio lista'],
              ['descuentoPorcentaje', 'Descuento %'],
              ['descuentoImporte', 'Descuento importe'],
              ['precioUnitarioFinal', 'Precio final'],
              ['netoLinea', 'Neto línea'],
              ['ivaAlicuota', 'IVA %'],
              ['ivaImporte', 'IVA importe'],
            ].map(([campo, etiqueta]) => (
              <SESField key={campo} label={etiqueta}>
                <SESInput
                  value={linea.extraido[campo] ?? ''}
                  onChange={(event) => onActualizarCampoExtraido(campo, event.target.value)}
                />
              </SESField>
            ))}
          </div>
          {linea.extraido.tributosExtraidos.length > 0 && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {linea.extraido.tributosExtraidos.map((tributo, indice) => (
                <div key={`${tributo.codigoObservado ?? ''}:${indice}`} className="rounded-lg border border-slate-200 p-3">
                  <p className="mb-2 text-xs font-semibold uppercase text-slate-500">Tributo {indice + 1}</p>
                  <div className="space-y-2">
                    {[
                      ['codigoObservado', 'Código observado'],
                      ['descripcionObservada', 'Descripción observada'],
                      ['importe', 'Importe'],
                    ].map(([campo, etiqueta]) => (
                      <SESField key={campo} label={etiqueta}>
                        <SESInput
                          value={tributo[campo] ?? ''}
                          onChange={(event) => onActualizarTributo(indice, campo, event.target.value || null)}
                        />
                      </SESField>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <fieldset
        disabled={revisionPersistida && lineaArticuloEnEdicion !== linea.numeroLinea}
        className="contents"
      >
          {!esConcepto && estadoLinea.seleccionado && (
            <div className="mt-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
              {estadoLinea.maestroArticuloProveedor.estado === MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGANDO && (
                <p>Cargando datos registrados...</p>
              )}
              {estadoLinea.maestroArticuloProveedor.estado === MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.ERROR && (
                <p className="text-red-700">No se pudo consultar el código registrado.</p>
              )}
              {estadoLinea.maestroArticuloProveedor.estado === MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO && (
                <div className="space-y-2">
                  <p className="font-semibold text-slate-700">Código del proveedor</p>
                  {comparacionCodigoProveedor === COMPARACION_CODIGO_PROVEEDOR_ESTADOS.COINCIDE && (
                    <p className="text-emerald-700">{valorVisible(linea.extraido.codigoProveedor)} ✓</p>
                  )}
                  {comparacionCodigoProveedor === COMPARACION_CODIGO_PROVEEDOR_ESTADOS.DIFERENTE && (
                    <div>
                      <p>Factura: {valorVisible(linea.extraido.codigoProveedor)}</p>
                      <p>Registrado: {valorVisible(estadoLinea.maestroArticuloProveedor.codigoProveedor)}</p>
                    </div>
                  )}
                  {comparacionCodigoProveedor === COMPARACION_CODIGO_PROVEEDOR_ESTADOS.RELACION_INEXISTENTE && (
                    <div>
                      <p>Factura: {valorVisible(linea.extraido.codigoProveedor)}</p>
                      <p>Este artículo todavía no tiene un código registrado para este proveedor.</p>
                    </div>
                  )}
                  {comparacionCodigoProveedor === COMPARACION_CODIGO_PROVEEDOR_ESTADOS.MAESTRO_SIN_CODIGO && (
                    <div>
                      <p>Factura: {valorVisible(linea.extraido.codigoProveedor)}</p>
                      <p>Registrado: —</p>
                    </div>
                  )}
                  {comparacionCodigoProveedor === COMPARACION_CODIGO_PROVEEDOR_ESTADOS.SIN_CODIGO_DOCUMENTO && (
                    <p>Código del proveedor: —</p>
                  )}
                  {permiteActualizarCodigoProveedor(comparacionCodigoProveedor) && (
                    <label className="flex items-center gap-2 text-slate-700">
                      <input
                        type="checkbox"
                        disabled={revisionPersistida}
                        checked={estadoLinea.actualizacionArticuloProveedor.actualizarCodigoProveedor}
                        onChange={(event) => onCambiarActualizacionCodigoProveedor(event.target.checked)}
                      />
                      Guardar el código {valorVisible(linea.extraido.codigoProveedor)}
                    </label>
                  )}
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    <span>
                      Pack Compra registrado: {packCompraMaestroValido(estadoLinea)
                        ? valorVisible(estadoLinea.maestroArticuloProveedor.packCompra)
                        : '0 (pendiente)'}
                    </span>
                    <span>Unidades por artículo SES: {valorVisible(estadoLinea.maestroArticuloProveedor.packCantidad)}</span>
                  </div>
                  <div className="space-y-2">
                    <SESField label="¿Cómo factura el proveedor este artículo?">
                      <select
                        className="w-full rounded border border-slate-300 px-2 py-1 text-sm"
                        value={modoPackCompraRevision(estadoLinea) ?? ''}
                        onChange={(event) => onCambiarPackCompra(event.target.value === 'UNIDADES' ? '1' : '')}
                      >
                        {modoPackCompraRevision(estadoLinea) == null && <option value="">Pendiente (0)</option>}
                        <option value="UNIDADES">Unidades (Pack Compra 1)</option>
                        <option value="PACK">Pack</option>
                      </select>
                    </SESField>
                    {modoPackCompraRevision(estadoLinea) === 'PACK' && (
                      <>
                        <SESField label="Unidades por pack">
                          <SESInput
                            inputMode="decimal"
                            value={estadoLinea.actualizacionArticuloProveedor.packCompra ?? ''}
                            onChange={(event) => onCambiarPackCompra(event.target.value)}
                          />
                        </SESField>
                        {!cantidadSesValida(estadoLinea.actualizacionArticuloProveedor.packCompra) && (
                          <p>Informá cuántas unidades contiene el pack (decimal positivo de hasta 6 decimales).</p>
                        )}
                      </>
                    )}
                    {estadoLinea.actualizacionArticuloProveedor.actualizarPackCompra === true && (
                      <p>Se guardará en la relación de este artículo con el proveedor al registrar el comprobante.</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
      {!esConcepto && (
        <div className="mt-3 grid gap-3 border-t border-slate-200 pt-3 sm:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase text-slate-500">Cantidad factura</p>
            <p className="mt-1 font-medium text-slate-800">{valorVisible(linea.extraido.cantidad)}</p>
          </div>
          <SESField label="Cantidad SES">
            <SESInput
              inputMode="decimal"
              value={
                estadoLinea.resolucionCantidad?.cantidadSesConfirmada
                ?? estadoLinea.resolucionCantidad?.cantidadSesPropuesta
                ?? ''
              }
              onChange={(event) => onEditarCantidadSes(event.target.value)}
            />
          </SESField>
          <div className="sm:col-span-2">
            {estadoLinea.evaluandoCantidad && (
              <p className="text-xs text-blue-700">Evaluando Cantidad SES…</p>
            )}
            {estadoLinea.errorCantidad && (
              <p className="text-xs text-red-700">{estadoLinea.errorCantidad}</p>
            )}
            {estadoLinea.resolucionCantidad?.estado === 'PROPUESTA' && (
              <p className="text-xs text-emerald-700">Propuesta calculada automáticamente.</p>
            )}
            {estadoLinea.resolucionCantidad?.estado === 'AMBIGUA' && (
              <p className="text-xs text-amber-700">
                {mensajeCantidadAmbigua(estadoLinea.resolucionCantidad.motivo)}
              </p>
            )}
            {estadoLinea.resolucionCantidad?.origen === 'OPERADOR' && (
              <p className="text-xs text-slate-600">Cantidad indicada por el operador.</p>
            )}
          </div>
        </div>
      )}
      </fieldset>
    </article>
  )
}
