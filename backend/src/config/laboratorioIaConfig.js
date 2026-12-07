import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Laboratorio IA (experimental, sólo lectura). Sólo existe fuera de producción y con SES_LABORATORIO_IA_HABILITADO=true:
// si falta alguna de las dos condiciones, sus endpoints responden 404 como si no existieran.

// ESTABLE y PILOTO se ejecutan con NODE_ENV=production: ahí ninguna bandera habilita nada experimental.
export const entornoProductivo = (env = process.env) => env.NODE_ENV === 'production'

export const ENV_LABORATORIO_IA_HABILITADO = 'SES_LABORATORIO_IA_HABILITADO'

export const laboratorioIaHabilitado = (env = process.env) => !entornoProductivo(env) && env[ENV_LABORATORIO_IA_HABILITADO] === 'true'

// Etapa 2: la consulta REAL a OpenAI tiene su propia bandera, también apagada por omisión. Con el
// laboratorio habilitado y esta bandera apagada se puede revisar la entrada, pero no consultar.
// Sin el laboratorio habilitado, esta bandera no produce ningún efecto.
export const ENV_LABORATORIO_IA_CONSULTA_HABILITADA = 'SES_LABORATORIO_IA_CONSULTA_HABILITADA'

export const consultaLaboratorioIaHabilitada = (env = process.env) => laboratorioIaHabilitado(env) && env[ENV_LABORATORIO_IA_CONSULTA_HABILITADA] === 'true'

// Review V2 (revisión manual alternativa, experimental): disponible fuera de producción, sin depender de las banderas del laboratorio.
export const reviewV2Habilitada = (env = process.env) => !entornoProductivo(env)

// Costo estimado (opcional): precios en USD por millón de tokens. Sin ambos valores válidos, el costo
// no se estima (null); nunca se inventa.
export const ENV_LABORATORIO_IA_PRECIO_ENTRADA = 'SES_LABORATORIO_IA_USD_MILLON_TOKENS_ENTRADA'
export const ENV_LABORATORIO_IA_PRECIO_SALIDA = 'SES_LABORATORIO_IA_USD_MILLON_TOKENS_SALIDA'

const precio = (valor) => {
  const numero = Number(valor)
  return typeof valor === 'string' && valor.trim() !== '' && Number.isFinite(numero) && numero >= 0 ? numero : null
}

export const preciosLaboratorioIa = (env = process.env) => {
  const entrada = precio(env[ENV_LABORATORIO_IA_PRECIO_ENTRADA])
  const salida = precio(env[ENV_LABORATORIO_IA_PRECIO_SALIDA])
  return entrada == null || salida == null ? null : { entrada, salida }
}

// Laboratorio 2: la tarifa depende del modelo, así que se configura por modelo (nunca se supone una tarifa global ni cero).
// SES_LAB2_USD_MILLON_TOKENS_ENTRADA_<MODELO> y SES_LAB2_USD_MILLON_TOKENS_SALIDA_<MODELO>, con <MODELO> en mayúsculas y los
// caracteres no alfanuméricos como «_» (gpt-6-astra → GPT_6_ASTRA). Sin las dos variables no hay costo estimado.
export const sufijoTarifaLaboratorio2 = (modelo) => String(modelo).toUpperCase().replace(/[^A-Z0-9]+/g, '_')
export const preciosLaboratorio2 = (modelo, env = process.env) => {
  const sufijo = sufijoTarifaLaboratorio2(modelo)
  const entrada = precio(env[`SES_LAB2_USD_MILLON_TOKENS_ENTRADA_${sufijo}`])
  const salida = precio(env[`SES_LAB2_USD_MILLON_TOKENS_SALIDA_${sufijo}`])
  return entrada == null || salida == null ? null : { entrada, salida }
}

// Resultados experimentales: un archivo JSON por ejecución, fuera de PostgreSQL. Directorio absoluto
// en SES_LAB_RESULTADOS_DIR o, sin ella, ~/.ses-compras/laboratorio-ia. Nunca dentro del repositorio ni
// del almacenamiento operativo de documentos (SES_DOCUMENT_STORAGE_ROOT).
export const ENV_LABORATORIO_IA_RESULTADOS_DIR = 'SES_LAB_RESULTADOS_DIR'
const REPOSITORIO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

const contiene = (base, ruta) => {
  const relativa = relative(resolve(base), resolve(ruta))
  return relativa === '' || (!relativa.startsWith('..') && !isAbsolute(relativa))
}

export class ConfiguracionLaboratorioIaError extends Error {
  constructor(mensaje) {
    super(mensaje)
    this.name = 'ConfiguracionLaboratorioIaError'
    this.status = 500
  }
}

export const directorioResultadosLaboratorioIa = (env = process.env) => {
  const configurado = env[ENV_LABORATORIO_IA_RESULTADOS_DIR]?.trim()
  const directorio = configurado ? configurado : join(homedir(), '.ses-compras', 'laboratorio-ia')
  if (!isAbsolute(directorio)) throw new ConfiguracionLaboratorioIaError(`${ENV_LABORATORIO_IA_RESULTADOS_DIR} debe ser una ruta absoluta`)
  const almacenamiento = env.SES_DOCUMENT_STORAGE_ROOT?.trim()
  if (contiene(REPOSITORIO, directorio) || (almacenamiento && (contiene(almacenamiento, directorio) || contiene(directorio, almacenamiento)))) {
    throw new ConfiguracionLaboratorioIaError('Los resultados del laboratorio deben estar fuera del repositorio y del almacenamiento de documentos')
  }
  return resolve(directorio)
}
