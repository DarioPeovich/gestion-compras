// Período del historial. «Últimos 30 días» y «Todas» aplican al elegirlos; las fechas escritas se aplican con Actualizar.
import SESDatePicker from '../ui/forms/SESDatePicker.jsx'
import SESField from '../ui/forms/SESField.jsx'
import SESSelect from '../ui/forms/SESSelect.jsx'
import { PERIODO_PERSONALIZADO, PERIODOS } from '../comprobantes/listado/listadoComprobantes.js'

const OPCIONES = ['ultimos30', 'todas', PERIODO_PERSONALIZADO].map((id) => PERIODOS.find((p) => p.id === id))

export default function FiltroPeriodo({ periodo, fechas, onPeriodo, onFechas }) {
  return (
    <>
      <SESField label="Período" className="w-48">
        <SESSelect aria-label="Período" value={periodo} onChange={(e) => onPeriodo(e.target.value)}>
          {OPCIONES.map((p) => <option key={p.id} value={p.id}>{p.etiqueta}</option>)}
        </SESSelect>
      </SESField>
      {periodo === PERIODO_PERSONALIZADO && ['desde', 'hasta'].map((campo) => (
        <SESField key={campo} label={campo === 'desde' ? 'Desde' : 'Hasta'}>
          <SESDatePicker
            aria-label={campo === 'desde' ? 'Desde' : 'Hasta'}
            value={fechas[campo]}
            onChange={(e) => onFechas({ ...fechas, [campo]: e.target.value })}
          />
        </SESField>
      ))}
    </>
  )
}
