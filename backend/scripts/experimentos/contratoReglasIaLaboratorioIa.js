import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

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
// Instrucciones vigentes por omisión: _4 (experimento 3). _2 (experimento 1) y _3 (experimento 2) se conservan
// idénticos para reproducir sus consultas. _5 (interpretación semántica antes de formalizar) se elige explícitamente y
// usa su propio esquema; las demás versiones comparten ESQUEMA_REGLAS_IA.
export const VERSION_INSTRUCCIONES_REGLAS_IA_2 = 'LABORATORIO_IA_PROMPT_REGLAS_2'
export const VERSION_INSTRUCCIONES_REGLAS_IA_3 = 'LABORATORIO_IA_PROMPT_REGLAS_3'
export const VERSION_INSTRUCCIONES_REGLAS_IA_4 = 'LABORATORIO_IA_PROMPT_REGLAS_4'
export const VERSION_INSTRUCCIONES_REGLAS_IA_5 = 'LABORATORIO_IA_PROMPT_REGLAS_5'
export const VERSION_INSTRUCCIONES_REGLAS_IA = VERSION_INSTRUCCIONES_REGLAS_IA_4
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
const validadores = new Map()
// Valida la respuesta contra el esquema de la versión de instrucciones con la que se consultó.
export const validarRespuestaReglasIa = (respuesta, { versionInstrucciones = VERSION_INSTRUCCIONES_REGLAS_IA } = {}) => {
  const esquema = ESQUEMA_REGLAS_IA_POR_VERSION[versionInstrucciones]
  if (esquema == null) throw new Error(`Versión de instrucciones desconocida: ${versionInstrucciones}`)
  if (!validadores.has(esquema)) validadores.set(esquema, ajv.compile(esquema))
  const validarEsquema = validadores.get(esquema)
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

// _3 = _2 más cinco agregados (C1–C5, sección 26 del documento 08): herencia de supuestos, dependencias mínimas,
// pendiente sólo por un dato necesario, ejecución de los patrones y patrones tolerantes respaldados por el documento.
// _4 = _3 con tres ediciones (diagnóstico posterior al experimento 2): la herencia de DERIVADO descrita como la
// ejecuta SES, operandos necesarios para el resultado y su validez, y condiciones de validez y supuestos explícitos.
// El ejemplo de sintaxis no cambia, para aislar el efecto de las instrucciones.
const textoInstrucciones = ({ v3, v4 = false }) => `Sos un analista de facturas de compra. Tu tarea es escribir REGLAS: conocimiento reutilizable que permita a un sistema (SES) obtener, en cualquier renglón de cualquier factura con este mismo formato, los valores económicos definidos abajo. SES ejecuta tus reglas exactamente como las escribas: no las corrige ni las completa.

Recibís el PDF de una factura y su lectura OCR en JSON (comprobante, columnas, renglones con sus celdas y el pie). Interpretá el documento a partir de su evidencia. Respondé sólo con el JSON del esquema.

VALORES QUE SES NECESITA (destinos)
${definiciones}

QUÉ ES UNA REGLA
- Una regla por destino. Declara operandos, una o más alternativas y, si corresponde, controles. Las constantes son comunes a todas las reglas.
- Operandos: cómo se lee un dato en un renglón cualquiera.
  - CELDA: valor numérico de la celda del renglón en la columna cuyo encabezado impreso es "columna" (copialo exactamente como columnas[].encabezadoImpreso).
  - TEXTO: número capturado por "patron" (expresión regular) en el texto impreso de la celda de "columna"; "grupo" es el número del grupo de captura. Si el patrón no coincide, el operando falta.
  - PIE: valor numérico de la aparición del pie cuya etiqueta impresa es "etiqueta" (copiala exactamente como pie.apariciones[].etiquetaImpresa).
  - DERIVADO: el valor que obtiene la regla de otro "destino" en el mismo renglón. Una regla puede referirse a su propio destino sólo desde sus controles.${v3 ? ` Una alternativa hereda los supuestos de los valores derivados que usan su condición o su fórmula, ${v4 ? 'y no puede aplicarse si falta alguno de los que usa su fórmula' : 'y queda pendiente si alguno de ellos está pendiente'}.` : ''}
  Completá con null los campos que no usa la fuente. Un operando puede faltar en un renglón (celda vacía, patrón sin coincidencia, derivado pendiente).
- Constantes: los números que necesites (por ejemplo cero o cien), cada uno con su justificación. Nunca uses como constante un importe, cantidad, código o número de renglón de esta factura.
- Alternativas: cada una tiene condición (cuándo aplica), fórmula (cómo se obtiene el valor), supuestos y evidencia. En cada renglón SES evalúa TODAS las condiciones de la regla: si exactamente una es verdadera, usa su fórmula; si ninguna lo es, el valor queda PENDIENTE; si varias lo son, es una CONTRADICCIÓN y el valor no se calcula. Escribí condiciones mutuamente excluyentes, que no dependan del orden. Si la evidencia no permite decidir un caso, no lo cubras: un valor PENDIENTE es preferible a una interpretación inventada.${v3 ? ' Pero un valor sólo debe quedar pendiente por la falta de un dato que realmente necesita.' : ''}
- Supuestos: toda interpretación que la condición o la fórmula den por cierta y que el documento no demuestre por sí mismo (por ejemplo, el significado de un dato impreso o la magnitud de una columna). corroborablePor: CONTROL si un control de la regla puede comprobarlo con importes impresos; MAESTRO si sólo el maestro de artículos de SES puede confirmarlo; OPERADOR si sólo una persona puede decidirlo.
- Controles: condiciones que comparan un valor reconstruido con evidencia impresa independiente; "corrobora" lista los supuestos de esa regla que comprueban. Un control verdadero corrobora el supuesto; uno falso lo refuta. Un control sólo sirve si sería falso en caso de que el supuesto fuera falso: SES lo verifica alterando el valor obtenido y lo descarta si sigue siendo verdadero. Si ningún importe impreso depende de un supuesto, no inventes un control: declaralo MAESTRO u OPERADOR.
- Que una condición sea verdadera no prueba ningún supuesto: sólo indica que la alternativa aplica.
${v3 ? `- Dependencias mínimas: cada alternativa usa sólo los operandos que su resultado ${v4 ? 'y su validez necesitan' : 'necesita'}. Si en algún caso un operando no altera el resultado, escribí para ese caso una alternativa que no lo use, con una condición que la limite exactamente a los casos en que esa simplificación es exacta. Un valor que el documento permite obtener con importes y cantidades impresos no debe quedar pendiente ni depender de una interpretación que sólo el maestro o una persona pueden confirmar.
` : ''}${v4 ? `- Condiciones de validez: la condición de cada alternativa debe incluir, además de lo que la distingue de las otras, todos los límites que hacen válida su interpretación: rangos del número leído o calculado, cotas respecto de otros valores del renglón y la forma impresa del dato. Un dato necesario para comprobar esos límites es un dato que la alternativa necesita, aunque no intervenga en su fórmula: si falta, el caso queda PENDIENTE. Simplificar una fórmula no elimina las condiciones de validez de la interpretación que la sustenta, y un control no las reemplaza: sólo corrobora cuando hay evidencia impresa. Usar menos operandos tampoco autoriza a omitir supuestos: lo que la fórmula dé por cierto sobre el significado o la magnitud de un dato impreso se declara, aunque un control pueda comprobarlo.
` : ''}
GRAMÁTICA (estricta)
- Fórmulas: identificadores (operandos y constantes), + - * /, paréntesis, redondear(expresión, decimales) con decimales entero de 0 a 20, parteEntera(expresión) y parteDecimal(expresión). No se admiten números escritos en la fórmula (salvo los decimales de redondear), signo menos unario ni otras funciones. La aritmética es decimal exacta y sólo redondea redondear().
- Condiciones y controles: comparaciones "expresión OP expresión" con OP en = != < <= > >=, combinadas con y, o, no y paréntesis; existe(operando) es verdadero si el operando tiene valor en el renglón. Una comparación con un operando faltante es indeterminada: usá existe() para separar los renglones donde un dato puede faltar. y, o, no y existe no pueden ser nombres.
- Patrones: expresiones regulares de JavaScript sin retroreferencias, lookarounds ni cuantificadores anidados, de hasta 100 caracteres; el grupo capturado debe ser un número.${v3 ? ' SES aplica cada patrón sin banderas (distingue mayúsculas de minúsculas) al texto impreso de la celda tal como figura en el OCR, hasta 200 caracteres, y usa la primera coincidencia. Para delimitar un dato podés usar \\b, ^, $ o clases de caracteres.' : ''}

REDACCIÓN
- Escribí reglas para el formato, no para esta factura: nada que dependa de un renglón, un código, una descripción o un importe particular.
${v3 ? `- Patrones tolerantes y respaldados: un patrón debe reconocer las variantes de escritura razonables de un mismo dato (con o sin espacios, unido a la palabra o al número vecinos, entre signos de puntuación o paréntesis, en mayúsculas o minúsculas), pero sólo donde el contexto del documento muestra que esa escritura expresa ese dato. No leas como ese dato códigos ni números arbitrarios: una tolerancia mayor no convierte una lectura dudosa en cierta, y lo que suponga la lectura sigue declarado en sus supuestos.
- Si un mismo texto admite más de una lectura del dato, detectalo con un operando propio y dejá ese caso PENDIENTE.
- Antes de responder, aplicá cada patrón a todos los textos de su columna en el documento: debe capturar el dato en cada texto que lo contiene y en ningún otro. Mencioná en observaciones los textos que dejaste sin leer a propósito.
` : ''}- estado: COMPLETO si diste una regla para cada destino; PARCIAL si alguno no tiene regla; NO_INTERPRETABLE si no pudiste interpretar el documento.
- evidencia y observaciones: en qué te basaste, en pocas palabras. incertidumbres: lo que no pudiste resolver.

EJEMPLO DE SINTAXIS (una factura de servicios, con columnas SERVICIO, HORAS, TARIFA, DESC. % e IMPORTE; no es la solución de este documento):
${JSON.stringify(EJEMPLO_SINTAXIS_REGLAS_IA)}`

export const INSTRUCCIONES_REGLAS_IA_2 = textoInstrucciones({ v3: false })
export const INSTRUCCIONES_REGLAS_IA_3 = textoInstrucciones({ v3: true })
export const INSTRUCCIONES_REGLAS_IA_4 = textoInstrucciones({ v3: true, v4: true })

// _5 y su esquema son recursos aprobados y versionados tal cual (recursos-laboratorio-ia/). Se leen con los saltos de
// línea normalizados y sin el salto final, para que su huella no dependa de cómo el repositorio guarde los finales de
// línea. El esquema _5 es el actual más la justificación semántica (interpretacionesSemanticas e interpretacionesIds),
// que SES conserva y verifica en estructura pero no ejecuta.
const recurso = (nombre) => readFileSync(new URL(`./recursos-laboratorio-ia/${nombre}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/\n$/, '')
export const INSTRUCCIONES_REGLAS_IA_5 = recurso('prompt-reglas-ia-5.txt')
export const ESQUEMA_REGLAS_IA_5 = JSON.parse(recurso('esquema-reglas-ia-5.json'))
export const EJEMPLO_SINTAXIS_REGLAS_IA_5 = JSON.parse(INSTRUCCIONES_REGLAS_IA_5.split('no es la solución de este documento):\n')[1])

export const INSTRUCCIONES_REGLAS_IA_POR_VERSION = Object.freeze({
  [VERSION_INSTRUCCIONES_REGLAS_IA_2]: INSTRUCCIONES_REGLAS_IA_2,
  [VERSION_INSTRUCCIONES_REGLAS_IA_3]: INSTRUCCIONES_REGLAS_IA_3,
  [VERSION_INSTRUCCIONES_REGLAS_IA_4]: INSTRUCCIONES_REGLAS_IA_4,
  [VERSION_INSTRUCCIONES_REGLAS_IA_5]: INSTRUCCIONES_REGLAS_IA_5,
})
export const ESQUEMA_REGLAS_IA_POR_VERSION = Object.freeze({
  [VERSION_INSTRUCCIONES_REGLAS_IA_2]: ESQUEMA_REGLAS_IA,
  [VERSION_INSTRUCCIONES_REGLAS_IA_3]: ESQUEMA_REGLAS_IA,
  [VERSION_INSTRUCCIONES_REGLAS_IA_4]: ESQUEMA_REGLAS_IA,
  [VERSION_INSTRUCCIONES_REGLAS_IA_5]: ESQUEMA_REGLAS_IA_5,
})
export const INSTRUCCIONES_REGLAS_IA = INSTRUCCIONES_REGLAS_IA_POR_VERSION[VERSION_INSTRUCCIONES_REGLAS_IA]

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

export const construirSolicitudReglasIa = ({ observado, pdf = null, config, versionInstrucciones = VERSION_INSTRUCCIONES_REGLAS_IA }) => {
  const instructions = INSTRUCCIONES_REGLAS_IA_POR_VERSION[versionInstrucciones]
  if (instructions == null) throw new Error(`Versión de instrucciones desconocida: ${versionInstrucciones}`)
  return {
    model: config.model,
    reasoning: { effort: config.reasoningEffort },
    instructions,
    input: [{ role: 'user', content: contenidoConsultaReglasIa({ observado, pdf }) }],
    text: { format: { type: 'json_schema', name: NOMBRE_ESQUEMA_REGLAS_IA, strict: true, schema: ESQUEMA_REGLAS_IA_POR_VERSION[versionInstrucciones] } },
    max_output_tokens: config.maxOutputTokens,
    store: false,
  }
}

// Huellas para registrar exactamente qué recibió la IA.
export const huellasSolicitudReglasIa = (solicitud) => ({
  instrucciones: Object.keys(INSTRUCCIONES_REGLAS_IA_POR_VERSION).find((version) => INSTRUCCIONES_REGLAS_IA_POR_VERSION[version] === solicitud.instructions) ?? null,
  instruccionesSha256: sha256(solicitud.instructions),
  esquemaSha256: sha256(JSON.stringify(solicitud.text.format.schema)),
  ocrSha256: sha256(solicitud.input[0].content.find(({ type }) => type === 'input_text').text),
})
