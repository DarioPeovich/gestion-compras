// Habilitación de la ESCRITURA del pie v2 por empresa. La lectura, la validación y el descarte de un
// pie v2 persistido no dependen de esta bandera (R1). Desde R2 el código de escritura existe, pero no
// habilita a ninguna empresa por sí solo: la habilitación efectiva es la lista explícita de
// SES_PIE_V2_EMPRESAS_HABILITADAS.

export const ENV_EMPRESAS_HABILITADAS_PIE_V2 = 'SES_PIE_V2_EMPRESAS_HABILITADAS'

// R2: la escritura v2 está disponible en el código (sigue condicionada por empresa).
export const ESCRITURA_PIE_V2_DISPONIBLE = true

const UUID_EMPRESA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Lista de UUID separados por coma. Ausente, vacía o con cualquier elemento inválido: ninguna empresa
// (falla cerrado), igual que la habilitación de la IA contextual.
export const parsearEmpresasHabilitadasPieV2 = (valor) => {
  if (typeof valor !== 'string' || valor.trim() === '') return new Set()
  const elementos = valor.split(',').map((item) => item.trim())
  if (elementos.some((item) => !UUID_EMPRESA.test(item))) return new Set()
  return new Set(elementos.map((item) => item.toLowerCase()))
}

export const empresaHabilitadaParaPieV2 = (empresaId, env = process.env) => (
  typeof empresaId === 'string' && parsearEmpresasHabilitadasPieV2(env[ENV_EMPRESAS_HABILITADAS_PIE_V2]).has(empresaId.toLowerCase())
)

// Lo que consultan la confirmación v2 y la capacidad de GET /revision.
export const escrituraPieV2Habilitada = (empresaId, env = process.env) => (
  ESCRITURA_PIE_V2_DISPONIBLE && empresaHabilitadaParaPieV2(empresaId, env)
)
