import { useEffect, useRef, useState } from 'react'
import Decimal from 'decimal.js'
import { Banknote } from 'lucide-react'

import SESButton from '../ui/actions/SESButton.jsx'
import SESActionBar from '../ui/layout/SESActionBar.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import SESProveedorSection from '../comprobantes/SESProveedorSection.jsx'
import { formatearMonto } from '../comprobantes/detalle/detalleComprobante.js'
import { consultarPendientes, prepararSeleccion } from '../../services/ordenesPagoService.js'
import RevisionSeleccion from './RevisionSeleccion.jsx'
import TablaComprobantes from './TablaComprobantes.jsx'
import { claveDe, explicarRechazo, pedidoDePreparacion, resumir } from './ordenPago.js'

const PASOS = ['Comprobantes', 'Revisión']
const VACIA = { elegidas: new Set(), importes: {} }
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

// Nueva Orden de Pago: selección de comprobantes y revisión de la distribución prevista. No registra nada.
export default function NuevaOrdenPagoPage() {
  const [proveedor, setProveedor] = useState(null)
  const [pendientes, setPendientes] = useState(null)
  const [seleccion, setSeleccion] = useState(VACIA)
  const [preparacion, setPreparacion] = useState(null)
  const [preparando, setPreparando] = useState(false)
  const [rechazo, setRechazo] = useState(null)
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
    void cargar(nuevo.id)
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
    try {
      const respuesta = await prepararSeleccion(pedidoDePreparacion(proveedor.id, pendientes, seleccion.elegidas, seleccion.importes), { signal })
      if (!signal.aborted) setPreparacion(respuesta)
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

  if (preparacion) {
    return (
      <>
        <Pasos actual={1} />
        <p className="mb-4 text-sm text-slate-600">Proveedor: <span className="font-semibold">{proveedor.razon_social}</span></p>
        <RevisionSeleccion preparacion={preparacion} documentos={new Map([...pendientes.debitos, ...pendientes.creditos].map((f) => [claveDe(f), f]))} />
        <SESSection className="mt-6" title="Totales">
          <Totales debitos={preparacion.totalDebitos} creditos={preparacion.totalCreditos} neto={preparacion.neto} />
          <SESActionBar align="start">
            <SESButton variant="secondary" onClick={() => setPreparacion(null)}>Volver a comprobantes</SESButton>
          </SESActionBar>
        </SESSection>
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
