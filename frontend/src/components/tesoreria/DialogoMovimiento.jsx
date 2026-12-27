import { useState } from 'react'

import { registrarMovimiento } from '../../services/tesoreriaService.js'
import { errorDeFecha, esResultadoIncierto, hoy, nuevaOperacionId } from '../comprobantes/aplicaciones/aplicacionNotaCredito.js'
import VentanaAplicacion from '../comprobantes/aplicaciones/VentanaAplicacion.jsx'
import { formatearMonto } from '../comprobantes/detalle/detalleComprobante.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESDatePicker from '../ui/forms/SESDatePicker.jsx'
import SESField from '../ui/forms/SESField.jsx'
import SESInput from '../ui/forms/SESInput.jsx'
import SESNumberInput from '../ui/forms/SESNumberInput.jsx'
import { ACTOS, errorDeImporte } from './tesoreria.js'

const SIN_RESPUESTA = 'No se pudo saber si se registró. Reintente para comprobarlo: no se registrará dos veces.'

// `pendiente` es un pedido enviado cuyo resultado se desconoce: se muestra y se reenvía tal cual, con su misma identidad.
export default function DialogoMovimiento({ tipo, cuenta, pendiente: inicial = null, onPendiente, onCerrar, onGuardado }) {
  const apertura = tipo === 'apertura'
  const [importe, setImporte] = useState(inicial?.saldo ?? inicial?.importe ?? '')
  const [fecha, setFecha] = useState(inicial?.fecha ?? hoy())
  const [concepto, setConcepto] = useState(inicial?.concepto ?? '')
  const [pendiente, setPendiente] = useState(inicial)
  const [porConfirmar, setPorConfirmar] = useState(null)
  const [aviso, setAviso] = useState(inicial ? SIN_RESPUESTA : null)
  const [enviando, setEnviando] = useState(false)

  const errorImporte = errorDeImporte(tipo, cuenta.tipo, importe)
  const errorFecha = errorDeFecha(fecha)
  const incompleto = Boolean(errorImporte || errorFecha || (!apertura && !concepto.trim()))
  const fijo = enviando || Boolean(pendiente) || Boolean(porConfirmar)

  const recordar = (pedido) => {
    setPendiente(pedido)
    onPendiente?.(pedido)
  }

  const enviar = async (pedido) => {
    setEnviando(true)
    setAviso(null)
    try {
      await registrarMovimiento(tipo, cuenta.cuentaId, pedido)
      recordar(null)
      onGuardado()
    } catch (error) {
      if (error.code === 'CONFIRMAR_SALDO_NEGATIVO') {
        recordar(null)
        setPorConfirmar({ pedido, saldo: error.saldoResultante })
      } else if (esResultadoIncierto(error)) {
        recordar(pedido)
        setPorConfirmar(null)
        setAviso(SIN_RESPUESTA)
      } else {
        recordar(null)
        setPorConfirmar(null)
        setAviso(error.message)
      }
      setEnviando(false)
    }
  }

  const confirmar = () => {
    if (pendiente) return enviar(pendiente)
    if (porConfirmar) return enviar({ ...porConfirmar.pedido, confirmarSaldoNegativo: true })
    const valor = importe.replace(/\.$/, '')
    return enviar({
      operacionId: nuevaOperacionId(), fecha,
      ...(apertura ? { saldo: valor } : { importe: valor, concepto: concepto.trim() }),
    })
  }

  return (
    <VentanaAplicacion
      titulo={ACTOS[tipo]}
      onCerrar={onCerrar}
      ocupado={enviando}
      acciones={(
        <>
          <SESButton variant="secondary" onClick={porConfirmar ? () => setPorConfirmar(null) : onCerrar} disabled={enviando}>
            {porConfirmar ? 'Volver' : pendiente ? 'Cerrar' : 'Cancelar'}
          </SESButton>
          <SESButton onClick={confirmar} disabled={enviando || (!pendiente && !porConfirmar && incompleto)}>
            {enviando ? 'Registrando…' : pendiente ? 'Reintentar' : porConfirmar ? 'Confirmar saldo negativo' : 'Registrar'}
          </SESButton>
        </>
      )}
    >
      <p className="text-sm text-slate-700"><span className="font-semibold">{cuenta.nombre}</span> · {cuenta.tesoreriaNombre}</p>
      {aviso && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{aviso}</p>}
      {porConfirmar && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          La cuenta bancaria quedará con saldo {formatearMonto(porConfirmar.saldo)}. Confirme para registrar.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <SESField label={apertura ? 'Saldo real (ARS)' : 'Importe (ARS)'} required error={importe === '' ? null : errorImporte}>
          <SESNumberInput
            value={importe} valueIsNumericString decimals={2} allowNegative={apertura} placeholder=" " disabled={fijo}
            aria-label="Importe" onValueChange={(valores) => setImporte(valores.value)}
          />
        </SESField>
        <SESField label={apertura ? 'Fecha de corte' : 'Fecha'} required error={errorFecha}>
          <SESDatePicker value={fecha} max={hoy()} disabled={fijo} aria-label="Fecha" onChange={(e) => setFecha(e.target.value)} />
        </SESField>
      </div>
      {!apertura && (
        <SESField label="Concepto" required>
          <SESInput value={concepto} maxLength={250} disabled={fijo} aria-label="Concepto" onChange={(e) => setConcepto(e.target.value)} />
        </SESField>
      )}
    </VentanaAplicacion>
  )
}
