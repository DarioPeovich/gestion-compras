import { Check } from 'lucide-react'

import { ETAPAS } from './estadoActualizacion.js'

// La secuencia general de la actualización y la etapa en la que está, según el estado real del servidor (documento 10, sección 21.6).
export default function EtapasActualizacion({ actual, completa = false }) {
  // Con la actualización finalizada, las cuatro etapas figuran hechas.
  const indice = completa ? ETAPAS.length : ETAPAS.findIndex((etapa) => etapa.id === actual)
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-2 text-sm" aria-label="Etapas de la actualización">
      {ETAPAS.map((etapa, posicion) => {
        const situacion = posicion < indice ? 'hecha' : posicion === indice ? 'actual' : 'pendiente'
        const circulo = {
          hecha: 'border-emerald-500 bg-emerald-500 text-white',
          actual: 'border-blue-700 bg-blue-700 text-white',
          pendiente: 'border-slate-300 bg-white text-slate-400',
        }[situacion]
        return (
          <li key={etapa.id} aria-current={situacion === 'actual' ? 'step' : undefined} className="flex items-center gap-2">
            <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${circulo}`}>
              {situacion === 'hecha' ? <Check aria-hidden="true" size={14} /> : posicion + 1}
            </span>
            <span className={situacion === 'actual' ? 'font-semibold text-slate-900' : situacion === 'hecha' ? 'text-slate-700' : 'text-slate-400'}>
              <span className="sr-only">{situacion === 'hecha' ? 'Etapa hecha: ' : situacion === 'actual' ? 'Etapa actual: ' : 'Etapa pendiente: '}</span>
              {etapa.nombre}
            </span>
            {posicion < ETAPAS.length - 1 && <span aria-hidden="true" className="mx-1 text-slate-300">›</span>}
          </li>
        )
      })}
    </ol>
  )
}
