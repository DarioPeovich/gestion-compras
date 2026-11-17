import { obtenerMotorOcr } from '../config/openaiDocumentosConfig.js'
import extraerDocumentoComprasActual, { ExtractorDocumentoComprasError } from './extractorDocumentoCompras.js'
import { crearExtractorDocumentoComprasLiviano } from './extractorDocumentoComprasLiviano.js'

// Selección explícita del OCR operativo (SES_OCR_MOTOR):
//   LIVIANO_TERRA (predeterminado) OCR_LIVIANO_2 con gpt-6.1-terra, razonamiento low.
//   ACTUAL        GPT-5.6 Sol con doble lectura: extractorDocumentoCompras.js, sin cambios; se elige explícitamente con SES_OCR_MOTOR=ACTUAL.
// Se ejecuta exactamente UN motor por documento: nunca se corren ambos ni se pasa de uno a otro automáticamente ante un error.
// Un valor desconocido no se reemplaza en silencio por el predeterminado: la extracción falla con un error de configuración.
export const MOTORES_OCR = Object.freeze({ ACTUAL: 'ACTUAL', LIVIANO_TERRA: 'LIVIANO_TERRA' })

export const crearExtractorSegunMotor = ({
  obtenerMotor = obtenerMotorOcr,
  actual = extraerDocumentoComprasActual,
  liviano = crearExtractorDocumentoComprasLiviano(),
} = {}) => async (argumentos) => {
  const motor = obtenerMotor()
  if (motor === MOTORES_OCR.ACTUAL) return actual(argumentos)
  if (motor === MOTORES_OCR.LIVIANO_TERRA) return liviano(argumentos)
  throw new ExtractorDocumentoComprasError(
    'OCR_MOTOR_INVALIDO',
    `SES_OCR_MOTOR debe ser ${Object.values(MOTORES_OCR).join(' o ')}`,
    503,
  )
}

export default crearExtractorSegunMotor()
