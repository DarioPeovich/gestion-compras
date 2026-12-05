import { randomBytes } from 'node:crypto'

import { temporizacionReservaDocumento } from '../config/reservaDocumentoConfig.js'
import { crearAlmacenReservasPg, tomarReservaEnTransaccionPg } from './almacenReservasDocumentoPg.js'
import { validarDocumentoId } from './documentosComprasService.js'

// Reserva exclusiva de trabajo por factura (la base ya es de la empresa).
//
// Una fila por documento. Cada operación es una transacción serializada por documento (en PostgreSQL: advisory lock transaccional) que
// lee la fila, decide con el tiempo DEL SERVIDOR y la escribe; así dos adquisiciones simultáneas nunca producen dos reservas.
// El token es el secreto de la reserva; la instancia de pestaña impide que un token copiado habilite una segunda pestaña.
// La reserva vence tras un período de inactividad (30 min por omisión) y cada actividad real del operador la renueva.
//
// Una operación iniciada bajo una reserva que luego venció no puede afectar el trabajo del nuevo operador: antes de sus efectos
// definitivos usa `conReservaVigente`, que valida la propiedad DENTRO de la misma sección serializada en la que ejecuta el efecto.
//
// Códigos 409 estables (el cliente los traduce a «factura en uso» / «reserva vencida»):
//   FACTURA_EN_USO          otra reserva vigente impide adquirir.
//   RESERVA_REQUERIDA       mutación sin token cuando la exigencia está activada.
//   RESERVA_VENCIDA         el token ya no es vigente (venció, se liberó o no existe).
//   RESERVA_INVALIDA        el token es ajeno, reemplazado o de otra instancia.

export class ReservaDocumentoError extends Error {
  constructor(mensaje, codigo, { status = 409, detalle = null } = {}) {
    super(mensaje)
    this.name = 'ReservaDocumentoError'
    this.status = status
    this.code = codigo
    this.detalle = detalle
  }
}

const TOKEN_VALIDO = /^[A-Za-z0-9_-]{16,64}$/
const INSTANCIA_VALIDA = /^[A-Za-z0-9_-]{8,64}$/
const nuevoTokenAleatorio = () => randomBytes(24).toString('base64url')

const exigirInstancia = (instanciaId) => {
  if (typeof instanciaId !== 'string' || !INSTANCIA_VALIDA.test(instanciaId)) {
    throw new ReservaDocumentoError('«instanciaId» no es válido', 'RESERVA_INSTANCIA_INVALIDA', { status: 400 })
  }
  return instanciaId
}
const tokenOpcional = (token) => (typeof token === 'string' && TOKEN_VALIDO.test(token) ? token : null)

export const crearReservaTrabajoDocumentoService = ({
  obtenerAlmacen = crearAlmacenReservasPg,
  tomarEnTransaccion = tomarReservaEnTransaccionPg,
  temporizacion = temporizacionReservaDocumento,
  nuevoToken = nuevoTokenAleatorio,
} = {}) => {
  const detalleTitular = (fila) => ({ titular: { login: fila.login }, adquiridaEn: fila.adquiridaEn.toISOString(), venceEn: fila.venceEn.toISOString() })
  const vigente = (fila, ahora) => fila.venceEn.getTime() > ahora.getTime()

  const vista = (fila) => ({
    token: fila.token,
    instanciaId: fila.instanciaId,
    titular: { login: fila.login },
    adquiridaEn: fila.adquiridaEn.toISOString(),
    venceEn: fila.venceEn.toISOString(),
    version: fila.version,
    vencimientoMs: temporizacion().vencimientoMs,
  })

  const conFila = async ({ db, documentoId }, operacion) => {
    const id = validarDocumentoId(documentoId)
    return obtenerAlmacen(db).transaccion(id, async (tx) => operacion({ tx, ahora: await tx.ahora(), fila: await tx.leer(), id }))
  }

  // El token debe ser la reserva VIGENTE de esta factura y de esta instancia de pestaña (ambos obligatorios).
  const validarTitular = ({ fila, ahora, token, instanciaId }) => {
    if (tokenOpcional(token) == null) throw new ReservaDocumentoError('La operación requiere la reserva de la factura', 'RESERVA_REQUERIDA')
    exigirInstancia(instanciaId)
    if (fila == null) throw new ReservaDocumentoError('La reserva de la factura venció o fue liberada', 'RESERVA_VENCIDA')
    if (fila.token !== token || fila.instanciaId !== instanciaId) {
      throw new ReservaDocumentoError('La factura está reservada por otra sesión: la reserva anterior ya no es válida', 'RESERVA_INVALIDA', { detalle: detalleTitular(fila) })
    }
    if (!vigente(fila, ahora)) throw new ReservaDocumentoError('La reserva de la factura venció', 'RESERVA_VENCIDA')
    return fila
  }

  return {
    // Adquiere la reserva o reanuda la propia (mismo token e instancia). Un competidor recibe 409 FACTURA_EN_USO con el titular y el momento de adquisición.
    adquirir: async ({ db, empresaId, documentoId, usuarioId, login, instanciaId, token = null }) => {
      const instancia = exigirInstancia(instanciaId)
      if (typeof usuarioId !== 'string' || usuarioId === '' || typeof login !== 'string' || login === '') {
        throw new ReservaDocumentoError('No se pudo identificar al operador', 'RESERVA_SIN_USUARIO', { status: 401 })
      }
      return conFila({ db, empresaId, documentoId }, async ({ tx, ahora, fila, id }) => {
        const titularPropio = fila != null && tokenOpcional(token) != null && fila.token === token && fila.instanciaId === instancia
        if (fila != null && !titularPropio && vigente(fila, ahora)) {
          throw new ReservaDocumentoError('La factura está en uso por otra sesión', 'FACTURA_EN_USO', { detalle: detalleTitular(fila) })
        }
        // Reanudar una reserva vigente conserva su token. Una propia vencida, o la de otro ya vencido, se reemplaza por una nueva: el token anterior deja de valer.
        const reanuda = titularPropio && vigente(fila, ahora)
        const nueva = {
          documentoId: id,
          token: reanuda ? fila.token : nuevoToken(),
          instanciaId: instancia,
          usuarioId,
          login,
          adquiridaEn: reanuda ? fila.adquiridaEn : ahora,
          renovadaEn: ahora,
          venceEn: new Date(ahora.getTime() + temporizacion().vencimientoMs),
          version: fila == null ? 1 : fila.version + 1,
        }
        await tx.guardar(nueva)
        return vista(nueva)
      })
    },

    // Renueva con tiempo del servidor. Con token vencido, reemplazado, ajeno o de otra instancia responde 409 y no extiende nada.
    renovar: ({ db, empresaId, documentoId, token, instanciaId }) => conFila({ db, empresaId, documentoId }, async ({ tx, ahora, fila }) => {
      validarTitular({ fila, ahora, token, instanciaId })
      const renovada = { ...fila, renovadaEn: ahora, venceEn: new Date(ahora.getTime() + temporizacion().vencimientoMs), version: fila.version + 1 }
      await tx.guardar(renovada)
      return vista(renovada)
    }),

    // Liberación idempotente (cancelación definitiva o fin de la registración). Exige token e instancia: un token con otra instancia no libera.
    liberar: ({ db, empresaId, documentoId, token, instanciaId }) => conFila({ db, empresaId, documentoId }, async ({ tx, fila }) => {
      const instancia = exigirInstancia(instanciaId)
      if (fila == null || tokenOpcional(token) == null || fila.token !== token) return { liberada: false }
      if (fila.instanciaId !== instancia) throw new ReservaDocumentoError('La reserva pertenece a otra instancia de la sesión', 'RESERVA_INVALIDA', { detalle: detalleTitular(fila) })
      await tx.borrar()
      return { liberada: true }
    }),

    // Estado público mínimo (bandeja): quién la tiene y desde cuándo. No entrega token ni instancia.
    estado: ({ db, empresaId, documentoId }) => conFila({ db, empresaId, documentoId }, async ({ ahora, fila }) => (
      fila != null && vigente(fila, ahora)
        ? { reservada: true, titular: { login: fila.login }, adquiridaEn: fila.adquiridaEn.toISOString(), venceEn: fila.venceEn.toISOString() }
        : { reservada: false, titular: null, adquiridaEn: null, venceEn: null }
    )),

    // Para el middleware: el token debe ser la reserva vigente de esta factura. No renueva.
    validar: ({ db, empresaId, documentoId, token, instanciaId }) => conFila({ db, empresaId, documentoId }, async ({ fila, ahora }) => {
      const valida = validarTitular({ fila, ahora, token, instanciaId })
      return { documentoId: valida.documentoId, usuarioId: valida.usuarioId, login: valida.login, instanciaId: valida.instanciaId, venceEn: valida.venceEn.toISOString() }
    }),

    // Para una operación que ya corre en SU PROPIA transacción (la registración): toma el advisory lock de la reserva DENTRO de esa transacción, valida
    // que el token siga siendo la reserva vigente y propia, y devuelve `liberar` (borra la fila dentro de la misma transacción). El lock se retiene hasta el
    // COMMIT o ROLLBACK: mientras la operación no termina nadie puede adquirir ni reemplazar la reserva, y si se revierte, la reserva se conserva.
    // Si la reserva se perdió lanza ReservaDocumentoError y la operación no debe continuar.
    protegerEnTransaccion: async ({ tx, documentoId, token, instanciaId }) => {
      const id = validarDocumentoId(documentoId)
      const primitivas = await tomarEnTransaccion(tx, id)
      validarTitular({ fila: await primitivas.leer(), ahora: await primitivas.ahora(), token, instanciaId })
      return { liberar: () => primitivas.borrar() }
    },

    // Ejecuta `operacion` (el efecto definitivo de una operación de larga duración) sólo si el token sigue siendo la reserva vigente, y lo hace
    // dentro de la misma sección serializada por documento: mientras corre, nadie puede adquirir la factura, de modo que no hay carrera entre la
    // validación final de propiedad y la persistencia. Si la reserva se perdió, lanza ReservaDocumentoError y `operacion` NO se ejecuta.
    // `operacion` debe ser breve (la sección retiene una transacción de la base): sólo la escritura final, nunca la espera a un tercero.
    // Contrato: `operacion({ tx })` recibe el cliente de la transacción que posee el advisory lock y validó la reserva; una escritura protegida debe
    // usarlo y no el Prisma exterior. Los llamadores que no lo necesitan pueden ignorarlo.
    conReservaVigente: ({ db, empresaId, documentoId, token, instanciaId }, operacion) => conFila({ db, empresaId, documentoId }, async ({ tx: primitivas, fila, ahora }) => {
      validarTitular({ fila, ahora, token, instanciaId })
      return operacion({ tx: primitivas.cliente })
    }),
  }
}

export const reservaTrabajoDocumentoService = crearReservaTrabajoDocumentoService()
