import { reservaDocumentoExigida } from '../config/reservaDocumentoConfig.js'
import { ReservaDocumentoError, reservaTrabajoDocumentoService } from '../services/reservaTrabajoDocumentoService.js'

// Guard común de reserva de trabajo para las mutaciones de una factura. Se coloca en CADA ruta mutante que lleve el ID del documento, para que
// ninguna ruta (nueva o histórica) sea un bypass. No edita ninguna pantalla: el token viaja en cabeceras.
//
//   X-Reserva-Token      token de la reserva vigente.
//   X-Reserva-Instancia  instancia de pestaña que la adquirió (un token copiado no autoriza a otra instancia).
//
// Con token: siempre se valida (vencido, reemplazado o ajeno → 409 con código estable). Sin token: 409 RESERVA_REQUERIDA sólo si la exigencia
// está activada (SES_RESERVA_DOCUMENTO_EXIGIDA=true); si no, la mutación sigue como hasta ahora (las pantallas originales aún no reservan).
//
// Esta validación ocurre al ENTRAR la petición. Las operaciones largas (consulta a Terra, registración) revalidan la propiedad antes de sus
// efectos definitivos con `servicio.conReservaVigente` / `servicio.validar`, porque la reserva puede vencer mientras tanto.
export const CABECERA_RESERVA_TOKEN = 'x-reserva-token'
export const CABECERA_RESERVA_INSTANCIA = 'x-reserva-instancia'

const unico = (valor) => (Array.isArray(valor) ? valor[0] : valor)

export const crearExigirReservaDocumento = ({
  servicio = reservaTrabajoDocumentoService,
  exigida = reservaDocumentoExigida,
  obtenerDocumentoId = (req) => req.params?.id,
} = {}) => async (req, res, next) => {
  try {
    const documentoId = obtenerDocumentoId(req)
    // Mutación ajena a un documento (p. ej. alta manual de un comprobante): la reserva no aplica.
    if (documentoId == null || documentoId === '') return next()
    const token = unico(req.headers?.[CABECERA_RESERVA_TOKEN])
    const instanciaId = unico(req.headers?.[CABECERA_RESERVA_INSTANCIA])
    if (token == null || token === '') {
      if (exigida()) throw new ReservaDocumentoError('La operación requiere la reserva de la factura', 'RESERVA_REQUERIDA')
      return next()
    }
    req.reservaDocumento = {
      ...(await servicio.validar({ db: req.prismaEmpresa, empresaId: req.contextoEmpresa?.empresaId, documentoId, token, instanciaId: instanciaId ?? null })),
      token,
    }
    return next()
  } catch (error) {
    return next(error)
  }
}

// Cobertura transversal SIN editar cada ruta: se monta una vez por router (`router.use('/:id', ...)`) y alcanza a toda mutación (POST, PUT, PATCH,
// DELETE) cuyo segmento sea el ID de un documento, incluidas las rutas que se agreguen después. Las lecturas (GET) y los segmentos que no son un
// UUID (p. ej. /captura-movil o /evaluar-cantidad, que no pertenecen a una factura existente) pasan sin reserva.
const METODOS_DE_LECTURA = new Set(['GET', 'HEAD', 'OPTIONS'])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const soloEnMutaciones = (middleware, { requiereUuidEnRuta = true } = {}) => (req, res, next) => (
  METODOS_DE_LECTURA.has(String(req.method).toUpperCase()) || (requiereUuidEnRuta && !UUID.test(String(req.params?.id ?? '')))
    ? next()
    : middleware(req, res, next)
)
export const crearExigirReservaEnMutaciones = (opciones) => soloEnMutaciones(crearExigirReservaDocumento(opciones))

// Para POST /comprobantes/registrar: sólo exige la reserva cuando el alta proviene de un documento (transporta su documento_id).
export const exigirReservaDocumentoDeCuerpo = soloEnMutaciones(crearExigirReservaDocumento({
  obtenerDocumentoId: (req) => req.body?.documento_id,
  exigida: (...args) => reservaDocumentoExigida(...args),
}), { requiereUuidEnRuta: false })

export const exigirReservaEnMutaciones = crearExigirReservaEnMutaciones()

const exigirReservaDocumento = crearExigirReservaDocumento()
export default exigirReservaDocumento
