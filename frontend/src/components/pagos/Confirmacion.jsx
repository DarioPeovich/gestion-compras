import { useState } from 'react'

import VentanaAplicacion from '../comprobantes/aplicaciones/VentanaAplicacion.jsx'
import { formatearMonto } from '../comprobantes/detalle/detalleComprobante.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESCheckbox from '../ui/forms/SESCheckbox.jsx'
import SESActionBar from '../ui/layout/SESActionBar.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import { etiquetaMedio, fechaVisible } from './medios.js'
import { TablaMedios } from './PasoMedios.jsx'
import { claveDe } from './ordenPago.js'

export function DialogoSaldoNegativo({ negativo, enviando, onCerrar, onAceptar }) {
  const [aceptadas, setAceptadas] = useState([])
  const nombres = negativo.pedido.resumen.cuentas
  const todas = negativo.cuentas.every((c) => aceptadas.includes(c.cuentaId))
  return (
    <VentanaAplicacion
      titulo="Saldo bancario negativo"
      onCerrar={onCerrar}
      ocupado={enviando}
      acciones={(
        <>
          <SESButton variant="secondary" disabled={enviando} onClick={onCerrar}>Cancelar</SESButton>
          <SESButton disabled={enviando || !todas} onClick={onAceptar}>Registrar con saldo negativo</SESButton>
        </>
      )}
    >
      <p className="text-sm text-slate-700">Todavía no se registró. Acepte cada cuenta que quedará en negativo.</p>
      {negativo.cuentas.map((c) => (
        <SESCheckbox
          key={c.cuentaId}
          className="flex"
          aria-label={`Aceptar ${nombres[c.cuentaId]}`}
          label={`${nombres[c.cuentaId]} quedará con saldo ${formatearMonto(c.saldoResultante)}`}
          checked={aceptadas.includes(c.cuentaId)}
          disabled={enviando}
          onChange={() => setAceptadas((a) => (a.includes(c.cuentaId) ? a.filter((x) => x !== c.cuentaId) : [...a, c.cuentaId]))}
        />
      ))}
    </VentanaAplicacion>
  )
}

export function PedidoIncierto({ confirmacion }) {
  const { fase, pedido, aviso, enviando, verificar, reintentar } = confirmacion
  if (fase === 'verificando') return <p role="status" className="p-4 text-center text-sm text-slate-500">Verificando la sesión…</p>
  if (fase === 'sin-identidad') {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 p-4 text-sm text-red-700">
        <p>No se pudo verificar la sesión.</p>
        <SESButton variant="secondary" onClick={verificar}>Reintentar</SESButton>
      </div>
    )
  }
  const cuerpo = JSON.parse(pedido.cuerpo)
  const { resumen } = pedido
  return (
    <SESSection title="Registro sin confirmar">
      <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-medium text-amber-900">Todavía no pudimos confirmar si la operación quedó registrada</p>
      {aviso && <p className="mt-2 text-sm text-red-700">{aviso}</p>}
      <p className="my-3 text-sm text-slate-700">
        {resumen.proveedor} · Fecha {fechaVisible(cuerpo.fecha)} · Importe a pagar {formatearMonto(resumen.neto)}{resumen.tesoreria ? ` · ${resumen.tesoreria}` : ''}
      </p>
      {cuerpo.medios && <TablaMedios lineas={cuerpo.medios} nombreCuenta={(id) => resumen.cuentas[id]} />}
      <p className="mt-3 text-sm text-slate-600">Reintentar envía el mismo pedido: si ya se había registrado, no se duplica.</p>
      <SESActionBar>
        <SESButton disabled={enviando} onClick={reintentar}>{enviando ? 'Reintentando…' : 'Reintentar registro'}</SESButton>
      </SESActionBar>
    </SESSection>
  )
}

export function ResultadoConfirmacion({ pedido, resultado, onNueva }) {
  const { resumen } = pedido
  const orden = resultado.ordenPago
  return (
    <SESSection title={orden ? 'Orden de Pago registrada' : 'Créditos aplicados'} subtitle={resumen.proveedor}>
      {orden && (
        <>
          <p className="mb-3 text-lg font-semibold text-slate-900">Número {orden.numero} · {formatearMonto(orden.importe)}</p>
          <ul className="mb-4 text-sm text-slate-700">
            {orden.medios.map((m) => (
              <li key={m.id}>{etiquetaMedio(m.medio)} · {resumen.cuentas[m.cuentaId]}{m.referencia ? ` · ${m.referencia}` : ''} · {formatearMonto(m.importe)}</li>
            ))}
          </ul>
        </>
      )}
      <h3 className="mb-1 text-sm font-semibold text-slate-800">Saldos resultantes</h3>
      <ul className="text-sm text-slate-700">
        {resultado.confirmacion.documentos.map((d) => <li key={claveDe(d)}>{resumen.documentos[claveDe(d)]}: {formatearMonto(d.saldo)}</li>)}
        {orden && resultado.saldos.map((s) => <li key={`cuenta-${s.cuentaId}`}>{resumen.cuentas[s.cuentaId]}: {formatearMonto(s.saldo)}</li>)}
      </ul>
      <SESActionBar>
        <SESButton onClick={onNueva}>Nueva Orden de Pago</SESButton>
      </SESActionBar>
    </SESSection>
  )
}
