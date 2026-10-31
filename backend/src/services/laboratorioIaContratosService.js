import { VERSION_RESPUESTA_INTEGRAL_5_LABORATORIO, descriptorDeVersion } from '../domain/laboratorioIa/contratosLaboratorioIa.js'
import { validarRespuestaLaboratorioIa } from '../domain/laboratorioIa/contratoInterpretacionIntegral.js'

// Laboratorio IA — Etapa 2.2: validación ESTRUCTURAL de una respuesta guardada según el contrato que ella misma declara.
// Reutiliza los validadores existentes: INTEGRAL_1/2/3 (contratoInterpretacionIntegral.js) e INTEGRAL_5
// (contratoIntegral5LaboratorioIa.js, que se carga recién cuando aparece una respuesta INTEGRAL_5 para no crear un ciclo de
// importaciones con el servicio de interpretación). Sólo informa errores: no corrige, completa ni normaliza la respuesta, y no
// la reinterpreta con el contrato de otra versión. No ejecuta fórmulas ni condiciones y no consulta a la IA.

const SIN_RESPUESTA = Object.freeze({ valida: false, errores: ['No hay una respuesta JSON para validar'] })

export const validarRespuestaPorContrato = async (respuesta) => {
  if (respuesta == null || typeof respuesta !== 'object') return { ...SIN_RESPUESTA, errores: [...SIN_RESPUESTA.errores] }
  const descriptor = descriptorDeVersion(respuesta.version)
  if (descriptor == null) return { valida: false, errores: ['/version versión de contrato no admitida'] }
  if (descriptor.version === VERSION_RESPUESTA_INTEGRAL_5_LABORATORIO) {
    const { validarRespuestaIntegral5 } = await import('../../scripts/experimentos/contratoIntegral5LaboratorioIa.js')
    return validarRespuestaIntegral5(respuesta)
  }
  return validarRespuestaLaboratorioIa(respuesta)
}
