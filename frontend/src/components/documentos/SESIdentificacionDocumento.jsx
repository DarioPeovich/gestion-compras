import { Check, ChevronDown, ChevronUp } from 'lucide-react'

import SESProveedorSection from '../comprobantes/SESProveedorSection.jsx'
import SESButton from '../ui/actions/SESButton.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESField from '../ui/forms/SESField.jsx'
import SESFormRow from '../ui/forms/SESFormRow.jsx'
import SESInput from '../ui/forms/SESInput.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import { DUPLICADO_ESTADOS } from './revisionDocumentoComprasState.js'

const valorVisible = (valor) => valor == null || valor === '' ? '—' : String(valor)

export default function SESIdentificacionDocumento({
  revisionPersistida,
  permitirEdicionPersistida = false,
  tipo,
  tipoExtraido,
  proveedor,
  proveedorSeleccionado,
  proveedorExtraido,
  advertenciasProveedor,
  avisoProveedor,
  selectorProveedorAbierto,
  encabezado,
  datosAbiertos,
  duplicado,
  onConfirmarTipo,
  onCambiarTipo,
  onConfirmarProveedor,
  onCambiarProveedor,
  onSeleccionarProveedor,
  onAlternarDatosAbiertos,
  onActualizarCampoEncabezado,
  onReintentarDuplicado,
}) {
  // Bloqueo histórico de V1 (revisionPersistida) se conserva salvo que el llamador habilite
  // explícitamente permitirEdicionPersistida (usado por el Paso 1 del Wizard).
  const bloqueadoPorPersistencia = revisionPersistida && !permitirEdicionPersistida

  return (
    <SESSection
      variant="executive"
      title="Encabezado del comprobante"
      subtitle="Revisá los datos interpretados por SES y cambiá solamente lo que sea necesario."
    >
      <fieldset disabled={bloqueadoPorPersistencia} className="contents">
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-100 bg-slate-50/30 p-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase text-slate-500">Tipo de documento</p>
              {tipo.confirmado ? (
                <p className="mt-1 flex items-center gap-2 font-semibold text-emerald-700">
                  <Check className="h-4 w-4" /> {tipo.seleccionado?.descripcion}
                </p>
              ) : (
                <>
                  <p className="mt-1 text-sm text-slate-600">PDF: {tipoExtraido || 'No identificado'}</p>
                  <p className="font-semibold text-slate-900">
                    SES: {tipo.seleccionado?.descripcion || 'Sin sugerencia'}
                  </p>
                </>
              )}
            </div>
            <SESBadge variant={tipo.confirmado ? 'success' : 'info'}>
              {tipo.confirmado ? 'Confirmado' : 'Pendiente'}
            </SESBadge>
          </div>
          <div className="mt-3 flex gap-2">
            {!tipo.confirmado && (
              <SESButton
                size="sm"
                disabled={!tipo.seleccionado || tipo.resolucionPersistidaInconsistente}
                onClick={onConfirmarTipo}
              >
                Confirmar tipo
              </SESButton>
            )}
            <SESButton size="sm" variant="secondary" onClick={onCambiarTipo}>
              Cambiar
            </SESButton>
          </div>
          {!tipo.seleccionado && (
            <p className="mt-2 text-xs text-amber-700">La selección manual completa del tipo queda pendiente.</p>
          )}
          {tipo.resolucionPersistidaInconsistente && (
            <p className="mt-2 text-xs text-amber-700">El tipo persistido no coincide con la ficha SES disponible. Revisalo mediante Cambiar.</p>
          )}
        </div>

        <div className="rounded-lg border border-slate-100 bg-slate-50/30 p-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase text-slate-500">Proveedor</p>
              {proveedor.confirmado ? (
                <p className="mt-1 flex items-center gap-2 font-semibold text-emerald-700">
                  <Check className="h-4 w-4 shrink-0" />
                  <span className="truncate">{proveedorSeleccionado?.razon_social} — CUIT {proveedorSeleccionado?.cuit}</span>
                </p>
              ) : (
                <>
                  <p className="mt-1 truncate text-sm text-slate-600">
                    PDF: {valorVisible(proveedorExtraido.razonSocial)} — CUIT {valorVisible(proveedorExtraido.cuit)}
                  </p>
                  {advertenciasProveedor.map((mensaje) => (
                    <p key={mensaje} className="mt-1 text-xs text-amber-700">{mensaje}</p>
                  ))}
                  <p className="truncate font-semibold text-slate-900">
                    SES: {proveedorSeleccionado?.razon_social || 'Sin sugerencia'}
                  </p>
                </>
              )}
            </div>
            <SESBadge variant={proveedor.confirmado ? 'success' : 'info'}>
              {proveedor.confirmado ? 'Confirmado' : 'Pendiente'}
            </SESBadge>
          </div>
          <div className="mt-3 flex gap-2">
            {!proveedor.confirmado && (
              <SESButton
                size="sm"
                disabled={!proveedorSeleccionado || proveedor.resolucionPersistidaInconsistente}
                onClick={onConfirmarProveedor}
              >
                Confirmar proveedor
              </SESButton>
            )}
            <SESButton size="sm" variant="secondary" onClick={onCambiarProveedor}>
              Cambiar
            </SESButton>
          </div>
          {proveedor.resolucionPersistidaInconsistente && (
            <p className="mt-2 text-xs text-amber-700">El proveedor persistido no coincide con la ficha SES disponible. Revisalo mediante Cambiar.</p>
          )}
        </div>
      </div>

      {avisoProveedor && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {avisoProveedor}
        </p>
      )}
      {selectorProveedorAbierto && (
        <div className="mt-3 rounded-lg border border-slate-100 bg-slate-50/30 p-3">
          <SESFormRow>
            <SESProveedorSection
              proveedorId={proveedorSeleccionado?.id ? String(proveedorSeleccionado.id) : ''}
              proveedorSeleccionado={proveedorSeleccionado}
              onSeleccionarProveedor={onSeleccionarProveedor}
              errores={{}}
              ErrMsg={() => null}
            />
          </SESFormRow>
        </div>
      )}
      </fieldset>

      <fieldset disabled={bloqueadoPorPersistencia} className="contents">
      <div className="mt-3 rounded-lg border border-slate-100 bg-slate-50/30 p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase text-slate-500">Datos del documento</p>
            <p className="mt-1 text-sm text-slate-600">
              {valorVisible(encabezado.fechaEmision)} · PV {valorVisible(encabezado.puntoVenta)} · N.º {valorVisible(encabezado.numero)} · Moneda {valorVisible(encabezado.moneda)}
            </p>
          </div>
          <SESButton size="sm" variant="secondary" onClick={onAlternarDatosAbiertos}>
            {datosAbiertos ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            {datosAbiertos ? 'Ocultar edición' : 'Editar datos'}
          </SESButton>
        </div>
        {datosAbiertos && (
          <div className="mt-3 border-t border-slate-100 pt-3">
            <SESFormRow>
              {[
                ['fechaEmision', 'Fecha de emisión', 'date'],
                ['fechaVencimiento', 'Vencimiento', 'date'],
                ['puntoVenta', 'Punto de venta', 'number'],
                ['numero', 'Número', 'number'],
                ['periodoFiscal', 'Período fiscal', 'text'],
                ['moneda', 'Moneda', 'text'],
              ].map(([campo, etiqueta, tipo]) => (
                <SESField key={campo} label={etiqueta} className="col-span-12 md:col-span-4">
                  <SESInput
                    type={tipo}
                    value={encabezado[campo] ?? ''}
                    onChange={(event) => onActualizarCampoEncabezado(campo, event.target.value || null)}
                  />
                </SESField>
              ))}
            </SESFormRow>
          </div>
        )}
      </div>
      </fieldset>

      <fieldset disabled={bloqueadoPorPersistencia} className="contents">
      <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
        <span className="font-medium text-slate-700">Duplicado:</span>
        {duplicado.estado === DUPLICADO_ESTADOS.SIN_DATOS && <span className="text-slate-500">Confirmá tipo, proveedor, PV y número.</span>}
        {duplicado.estado === DUPLICADO_ESTADOS.VERIFICANDO && <span className="text-blue-700">Verificando…</span>}
        {duplicado.estado === DUPLICADO_ESTADOS.SIN_DUPLICADO && <span className="text-emerald-700">✓ No se encontró un comprobante duplicado.</span>}
        {duplicado.estado === DUPLICADO_ESTADOS.DUPLICADO && (
          <span className="font-medium text-red-700">
            ⚠ Este comprobante ya está registrado{duplicado.comprobanteId ? ` (#${duplicado.comprobanteId})` : ''}.
          </span>
        )}
        {duplicado.estado === DUPLICADO_ESTADOS.ERROR && (
          <>
            <span className="text-red-700">{duplicado.error}</span>
            <SESButton size="sm" variant="secondary" onClick={onReintentarDuplicado}>
              Reintentar
            </SESButton>
          </>
        )}
      </div>
      </fieldset>
    </SESSection>
  )
}
