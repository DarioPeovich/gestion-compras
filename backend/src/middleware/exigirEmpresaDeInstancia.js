import prismaGlobal from '../config/prismaGlobal.js'
import { CODIGO_INSTANCIA_INCORRECTA } from './autenticarRequest.js'

// Operaciones del Supervisor sobre UNA empresa (parámetros y mantenimiento): sólo en la instancia a la que la empresa está asignada
// (documento 10, sección 20.8). Una instancia ajena no abre su base, no registra la petición ni confirma que esté lista para mantenimiento:
// el registro de peticiones en curso es de cada proceso. Va antes de cualquier otra lectura de la empresa. Sin SES_INSTANCIA_ID no hace nada.
// Una empresa inexistente o un identificador inválido siguen su camino habitual (404).
export const esDeOtraInstancia = (empresa, env = process.env) => Boolean(env.SES_INSTANCIA_ID) && empresa.instanciaId !== env.SES_INSTANCIA_ID
export const responderInstanciaIncorrecta = (res) => res.status(403).json({ ok: false, code: CODIGO_INSTANCIA_INCORRECTA, error: 'La empresa no está asignada a esta instancia de SES' })

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const crearExigirEmpresaDeInstancia = ({ db = prismaGlobal, env = process.env } = {}) => async (req, res, next) => {
  try {
    const empresaId = req.params.empresaId
    if (!env.SES_INSTANCIA_ID || typeof empresaId !== 'string' || !UUID.test(empresaId)) return next()
    const empresa = await db.sesEmpresa.findUnique({ where: { id: empresaId }, select: { instanciaId: true } })
    if (empresa && esDeOtraInstancia(empresa, env)) return responderInstanciaIncorrecta(res)
    next()
  } catch (error) {
    next(error)
  }
}

export default crearExigirEmpresaDeInstancia()
