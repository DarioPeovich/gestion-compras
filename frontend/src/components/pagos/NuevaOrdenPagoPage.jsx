import { useEffect, useRef, useState } from 'react'
import Decimal from 'decimal.js'
import { Banknote } from 'lucide-react'

import SESButton from '../ui/actions/SESButton.jsx'
import SESProveedorSection from '../comprobantes/SESProveedorSection.jsx'
import { formatearMonto } from '../comprobantes/detalle/detalleComprobante.js'
import { consultarPendientes, prepararSeleccion } from '../../services/ordenesPagoService.js'
import { hoy, nuevaOperacionId } from '../comprobantes/aplicaciones/aplicacionNotaCredito.js'
import { DialogoSaldoNegativo, PedidoIncierto, ResultadoConfirmacion } from './Confirmacion.jsx'
import PasoMedios from './PasoMedios.jsx'
import TablaComprobantes from './TablaComprobantes.jsx'
import useConfirmacion from './useConfirmacion.js'
import { claveDe, explicarRechazo, pedidoDePreparacion, resumir } from './ordenPago.js'
import { obtenerAlcance } from './pedidoPendiente.js'

const PASOS = ['Comprobantes', 'Revisión']
const VACIA = { elegidas: new Set(), importes: {} }
const borradorVacio = () => ({ fecha: hoy(), tesoreriaId: null, lineas: [] })
// Rechazos que dejan sin vigencia lo preparado: hay que volver a los comprobantes.
const VENCEN_PREPARACION = new Set(['SALDOS_CAMBIARON', 'IMPORTE_EXCEDE_SALDO', 'DOCUMENTO_NO_ELEGIBLE', 'DISTRIBUCION_NO_REPRESENTABLE', 'CREDITOS_SUPERAN_DEBITOS'])
const SinError = () => null

const Pasos = ({ actual, className = 'mb-4' }) => (
  <ol aria-label="Pasos" className={`flex gap-6 text-sm ${className}`}>
    {PASOS.map((paso, i) => (
      <li key={paso} aria-current={i === actual ? 'step' : undefined} className={i === actual ? 'font-semibold text-blue-700' : 'text-slate-500'}>
        {i + 1}. {paso}
      </li>
    ))}
  </ol>
)

const Total = ({ titulo, valor }) => (
  <div>
    <dt className="text-xs uppercase tracking-wide text-slate-500">{titulo}</dt>
    <dd className="text-lg font-semibold tabular-nums text-slate-800">{valor === null ? '—' : formatearMonto(valor)}</dd>
  </div>
)

// Panel compacto del primer paso: ocupa el alto que le toque y su contenido se desplaza dentro.
const Panel = ({ titulo, children }) => (
  <section aria-label={titulo} className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
    <h2 className="border-b border-slate-200 px-3 py-1 text-sm font-semibold text-slate-800">{titulo}</h2>
    <div className="min-h-0 flex-1">{children}</div>
  </section>
)
const Vacio = ({ children }) => <p className="p-4 text-center text-sm text-slate-500">{children}</p>

const Totales = ({ debitos, creditos, neto }) => (
  <dl className="flex flex-wrap gap-x-10 gap-y-3">
    <Total titulo="Débitos seleccionados" valor={debitos} />
    <Total titulo="Créditos a aplicar" valor={creditos} />
    <Total titulo="Importe a pagar" valor={neto} />
  </dl>
)

// Nueva Orden de Pago: selección de comprobantes, y después medios de pago y confirmación conjunta.
export default function NuevaOrdenPagoPage() {
  const [proveedor, setProveedor] = useState(null)
  const [pendientes, setPendientes] = useState(null)
  const [seleccion, setSeleccion] = useState(VACIA)
  const [preparacion, setPreparacion] = useState(null)
  const [preparando, setPreparando] = useState(false)
  const [rechazo, setRechazo] = useState(null)
  const [borrador, setBorrador] = useState(borradorVacio)
  // Rechazo de la confirmación: `vencida` impide registrar lo ya preparado y `recargas` vuelve a leer las cuentas.
  const [devuelta, setDevuelta] = useState({ rechazo: null, vencida: false, recargas: 0 })
  // Cada cambio de proveedor descarta las consultas en curso: una respuesta tardía no reemplaza los datos vigentes.
  const consultas = useRef(new AbortController())
  useEffect(() => () => consultas.current.abort(), [])

  const cargar = async (proveedorId) => {
    consultas.current.abort()
    const control = new AbortController()
    consultas.current = control
    setPendientes(null)
    try {
      const { debitos, creditos } = await consultarPendientes(proveedorId, { signal: control.signal })
      if (!control.signal.aborted) setPendientes({ debitos, creditos })
    } catch (error) {
      if (!control.signal.aborted) setPendientes({ error: error.status ? error.message : 'No fue posible consultar los comprobantes.' })
    }
  }

  const elegirProveedor = (nuevo) => {
    if (nuevo.id === proveedor?.id) return
    setProveedor(nuevo)
    setSeleccion(VACIA)
    setPreparacion(null)
    setPreparando(false)
    setRechazo(null)
    setBorrador(borradorVacio())
    setDevuelta({ rechazo: null, vencida: false, recargas: 0 })
    void cargar(nuevo.id)
  }

  // Se actualizan los saldos informados sin tocar lo que ingresó el operador.
  const actualizarSaldos = (saldos) => setPendientes((p) => {
    if (!p || p.error) return p
    const actualizar = (filas) => filas.map((f) => (saldos.has(claveDe(f)) ? { ...f, saldo: saldos.get(claveDe(f)) } : f))
    return { debitos: actualizar(p.debitos), creditos: actualizar(p.creditos) }
  })

  const alRechazar = (error, pedido) => {
    const { documentos, cuentas } = pedido.resumen
    let mensaje = error.message
    let detalles = []
    let filas = []
    if (error.code === 'SALDOS_CAMBIARON') {
      const cambios = error.detalle.cambios ?? []
      mensaje = 'Los saldos cambiaron y no se registró. Estos son los saldos vigentes:'
      filas = cambios.map(claveDe)
      detalles = cambios.map((c) => `${documentos[claveDe(c)]}: ${formatearMonto(c.saldo)}`)
      actualizarSaldos(new Map(cambios.map((c) => [claveDe(c), c.saldo])))
    } else if (VENCEN_PREPARACION.has(error.code)) {
      const explicado = explicarRechazo(error)
      mensaje = explicado.mensaje
      filas = explicado.filas
      if (explicado.saldo) actualizarSaldos(new Map(filas.map((clave) => [clave, explicado.saldo])))
    } else if (error.detalle?.cuentaId) {
      mensaje = `${error.message} (${cuentas[error.detalle.cuentaId]})`
    }
    setRechazo(filas.length > 0 ? { mensaje: 'Revise las filas señaladas y prepare de nuevo la selección.', filas } : null)
    setDevuelta(({ recargas }) => ({ rechazo: { mensaje, detalles }, vencida: VENCEN_PREPARACION.has(error.code), recargas: recargas + 1 }))
  }
  const confirmacion = useConfirmacion({ alRechazar })

  const registrar = (cuerpo, resumen) => {
    setDevuelta((d) => ({ ...d, rechazo: null }))
    void confirmacion.registrar({ cuerpo: JSON.stringify({ operacionId: nuevaOperacionId(), ...cuerpo }), resumen, alcance: preparacion.alcance })
  }

  const nueva = () => {
    consultas.current.abort()
    confirmacion.reiniciar()
    setProveedor(null)
    setPendientes(null)
    setSeleccion(VACIA)
    setPreparacion(null)
    setRechazo(null)
    setBorrador(borradorVacio())
    setDevuelta({ rechazo: null, vencida: false, recargas: 0 })
  }

  // Una fila que se elige por primera vez propone su saldo; un importe ya editado se conserva.
  const marcar = (filas, elegir) => {
    setRechazo(null)
    setSeleccion(({ elegidas, importes }) => {
      const nuevas = new Set(elegidas)
      const propuestos = { ...importes }
      for (const f of filas) {
        const clave = claveDe(f)
        if (elegir) { nuevas.add(clave); propuestos[clave] ??= new Decimal(f.saldo).toFixed() } else nuevas.delete(clave)
      }
      return { elegidas: nuevas, importes: propuestos }
    })
  }
  const editar = (f, valor) => {
    setRechazo(null)
    setSeleccion(({ elegidas, importes }) => ({ elegidas, importes: { ...importes, [claveDe(f)]: valor } }))
  }

  const revisar = async () => {
    const { signal } = consultas.current
    setPreparando(true)
    setRechazo(null)
    setDevuelta((d) => ({ ...d, rechazo: null, vencida: false }))
    try {
      const alcance = await obtenerAlcance()
      if (signal.aborted) return
      const respuesta = await prepararSeleccion(pedidoDePreparacion(proveedor.id, pendientes, seleccion.elegidas, seleccion.importes), { signal })
      if (!signal.aborted) setPreparacion({ ...respuesta, alcance })
    } catch (error) {
      if (signal.aborted) return
      const explicado = explicarRechazo(error)
      setRechazo(explicado)
      // El rechazo por saldo informa el vigente: se actualiza esa fila sin tocar lo que ingresó el operador.
      if (explicado.saldo) {
        const actualizar = (filas) => filas.map((f) => (explicado.filas.includes(claveDe(f)) ? { ...f, saldo: explicado.saldo } : f))
        setPendientes((p) => ({ debitos: actualizar(p.debitos), creditos: actualizar(p.creditos) }))
      }
    } finally {
      if (!signal.aborted) setPreparando(false)
    }
  }

  const listo = pendientes && !pendientes.error
  const resumen = listo ? resumir(pendientes, seleccion.elegidas, seleccion.importes) : null
  const tabla = {
    elegidas: seleccion.elegidas, importes: seleccion.importes, senaladas: rechazo?.filas ?? [], bloqueada: preparando,
    onElegir: (f, elegir) => marcar([f], elegir), onImporte: editar,
  }

  // Un pedido sin confirmar ocupa toda la pantalla: no se edita, no se descarta ni se inicia otro.
  if (['verificando', 'sin-identidad', 'incierto'].includes(confirmacion.fase)) return <PedidoIncierto confirmacion={confirmacion} />
  if (confirmacion.fase === 'registrada') return <ResultadoConfirmacion pedido={confirmacion.pedido} resultado={confirmacion.resultado} onNueva={nueva} />

  const dialogoNegativo = confirmacion.negativo && (
    <DialogoSaldoNegativo
      key={confirmacion.negativo.pedido.cuerpo}
      negativo={confirmacion.negativo}
      enviando={confirmacion.enviando}
      onCerrar={confirmacion.reiniciar}
      onAceptar={confirmacion.aceptarNegativo}
    />
  )
  const aviso = confirmacion.aviso ?? (!preparacion && devuelta.rechazo && !proveedor ? [devuelta.rechazo.mensaje, ...devuelta.rechazo.detalles].join(' ') : null)

  if (preparacion) {
    return (
      <>
        <Pasos actual={1} />
        {aviso && <p role="alert" className="mb-3 text-sm font-medium text-red-700">{aviso}</p>}
        <PasoMedios
          proveedor={proveedor}
          preparacion={preparacion}
          documentos={new Map([...pendientes.debitos, ...pendientes.creditos].map((f) => [claveDe(f), f]))}
          borrador={borrador}
          onBorrador={(siguiente) => { setBorrador(siguiente); setDevuelta((d) => (d.vencida ? d : { ...d, rechazo: null })) }}
          rechazo={devuelta.rechazo}
          vencida={devuelta.vencida}
          recargas={devuelta.recargas}
          enviando={confirmacion.enviando}
          onVolver={() => setPreparacion(null)}
          onRegistrar={registrar}
        />
        {dialogoNegativo}
      </>
    )
  }

  // El paso ocupa la ventana bajo la barra superior: proveedor arriba, las dos tablas en el alto restante y el resumen siempre al pie.
  return (
    <div className="-my-4 flex h-[calc(100dvh-7rem)] min-h-[32rem] flex-col gap-3">
      <section className="relative z-20 rounded-xl border border-slate-200 bg-white px-4 py-2 shadow-sm">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-800">
            <Banknote size={18} className="text-blue-700" />
            Nueva Orden de Pago
          </h2>
          <Pasos actual={0} className="" />
        </div>
        <div className={`grid grid-cols-12 gap-x-3 gap-y-1 [&>div]:gap-0.5 [&_input]:h-9 [&_label]:text-xs [&_.min-h-11]:min-h-[38px] ${proveedor ? "[&_p:last-child]:sr-only" : ""}`}>
          <SESProveedorSection proveedorId={proveedor?.id} proveedorSeleccionado={proveedor} onSeleccionarProveedor={elegirProveedor} errores={{}} ErrMsg={SinError} />
        </div>
      </section>

      {aviso && <p role="alert" className="text-center text-sm font-medium text-red-700">{aviso}</p>}
      {dialogoNegativo}
      {!proveedor && <Vacio>Busque un proveedor para ver sus comprobantes pendientes.</Vacio>}
      {proveedor && !pendientes && <p role="status" className="p-4 text-center text-sm text-slate-500">Cargando comprobantes…</p>}
      {pendientes?.error && (
        <div role="alert" className="flex flex-col items-center gap-3 p-4 text-sm text-red-700">
          <p>{pendientes.error}</p>
          <SESButton variant="secondary" onClick={() => cargar(proveedor.id)}>Reintentar</SESButton>
        </div>
      )}

      {listo && (
        <>
          <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,3fr)_minmax(0,2fr)] gap-3">
            <Panel titulo="Débitos pendientes">
              {pendientes.debitos.length === 0
                ? <Vacio>El proveedor no tiene débitos pendientes.</Vacio>
                : <TablaComprobantes {...tabla} filas={pendientes.debitos} conVencimiento rotuloSaldo="Saldo pendiente" rotuloImporte="Importe a cancelar" todas={(elegir) => marcar(pendientes.debitos, elegir)} />}
            </Panel>
            <Panel titulo="Créditos disponibles">
              {pendientes.creditos.length === 0
                ? <Vacio>El proveedor no tiene créditos disponibles.</Vacio>
                : <TablaComprobantes {...tabla} filas={pendientes.creditos} rotuloSaldo="Saldo disponible" rotuloImporte="Importe a aplicar" />}
            </Panel>
          </div>

          <section aria-label="Resumen" className="sticky bottom-0 z-10 rounded-xl border border-slate-200 bg-white px-4 py-1.5 shadow-[0_-4px_12px_rgba(15,23,42,.08)]">
            {resumen.exceso && <p role="alert" className="mb-1 text-sm font-medium text-red-700">Los créditos superan a los débitos: reduzca los créditos en {formatearMonto(resumen.exceso)}.</p>}
            {rechazo && <p role="alert" className="mb-1 text-sm font-medium text-red-700">{rechazo.mensaje}</p>}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Totales debitos={resumen.totalDebitos} creditos={resumen.totalCreditos} neto={resumen.neto} />
              <SESButton size="sm" disabled={!resumen.puedeRevisar || preparando} onClick={revisar}>{preparando ? 'Preparando…' : 'Revisar selección'}</SESButton>
            </div>
          </section>
        </>
      )}
    </div>
  )
}
