// Cierre ordenado de la admisión de SES Central durante su actualización (documento 10, sección 21.9, 6D.3).
// Nadie puede cerrarla desde fuera: sólo la propia operación de actualización del ejecutor la cierra (`cerrar`), y SES Central —que consulta al ejecutor por su
// socket privado, nunca al revés— se entera en su próxima consulta. El cierre tiene vigencia corta y la renueva cada respuesta: si el ejecutor se interrumpe,
// SES Central vuelve a admitir peticiones sola, sin ningún paso manual.
import { ErrorOperacion } from './operaciones.mjs'

const VERSION_INFORMADA = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/

// Lo que informa SES Central en cada consulta: el cierre que aplicó, cuántas peticiones tiene en curso y qué versión ejecuta. Nada más.
const validar = (cuerpo) => {
  const invalido = () => new ErrorOperacion('Pedido no válido.', 400)
  if (Object.keys(cuerpo).sort().join() !== 'cerrada,enCurso,id,version') throw invalido()
  const { id, cerrada, enCurso, version } = cuerpo
  if (!(id === null || (typeof id === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(id)))) throw invalido()
  if (typeof cerrada !== 'boolean') throw invalido()
  if (!Number.isInteger(enCurso) || enCurso < 0 || enCurso > 1_000_000) throw invalido()
  if (!(version === null || (typeof version === 'string' && VERSION_INFORMADA.test(version)))) throw invalido()
  return { id, cerrada, enCurso, version }
}

export const crearAdmision = ({ ahora = Date.now, vigenciaMs = 15_000, esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) => {
  let cierre = null
  let informe = null

  return {
    vigenciaMs,
    ahora,
    // Lo que SES Central consulta (POST /v1/central/admision): informa y recibe si debe tener la admisión cerrada.
    consultar(cuerpo) {
      informe = { ...validar(cuerpo), en: ahora() }
      return cierre ? { cerrada: true, id: cierre.id, vigenciaMs } : { cerrada: false }
    },
    cerrar(id) { cierre = { id, desde: ahora() } },
    abrir() { cierre = null },
    get cerrada() { return cierre !== null },
    // Lo último que informó SES Central y cuándo (para comprobar que la nueva versión se conectó).
    ultimoInforme: () => informe,
    // Espera a que SES Central confirme el cierre y no tenga peticiones admitidas en curso. Si no ocurre en el plazo, devuelve false: la operación se aborta.
    async esperarDrenaje({ plazoMs }) {
      const limite = ahora() + plazoMs
      do {
        if (cierre && informe && informe.en >= cierre.desde && informe.id === cierre.id && informe.cerrada && informe.enCurso === 0) return true
        await esperar(500)
      } while (ahora() < limite)
      return false
    },
    // ¿La última consulta de SES Central confirma, hace muy poco, el cierre de ESTA operación y cero peticiones admitidas en curso? Es la garantía que se exige
    // inmediatamente antes de reemplazar Central: el drenaje de antes no basta si pasó tiempo, si Central dejó de consultar o si se admitió algo después.
    cierreConfirmado({ maximoMs = 3_000 } = {}) {
      return Boolean(cierre && informe && informe.en >= cierre.desde && informe.id === cierre.id && informe.cerrada && informe.enCurso === 0 && ahora() - informe.en <= maximoMs)
    },
    // Espera (poco) una confirmación vigente; false si no llega: se aborta y no se reemplaza Central.
    async esperarCierreConfirmado({ plazoMs, maximoMs = 3_000 }) {
      const limite = ahora() + plazoMs
      do {
        if (this.cierreConfirmado({ maximoMs })) return true
        await esperar(Math.min(250, Math.max(1, plazoMs)))
      } while (ahora() < limite)
      return this.cierreConfirmado({ maximoMs })
    },
    // Espera a que una Central que arrancó después de `desde` informe `version`.
    async esperarConexion({ desde, version, plazoMs }) {
      const limite = ahora() + plazoMs
      do {
        if (informe && informe.en >= desde && informe.version === version) return true
        await esperar(500)
      } while (ahora() < limite)
      return false
    },
  }
}
