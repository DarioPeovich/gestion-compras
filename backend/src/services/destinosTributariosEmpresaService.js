import { rolTributarioSoportadoPorCalculo } from './calculoComprobanteComprasService.js'

// Destinos tributarios de la empresa: la configuración explícita (base de cada empresa) que vincula
// cada destino económico de SES con el tributo y el rol de su catálogo local. Es la única autoridad
// para registrar o proyectar ICL, IDC e impuesto interno: un ID local nunca significa un destino por
// sí mismo, y ningún nombre, descripción, código, posición ni ID conocido se usa para clasificarlo.

export const DESTINOS_TRIBUTARIOS = Object.freeze(['ICL', 'IDC', 'IMP_INTERNO'])

export const CODIGOS_DESTINO_TRIBUTARIO = Object.freeze({
  AUSENTE: 'DESTINOS_TRIBUTARIOS_NO_CONFIGURADOS',
  INCOMPLETO: 'DESTINO_TRIBUTARIO_NO_CONFIGURADO',
  INVALIDO: 'DESTINO_TRIBUTARIO_INVALIDO',
})

const ETIQUETAS_DESTINO = Object.freeze({ ICL: 'ICL', IDC: 'IDC', IMP_INTERNO: 'impuesto interno' })

export class DestinoTributarioEmpresaError extends Error {
  constructor(codigo, message, destinos = []) {
    super(message)
    this.name = 'DestinoTributarioEmpresaError'
    this.codigo = codigo
    this.destinos = destinos
    this.status = 422
  }
}

const idPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0
const listar = (destinos) => destinos.map((destino) => ETIQUETAS_DESTINO[destino]).join(', ')

// Lectura de la configuración de la base empresarial actual (fuera de toda transacción de escritura).
// Una fila con forma inválida es configuración inválida: nunca se descarta en silencio.
export const leerDestinosTributariosEmpresa = async ({ db }) => {
  const filas = await db.compras_tributos_destino_empresa.findMany({
    select: { destino: true, tributo_ses_id: true, tributos_roles_id: true },
  })
  const destinos = new Map()
  for (const fila of filas) {
    if (!DESTINOS_TRIBUTARIOS.includes(fila.destino) || destinos.has(fila.destino)
      || !idPositivo(fila.tributo_ses_id) || !idPositivo(fila.tributos_roles_id)) {
      throw new DestinoTributarioEmpresaError(
        CODIGOS_DESTINO_TRIBUTARIO.INVALIDO,
        'La configuración de destinos tributarios de la empresa no es válida.',
      )
    }
    destinos.set(fila.destino, { tributoSesId: fila.tributo_ses_id, tributosRolesID: fila.tributos_roles_id })
  }
  return destinos
}

// Una entrada configurada sigue vigente sólo si su tributo y su rol existen en el catálogo actual de
// la empresa y el rol puede registrarse en el comprobante.
export const destinoVigenteEnCatalogo = (configuracion, catalogo) => catalogo.tributos.has(configuracion.tributoSesId)
  && catalogo.roles.has(configuracion.tributosRolesID)
  && rolTributarioSoportadoPorCalculo(configuracion.tributosRolesID)

// Destinos con importe no cero que el recorrido necesita registrar o proyectar.
export const destinosTributariosRequeridos = (importesPorDestino) => DESTINOS_TRIBUTARIOS
  .filter((destino) => {
    const importe = Number(importesPorDestino?.[destino] ?? 0)
    return Number.isFinite(importe) && importe !== 0
  })

// Resuelve los destinos requeridos contra la configuración y el catálogo ya cargado (sin red). Sin
// requeridos no exige configuración. Distingue configuración ausente, incompleta e inválida/obsoleta.
export const resolverDestinosTributariosRequeridos = ({ destinos, requeridos, catalogo }) => {
  if (requeridos.length === 0) return new Map()
  const faltantes = requeridos.filter((destino) => !destinos.has(destino))
  if (faltantes.length > 0) {
    throw destinos.size === 0
      ? new DestinoTributarioEmpresaError(
          CODIGOS_DESTINO_TRIBUTARIO.AUSENTE,
          `La empresa no tiene configurados sus destinos tributarios. Configurá ${listar(faltantes)} antes de registrar estos importes.`,
          faltantes,
        )
      : new DestinoTributarioEmpresaError(
          CODIGOS_DESTINO_TRIBUTARIO.INCOMPLETO,
          `Falta configurar el destino tributario de la empresa para ${listar(faltantes)}.`,
          faltantes,
        )
  }
  const obsoletos = requeridos.filter((destino) => !destinoVigenteEnCatalogo(destinos.get(destino), catalogo))
  if (obsoletos.length > 0) {
    throw new DestinoTributarioEmpresaError(
      CODIGOS_DESTINO_TRIBUTARIO.INVALIDO,
      `El destino tributario configurado para ${listar(obsoletos)} no es válido en el catálogo actual de la empresa.`,
      obsoletos,
    )
  }
  return new Map(requeridos.map((destino) => [destino, destinos.get(destino)]))
}

// Contrato de lectura para la precarga: estado de cada destino, validado contra el catálogo actual.
// Nunca falla por un destino mal configurado; el consumidor exige sólo los destinos que necesita.
export const describirDestinosTributariosEmpresa = async ({ db, cargarCatalogo }) => {
  let destinos
  try {
    destinos = await leerDestinosTributariosEmpresa({ db })
  } catch (error) {
    if (!(error instanceof DestinoTributarioEmpresaError)) throw error
    return Object.fromEntries(DESTINOS_TRIBUTARIOS.map((destino) => [destino, { estado: 'INVALIDO' }]))
  }
  let catalogo = null
  if (destinos.size > 0) {
    try {
      catalogo = await cargarCatalogo()
    } catch {
      catalogo = null
    }
  }
  return Object.fromEntries(DESTINOS_TRIBUTARIOS.map((destino) => {
    const configuracion = destinos.get(destino)
    if (!configuracion) return [destino, { estado: 'NO_CONFIGURADO' }]
    if (catalogo == null) return [destino, { estado: 'NO_VERIFICABLE' }]
    return [destino, destinoVigenteEnCatalogo(configuracion, catalogo)
      ? { estado: 'CONFIGURADO', ...configuracion }
      : { estado: 'INVALIDO' }]
  }))
}
