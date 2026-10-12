import SESButton from '../ui/actions/SESButton.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import { MENSAJE_SUGERENCIA_OBSOLETA } from './sugerenciaContextualFlujo.js'
import SESBorradorIntegral from './SESBorradorIntegral.jsx'
import { resumirSugerenciaIntegral } from './sugerenciaIntegralVista.js'

const valorVisible = (valor) => {
  const numero = Number(valor)
  return valor != null && Number.isFinite(numero)
    ? numero.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 6 })
    : '—'
}

const ETIQUETAS_ESTADO = { PARCIAL: 'Propuesta parcial', NO_APLICABLE: 'No aplicable' }

function Diagnosticos({ titulo, items, variante }) {
  if (!items?.length) return null
  const clases = variante === 'bloqueo'
    ? 'border-red-200 bg-red-50 text-red-900'
    : 'border-amber-200 bg-amber-50 text-amber-900'
  return (
    <div className={`rounded-lg border p-3 text-sm ${clases}`}>
      <p className="font-medium">{titulo}</p>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        {items.map((item, indice) => <li key={`${item.codigo}-${indice}`}>{item.mensaje}</li>)}
      </ul>
    </div>
  )
}

function Resumen({ resumen, conRenglones = true }) {
  return (
    <div className="space-y-3 text-sm">
      {conRenglones && resumen.renglones.length > 0 && (
        <section className="space-y-2 rounded-lg border border-slate-200 bg-white p-4">
          <p className="font-medium text-slate-900">Renglones y resultado calculado por SES</p>
          <table className="w-full text-left">
            <thead>
              <tr className="text-slate-600">
                <th className="py-1 pr-3 font-medium">Renglón</th>
                <th className="py-1 pr-3 font-medium">Interpretación</th>
                <th className="py-1 pr-3 text-right font-medium">Cantidad SES</th>
                <th className="py-1 text-right font-medium">Costo unitario SES</th>
              </tr>
            </thead>
            <tbody>
              {resumen.renglones.map((renglon) => (
                <tr key={renglon.numeroLinea} className="border-t border-slate-100">
                  <td className="py-1 pr-3">{renglon.numeroLinea} — {renglon.descripcion}</td>
                  <td className="py-1 pr-3">
                    {renglon.rol}
                    {renglon.descuentoDe != null && ` del renglón ${renglon.descuentoDe}`}
                    {renglon.reclasificado && (
                      <SESBadge variant="warning" size="sm">{`El documento lo indicaba como ${renglon.tipoDocumental}`}</SESBadge>
                    )}
                  </td>
                  <td className="py-1 pr-3 text-right">{valorVisible(renglon.cantidadSes)}</td>
                  <td className="py-1 text-right font-medium">{valorVisible(renglon.costoUnitarioSes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <section className="space-y-1 rounded-lg border border-blue-200 bg-blue-50 p-4">
        <p className="font-medium text-blue-900">Interpretación propuesta</p>
        <ul className="list-disc space-y-0.5 pl-5 text-blue-900">
          {resumen.cantidad && <li>Cantidad: {resumen.cantidad}</li>}
          {resumen.precioCosto && <li>Precio de costo: {resumen.precioCosto}</li>}
          {resumen.impuestosLinea.map((texto) => <li key={texto}>{texto}</li>)}
          {resumen.columnas.length > 0 && (
            <li>
              Columnas: {resumen.columnas.map((columna) => `${columna.encabezado} → ${columna.semantica}`).join(' · ')}
            </li>
          )}
          {resumen.pie.map((concepto) => <li key={concepto.orden}>Pie: {concepto.etiqueta} → {concepto.decision}</li>)}
        </ul>
      </section>
    </div>
  )
}

// Acción principal de IA de Review cuando la capacidad integral está habilitada. La IA propone,
// SES verifica y calcula, y el operador decide aplicar y luego confirma en el Wizard.
export default function SESInterpretacionIntegralIA({
  datos,
  puedeAnalizar,
  interfaz,
  sugerencia,
  errorAplicar,
  advertenciasAplicadas = [],
  onAnalizar,
  onAplicar,
  onDescartar,
  onCerrarDiagnostico,
  borrador = null,
  verificando = false,
  incompletas = false,
  tributos = [],
  roles = [],
  onReverificar,
  onCambiarTributoLocal,
  onCambiarConcepto,
  onCambiarAparicion,
}) {
  const { solicitando, diagnostico } = interfaz
  const resumenBorrador = borrador?.resultado ? resumirSugerenciaIntegral({ sugerencia: borrador.resultado, datos }) : null
  const resumen = sugerencia ? resumirSugerenciaIntegral({ sugerencia, datos }) : null
  const resumenDiagnostico = diagnostico ? resumirSugerenciaIntegral({ sugerencia: diagnostico, datos }) : null

  return (
    <SESSection title="Interpretación de la factura con IA">
      <div className="space-y-4">
        <Diagnosticos titulo="Advertencias de la interpretación aplicada" items={advertenciasAplicadas} variante="advertencia" />

        {!sugerencia && !diagnostico && !borrador && (
          <div className="space-y-2">
            <SESButton variant="primary" disabled={solicitando || !puedeAnalizar} onClick={onAnalizar}>
              {solicitando ? 'Analizando…' : 'Analizar factura con IA'}
            </SESButton>
            {solicitando && (
              <p className="text-sm text-slate-600" role="status">
                El análisis puede demorar varios minutos. No cambies los datos mientras espera.
              </p>
            )}
            {!puedeAnalizar && !solicitando && (
              <p className="text-sm text-slate-600">
                Confirmá la Verificación Documental, el proveedor y los artículos para poder analizar.
              </p>
            )}
          </div>
        )}

        {interfaz.error && (
          <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900" role="alert">{interfaz.error}</p>
        )}
        {interfaz.obsoleta && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">
            {MENSAJE_SUGERENCIA_OBSOLETA}
          </p>
        )}
        {errorAplicar && (
          <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900" role="alert">{errorAplicar}</p>
        )}

        {resumen && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium text-slate-900">Propuesta integral lista</p>
              <SESBadge variant="info">Verificada por SES · sin aplicar</SESBadge>
            </div>
            <Resumen resumen={resumen} />
            <Diagnosticos titulo="Advertencias" items={resumen.advertencias} variante="advertencia" />
            <p className="text-sm text-slate-600">
              Al aplicar, la interpretación se carga en la revisión para que la recorras en el Wizard y la
              confirmes. Nada se guarda hasta confirmar.
            </p>
            <div className="flex flex-wrap gap-3">
              <SESButton variant="primary" onClick={onAplicar}>Aplicar interpretación</SESButton>
              <SESButton variant="secondary" onClick={onDescartar}>Descartar</SESButton>
            </div>
          </div>
        )}

        {borrador && !sugerencia && (
          <SESBorradorIntegral
            borrador={borrador}
            verificando={verificando}
            incompletas={incompletas}
            tributos={tributos}
            roles={roles}
            resumenResultado={resumenBorrador && (
              <>
                <Resumen resumen={resumenBorrador} />
                <Diagnosticos titulo="Decisiones pendientes" items={resumenBorrador.pendientes} variante="advertencia" />
              </>
            )}
            onCambiarTributoLocal={onCambiarTributoLocal}
            onCambiarConcepto={onCambiarConcepto}
            onCambiarAparicion={onCambiarAparicion}
            onReverificar={onReverificar}
            onDescartar={onDescartar}
          />
        )}

        {resumenDiagnostico && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium text-slate-900">Análisis de la factura</p>
              <SESBadge variant="warning">{ETIQUETAS_ESTADO[diagnostico.estado] ?? diagnostico.estado}</SESBadge>
            </div>
            <p className="text-sm text-slate-700">
              {diagnostico.estado === 'PARCIAL'
                ? 'SES verificó parte de la interpretación, pero quedan decisiones pendientes. No se modificó la revisión.'
                : 'SES no pudo usar esta interpretación. No se modificó la revisión.'}
            </p>
            {diagnostico.estado === 'PARCIAL' && <Resumen resumen={resumenDiagnostico} />}
            <Diagnosticos titulo="Decisiones pendientes" items={resumenDiagnostico.pendientes} variante="advertencia" />
            {diagnostico.estado === 'NO_APLICABLE' && (
              <Diagnosticos titulo="Motivos" items={resumenDiagnostico.bloqueos} variante="bloqueo" />
            )}
            <SESButton variant="secondary" onClick={onCerrarDiagnostico}>Cerrar</SESButton>
          </div>
        )}
      </div>
    </SESSection>
  )
}
