// Lógica pura de la pantalla dinámica de administración de parámetros (sin React): agrupación por sección, conversión de lo que el operador
// escribe al valor tipado que espera el backend y cálculo de los cambios pendientes. El backend vuelve a validar todo: acá sólo se evita enviar
// entradas que no se pueden interpretar y se da un mensaje inmediato.

export const SECCION_PREDETERMINADA = 'General'

export const TIPOS = Object.freeze({
  BOOLEANO: 'booleano',
  ENTERO: 'entero',
  DECIMAL: 'decimal',
  TEXTO: 'texto',
  SELECCION: 'seleccion',
})

// Secciones en el orden en que aparecen en el catálogo; los parámetros conservan su orden dentro de la sección.
export const agruparPorSeccion = (parametros) => {
  const secciones = new Map()
  for (const parametro of parametros) {
    const nombre = parametro.seccion || SECCION_PREDETERMINADA
    if (!secciones.has(nombre)) secciones.set(nombre, [])
    secciones.get(nombre).push(parametro)
  }
  return [...secciones].map(([seccion, items]) => ({ seccion, parametros: items }))
}

// Un parámetro ausente (no inicializado) no se puede editar: la administración no crea parámetros.
// Tampoco se edita una selección cuyas opciones (catálogo externo, p. ej. IVA de la empresa) no se pudieron consultar: no se puede validar la elección.
export const puedeEditarse = (parametro) => parametro.estado !== 'AUSENTE' && !(parametro.opciones === null && parametro.opcionesError !== undefined)

// Lo que muestra el control antes de que el operador edite: booleano y selección guardan el valor; el resto, su texto.
export const entradaInicial = (parametro) => {
  if (parametro.valor === null || parametro.valor === undefined) return parametro.tipo === TIPOS.BOOLEANO ? false : ''
  return parametro.tipo === TIPOS.BOOLEANO ? parametro.valor : String(parametro.valor)
}

const ENTERO = /^-?\d+$/
const DECIMAL = /^-?\d+(?:[.,]\d+)?$/

// Convierte la entrada del control en el valor tipado. { ok: true, valor } o { ok: false, error }.
export const convertirEntrada = (parametro, entrada) => {
  switch (parametro.tipo) {
    case TIPOS.BOOLEANO:
      return typeof entrada === 'boolean' ? { ok: true, valor: entrada } : { ok: false, error: 'Elegí verdadero o falso.' }
    case TIPOS.ENTERO: {
      const texto = String(entrada ?? '').trim()
      if (!ENTERO.test(texto) || !Number.isSafeInteger(Number(texto))) return { ok: false, error: 'Ingresá un número entero.' }
      return { ok: true, valor: Number(texto) }
    }
    case TIPOS.DECIMAL: {
      const texto = String(entrada ?? '').trim()
      if (!DECIMAL.test(texto)) return { ok: false, error: 'Ingresá un número (se admite coma o punto decimal).' }
      const valor = Number(texto.replace(',', '.'))
      return Number.isFinite(valor) ? { ok: true, valor } : { ok: false, error: 'Ingresá un número válido.' }
    }
    case TIPOS.TEXTO:
      return typeof entrada === 'string' ? { ok: true, valor: entrada } : { ok: false, error: 'Ingresá un texto.' }
    case TIPOS.SELECCION:
      return typeof entrada === 'string' && parametro.opciones?.includes(entrada)
        ? { ok: true, valor: entrada }
        : { ok: false, error: 'Elegí una de las opciones.' }
    default:
      return { ok: false, error: 'Tipo de parámetro no soportado.' }
  }
}

// Cambios pendientes: sólo los parámetros editados (están en `borradores`) cuyo valor interpretado difiere del vigente.
// Devuelve { cambios: [{ clave, valor, version }], errores: { clave: mensaje } }; los errores impiden guardar.
export const calcularCambios = (parametros, borradores) => {
  const cambios = []
  const errores = {}
  for (const parametro of parametros) {
    if (!Object.hasOwn(borradores, parametro.clave) || !puedeEditarse(parametro)) continue
    const convertido = convertirEntrada(parametro, borradores[parametro.clave])
    if (!convertido.ok) { errores[parametro.clave] = convertido.error; continue }
    // Un parámetro INVALIDO se puede corregir aunque el valor escrito coincida con el almacenado en texto: se envía siempre.
    if (parametro.estado !== 'INVALIDO' && convertido.valor === parametro.valor) continue
    cambios.push({ clave: parametro.clave, valor: convertido.valor, version: parametro.version })
  }
  return { cambios, errores }
}

// Mensaje a mostrar ante un error del servicio, según el código estable del backend.
export const describirErrorGuardado = (error) => {
  if (error?.code === 'PARAMETRO_MODIFICADO') return { mensaje: 'Otro usuario modificó este parámetro. Recargá los valores antes de volver a guardarlo.', conflicto: true }
  if (error?.code === 'PARAMETRO_VALOR_INVALIDO') return { mensaje: error.message, conflicto: false }
  if (error?.status === 403 || error?.status === 404) return { mensaje: 'Ya no tenés acceso a este parámetro. Recargá la pantalla.', conflicto: false }
  if (error?.status === 503) return { mensaje: error.message, conflicto: false }
  return { mensaje: 'No fue posible guardar este parámetro.', conflicto: false }
}
