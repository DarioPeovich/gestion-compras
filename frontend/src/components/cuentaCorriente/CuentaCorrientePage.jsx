// Cuenta Corriente de Proveedores (documento 14, sección 30). Proveedor, pestaña, período y página viajan en la dirección para conservarlos al volver.
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { RefreshCw, ScrollText } from 'lucide-react'

import { obtenerComposicionSaldos, obtenerHistorial } from '../../services/cuentaCorrienteService.js'
import { PERIODO_PERSONALIZADO, rangoPeriodo } from '../comprobantes/listado/listadoComprobantes.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESToggleGroup from '../ui/forms/SESToggleGroup.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import BuscadorProveedorLocal from './BuscadorProveedorLocal.jsx'
import ComposicionSaldos from './ComposicionSaldos.jsx'
import FiltroPeriodo from './FiltroPeriodo.jsx'
import HistorialCuentaCorriente from './HistorialCuentaCorriente.jsx'

// Sin `vista` en la dirección se abre la composición, como hasta ahora.
const VISTAS = [{ value: 'cuenta', label: 'Cuenta Corriente' }, { value: 'composicion', label: 'Composición de saldos' }]

export default function CuentaCorrientePage() {
  const navigate = useNavigate()
  const [parametros, setParametros] = useSearchParams()
  const proveedorId = parametros.get('proveedor')
  const pagina = Number(parametros.get('pagina')) || 1
  const vista = parametros.get('vista') === 'cuenta' ? 'cuenta' : 'composicion'
  const periodo = parametros.get('periodo') ?? 'ultimos30'
  const rango = rangoPeriodo(periodo) ?? { desde: parametros.get('desde') ?? '', hasta: parametros.get('hasta') ?? '' }
  const { desde, hasta } = rango

  // Fechas escritas y todavía no aplicadas: valen sólo mientras no cambie el rango de la dirección.
  const claveRango = `${periodo}:${desde}:${hasta}`
  const [borrador, setBorrador] = useState(null)
  const fechas = borrador?.clave === claveRango ? borrador.fechas : rango
  const invertidas = Boolean(fechas.desde && fechas.hasta && fechas.desde > fechas.hasta)

  const [intento, setIntento] = useState(0)
  const [respuesta, setRespuesta] = useState(null)
  const clave = `${proveedorId}:${vista}:${vista === 'cuenta' ? claveRango : ''}:${intento}`

  useEffect(() => {
    if (!proveedorId) return undefined
    const control = new AbortController()
    const opciones = { signal: control.signal }
    const pedido = vista === 'cuenta' ? obtenerHistorial(proveedorId, { desde, hasta }, opciones) : obtenerComposicionSaldos(proveedorId, opciones)
    pedido
      .then((datos) => { if (!control.signal.aborted) setRespuesta({ clave, datos }) })
      .catch((error) => { if (!control.signal.aborted) setRespuesta({ clave, error }) })
    return () => control.abort()
  }, [proveedorId, vista, desde, hasta, clave])

  const consulta = respuesta?.clave === clave ? respuesta : null
  const datos = consulta?.datos
  const proveedor = datos?.proveedor

  // Lo que está en la dirección, sin los valores por omisión.
  const direccion = (cambios = {}) => {
    const valores = { proveedor: proveedorId, vista, periodo, desde, hasta, pagina, ...cambios }
    return Object.fromEntries(Object.entries({
      proveedor: valores.proveedor,
      vista: valores.vista === 'cuenta' ? 'cuenta' : '',
      periodo: valores.periodo === 'ultimos30' ? '' : valores.periodo,
      desde: valores.periodo === PERIODO_PERSONALIZADO ? valores.desde : '',
      hasta: valores.periodo === PERIODO_PERSONALIZADO ? valores.hasta : '',
      pagina: valores.pagina > 1 ? String(valores.pagina) : '',
    }).filter(([, valor]) => valor))
  }
  const ir = (cambios) => setParametros(direccion(cambios), { replace: true })
  const abrir = (ruta) => navigate(ruta, { state: { volverA: `/proveedores/cuenta-corriente?${new URLSearchParams(direccion())}` } })

  const actualizar = () => {
    if (vista === 'cuenta' && (fechas.desde !== desde || fechas.hasta !== hasta)) ir({ ...fechas, pagina: 1 })
    else setIntento((actual) => actual + 1)
  }

  return (
    <SESSection
      title="Cuenta Corriente de Proveedores"
      subtitle={vista === 'cuenta' ? 'Historial de operaciones' : 'Composición de saldos actuales'}
      icon={ScrollText}
      actions={<SESButton variant="secondary" onClick={() => navigate('/proveedores')}>Volver a Proveedores</SESButton>}
    >
      <SESToggleGroup className="mb-4" options={VISTAS} value={vista} onChange={(elegida) => ir({ vista: elegida, pagina: 1 })} />
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <BuscadorProveedorLocal
          key={proveedor?.id ?? 'sin-proveedor'}
          nombre={proveedor?.razon_social ?? ''}
          onElegir={(p) => ir({ proveedor: String(p.id), pagina: 1 })}
          onLimpiar={() => ir({ proveedor: null, pagina: 1 })}
        />
        {vista === 'cuenta' && (
          <FiltroPeriodo
            periodo={periodo}
            fechas={fechas}
            onPeriodo={(elegido) => ir({ periodo: elegido, desde, hasta, pagina: 1 })}
            onFechas={(nuevas) => setBorrador({ clave: claveRango, fechas: nuevas })}
          />
        )}
        <SESButton icon={RefreshCw} disabled={!proveedorId || !consulta || (vista === 'cuenta' && invertidas)} onClick={actualizar}>Actualizar</SESButton>
      </div>
      {vista === 'cuenta' && invertidas && <p role="alert" className="mb-3 text-sm text-red-700">La fecha Desde no puede ser posterior a la fecha Hasta.</p>}

      {!proveedorId && <p className="text-sm text-slate-500">Busque un proveedor para consultar su Cuenta Corriente.</p>}
      {proveedorId && !consulta && <p role="status" className="p-4 text-center text-sm text-slate-500">Consultando saldos…</p>}
      {consulta?.error && (
        <p role="alert" className="text-sm text-red-700">
          {[400, 404].includes(consulta.error.status) ? consulta.error.message : 'No se pudo consultar la Cuenta Corriente. Use Actualizar para reintentar.'}
        </p>
      )}
      {datos && (
        <>
          <p className="mb-3 text-sm text-slate-700">
            {[proveedor.razon_social, proveedor.cuit && `CUIT ${proveedor.cuit}`, proveedor.activo ? null : 'Inactivo'].filter(Boolean).join(' · ')}
          </p>
          {vista === 'cuenta'
            ? <HistorialCuentaCorriente historial={datos} pagina={pagina} onPagina={(n) => ir({ pagina: n })} onAbrir={abrir} />
            : <ComposicionSaldos composicion={datos} pagina={pagina} onPagina={(n) => ir({ pagina: n })} onAbrir={abrir} />}
        </>
      )}
    </SESSection>
  )
}
