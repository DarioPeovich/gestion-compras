// Catálogo de definiciones de los parámetros funcionales de Compras por empresa (diseño: docs/01-Backend/09-Parametrizacion-por-Empresa-y-Despliegue.md).
// Vive en el código y se versiona con el software; la base de cada empresa guarda SÓLO el valor vigente de cada clave.
// El catálogo real contiene únicamente los parámetros funcionales expresamente autorizados (hoy, dos: la alícuota de IVA predeterminada, Etapa 3.1, y la habilitación del OCR, Etapa 3.2);
// las pruebas usan catálogos ficticios.

export const TIPOS_PARAMETRO = Object.freeze({
  BOOLEANO: 'booleano',
  ENTERO: 'entero',
  DECIMAL: 'decimal',
  TEXTO: 'texto',
  SELECCION: 'seleccion',
})

// Nivel de acceso ADMINISTRATIVO (quién puede editar el parámetro). No decide qué valores recibe el frontend.
export const NIVELES_ACCESO = Object.freeze({ SUPERVISOR: 'SUPERVISOR', EMPRESA: 'EMPRESA' })

// Orígenes de opciones para parámetros de selección cuyas opciones NO viven en el catálogo de Node sino en un catálogo existente de la empresa.
// Hoy hay uno solo y es una lista cerrada en el código (no es una infraestructura de catálogos dinámicos): IVA_ALICUOTAS = porcentajes
// del catálogo de IVA de cada empresa (WinDev). El valor guardado es el porcentaje como texto canónico (por ejemplo "21", "10.5"), nunca un identificador.
export const ORIGENES_OPCIONES = Object.freeze({ IVA_ALICUOTAS: 'IVA_ALICUOTAS' })

// Porcentaje canónico: sin ceros a la izquierda ni decimales finales, hasta 3 decimales, entre 0 y 100.
const PORCENTAJE_CANONICO = /^(?:0|[1-9][0-9]?|100)(?:\.[0-9]{0,2}[1-9])?$/
export const esPorcentajeCanonico = (valor) => typeof valor === 'string' && PORCENTAJE_CANONICO.test(valor) && Number(valor) <= 100

const CLAVE_VALIDA = /^[a-z][a-z0-9]*(?:[._][a-z0-9]+)*$/
const LONGITUD_MAXIMA_CLAVE = 120
const LONGITUD_MAXIMA_TEXTO_PREDETERMINADA = 500
const DECIMALES_PREDETERMINADOS = 4

export class ParametrosError extends Error {
  constructor(codigo, message, status = 500) {
    super(message)
    this.name = 'ParametrosError'
    this.code = codigo
    this.status = status
  }
}

export const CODIGOS_PARAMETROS = Object.freeze({
  DEFINICION_INVALIDA: 'PARAMETRO_DEFINICION_INVALIDA',
  DESCONOCIDO: 'PARAMETRO_DESCONOCIDO',
  AUSENTE: 'PARAMETRO_AUSENTE',
  VALOR_INVALIDO: 'PARAMETRO_VALOR_INVALIDO',
  ALMACENADO_INVALIDO: 'PARAMETRO_ALMACENADO_INVALIDO',
  VERSION_REQUERIDA: 'PARAMETRO_VERSION_REQUERIDA',
  MODIFICADO: 'PARAMETRO_MODIFICADO',
  ALMACEN_NO_DISPONIBLE: 'PARAMETROS_ALMACEN_NO_DISPONIBLE',
  OPCIONES_NO_DISPONIBLES: 'PARAMETRO_OPCIONES_NO_DISPONIBLES',
})

// Valida un valor contra su definición. Devuelve { ok: true } o { ok: false, motivo }. No normaliza ni convierte: el valor que se
// valida es exactamente el que se guarda (la selección guarda sólo el valor elegido, nunca las opciones).
export const validarValorParametro = (definicion, valor) => {
  const invalido = (motivo) => ({ ok: false, motivo })
  switch (definicion.tipo) {
    case TIPOS_PARAMETRO.BOOLEANO:
      return typeof valor === 'boolean' ? { ok: true } : invalido('Debe ser verdadero o falso.')
    case TIPOS_PARAMETRO.ENTERO: {
      if (!Number.isSafeInteger(valor)) return invalido('Debe ser un número entero.')
      if (definicion.minimo !== undefined && valor < definicion.minimo) return invalido(`Debe ser mayor o igual a ${definicion.minimo}.`)
      if (definicion.maximo !== undefined && valor > definicion.maximo) return invalido(`Debe ser menor o igual a ${definicion.maximo}.`)
      return { ok: true }
    }
    case TIPOS_PARAMETRO.DECIMAL: {
      if (typeof valor !== 'number' || !Number.isFinite(valor)) return invalido('Debe ser un número.')
      const decimales = definicion.decimales ?? DECIMALES_PREDETERMINADOS
      const factor = 10 ** decimales
      // JSONB guarda el número exacto que recibe, pero un decimal con más cifras que las declaradas pierde sentido: se rechaza.
      if (!Number.isSafeInteger(Math.round(Math.abs(valor) * factor)) || Math.round(valor * factor) / factor !== valor) {
        return invalido(`Debe tener como máximo ${decimales} decimales y un valor representable.`)
      }
      if (definicion.minimo !== undefined && valor < definicion.minimo) return invalido(`Debe ser mayor o igual a ${definicion.minimo}.`)
      if (definicion.maximo !== undefined && valor > definicion.maximo) return invalido(`Debe ser menor o igual a ${definicion.maximo}.`)
      return { ok: true }
    }
    case TIPOS_PARAMETRO.TEXTO: {
      if (typeof valor !== 'string') return invalido('Debe ser un texto.')
      if (valor.length < (definicion.longitudMinima ?? 0)) return invalido(`Debe tener al menos ${definicion.longitudMinima} caracteres.`)
      if (valor.length > (definicion.longitudMaxima ?? LONGITUD_MAXIMA_TEXTO_PREDETERMINADA)) {
        return invalido(`Debe tener como máximo ${definicion.longitudMaxima ?? LONGITUD_MAXIMA_TEXTO_PREDETERMINADA} caracteres.`)
      }
      return { ok: true }
    }
    case TIPOS_PARAMETRO.SELECCION:
      // Con origen externo la validación ESTÁTICA es sólo de formato (no consulta a WinDev); la pertenencia a las opciones vigentes la
      // verifica el servicio al modificar el valor.
      if (definicion.origenOpciones === ORIGENES_OPCIONES.IVA_ALICUOTAS) return esPorcentajeCanonico(valor) ? { ok: true } : invalido('Debe ser un porcentaje en texto canónico (por ejemplo "21" o "10.5").')
      return typeof valor === 'string' && definicion.opciones.includes(valor) ? { ok: true } : invalido('Debe ser una de las opciones permitidas.')
    default:
      return invalido('Tipo de parámetro desconocido.')
  }
}

const definicionInvalida = (clave, motivo) => {
  throw new ParametrosError(CODIGOS_PARAMETROS.DEFINICION_INVALIDA, `Definición de parámetro inválida (${clave}): ${motivo}`)
}

const textoNoVacio = (valor) => typeof valor === 'string' && valor.trim().length > 0

// Construye y congela un catálogo, validando cada definición (clave única y bien formada, tipo, nivel, opciones y valor predeterminado).
export const crearCatalogoParametros = (definiciones) => {
  if (!Array.isArray(definiciones)) definicionInvalida('(catálogo)', 'debe ser una lista.')
  const porClave = new Map()
  for (const definicion of definiciones) {
    const clave = definicion?.clave
    if (typeof clave !== 'string' || clave.length > LONGITUD_MAXIMA_CLAVE || !CLAVE_VALIDA.test(clave)) definicionInvalida(String(clave), 'clave inválida.')
    if (porClave.has(clave)) definicionInvalida(clave, 'clave duplicada.')
    if (!textoNoVacio(definicion.nombre)) definicionInvalida(clave, 'falta el nombre.')
    if (!textoNoVacio(definicion.descripcion)) definicionInvalida(clave, 'falta la descripción.')
    if (!textoNoVacio(definicion.seccion)) definicionInvalida(clave, 'falta la sección.')
    if (!Object.values(TIPOS_PARAMETRO).includes(definicion.tipo)) definicionInvalida(clave, 'tipo no admitido.')
    if (!Object.values(NIVELES_ACCESO).includes(definicion.nivelAcceso)) definicionInvalida(clave, 'nivel de acceso no admitido.')
    if (definicion.tipo === TIPOS_PARAMETRO.SELECCION && definicion.origenOpciones !== undefined) {
      if (!Object.values(ORIGENES_OPCIONES).includes(definicion.origenOpciones)) definicionInvalida(clave, 'origen de opciones no admitido.')
      if (definicion.opciones !== undefined) definicionInvalida(clave, 'la selección declara opciones propias y un origen a la vez.')
    } else if (definicion.origenOpciones !== undefined) {
      definicionInvalida(clave, 'sólo la selección admite un origen de opciones.')
    } else if (definicion.tipo === TIPOS_PARAMETRO.SELECCION
      && (!Array.isArray(definicion.opciones) || definicion.opciones.length === 0
        || definicion.opciones.some((opcion) => typeof opcion !== 'string') || new Set(definicion.opciones).size !== definicion.opciones.length)) {
      definicionInvalida(clave, 'la selección requiere opciones de texto sin repetir.')
    }
    if (!('valorPredeterminado' in definicion)) definicionInvalida(clave, 'falta el valor predeterminado.')
    const verificacion = validarValorParametro(definicion, definicion.valorPredeterminado)
    if (!verificacion.ok) definicionInvalida(clave, `el valor predeterminado no cumple la definición (${verificacion.motivo})`)
    porClave.set(clave, Object.freeze({ ...definicion, ...(definicion.opciones ? { opciones: Object.freeze([...definicion.opciones]) } : {}) }))
  }
  return Object.freeze({ definiciones: Object.freeze([...porClave.values()]), porClave })
}

export const CLAVE_IVA_ALICUOTA_PREDETERMINADA = 'comprobantes.iva_alicuota_predeterminada'
export const CLAVE_OCR_HABILITADO = 'ocr.habilitado'

// Parámetros funcionales reales de Compras. Autorizados: la alícuota de IVA predeterminada del ingreso de comprobantes (Etapa 3.1) y la habilitación del OCR (Etapa 3.2).
export const CATALOGO_PARAMETROS = crearCatalogoParametros([
  {
    clave: CLAVE_IVA_ALICUOTA_PREDETERMINADA,
    nombre: 'Alícuota de IVA predeterminada',
    descripcion: 'Alícuota que se preselecciona en las filas y conceptos nuevos del ingreso de comprobantes. Las opciones son las alícuotas del catálogo de IVA de la empresa.',
    seccion: 'Ingreso de comprobantes',
    tipo: TIPOS_PARAMETRO.SELECCION,
    origenOpciones: ORIGENES_OPCIONES.IVA_ALICUOTAS,
    nivelAcceso: NIVELES_ACCESO.EMPRESA,
    valorPredeterminado: '21',
  },
  {
    clave: CLAVE_OCR_HABILITADO,
    nombre: 'Habilitar OCR',
    descripcion: 'Habilita el circuito operativo de OCR de Importación de comprobantes (carga y captura de documentos, Preparación, Revisión y ejecuciones de IA). Deshabilitado, se bloquea su uso; el ingreso manual y la consulta de comprobantes no se modifican y no se elimina ningún documento ni resultado.',
    seccion: 'OCR',
    tipo: TIPOS_PARAMETRO.BOOLEANO,
    nivelAcceso: NIVELES_ACCESO.SUPERVISOR,
    valorPredeterminado: true,
  },
])
