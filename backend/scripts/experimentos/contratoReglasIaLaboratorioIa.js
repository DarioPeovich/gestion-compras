import { createHash } from 'node:crypto'

import Ajv2020 from 'ajv/dist/2020.js'

import { VERSION_REGLAS_CONDICIONALES } from './reglasCondicionalesLaboratorioIa.js'

// Laboratorio IA — Paso 2 (resultado B): contrato y consulta para que la IA genere REGLAS con condiciones ejecutables
// (LABORATORIO_IA_REGLAS_CONDICIONALES_1) a partir de una factura. AISLADO: sólo arma el esquema, las instrucciones y
// la solicitud; no consulta a OpenAI (eso lo hace, con autorización, consultarReglasIaLaboratorioIa.mjs).
//
// La respuesta usa la misma gramática y las mismas capacidades del Paso 1. Structured Outputs estricto no admite
// objetos con claves libres: operandos y constantes llegan como listas y SES los convierte, sin tocar fórmulas ni
// condiciones, al conjunto que ejecuta reglasCondicionalesLaboratorioIa.js. La autoría la fija SES (IA).

export const NOMBRE_ESQUEMA_REGLAS_IA = 'laboratorio_ia_reglas_condicionales'
export const VERSION_INSTRUCCIONES_REGLAS_IA = 'LABORATORIO_IA_PROMPT_REGLAS_2'
export const ESTADOS_RESPUESTA_REGLAS = Object.freeze(['COMPLETO', 'PARCIAL', 'NO_INTERPRETABLE'])
export const FUENTES_OPERANDO_IA = Object.freeze(['CELDA', 'TEXTO', 'PIE', 'DERIVADO'])
export const CORROBORACIONES_IA = Object.freeze(['CONTROL', 'MAESTRO', 'OPERADOR'])

// Valores que SES necesita, con su definición económica. Son definiciones de SES, no soluciones de una factura.
export const DESTINOS_REGLAS_IA = Object.freeze({
  unidadesPorPresentacion: {
    magnitud: 'UNIDADES_POR_PRESENTACION',
    definicion: 'Unidades físicas individuales contenidas en una presentación del artículo (la forma en que se comercializa). Vale 1 si se comercializa por unidad física. Es una propiedad del artículo, no de la cantidad impresa.',
  },
  cantidadFisica: {
    magnitud: 'UNIDADES',
    definicion: 'Cantidad de unidades físicas individuales que ingresan con el renglón. Resulta de interpretar qué expresa la cantidad impresa, sin dar por supuesto que expresa presentaciones completas ni unidades físicas.',
  },
  bonificacionLinea: {
    magnitud: 'TOTAL_LINEA',
    definicion: 'Importe total, en pesos, de las bonificaciones o descuentos que reducen el importe del renglón. Cero si no tiene.',
  },
  netoLinea: {
    magnitud: 'TOTAL_LINEA',
    definicion: 'Importe del renglón después de bonificaciones y descuentos, sin IVA ni otros impuestos o percepciones. Redondeado a 2 decimales.',
  },
  costoUnidadFisica: {
    magnitud: 'COSTO_POR_UNIDAD_FISICA',
    definicion: 'Costo neto de cada unidad física del renglón: su neto repartido entre sus unidades físicas. Redondeado a 6 decimales.',
  },
  impuestoInternoLinea: {
    magnitud: 'TOTAL_LINEA',
    definicion: 'Importe total de impuestos internos atribuido al renglón. No forma parte del neto ni del costo.',
  },
})
export const NOMBRES_DESTINO_IA = Object.freeze(Object.keys(DESTINOS_REGLAS_IA))
const MAGNITUDES_IA = Object.freeze([...new Set(Object.values(DESTINOS_REGLAS_IA).map(({ magnitud }) => magnitud))])

// ── Esquema estricto (todo objeto cierra sus propiedades y las exige todas; lo opcional es null) ──
const objeto = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties })
const enumerado = (valores) => ({ type: 'string', enum: [...valores] })
const arreglo = (items) => ({ type: 'array', items })
const texto = { type: 'string' }
const textoNulo = { type: ['string', 'null'] }
const enteroNulo = { type: ['integer', 'null'] }
const PATRON_DECIMAL = '^-?[0-9]+(\\.[0-9]+)?$'
const PATRON_NOMBRE = '^[A-Za-z_][A-Za-z0-9_]*$'

export const ESQUEMA_REGLAS_IA = objeto({
  version: enumerado([VERSION_REGLAS_CONDICIONALES]),
  estado: enumerado(ESTADOS_RESPUESTA_REGLAS),
  constantes: arreglo(objeto({
    nombre: { type: 'string', pattern: PATRON_NOMBRE },
    valor: { type: 'string', pattern: PATRON_DECIMAL },
    justificacion: texto,
  })),
  reglas: arreglo(objeto({
    destino: enumerado(NOMBRES_DESTINO_IA),
    magnitud: enumerado(MAGNITUDES_IA),
    operandos: arreglo(objeto({
      nombre: { type: 'string', pattern: PATRON_NOMBRE },
      fuente: enumerado(FUENTES_OPERANDO_IA),
      columna: textoNulo,
      patron: textoNulo,
      grupo: enteroNulo,
      etiqueta: textoNulo,
      destino: { type: ['string', 'null'], enum: [...NOMBRES_DESTINO_IA, null] },
      descripcion: texto,
    })),
    alternativas: arreglo(objeto({
      id: { type: 'string', pattern: PATRON_NOMBRE },
      condicion: texto,
      formula: texto,
      supuestos: arreglo(objeto({
        id: { type: 'string', pattern: PATRON_NOMBRE },
        texto,
        corroborablePor: enumerado(CORROBORACIONES_IA),
      })),
      evidencia: texto,
    })),
    controles: arreglo(objeto({
      id: { type: 'string', pattern: PATRON_NOMBRE },
      condicion: texto,
      corrobora: arreglo(texto),
      descripcion: texto,
      evidencia: texto,
    })),
    observaciones: texto,
  })),
  incertidumbres: arreglo(texto),
})

const ajv = new Ajv2020({ allErrors: true, strict: false })
const validarEsquema = ajv.compile(ESQUEMA_REGLAS_IA)
export const validarRespuestaReglasIa = (respuesta) => {
  const valida = validarEsquema(respuesta)
  return { valida, errores: valida ? [] : validarEsquema.errors.map(({ instancePath, message }) => `${instancePath || '/'} ${message}`) }
}

// Respuesta (listas) → conjunto del Paso 1 (mapas). No modifica fórmulas, condiciones, supuestos ni controles.
// Nombres repetidos se informan; se conserva el primero.
export const respuestaAConjunto = (respuesta) => {
  const errores = []
  const mapa = (lista, donde) => {
    const resultado = {}
    for (const { nombre, ...resto } of lista ?? []) {
      if (Object.hasOwn(resultado, nombre)) errores.push(`${donde}: «${nombre}» está repetido`)
      else resultado[nombre] = resto
    }
    return resultado
  }
  const operando = ({ fuente, columna, patron, grupo, etiqueta, destino }) => ({
    fuente,
    ...(fuente === 'CELDA' ? { columna } : {}),
    ...(fuente === 'TEXTO' ? { columna, patron, grupo } : {}),
    ...(fuente === 'PIE' ? { etiqueta } : {}),
    ...(fuente === 'DERIVADO' ? { destino } : {}),
  })
  const conjunto = {
    version: VERSION_REGLAS_CONDICIONALES,
    autoria: 'IA',
    constantes: Object.fromEntries(Object.entries(mapa(respuesta?.constantes, 'constantes')).map(([nombre, { valor, justificacion }]) => [nombre, { valor, justificacion }])),
    reglas: (respuesta?.reglas ?? []).map((regla) => ({
      destino: regla.destino,
      magnitud: regla.magnitud,
      operandos: Object.fromEntries(Object.entries(mapa(regla.operandos, `operandos de ${regla.destino}`)).map(([nombre, datos]) => [nombre, operando(datos)])),
      alternativas: (regla.alternativas ?? []).map(({ id, condicion, formula, supuestos }) => ({ id, condicion, formula, supuestos })),
      controles: (regla.controles ?? []).map(({ id, condicion, corrobora }) => ({ id, condicion, corrobora })),
    })),
  }
  return { conjunto, errores }
}

// ── Ejemplo de SINTAXIS: una factura de servicios inventada (horas por tarifa, con recargos y descuentos). Enseña
// fórmulas, condiciones, supuestos y controles; no es la solución de ningún documento del experimento. ──
const operandoEjemplo = (nombre, fuente, datos, descripcion) => ({
  nombre, fuente, columna: null, patron: null, grupo: null, etiqueta: null, destino: null, ...datos, descripcion,
})
export const EJEMPLO_SINTAXIS_REGLAS_IA = Object.freeze({
  version: VERSION_REGLAS_CONDICIONALES,
  estado: 'PARCIAL',
  constantes: [
    { nombre: 'cero', valor: '0', justificacion: 'Comparación con cero.' },
    { nombre: 'cien', valor: '100', justificacion: 'DESC. % y el recargo del servicio se expresan en porcentaje.' },
    { nombre: 'tol', valor: '0.01', justificacion: 'Un centavo: redondeo del importe impreso.' },
  ],
  reglas: [
    {
      destino: 'bonificacionLinea',
      magnitud: 'TOTAL_LINEA',
      operandos: [
        operandoEjemplo('h', 'CELDA', { columna: 'HORAS' }, 'Horas facturadas.'),
        operandoEjemplo('t', 'CELDA', { columna: 'TARIFA' }, 'Tarifa por hora.'),
        operandoEjemplo('dp', 'CELDA', { columna: 'DESC. %' }, 'Porcentaje de descuento.'),
      ],
      alternativas: [
        {
          id: 'DESCUENTO_PORCENTUAL',
          condicion: 'existe(dp) y dp > cero',
          formula: 'redondear(h * t * dp / cien, 2)',
          supuestos: [{ id: 'S_BASE_DESCUENTO', texto: 'DESC. % se aplica sobre horas por tarifa, sin el recargo del servicio.', corroborablePor: 'OPERADOR' }],
          evidencia: 'Encabezado DESC. % con valores entre 0 y 100.',
        },
        { id: 'SIN_DESCUENTO', condicion: 'no existe(dp) o dp = cero', formula: 'cero', supuestos: [], evidencia: 'Celda vacía o cero.' },
      ],
      controles: [],
      observaciones: 'La base del descuento no surge del documento: la decide una persona.',
    },
    {
      destino: 'netoLinea',
      magnitud: 'TOTAL_LINEA',
      operandos: [
        operandoEjemplo('h', 'CELDA', { columna: 'HORAS' }, 'Horas facturadas.'),
        operandoEjemplo('t', 'CELDA', { columna: 'TARIFA' }, 'Tarifa por hora.'),
        operandoEjemplo('r', 'TEXTO', { columna: 'SERVICIO', patron: 'RECARGO (\\d+)%', grupo: 1 }, 'Porcentaje de recargo indicado en el nombre del servicio.'),
        operandoEjemplo('b', 'DERIVADO', { destino: 'bonificacionLinea' }, 'Descuento del renglón.'),
        operandoEjemplo('imp', 'CELDA', { columna: 'IMPORTE' }, 'Importe impreso del renglón.'),
        operandoEjemplo('n', 'DERIVADO', { destino: 'netoLinea' }, 'El neto que obtiene esta misma regla (para el control).'),
      ],
      alternativas: [
        {
          id: 'CON_RECARGO',
          condicion: 'existe(r)',
          formula: 'redondear(h * t * (cien + r) / cien - b, 2)',
          supuestos: [{ id: 'S_RECARGO', texto: '«RECARGO n%» en el servicio indica un recargo de n por ciento sobre horas por tarifa.', corroborablePor: 'CONTROL' }],
          evidencia: 'Los servicios con recargo lo indican en su nombre.',
        },
        { id: 'SIN_RECARGO', condicion: 'no existe(r)', formula: 'redondear(h * t - b, 2)', supuestos: [], evidencia: 'Servicio sin recargo indicado.' },
      ],
      controles: [
        {
          id: 'C_IMPORTE',
          condicion: 'n - imp <= tol y imp - n <= tol',
          corrobora: ['S_RECARGO'],
          descripcion: 'El neto con recargo coincide con el importe impreso; con otro recargo no coincidiría.',
          evidencia: 'Columna IMPORTE.',
        },
      ],
      observaciones: '',
    },
  ],
  incertidumbres: ['El ejemplo no define todos los destinos.'],
})

// ── Instrucciones ──
const definiciones = Object.entries(DESTINOS_REGLAS_IA).map(([destino, { magnitud, definicion }]) => `- ${destino} (magnitud ${magnitud}): ${definicion}`).join('\n')

export const INSTRUCCIONES_REGLAS_IA = `Sos un analista de facturas de compra. Tu tarea es escribir REGLAS: conocimiento reutilizable que permita a un sistema (SES) obtener, en cualquier renglón de cualquier factura con este mismo formato, los valores económicos definidos abajo. SES ejecuta tus reglas exactamente como las escribas: no las corrige ni las completa.

Recibís el PDF de una factura y su lectura OCR en JSON (comprobante, columnas, renglones con sus celdas y el pie). Interpretá el documento a partir de su evidencia. Respondé sólo con el JSON del esquema.

VALORES QUE SES NECESITA (destinos)
${definiciones}

QUÉ ES UNA REGLA
- Una regla por destino. Declara operandos, una o más alternativas y, si corresponde, controles. Las constantes son comunes a todas las reglas.
- Operandos: cómo se lee un dato en un renglón cualquiera.
  - CELDA: valor numérico de la celda del renglón en la columna cuyo encabezado impreso es "columna" (copialo exactamente como columnas[].encabezadoImpreso).
  - TEXTO: número capturado por "patron" (expresión regular) en el texto impreso de la celda de "columna"; "grupo" es el número del grupo de captura. Si el patrón no coincide, el operando falta.
  - PIE: valor numérico de la aparición del pie cuya etiqueta impresa es "etiqueta" (copiala exactamente como pie.apariciones[].etiquetaImpresa).
  - DERIVADO: el valor que obtiene la regla de otro "destino" en el mismo renglón. Una regla puede referirse a su propio destino sólo desde sus controles.
  Completá con null los campos que no usa la fuente. Un operando puede faltar en un renglón (celda vacía, patrón sin coincidencia, derivado pendiente).
- Constantes: los números que necesites (por ejemplo cero o cien), cada uno con su justificación. Nunca uses como constante un importe, cantidad, código o número de renglón de esta factura.
- Alternativas: cada una tiene condición (cuándo aplica), fórmula (cómo se obtiene el valor), supuestos y evidencia. En cada renglón SES evalúa TODAS las condiciones de la regla: si exactamente una es verdadera, usa su fórmula; si ninguna lo es, el valor queda PENDIENTE; si varias lo son, es una CONTRADICCIÓN y el valor no se calcula. Escribí condiciones mutuamente excluyentes, que no dependan del orden. Si la evidencia no permite decidir un caso, no lo cubras: un valor PENDIENTE es preferible a una interpretación inventada.
- Supuestos: toda interpretación que la condición o la fórmula den por cierta y que el documento no demuestre por sí mismo (por ejemplo, el significado de un dato impreso o la magnitud de una columna). corroborablePor: CONTROL si un control de la regla puede comprobarlo con importes impresos; MAESTRO si sólo el maestro de artículos de SES puede confirmarlo; OPERADOR si sólo una persona puede decidirlo.
- Controles: condiciones que comparan un valor reconstruido con evidencia impresa independiente; "corrobora" lista los supuestos de esa regla que comprueban. Un control verdadero corrobora el supuesto; uno falso lo refuta. Un control sólo sirve si sería falso en caso de que el supuesto fuera falso: SES lo verifica alterando el valor obtenido y lo descarta si sigue siendo verdadero. Si ningún importe impreso depende de un supuesto, no inventes un control: declaralo MAESTRO u OPERADOR.
- Que una condición sea verdadera no prueba ningún supuesto: sólo indica que la alternativa aplica.

GRAMÁTICA (estricta)
- Fórmulas: identificadores (operandos y constantes), + - * /, paréntesis, redondear(expresión, decimales) con decimales entero de 0 a 20, parteEntera(expresión) y parteDecimal(expresión). No se admiten números escritos en la fórmula (salvo los decimales de redondear), signo menos unario ni otras funciones. La aritmética es decimal exacta y sólo redondea redondear().
- Condiciones y controles: comparaciones "expresión OP expresión" con OP en = != < <= > >=, combinadas con y, o, no y paréntesis; existe(operando) es verdadero si el operando tiene valor en el renglón. Una comparación con un operando faltante es indeterminada: usá existe() para separar los renglones donde un dato puede faltar. y, o, no y existe no pueden ser nombres.
- Patrones: expresiones regulares de JavaScript sin retroreferencias, lookarounds ni cuantificadores anidados, de hasta 100 caracteres; el grupo capturado debe ser un número.

REDACCIÓN
- Escribí reglas para el formato, no para esta factura: nada que dependa de un renglón, un código, una descripción o un importe particular.
- estado: COMPLETO si diste una regla para cada destino; PARCIAL si alguno no tiene regla; NO_INTERPRETABLE si no pudiste interpretar el documento.
- evidencia y observaciones: en qué te basaste, en pocas palabras. incertidumbres: lo que no pudiste resolver.

EJEMPLO DE SINTAXIS (una factura de servicios, con columnas SERVICIO, HORAS, TARIFA, DESC. % e IMPORTE; no es la solución de este documento):
${JSON.stringify(EJEMPLO_SINTAXIS_REGLAS_IA)}`

const sha256 = (valor) => createHash('sha256').update(valor).digest('hex')

// Contenido del único mensaje: el PDF (si se envía) y el OCR del documento. Sólo lo observado en el documento: ni
// matching, ni maestro, ni respuestas o resultados anteriores.
export const contenidoConsultaReglasIa = ({ observado, pdf = null }) => [
  ...(pdf == null ? [] : [{
    type: 'input_file',
    filename: `${pdf.sha256}.pdf`,
    file_data: `data:application/pdf;base64,${pdf.bytes.toString('base64')}`,
    detail: 'high',
  }]),
  { type: 'input_text', text: `OCR de la factura (JSON):\n${JSON.stringify({ comprobante: observado.comprobante, columnas: observado.columnas, renglones: observado.renglones, pie: observado.pie })}` },
]

export const construirSolicitudReglasIa = ({ observado, pdf = null, config }) => ({
  model: config.model,
  reasoning: { effort: config.reasoningEffort },
  instructions: INSTRUCCIONES_REGLAS_IA,
  input: [{ role: 'user', content: contenidoConsultaReglasIa({ observado, pdf }) }],
  text: { format: { type: 'json_schema', name: NOMBRE_ESQUEMA_REGLAS_IA, strict: true, schema: ESQUEMA_REGLAS_IA } },
  max_output_tokens: config.maxOutputTokens,
  store: false,
})

// Huellas para registrar exactamente qué recibió la IA.
export const huellasSolicitudReglasIa = (solicitud) => ({
  instrucciones: VERSION_INSTRUCCIONES_REGLAS_IA,
  instruccionesSha256: sha256(solicitud.instructions),
  esquemaSha256: sha256(JSON.stringify(solicitud.text.format.schema)),
  ocrSha256: sha256(solicitud.input[0].content.find(({ type }) => type === 'input_text').text),
})
