import { CLAVE_OCR_HABILITADO, ParametrosError } from '../domain/parametros/catalogoParametros.js'
import { crearServicioParametros } from '../services/parametrosEmpresaService.js'

// Habilitación del OCR por empresa (Etapa 3.2). Barrera efectiva del backend para todo el circuito operativo de OCR: se coloca justo después de
// resolverPrismaEmpresa y lee el parámetro `ocr.habilitado` de la base de la empresa en cada petición (sin caché).
//
//   - Habilitado (true): sigue la cadena sin cambios.
//   - Deshabilitado (false): 403 OCR_DESHABILITADO.
//   - Imposible de determinar (parámetro ausente o inválido, tabla inexistente, base caída): 503 OCR_NO_VERIFICABLE (fail-closed; nunca se
//     asume habilitado).
//
// No borra ni modifica documentos, estados ni reservas: sólo impide la operación.
export const CODIGOS_OCR = Object.freeze({
  DESHABILITADO: 'OCR_DESHABILITADO',
  NO_VERIFICABLE: 'OCR_NO_VERIFICABLE',
})

export const crearExigirOcrHabilitado = ({
  crearServicio = (db) => crearServicioParametros({ db }),
  registrar = (evento) => console.error('[ocr]', evento),
} = {}) => async (req, res, next) => {
  let habilitado
  try {
    habilitado = await crearServicio(req.prismaEmpresa).obtener(CLAVE_OCR_HABILITADO)
  } catch (error) {
    registrar({ evento: 'OCR_NO_VERIFICABLE', codigo: error instanceof ParametrosError ? error.code : 'ERROR_DE_LECTURA', detalle: String(error?.message ?? error) })
    return next(new ParametrosError(CODIGOS_OCR.NO_VERIFICABLE, 'No fue posible verificar si el OCR está habilitado para la empresa. El acceso se bloquea hasta poder verificarlo.', 503))
  }
  if (habilitado !== true) {
    return next(new ParametrosError(CODIGOS_OCR.DESHABILITADO, 'El OCR no está habilitado para esta empresa.', 403))
  }
  return next()
}

// Variante para los routers que comparten rutas operativas con un laboratorio experimental: sólo las rutas indicadas por `esOperativa` quedan
// sujetas al parámetro; el resto (experimental) conserva exclusivamente su propia bandera.
export const exigirOcrSoloSi = (esOperativa, opciones) => {
  const exigir = crearExigirOcrHabilitado(opciones)
  return (req, res, next) => (esOperativa(req) ? exigir(req, res, next) : next())
}

// Registrar un comprobante desde un documento OCR (documento_id informado) pertenece al circuito OCR; el alta manual (sin documento_id) no.
// El criterio coincide con el del controlador de registro (`documento_id == null` es alta manual).
export const exigirOcrEnRegistroConDocumento = (opciones) => exigirOcrSoloSi((req) => req.body?.documento_id != null, opciones)

export default crearExigirOcrHabilitado()
