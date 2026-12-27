import { Wallet } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { cn } from '../../lib/utils.js'
import { consultarMovimientos, consultarSaldos } from '../../services/tesoreriaService.js'
import { formatearMonto } from '../comprobantes/detalle/detalleComprobante.js'
import { formatearFecha } from '../comprobantes/listado/listadoComprobantes.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESTable from '../ui/data/SESTable.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import useSESToast from '../ui/feedback/useSESToast.js'
import SESSelect from '../ui/forms/SESSelect.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import DialogoMovimiento from './DialogoMovimiento.jsx'
import { ACTOS, conSaldoProgresivo, estaAbierta, saldoRegistrado, TIPOS_CUENTA, tesoreriasDe } from './tesoreria.js'

const Encabezado = ({ columnas }) => (
  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
    <tr>{columnas.map(([etiqueta, numerica]) => <th key={etiqueta} className={`px-5 py-3 font-semibold ${numerica ? 'text-right' : 'text-left'}`}>{etiqueta}</th>)}</tr>
  </thead>
)
const Monto = ({ children }) => <td className="whitespace-nowrap px-5 py-3 text-right tabular-nums">{children}</td>

// Las cuentas son siempre en pesos: la base no admite otra moneda y la consulta de saldos no la informa.
const TarjetaCuenta = ({ cuenta, seleccionada, conTesoreria, onSeleccionar }) => (
  <button
    type="button"
    aria-pressed={seleccionada}
    onClick={onSeleccionar}
    className={cn(
      'flex h-full w-full flex-col gap-3 rounded-2xl border p-5 text-left transition',
      'focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600',
      seleccionada
        ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-600'
        : 'border-slate-200 bg-white shadow-sm hover:border-slate-400',
    )}
  >
    <span className="text-base font-semibold text-slate-900">{cuenta.nombre}</span>
    <span className="flex flex-wrap gap-2">
      <SESBadge variant="info">{TIPOS_CUENTA[cuenta.tipo] ?? cuenta.tipo}</SESBadge>
      <SESBadge>ARS</SESBadge>
    </span>
    {conTesoreria && <span className="text-sm text-slate-500">{cuenta.tesoreriaNombre}</span>}
    <span className="mt-auto block">
      <span className="block text-xs uppercase tracking-wide text-slate-500">Saldo registrado</span>
      {estaAbierta(cuenta)
        ? <span className="block text-2xl font-semibold tabular-nums text-slate-900">{saldoRegistrado(cuenta.saldo)}</span>
        : <SESBadge variant="warning" size="lg" className="mt-1">{saldoRegistrado(cuenta.saldo)}</SESBadge>}
    </span>
  </button>
)

const Falla = ({ texto, onReintentar }) => (
  <div className="p-8 text-center" role="alert">
    <p className="text-sm text-red-700">{texto}</p>
    <SESButton className="mt-4" variant="secondary" onClick={onReintentar}>Volver a intentar</SESButton>
  </div>
)

export default function MovimientosTesoreriaPage() {
  const { showToast } = useSESToast()
  const [cuentas, setCuentas] = useState(null)
  const [historial, setHistorial] = useState(null)
  const [tesoreriaId, setTesoreriaId] = useState('')
  const [cuentaId, setCuentaId] = useState(null)
  const [acto, setActo] = useState(null)
  // Pedidos sin respuesta, por cuenta y acto: al reabrir el diálogo se reintenta el mismo en lugar de registrar otro.
  const [pendientes, setPendientes] = useState({})
  const consultada = useRef(null)

  const cargarCuentas = useCallback(() => consultarSaldos().then(setCuentas).catch(() => setCuentas({ error: true })), [])
  const cargarHistorial = useCallback((id) => {
    consultada.current = id
    return consultarMovimientos(id)
      .then((movimientos) => { if (consultada.current === id) setHistorial({ id, filas: conSaldoProgresivo(movimientos).reverse() }) })
      .catch(() => { if (consultada.current === id) setHistorial({ id, error: true }) })
  }, [])
  useEffect(() => { cargarCuentas() }, [cargarCuentas])

  const lista = Array.isArray(cuentas) ? cuentas : []
  const tesorerias = tesoreriasDe(lista)
  const visibles = tesoreriaId ? lista.filter((c) => String(c.tesoreriaId) === tesoreriaId) : lista
  const cuenta = visibles.find((c) => c.cuentaId === cuentaId)
  const detalle = historial?.id === cuentaId ? historial : null
  const clave = cuenta && acto ? `${cuenta.cuentaId}:${acto}` : null
  // Una apertura sin respuesta puede haberse guardado: se ofrece reintentarla aunque la cuenta ya figure abierta.
  const aperturaPendiente = Boolean(cuenta && pendientes[`${cuenta.cuentaId}:apertura`])

  const seleccionar = (id) => {
    setCuentaId(id)
    setHistorial(null)
    cargarHistorial(id)
  }
  const actualizar = () => {
    cargarCuentas()
    if (cuentaId) cargarHistorial(cuentaId)
  }
  const cerrar = () => {
    setActo(null)
    actualizar()
  }

  return (
    <>
      <SESSection
        title="Tesorería"
        subtitle={tesorerias.length === 1 ? tesorerias[0].nombre : 'Cuentas autorizadas y sus movimientos.'}
        icon={Wallet}
        contentClassName="p-0"
        actions={tesorerias.length > 1 && (
          <div className="w-64">
            <SESSelect aria-label="Tesorería" value={tesoreriaId} onChange={(e) => setTesoreriaId(e.target.value)}>
              <option value="">Todas las Tesorerías</option>
              {tesorerias.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </SESSelect>
          </div>
        )}
      >
        {!cuentas && <p className="p-8 text-center text-sm text-slate-500">Cargando cuentas…</p>}
        {cuentas?.error && <Falla texto="No fue posible consultar las cuentas." onReintentar={() => { setCuentas(null); cargarCuentas() }} />}
        {Array.isArray(cuentas) && cuentas.length === 0 && (
          <p className="p-8 text-center text-sm text-slate-500">No tenés cuentas autorizadas. Pedí a un administrador que te autorice en una Tesorería.</p>
        )}
        {visibles.length > 0 && (
          <ul className="grid gap-4 p-6 sm:grid-cols-2 xl:grid-cols-3">
            {visibles.map((c) => (
              <li key={c.cuentaId}>
                <TarjetaCuenta
                  cuenta={c}
                  seleccionada={c.cuentaId === cuentaId}
                  conTesoreria={tesorerias.length > 1}
                  onSeleccionar={() => seleccionar(c.cuentaId)}
                />
              </li>
            ))}
          </ul>
        )}
      </SESSection>

      {cuenta && (
        <SESSection
          className="mt-6"
          title={cuenta.nombre}
          subtitle={`Saldo actual: ${saldoRegistrado(cuenta.saldo)}`}
          contentClassName="p-0"
          actions={(
            <div className="flex flex-wrap justify-end gap-2">
              {aperturaPendiente && <SESButton onClick={() => setActo('apertura')}>Reintentar registro del saldo inicial</SESButton>}
              {estaAbierta(cuenta) && (
                <>
                  <SESButton onClick={() => setActo('ingreso')}>{ACTOS.ingreso}</SESButton>
                  <SESButton variant="secondary" onClick={() => setActo('egreso')}>{ACTOS.egreso}</SESButton>
                </>
              )}
              {!estaAbierta(cuenta) && !aperturaPendiente && <SESButton onClick={() => setActo('apertura')}>{ACTOS.apertura}</SESButton>}
            </div>
          )}
        >
          {!detalle && <p className="p-8 text-center text-sm text-slate-500">Cargando movimientos…</p>}
          {detalle?.error && <Falla texto="No fue posible consultar los movimientos." onReintentar={() => seleccionar(cuenta.cuentaId)} />}
          {detalle?.filas?.length === 0 && <p className="p-8 text-center text-sm text-slate-500">La cuenta todavía no tiene movimientos.</p>}
          {detalle?.filas?.length > 0 && (
            <SESTable className="rounded-none border-0">
              <Encabezado columnas={[['Fecha'], ['Concepto'], ['Entrada', true], ['Salida', true], ['Saldo progresivo', true]]} />
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {detalle.filas.map((m) => (
                  <tr key={m.id}>
                    <td className="whitespace-nowrap px-5 py-3">{formatearFecha(m.fecha)}</td>
                    <td className="px-5 py-3">{m.concepto}</td>
                    <Monto>{m.sentido === 'ENTRADA' ? formatearMonto(m.importe) : ''}</Monto>
                    <Monto>{m.sentido === 'SALIDA' ? formatearMonto(m.importe) : ''}</Monto>
                    <Monto>{formatearMonto(m.saldo)}</Monto>
                  </tr>
                ))}
              </tbody>
            </SESTable>
          )}
        </SESSection>
      )}

      {clave && (
        <DialogoMovimiento
          key={clave}
          tipo={acto}
          cuenta={cuenta}
          pendiente={pendientes[clave]}
          onPendiente={(pedido) => setPendientes((previos) => ({ ...previos, [clave]: pedido }))}
          onCerrar={cerrar}
          onGuardado={() => { showToast({ type: 'success', message: 'Movimiento registrado.' }); cerrar() }}
        />
      )}
    </>
  )
}
