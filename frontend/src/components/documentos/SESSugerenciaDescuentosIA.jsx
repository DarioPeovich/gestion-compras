import { useState } from 'react'

import SESButton from '../ui/actions/SESButton.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import {
  MENSAJE_INTERPRETACION_DESCUENTOS_NO_VIGENTE,
  descripcionReglaPrecio,
  importeEconomicoVisible,
} from './revisionDocumentoComprasState.js'
import { MENSAJE_SUGERENCIA_OBSOLETA } from './sugerenciaContextualFlujo.js'
import { resumirInterpretacionConfirmada, resumirSugerencia } from './sugerenciaContextualVista.js'

const costoVisible = (valor) => {
  const numero = Number(valor)
  return Number.isFinite(numero)
    ? numero.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 6 })
    : '—'
}

const ETIQUETAS_ESTADO = {
  APLICABLE: 'Aplicable',
  PARCIAL: 'Parcial',
  NO_APLICABLE: 'No aplicable',
}

function ListaDiagnosticos({ titulo, items, variante }) {
  if (!items?.length) return null
  const clases = variante === 'bloqueo'
    ? 'border-red-200 bg-red-50 text-red-900'
    : 'border-amber-200 bg-amber-50 text-amber-900'
  return (
    <div className={`rounded-lg border p-3 text-sm ${clases}`}>
      <p className="font-medium">{titulo}</p>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        {items.map((item, indice) => (
          <li key={`${item.codigo}-${indice}`}>
            {item.mensaje}
            {item.renglones?.length > 0 && ` (renglones ${item.renglones.join(', ')})`}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Descuentos({ descuentos }) {
  return (
    <ul className="space-y-0.5">
      {descuentos.map((descuento) => (
        <li key={descuento.numeroLinea}>
          Renglón {descuento.numeroLinea}
          {descuento.descripcion ? ` — ${descuento.descripcion}` : ''}
          {' · '}
          <span className="font-medium">{importeEconomicoVisible(descuento.importe)}</span>
        </li>
      ))}
    </ul>
  )
}

// Panel de revisión de la asistencia contextual. Sólo presenta y delega: aplicar y descartar son
// acciones del estado que ejecuta el hook; acá no se reconstruyen asociaciones, reglas ni costos.
export default function SESSugerenciaDescuentosIA({
  datos,
  sugerencia = null,
  interfaz,
  errorAplicar = null,
  advertenciasAplicadas = [],
  puedeAnalizar,
  iaHabilitada = true,
  onAnalizar,
  onAplicar,
  onDescartar,
  onCerrarDiagnostico,
  onDescartarConfirmada,
}) {
  const [confirmandoDescarte, setConfirmandoDescarte] = useState(false)
  const confirmada = resumirInterpretacionConfirmada(datos)
  const noVigente = confirmada != null && !confirmada.vigente
  const diagnostico = interfaz.diagnostico
  const filasSugerencia = sugerencia ? resumirSugerencia({ sugerencia, datos }) : []
  const filasDiagnostico = diagnostico ? resumirSugerencia({ sugerencia: diagnostico, datos }) : []
  const solicitando = interfaz.solicitando

  return (
    <SESSection
      variant="executive"
      title="Descuentos comerciales asociados"
      subtitle="La IA sugiere qué renglones negativos pertenecen a cada artículo; SES verifica y calcula los costos. Nada se aplica hasta que lo confirmes."
    >
      <div className="mx-auto max-w-4xl space-y-4">
        {confirmada && (
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium text-slate-900">Interpretación confirmada</p>
              <SESBadge variant={noVigente ? 'danger' : 'success'}>
                {noVigente ? 'No vigente' : 'Vigente'}
              </SESBadge>
            </div>
            {noVigente && (
              <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-900" role="alert">
                {MENSAJE_INTERPRETACION_DESCUENTOS_NO_VIGENTE}
              </p>
            )}
            <ListaDiagnosticos
              titulo="Advertencias observadas durante el análisis"
              items={advertenciasAplicadas}
              variante="advertencia"
            />
            <ul className="space-y-2">
              {confirmada.grupos.map((grupo) => (
                <li key={grupo.articuloNumeroLinea} className="rounded border border-slate-200 bg-white p-3">
                  <p>
                    <span className="font-medium">Artículo (renglón {grupo.articuloNumeroLinea})</span>
                    {grupo.articuloDescripcion ? ` — ${grupo.articuloDescripcion}` : ''}
                    {' · '}
                    <SESBadge variant={grupo.valido ? 'success' : 'danger'} size="sm">
                      {grupo.valido ? 'Vigente' : 'Obsoleta'}
                    </SESBadge>
                  </p>
                  <Descuentos descuentos={grupo.descuentos} />
                </li>
              ))}
            </ul>
            <SESButton variant="secondary" onClick={() => setConfirmandoDescarte(true)}>
              Descartar interpretación
            </SESButton>
          </div>
        )}

        {iaHabilitada && !sugerencia && !diagnostico && (
          <div className="space-y-2">
            <SESButton
              variant="primary"
              disabled={solicitando || !puedeAnalizar}
              onClick={onAnalizar}
            >
              {solicitando ? 'Analizando…' : 'Analizar descuentos con IA'}
            </SESButton>
            {solicitando && (
              <p className="text-sm text-slate-600" role="status">
                El análisis puede demorar uno o más minutos. No cambies los datos mientras espera.
              </p>
            )}
            {!puedeAnalizar && !solicitando && (
              <p className="text-sm text-slate-600">
                Confirmá primero el proveedor, los artículos y las cantidades SES para poder analizar.
              </p>
            )}
            {confirmada && !noVigente && (
              <p className="text-sm text-slate-600">
                Un nuevo análisis no modifica la interpretación confirmada: sólo se reemplaza si
                aplicás otra propuesta o la descartás.
              </p>
            )}
          </div>
        )}

        {interfaz.error && (
          <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900" role="alert">
            {interfaz.error}
          </p>
        )}
        {interfaz.obsoleta && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">
            {MENSAJE_SUGERENCIA_OBSOLETA}
          </p>
        )}
        {errorAplicar && (
          <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900" role="alert">
            {errorAplicar}
          </p>
        )}

        {sugerencia && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium text-slate-900">Interpretación sugerida</p>
              <SESBadge variant="info">Propuesta · sin aplicar</SESBadge>
            </div>

            <section className="space-y-2 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm">
              <p className="font-medium text-blue-900">Interpretación propuesta por la IA</p>
              <ul className="space-y-2">
                {filasSugerencia.map((fila) => (
                  <li key={fila.articuloNumeroLinea} className="rounded border border-blue-100 bg-white p-3">
                    <p>
                      <span className="font-medium">Artículo (renglón {fila.articuloNumeroLinea})</span>
                      {fila.articuloDescripcion ? ` — ${fila.articuloDescripcion}` : ''}
                    </p>
                    <p className="mt-1 text-slate-600">Descuentos asociados:</p>
                    <Descuentos descuentos={fila.descuentos} />
                  </li>
                ))}
              </ul>
            </section>

            <section className="space-y-1 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm">
              <p className="font-medium text-emerald-900">Verificado por SES</p>
              <ul className="list-disc space-y-0.5 pl-5 text-emerald-900">
                <li>Cada renglón del documento queda asignado una sola vez.</li>
                <li>Los renglones son descuentos negativos con la misma alícuota de IVA que su artículo.</li>
                <li>Los importes se reconstruyen con aritmética decimal exacta.</li>
                <li>Regla de Precio de costo: {descripcionReglaPrecio(sugerencia.reglaPrecioCosto)}</li>
              </ul>
            </section>

            <section className="space-y-2 rounded-lg border border-slate-200 bg-white p-4 text-sm">
              <p className="font-medium text-slate-900">Resultado calculado por SES</p>
              <table className="w-full text-left">
                <thead>
                  <tr className="text-slate-600">
                    <th className="py-1 pr-3 font-medium">Artículo</th>
                    <th className="py-1 pr-3 text-right font-medium">Neto con descuento</th>
                    <th className="py-1 text-right font-medium">Costo unitario SES</th>
                  </tr>
                </thead>
                <tbody>
                  {filasSugerencia.map((fila) => (
                    <tr key={fila.articuloNumeroLinea} className="border-t border-slate-100">
                      <td className="py-1 pr-3">Renglón {fila.articuloNumeroLinea}</td>
                      <td className="py-1 pr-3 text-right">{importeEconomicoVisible(fila.netoDerivado)}</td>
                      <td className="py-1 text-right font-medium">{costoVisible(fila.costoUnitarioSes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <ListaDiagnosticos titulo="Advertencias" items={sugerencia.advertencias} variante="advertencia" />

            <div className="flex flex-wrap gap-3">
              <SESButton variant="primary" onClick={onAplicar}>Aplicar propuesta</SESButton>
              <SESButton variant="secondary" onClick={onDescartar}>Descartar</SESButton>
            </div>
          </div>
        )}

        {diagnostico && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium text-slate-900">Análisis de la IA</p>
              <SESBadge variant="warning">{ETIQUETAS_ESTADO[diagnostico.estado] ?? diagnostico.estado}</SESBadge>
            </div>
            <p className="text-sm text-slate-700">
              SES no pudo verificar la propuesta por completo, por lo que no se puede aplicar.
            </p>
            {filasDiagnostico.length > 0 && (
              <ul className="space-y-2 text-sm">
                {filasDiagnostico.map((fila) => (
                  <li key={fila.articuloNumeroLinea} className="rounded border border-slate-200 bg-white p-3">
                    <p>
                      <span className="font-medium">Artículo (renglón {fila.articuloNumeroLinea})</span>
                      {' · '}
                      <SESBadge variant={fila.verificadaPorSes ? 'success' : 'danger'} size="sm">
                        {fila.verificadaPorSes ? 'Verificada' : 'No verificada'}
                      </SESBadge>
                    </p>
                    <Descuentos descuentos={fila.descuentos} />
                  </li>
                ))}
              </ul>
            )}
            <ListaDiagnosticos titulo="Motivos que impiden aplicar" items={diagnostico.bloqueos} variante="bloqueo" />
            <ListaDiagnosticos titulo="Advertencias" items={diagnostico.advertencias} variante="advertencia" />
            <SESButton variant="secondary" onClick={onCerrarDiagnostico}>Cerrar</SESButton>
          </div>
        )}
      </div>

      <SESConfirmDialog
        open={confirmandoDescarte}
        title="Descartar interpretación confirmada"
        message="Se quitarán las asociaciones confirmadas y la regla de Precio de costo que las usa. Tendrás que volver a analizar o elegir una nueva regla."
        confirmLabel="Descartar interpretación"
        cancelLabel="Conservar"
        confirmVariant="danger"
        onConfirm={() => {
          setConfirmandoDescarte(false)
          onDescartarConfirmada()
        }}
        onCancel={() => setConfirmandoDescarte(false)}
      />
    </SESSection>
  )
}
