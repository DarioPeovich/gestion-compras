// Convención de versiones publicadas, por componente y canal (documento 10, sección 21.9, ajustes de cierre de 6D.3). La clasificación la hace este ejecutor,
// al listar y también al recibir un pedido de instalación: lo que envíe SES Central no alcanza para instalar otra cosa. No interviene en la recuperación,
// que vuelve a la versión que estaba instalada aunque sea anterior a la convención.
//
//   SES Compras   v<mayor>.<menor>.<parche>          de prueba: v<mayor>.<menor>.<parche>-prueba.<n>
//   SES Central   central-v<mayor>.<menor>.<parche>  de prueba: central-v<mayor>.<menor>.<parche>-prueba.<n>
import { ErrorOperacion } from './operaciones.mjs'

const NUMERO = '(0|[1-9]\\d*)'
const patron = (prefijo) => new RegExp(`^${prefijo}${NUMERO}\\.${NUMERO}\\.${NUMERO}(?:-prueba\\.${NUMERO})?$`)

export const COMPONENTES = Object.freeze({
  compras: Object.freeze({ nombre: 'SES Compras', patron: patron('v') }),
  central: Object.freeze({ nombre: 'SES Central', patron: patron('central-v') }),
})

export const CANALES = Object.freeze(['produccion', 'pruebas'])
const MAXIMO_POR_CLASE = 30

// SES_CANAL_VERSIONES, de la configuración del ejecutor. Sin definir: producción. Con otro valor no se busca ni se instala hasta corregirlo.
export const leerCanal = (valor) => {
  const canal = String(valor ?? '').trim() || 'produccion'
  if (!CANALES.includes(canal)) throw new ErrorOperacion(`SES_CANAL_VERSIONES tiene un valor no válido («${canal}»): debe ser «produccion» o «pruebas». Corregirlo en la configuración del ejecutor.`)
  return canal
}

export const describirVersion = (etiqueta) => {
  for (const [componente, { patron: formato }] of Object.entries(COMPONENTES)) {
    const partes = formato.exec(etiqueta)
    if (partes) return { componente, numeros: partes.slice(1, 4).map(Number), prueba: partes[4] === undefined ? null : Number(partes[4]) }
  }
  return null
}

export const tipoDeVersion = (etiqueta) => (describirVersion(etiqueta)?.prueba === null ? 'oficial' : 'prueba')

// De la más nueva a la más vieja por sus números. Con los mismos tres números, la oficial es posterior a sus versiones de prueba.
const compararVersiones = (a, b) => {
  const x = describirVersion(a)
  const y = describirVersion(b)
  for (let i = 0; i < 3; i += 1) if (x.numeros[i] !== y.numeros[i]) return y.numeros[i] - x.numeros[i]
  if (x.prueba === null || y.prueba === null) return (x.prueba === null ? 0 : 1) - (y.prueba === null ? 0 : 1)
  return y.prueba - x.prueba
}

// Las etiquetas que se ofrecen: las de esos componentes que admite el canal. El límite es por componente y por clase, para que muchas versiones de prueba no
// dejen afuera a la última oficial.
export const seleccionarPublicadas = (etiquetas, componentes, canal) => componentes.flatMap((componente) => {
  const propias = etiquetas.filter((e) => describirVersion(e)?.componente === componente).sort(compararVersiones)
  const clases = canal === 'pruebas' ? ['oficial', 'prueba'] : ['oficial']
  return clases.flatMap((tipo) => propias.filter((e) => tipoDeVersion(e) === tipo).slice(0, MAXIMO_POR_CLASE)).sort(compararVersiones)
})

export const exigirVersionAdmitida = (version, componente, canal) => {
  const descripcion = describirVersion(version)
  const { nombre } = COMPONENTES[componente]
  if (!descripcion) throw new ErrorOperacion(`La versión ${version} no es una publicación válida de ${nombre}.`, 400)
  if (descripcion.componente !== componente) throw new ErrorOperacion(`La versión ${version} es de ${COMPONENTES[descripcion.componente].nombre}, no de ${nombre}.`, 400)
  if (canal !== 'pruebas' && descripcion.prueba !== null) throw new ErrorOperacion(`La versión ${version} es de prueba y esta instalación está en el canal de producción.`, 400)
}
