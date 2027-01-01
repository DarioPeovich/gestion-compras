// Detalle de sólo lectura de una Orden de Pago o un anticipo (documento 14, sección 29). Muestra lo registrado: no calcula importes.
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Wallet } from 'lucide-react'
import SESButton from '../../ui/actions/SESButton'
import SESBadge from '../../ui/feedback/SESBadge'
import SESSection from '../../ui/layout/SESSection'
import { obtenerPago } from '../../../services/comprobantesService.js'
import { formatearFecha } from '../listado/listadoComprobantes.js'
import { formatearMonto, formatearRegistracion, rotuloComprobante, rotuloPago } from './detalleComprobante.js'
import { Bloque, Datos, EstadoDetalle, Numero, Tabla, VolverAlListado } from './DetalleComprobanteVista.jsx'

const MEDIOS = { EFECTIVO: 'Efectivo', TRANSFERENCIA: 'Transferencia' }
const CLASES = { EGRESO: 'Egreso', REVERSION: 'Reversión' }
const ANULACIONES = { DEVOLUCION_RECIBIDA: 'Devolución recibida', REGISTRO_ERRONEO: 'Registro erróneo' }

const rotulo = (documento) => (documento ? rotuloComprobante(documento) : 'Sin dato')
const presentes = (pares) => pares.filter(([, valor]) => valor != null && valor !== '')
const texto = 'px-3 py-3'
const vacio = (mensaje) => <p className="text-sm text-slate-600">{mensaje}</p>

export function DatosPago({ pago }) {
  const { proveedor, medios, aplicaciones, movimientos, anulacion } = pago
  return (
    <>
      <Bloque titulo="Proveedor">
        <Datos pares={[['Razón social', proveedor.razon_social], ['CUIT', proveedor.cuit ?? 'Sin dato']]} />
      </Bloque>
      <Bloque titulo={pago.anticipo ? 'Datos del anticipo' : 'Datos de la orden'}>
        <Datos pares={presentes([
          ['Estado', (
            <SESBadge variant={pago.estado === 'ANULADA' ? 'danger' : 'success'}>
              {pago.estado === 'ANULADA' ? (pago.anticipo ? 'Anulado' : 'Anulada') : (pago.anticipo ? 'Ejecutado' : 'Ejecutada')}
            </SESBadge>
          )],
          ['Fecha del pago', formatearFecha(pago.fecha)],
          [pago.anticipo ? 'Importe original' : 'Importe', formatearMonto(pago.importe)],
          ['Disponible', pago.disponible != null ? formatearMonto(pago.disponible) : null],
          ['Tesorería', pago.tesoreria],
          ['Fecha de registración', formatearRegistracion(pago.registrado_el)],
          ['Registrado por', pago.operador],
          ['Observaciones', pago.observaciones],
        ])} />
      </Bloque>
      {anulacion && (
        <Bloque titulo="Anulación">
          <Datos pares={presentes([
            ['Fecha', anulacion.fecha && formatearFecha(anulacion.fecha)],
            ['Tipo', ANULACIONES[anulacion.tipo] ?? anulacion.tipo],
            ['Motivo', anulacion.motivo],
            ['Anulado por', anulacion.usuario],
          ])} />
        </Bloque>
      )}
      <Bloque titulo="Medios de pago">
        {medios.length === 0 ? vacio('No hay medios registrados.') : (
          <Tabla columnas={[['Medio'], ['Cuenta'], ['Referencia'], ['Importe', true]]}>
            {medios.map((medio) => (
              <tr key={medio.id}>
                <td className={texto}>{MEDIOS[medio.medio] ?? medio.medio}</td>
                <td className={texto}>{medio.cuenta ?? 'Sin dato'}</td>
                <td className={texto}>{medio.referencia ?? '—'}</td>
                <Numero>{formatearMonto(medio.importe)}</Numero>
              </tr>
            ))}
          </Tabla>
        )}
      </Bloque>
      <Bloque titulo={pago.anticipo ? 'Historial de aplicaciones' : 'Aplicaciones'}>
        {aplicaciones.length === 0 ? vacio('No hay aplicaciones registradas.') : (
          <Tabla columnas={[['Fecha'], ['Crédito'], ['Débito'], ['Importe', true], ['Estado']]}>
            {aplicaciones.map(({ id, fecha, credito, debito, importe, reversion }) => (
              <tr key={id}>
                <td className="whitespace-nowrap px-3 py-3">{formatearFecha(fecha)}</td>
                <td className={texto}>{rotulo(credito)}</td>
                <td className={texto}>{rotulo(debito)}</td>
                <Numero>{formatearMonto(importe)}</Numero>
                <td className={texto}>
                  {reversion
                    ? ['Revertida el ' + formatearFecha(reversion.fecha), reversion.motivo, reversion.usuario].filter(Boolean).join(' · ')
                    : 'Vigente'}
                </td>
              </tr>
            ))}
          </Tabla>
        )}
      </Bloque>
      {movimientos.length > 0 && (
        <Bloque titulo="Movimientos de Tesorería">
          <Tabla columnas={[['Fecha'], ['Movimiento'], ['Cuenta'], ['Concepto'], ['Importe', true]]}>
            {movimientos.map((movimiento) => (
              <tr key={movimiento.id}>
                <td className="whitespace-nowrap px-3 py-3">{formatearFecha(movimiento.fecha)}</td>
                <td className={texto}>{CLASES[movimiento.clase] ?? movimiento.clase} · {movimiento.sentido === 'SALIDA' ? 'Salida' : 'Entrada'}</td>
                <td className={texto}>{movimiento.cuenta}</td>
                <td className={texto}>{movimiento.concepto}</td>
                <Numero>{formatearMonto(movimiento.importe)}</Numero>
              </tr>
            ))}
          </Tabla>
        </Bloque>
      )}
    </>
  )
}

export default function DetallePago() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [intento, setIntento] = useState(0)
  const [respuesta, setRespuesta] = useState(null)
  const clave = `${id}:${intento}`

  useEffect(() => {
    const control = new AbortController()
    obtenerPago(id, { signal: control.signal })
      .then((pago) => { if (!control.signal.aborted) setRespuesta({ clave, pago }) })
      .catch((error) => {
        if (control.signal.aborted) return
        setRespuesta({ clave, noDisponible: error?.status === 404 || error?.status === 400, error: true })
      })
    return () => control.abort()
  }, [id, clave])

  const consulta = respuesta?.clave === clave ? respuesta : { cargando: true }
  const { pago } = consulta
  // El listado recupera sus criterios al volver a montarse.
  const volver = () => navigate('/comprobantes')

  return (
    <SESSection
      title={pago ? rotuloPago(pago) : 'Pago'}
      subtitle={pago ? [pago.proveedor.razon_social, pago.proveedor.cuit && `CUIT ${pago.proveedor.cuit}`].filter(Boolean).join(' · ') : undefined}
      icon={Wallet}
      actions={<VolverAlListado onVolver={volver} />}
    >
      {pago ? (
        <>
          <DatosPago pago={pago} />
          <div className="mt-8 border-t border-slate-200 pt-6"><VolverAlListado onVolver={volver} /></div>
        </>
      ) : (
        <EstadoDetalle consulta={consulta} sujeto="pago">
          <SESButton variant="secondary" onClick={() => setIntento((actual) => actual + 1)}>Reintentar</SESButton>
        </EstadoDetalle>
      )}
    </SESSection>
  )
}
