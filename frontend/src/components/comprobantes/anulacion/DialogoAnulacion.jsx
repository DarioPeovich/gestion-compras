// Confirmación común a los tres detalles: informa las variaciones que se registrarán, sin predecir saldos finales.
import { useState } from 'react'

import SESButton from '../../ui/actions/SESButton.jsx'
import SESDatePicker from '../../ui/forms/SESDatePicker.jsx'
import SESField from '../../ui/forms/SESField.jsx'
import SESInput from '../../ui/forms/SESInput.jsx'
import SESSelect from '../../ui/forms/SESSelect.jsx'
import { errorDeFecha, hoy } from '../aplicaciones/aplicacionNotaCredito.js'
import VentanaAplicacion from '../aplicaciones/VentanaAplicacion.jsx'
import { formatearMonto, rotuloComprobante } from '../detalle/detalleComprobante.js'
import { ACCIONES, CAUSAS } from './anulacion.js'

const rotulo = (documento) => (documento.numero_comprobante === null ? documento.tipo : rotuloComprobante(documento))

export function Restituciones({ tipo, restituciones }) {
  const { documentos, cuentas } = restituciones
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
      <h3 className="mb-1 font-semibold text-slate-800">Se restituirá</h3>
      <ul>
        {documentos.map(({ lado, documento, importe }) => (
          <li key={`${lado}:${documento.origen}:${documento.id}`}>
            {rotulo(documento)}: +{formatearMonto(importe)} {lado === 'debito' ? 'al saldo pendiente' : 'al crédito disponible'}
          </li>
        ))}
        {cuentas.map(({ cuenta, importe }) => <li key={cuenta}>Cuenta {cuenta}: +{formatearMonto(importe)}</li>)}
      </ul>
      {tipo === 'anticipo' && <p className="mt-1">El anticipo queda sin crédito disponible. No se modifican facturas.</p>}
      {tipo === 'aplicacion' && <p className="mt-1">Se restituyen los saldos sin movimientos de Tesorería.</p>}
    </div>
  )
}

export default function DialogoAnulacion({ tipo, conjunta, descripcion, fechaMinima, restituciones, enviando, aviso, onCerrar, onConfirmar }) {
  const [causa, setCausa] = useState('')
  const [motivo, setMotivo] = useState('')
  const [fecha, setFecha] = useState(() => hoy())
  const conCausa = tipo !== 'aplicacion'
  const errorFecha = errorDeFecha(fecha, fechaMinima)
  const incompleto = !motivo.trim() || Boolean(errorFecha) || (conCausa && !causa)

  return (
    <VentanaAplicacion
      titulo={ACCIONES[tipo]}
      onCerrar={onCerrar}
      ocupado={enviando}
      acciones={(
        <>
          <SESButton variant="secondary" onClick={onCerrar} disabled={enviando}>Cancelar</SESButton>
          <SESButton
            variant="danger"
            disabled={enviando || incompleto}
            onClick={() => onConfirmar({ fecha, motivo: motivo.trim(), ...(conCausa ? { tipo: causa } : {}) })}
          >
            {enviando ? 'Registrando…' : 'Confirmar'}
          </SESButton>
        </>
      )}
    >
      <p className="text-sm font-medium text-slate-800">{descripcion}</p>
      {conjunta && tipo === 'orden' && <p className="text-sm text-slate-700">Se anula la confirmación completa, con todas sus aplicaciones.</p>}
      <Restituciones tipo={tipo} restituciones={restituciones} />
      {aviso && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{aviso}</p>}
      {conCausa && (
        <SESField label="Causa" required hint={CAUSAS.find((c) => c.valor === causa)?.explicacion}>
          <SESSelect value={causa} disabled={enviando} aria-label="Causa" onChange={(e) => setCausa(e.target.value)}>
            <option value="">Elegir…</option>
            {CAUSAS.map((c) => <option key={c.valor} value={c.valor}>{c.nombre}</option>)}
          </SESSelect>
        </SESField>
      )}
      <SESField label="Fecha efectiva" required error={errorFecha}>
        <SESDatePicker value={fecha} min={fechaMinima} max={hoy()} disabled={enviando} aria-label="Fecha efectiva" onChange={(e) => setFecha(e.target.value)} />
      </SESField>
      <SESField label="Motivo" required>
        <SESInput value={motivo} maxLength={250} disabled={enviando} aria-label="Motivo" onChange={(e) => setMotivo(e.target.value)} />
      </SESField>
    </VentanaAplicacion>
  )
}
