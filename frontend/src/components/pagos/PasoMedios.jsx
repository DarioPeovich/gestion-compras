import { useCallback, useEffect, useState } from 'react'
import Decimal from 'decimal.js'
import { Pencil, Plus, Trash2 } from 'lucide-react'

import { consultarSaldos } from '../../services/tesoreriaService.js'
import { errorDeFecha, hoy } from '../comprobantes/aplicaciones/aplicacionNotaCredito.js'
import VentanaAplicacion from '../comprobantes/aplicaciones/VentanaAplicacion.jsx'
import { formatearMonto } from '../comprobantes/detalle/detalleComprobante.js'
import { tesoreriasDe } from '../tesoreria/tesoreria.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESTable from '../ui/data/SESTable.jsx'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog.jsx'
import SESDatePicker from '../ui/forms/SESDatePicker.jsx'
import SESField from '../ui/forms/SESField.jsx'
import SESInput from '../ui/forms/SESInput.jsx'
import SESNumberInput from '../ui/forms/SESNumberInput.jsx'
import SESSelect from '../ui/forms/SESSelect.jsx'
import SESActionBar from '../ui/layout/SESActionBar.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import { admite, cobertura, cuentasAptas, errorDeImporteDeMedio, etiquetaMedio, fechaVisible, MEDIOS } from './medios.js'
import RevisionSeleccion from './RevisionSeleccion.jsx'
import { claveDe, nombreDocumento } from './ordenPago.js'

const Dato = ({ titulo, valor }) => (
  <div>
    <dt className="text-xs uppercase tracking-wide text-slate-500">{titulo}</dt>
    <dd className="text-lg font-semibold tabular-nums text-slate-800">{valor}</dd>
  </div>
)

export function TablaMedios({ lineas, nombreCuenta, errorDe, acciones }) {
  return (
    <SESTable>
      <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
        <tr>
          <th className="px-4 py-2">Medio</th><th className="px-4 py-2">Cuenta</th><th className="px-4 py-2">Referencia</th>
          <th className="px-4 py-2 text-right">Importe</th>{acciones && <th className="px-4 py-2 text-right">Acciones</th>}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 text-slate-700">
        {lineas.map((l, i) => (
          <tr key={i}>
            <td className="px-4 py-2">{etiquetaMedio(l.medio)}</td>
            <td className="px-4 py-2">{nombreCuenta(l.cuentaId)}{errorDe?.(l) && <p className="text-xs font-medium text-red-600">{errorDe(l)}</p>}</td>
            <td className="px-4 py-2">{l.referencia || '—'}</td>
            <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{formatearMonto(l.importe)}</td>
            {acciones && <td className="whitespace-nowrap px-4 py-2 text-right">{acciones(l, i)}</td>}
          </tr>
        ))}
      </tbody>
    </SESTable>
  )
}

function DialogoLinea({ inicial, cuentas, onCerrar, onGuardar }) {
  const medios = Object.keys(MEDIOS).filter((m) => cuentas.some((c) => admite(c, m)))
  const [medio, setMedio] = useState(inicial?.medio ?? '')
  const [cuentaId, setCuentaId] = useState(inicial ? String(inicial.cuentaId) : '')
  const [importe, setImporte] = useState(inicial?.importe ?? '')
  const [referencia, setReferencia] = useState(inicial?.referencia ?? '')
  const formulario = MEDIOS[medio]
  const posibles = cuentas.filter((c) => admite(c, medio))
  const cuenta = posibles.find((c) => String(c.cuentaId) === cuentaId) ?? (posibles.length === 1 ? posibles[0] : null)
  const texto = importe.replace(/\.$/, '')
  const incompleto = !formulario || !cuenta || Boolean(errorDeImporteDeMedio(texto)) || (formulario.pideReferencia && !referencia.trim())

  return (
    <VentanaAplicacion
      titulo={inicial ? 'Editar medio de pago' : 'Agregar medio de pago'}
      onCerrar={onCerrar}
      acciones={(
        <>
          <SESButton variant="secondary" onClick={onCerrar}>Cancelar</SESButton>
          <SESButton disabled={incompleto} onClick={() => onGuardar({ medio, cuentaId: cuenta.cuentaId, importe: texto, referencia: formulario.pideReferencia ? referencia.trim() : '' })}>
            {inicial ? 'Guardar' : 'Agregar'}
          </SESButton>
        </>
      )}
    >
      <SESField label="Medio" required>
        <SESSelect value={medio} aria-label="Medio" onChange={(e) => { setMedio(e.target.value); setCuentaId('') }}>
          <option value="">Seleccione un medio</option>
          {medios.map((m) => <option key={m} value={m}>{etiquetaMedio(m)}</option>)}
        </SESSelect>
      </SESField>
      {formulario && (
        <>
          <SESField label={formulario.rotuloCuenta} required>
            <SESSelect value={cuenta ? String(cuenta.cuentaId) : ''} aria-label="Cuenta" onChange={(e) => setCuentaId(e.target.value)}>
              <option value="">Seleccione una cuenta</option>
              {posibles.map((c) => <option key={c.cuentaId} value={c.cuentaId}>{c.nombre}</option>)}
            </SESSelect>
          </SESField>
          <SESField label="Importe (ARS)" required error={importe === '' ? null : errorDeImporteDeMedio(texto)}>
            <SESNumberInput value={importe} valueIsNumericString decimals={2} placeholder="0,00" aria-label="Importe del medio" onValueChange={(v) => setImporte(v.value)} />
          </SESField>
          {formulario.pideReferencia && (
            <SESField label="Referencia de la transferencia realizada" required>
              <SESInput value={referencia} maxLength={100} aria-label="Referencia" onChange={(e) => setReferencia(e.target.value)} />
            </SESField>
          )}
        </>
      )}
    </VentanaAplicacion>
  )
}

// Segundo paso: distribución devuelta por la preparación, medios del dinero nuevo y confirmación. `borrador` vive en la pantalla para
// conservarse si hay que volver a los comprobantes.
export default function PasoMedios({ proveedor, preparacion, documentos, borrador, onBorrador, rechazo, vencida, recargas, enviando, onVolver, onRegistrar }) {
  const hayPago = !new Decimal(preparacion.neto).isZero()
  const [cuentas, setCuentas] = useState(null)
  const [linea, setLinea] = useState(null)
  const [cambioTesoreria, setCambioTesoreria] = useState(null)
  const [confirmando, setConfirmando] = useState(false)

  const cargar = useCallback(() => consultarSaldos()
    .then((todas) => setCuentas(cuentasAptas(todas)))
    .catch(() => setCuentas({ error: true })), [])
  // Con neto cero no hay dinero nuevo: no se consultan cuentas.
  useEffect(() => { if (hayPago) void cargar() }, [hayPago, cargar, recargas])

  const aptas = Array.isArray(cuentas) ? cuentas : []
  const tesorerias = tesoreriasDe(aptas)
  const { fecha, lineas } = borrador
  // Con líneas cargadas se mantiene su Tesorería aunque deje de tener cuentas aptas.
  const tesoreriaId = lineas.length > 0 || tesorerias.some((t) => t.id === borrador.tesoreriaId) ? borrador.tesoreriaId : tesorerias[0]?.id
  const deLaTesoreria = aptas.filter((c) => c.tesoreriaId === tesoreriaId)
  const nombres = new Map(aptas.map((c) => [c.cuentaId, c.nombre]))
  const nombreCuenta = (id) => nombres.get(id) ?? `Cuenta ${id}`
  const errorDeLinea = (l) => (Array.isArray(cuentas) && !admite(deLaTesoreria.find((c) => c.cuentaId === l.cuentaId), l.medio) ? 'La cuenta ya no está disponible para este medio.' : null)
  const { cargado, falta, exceso } = cobertura(preparacion.neto, lineas)
  const errorFecha = errorDeFecha(fecha, preparacion.fechaMinima)
  const mediosValidos = Array.isArray(cuentas) && lineas.length > 0 && !lineas.some(errorDeLinea) && !falta && !exceso
  const puedeRegistrar = !vencida && !enviando && !errorFecha && (!hayPago || mediosValidos)

  const guardarLinea = (nueva) => {
    const siguientes = linea.indice === null ? [...lineas, nueva] : lineas.map((l, i) => (i === linea.indice ? nueva : l))
    onBorrador({ ...borrador, tesoreriaId, lineas: siguientes })
    setLinea(null)
  }
  const elegirTesoreria = (id) => {
    if (lineas.length > 0) return setCambioTesoreria(id)
    onBorrador({ ...borrador, tesoreriaId: id })
  }

  // El pedido lleva lo revisado en la preparación, con los importes como texto, y una identidad nueva.
  const registrar = () => {
    setConfirmando(false)
    const revisadas = (filas) => filas.map(({ tipo, id, importe, saldo }) => ({ tipo, id, importe, saldo }))
    onRegistrar({
      proveedorId: proveedor.id,
      debitos: revisadas(preparacion.debitos),
      creditos: revisadas(preparacion.creditos),
      fecha,
      ...(hayPago ? {
        tesoreriaId,
        medios: lineas.map(({ medio, cuentaId, importe, referencia }) => ({ medio, cuentaId, importe, ...(referencia ? { referencia } : {}) })),
      } : {}),
    }, {
      proveedor: proveedor.razon_social,
      neto: preparacion.neto,
      tesoreria: hayPago ? tesorerias.find((t) => t.id === tesoreriaId)?.nombre : null,
      cuentas: Object.fromEntries(lineas.map((l) => [l.cuentaId, nombreCuenta(l.cuentaId)])),
      documentos: Object.fromEntries([...preparacion.debitos, ...preparacion.creditos].map((f) => [claveDe(f), nombreDocumento(documentos.get(claveDe(f)))])),
    })
  }

  return (
    <>
      <p className="mb-3 text-sm text-slate-600">Proveedor: <span className="font-semibold">{proveedor.razon_social}</span></p>
      {rechazo && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <p className="font-medium">{rechazo.mensaje}</p>
          {rechazo.detalles?.map((d) => <p key={d}>{d}</p>)}
          {vencida && <p>Vuelva a los comprobantes, revise la selección y prepárela de nuevo.</p>}
        </div>
      )}
      <details open={!hayPago} className="mb-4 rounded-xl border border-slate-200 bg-white p-3">
        <summary className="cursor-pointer text-sm font-semibold text-blue-700">Ver distribución y saldos resultantes</summary>
        <div className="mt-3"><RevisionSeleccion preparacion={preparacion} documentos={documentos} /></div>
      </details>

      <SESSection title={hayPago ? 'Medios de pago' : 'Aplicación de créditos'}>
        <SESField label="Fecha efectiva" required error={errorFecha} className="max-w-xs">
          <SESDatePicker value={fecha} min={preparacion.fechaMinima} max={hoy()} disabled={enviando} aria-label="Fecha efectiva" onChange={(e) => onBorrador({ ...borrador, fecha: e.target.value })} />
        </SESField>

        {hayPago && !cuentas && <p role="status" className="mt-4 text-sm text-slate-500">Cargando cuentas…</p>}
        {hayPago && cuentas?.error && (
          <div role="alert" className="mt-4 flex items-center gap-3 text-sm text-red-700">
            <p>No fue posible consultar las cuentas.</p>
            <SESButton variant="secondary" size="sm" onClick={() => { setCuentas(null); void cargar() }}>Reintentar</SESButton>
          </div>
        )}
        {hayPago && Array.isArray(cuentas) && (
          <>
            {aptas.length === 0 && <p className="mt-4 text-sm text-amber-800">No tiene cuentas abiertas y autorizadas con medios habilitados.</p>}
            <div className="mb-3 mt-4 flex flex-wrap items-end justify-between gap-3">
              {tesorerias.length > 1
                ? (
                    <SESField label="Tesorería" className="w-72">
                      <SESSelect aria-label="Tesorería" value={tesoreriaId} disabled={enviando} onChange={(e) => elegirTesoreria(Number(e.target.value))}>
                        {tesorerias.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
                      </SESSelect>
                    </SESField>
                  )
                : <p className="text-sm text-slate-700">{tesorerias[0] && <>Tesorería: <span className="font-semibold">{tesorerias[0].nombre}</span></>}</p>}
              <SESButton icon={Plus} size="sm" disabled={enviando || deLaTesoreria.length === 0} onClick={() => setLinea({ indice: null })}>Agregar medio de pago</SESButton>
            </div>
            {lineas.length > 0 && (
              <TablaMedios
                lineas={lineas}
                nombreCuenta={nombreCuenta}
                errorDe={errorDeLinea}
                acciones={(l, i) => (
                  <span className="inline-flex gap-2">
                    <SESButton variant="secondary" size="sm" icon={Pencil} disabled={enviando} aria-label={`Editar línea ${i + 1}`} onClick={() => setLinea({ indice: i })}>Editar</SESButton>
                    <SESButton variant="secondary" size="sm" icon={Trash2} disabled={enviando} aria-label={`Quitar línea ${i + 1}`} onClick={() => onBorrador({ ...borrador, lineas: lineas.filter((_, x) => x !== i) })}>Quitar</SESButton>
                  </span>
                )}
              />
            )}
          </>
        )}

        <dl className="mt-5 flex flex-wrap gap-x-10 gap-y-3 border-t border-slate-200 pt-4">
          <Dato titulo="Débitos a cancelar" valor={formatearMonto(preparacion.totalDebitos)} />
          <Dato titulo="Créditos a aplicar" valor={formatearMonto(preparacion.totalCreditos)} />
          <Dato titulo="Neto a pagar" valor={formatearMonto(preparacion.neto)} />
          {hayPago && <Dato titulo="Medios cargados" valor={formatearMonto(cargado)} />}
          {hayPago && <Dato titulo={exceso ? 'Exceso' : falta ? 'Falta cubrir' : 'Diferencia'} valor={formatearMonto(exceso ?? falta ?? '0')} />}
        </dl>
        <SESActionBar>
          <SESButton variant="secondary" disabled={enviando} onClick={onVolver}>Volver a comprobantes</SESButton>
          <SESButton disabled={!puedeRegistrar} onClick={() => setConfirmando(true)}>
            {enviando ? 'Registrando…' : hayPago ? 'Revisar y registrar' : 'Aplicar créditos'}
          </SESButton>
        </SESActionBar>
      </SESSection>

      {linea && <DialogoLinea inicial={linea.indice === null ? null : lineas[linea.indice]} cuentas={deLaTesoreria} onCerrar={() => setLinea(null)} onGuardar={guardarLinea} />}

      <SESConfirmDialog
        open={cambioTesoreria !== null}
        title="Cambiar de Tesorería"
        message="Se quitarán los medios de pago cargados."
        confirmLabel="Cambiar y quitar"
        onCancel={() => setCambioTesoreria(null)}
        onConfirm={() => { onBorrador({ ...borrador, tesoreriaId: cambioTesoreria, lineas: [] }); setCambioTesoreria(null) }}
      />

      {confirmando && (
        <VentanaAplicacion
          titulo={hayPago ? 'Registrar Orden de Pago' : 'Aplicar créditos'}
          onCerrar={() => setConfirmando(false)}
          acciones={(
            <>
              <SESButton variant="secondary" onClick={() => setConfirmando(false)}>Cancelar</SESButton>
              <SESButton disabled={!puedeRegistrar} onClick={registrar}>{hayPago ? 'Confirmar registro' : 'Confirmar aplicación'}</SESButton>
            </>
          )}
        >
          <p className="text-sm text-slate-700">
            <span className="font-semibold">{proveedor.razon_social}</span> · Fecha {fechaVisible(fecha)}{hayPago && ` · ${tesorerias.find((t) => t.id === tesoreriaId)?.nombre}`}
          </p>
          {hayPago
            ? (
                <>
                  <TablaMedios lineas={lineas} nombreCuenta={nombreCuenta} />
                  <p className="text-right text-base font-semibold text-slate-900">Importe: {formatearMonto(preparacion.neto)}</p>
                  <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Las transferencias ya deben haberse realizado: registrarlas no mueve dinero en el banco.</p>
                </>
              )
            : (
                <>
                  <p className="text-base font-semibold text-slate-900">Importe a cancelar con créditos: {formatearMonto(preparacion.totalCreditos)}</p>
                  <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">No se emitirá una Orden de Pago ni se registrarán movimientos de Tesorería.</p>
                </>
              )}
        </VentanaAplicacion>
      )}
    </>
  )
}
