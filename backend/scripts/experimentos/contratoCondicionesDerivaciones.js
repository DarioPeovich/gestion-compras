import Ajv2020 from 'ajv/dist/2020.js'

import {
  CAMPOS_MAESTRO,
  COMPONENTES_DERIVABLES,
  MAGNITUDES_OPERANDO,
  PATRON_DECIMAL_LABORATORIO,
} from '../../src/domain/laboratorioIa/contratoInterpretacionIntegral.js'
import { analizarCondicion, analizarFormula, ErrorEjecucionDerivacion, identificadoresDe } from '../../src/domain/laboratorioIa/ejecutorDerivaciones.js'
import { decimalDesde } from '../../src/utils/decimalCompras.js'
import { verificarCatalogo, verificarCatalogoContraRespuesta } from './catalogoDerivacionesIntegral3.js'
import { validarPatron } from './reglasCondicionalesLaboratorioIa.js'

// Laboratorio IA — contrato de entrada y salida para que una consulta posterior a la IA devuelva SOLAMENTE condiciones
// ejecutables asociadas a las derivaciones de un catálogo (catalogoDerivacionesIntegral3.js). AISLADO: no consulta a
// OpenAI ni contiene instrucciones para la IA; sólo define qué se le entrega, qué puede devolver y cómo SES lo valida.
//
// La respuesta no puede contener fórmulas: el esquema no tiene ese campo y cada condición se asocia a una derivación por
// su id. La condición usa la gramática del ejecutor (analizarCondicion) y sólo puede nombrar:
//  - los operandos que la derivación ya declara (se leen exactamente como los lee el ejecutor);
//  - operandosCondicion: datos adicionales que la condición necesita sólo para validar (columna, pie, maestro u otro
//    valor derivado), con la referencia estructurada de INTEGRAL_3, o un número capturado en un texto impreso
//    (TEXTO_DOCUMENTAL) con un patrón seguro, validado con validarPatron de las reglas IA;
//  - constantes comunes de la respuesta, con su justificación.
//
// El catálogo debe estar vinculado a su origen: la respuesta INTEGRAL_3 histórica o una huella externa congelada. Sus
// huellas internas no bastan, porque un catálogo alterado puede volver a calcularlas.

export const VERSION_CONDICIONES_DERIVACIONES = 'LABORATORIO_IA_CONDICIONES_EJECUTABLES_1'
export const VERSION_ENTRADA_CONDICIONES_DERIVACIONES = 'LABORATORIO_IA_ENTRADA_CONDICIONES_1'
export const NOMBRE_ESQUEMA_CONDICIONES_DERIVACIONES = 'laboratorio_ia_condiciones_derivaciones'
export const AUTORIAS_CONDICIONES = Object.freeze(['FIXTURE_TECNICO', 'IA'])
export const ORIGENES_OPERANDO_CONDICION = Object.freeze(['COLUMNA_DOCUMENTAL', 'APARICION_PIE', 'CONCEPTO_PIE', 'DATO_MAESTRO_SES', 'VALOR_DERIVADO', 'TEXTO_DOCUMENTAL'])

// ── Entrada: lo que se entrega a la IA ──

export const construirEntradaCondiciones = (catalogo) => ({
  version: VERSION_ENTRADA_CONDICIONES_DERIVACIONES,
  catalogoHuella: catalogo.huella,
  derivaciones: catalogo.derivaciones.map(({ id, destino, objetivo, derivacion }) => ({
    id,
    destino,
    objetivo,
    tipo: derivacion.tipo,
    formula: derivacion.formula ?? null,
    operandos: derivacion.operandos.map(({ identificador, origen, referencia, magnitud, valor, unidad, descripcion }) => ({ identificador, origen, referencia, magnitud, valor, unidad, descripcion })),
    condicionesEnLenguajeNatural: derivacion.condiciones ?? [],
  })),
})

// ── Salida: esquema estricto (Structured Outputs) ──

const objeto = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties })
const arreglo = (items) => ({ type: 'array', items })
const texto = { type: 'string' }
const entero = { type: ['integer', 'null'] }
const textoNulo = { type: ['string', 'null'] }
const enumerado = (valores) => ({ type: 'string', enum: [...valores] })

export const ESQUEMA_CONDICIONES_DERIVACIONES = objeto({
  version: enumerado([VERSION_CONDICIONES_DERIVACIONES]),
  catalogoHuella: texto,
  constantes: arreglo(objeto({ nombre: texto, valor: { type: 'string', pattern: PATRON_DECIMAL_LABORATORIO }, justificacion: texto })),
  condiciones: arreglo(objeto({
    derivacionId: texto,
    condicion: textoNulo,
    operandosCondicion: arreglo(objeto({
      identificador: texto,
      origen: enumerado(ORIGENES_OPERANDO_CONDICION),
      referencia: objeto({
        numeroLinea: entero,
        ordenColumna: entero,
        claveConcepto: textoNulo,
        ordenAparicion: entero,
        campoMaestro: { type: ['string', 'null'], enum: [...CAMPOS_MAESTRO, null] },
        componente: { type: ['string', 'null'], enum: [...COMPONENTES_DERIVABLES, null] },
        ordenDescuento: entero,
      }),
      magnitud: enumerado(MAGNITUDES_OPERANDO),
      // Sólo TEXTO_DOCUMENTAL: patrón seguro y grupo que captura un número del texto impreso (null en los demás orígenes).
      patron: textoNulo,
      grupo: entero,
    })),
    motivo: texto,
  })),
})

const ajv = new Ajv2020({ allErrors: true, strict: false })
const validarEsquema = ajv.compile(ESQUEMA_CONDICIONES_DERIVACIONES)

// ── Fixture técnico (NO es una respuesta de la IA) ──
// Arma una respuesta de condiciones para pruebas locales. Por omisión, todas las condiciones son verdaderas
// (`fixture_cero = fixture_cero`): sirve para comprobar la ejecución literal de cada fórmula, no para elegir fórmulas.
export const NOMBRE_CONSTANTE_FIXTURE = 'fixture_cero'
export const condicionesFixtureTecnico = (catalogo, { condiciones = {}, constantes = [], operandos = {} } = {}) => ({
  version: VERSION_CONDICIONES_DERIVACIONES,
  catalogoHuella: catalogo.huella,
  constantes: [{ nombre: NOMBRE_CONSTANTE_FIXTURE, valor: '0', justificacion: 'Fixture técnico: constante neutra de prueba.' }, ...constantes],
  condiciones: catalogo.derivaciones.map(({ id }) => ({
    derivacionId: id,
    condicion: Object.hasOwn(condiciones, id) ? condiciones[id] : `${NOMBRE_CONSTANTE_FIXTURE} = ${NOMBRE_CONSTANTE_FIXTURE}`,
    operandosCondicion: (operandos[id] ?? []).map((operando) => ({ patron: null, grupo: null, ...operando })),
    motivo: 'Fixture técnico: no es una condición de la IA.',
  })),
})

// ── Validación con el intérprete existente ──

const textoNoVacio = (valor) => typeof valor === 'string' && valor.trim() !== ''
const decimalONulo = (valor) => {
  try {
    return valor == null || String(valor).trim() === '' ? null : decimalDesde(String(valor).trim()).toFixed()
  } catch {
    return null
  }
}
// Un nombre es admitido si el intérprete lo acepta como identificador de una fórmula y también de una condición (donde
// y, o, no y existe están reservados).
const esIdentificador = (nombre) => {
  try {
    analizarCondicion(`${nombre} = ${nombre}`)
    return analizarFormula(nombre).tipo === 'identificador'
  } catch (error) {
    if (!(error instanceof ErrorEjecucionDerivacion)) throw error
    return false
  }
}

// Referencia completa de INTEGRAL_3 para un operando de condición.
export const referenciaCompleta = (referencia = {}) => ({
  numeroLinea: null, ordenColumna: null, claveConcepto: null, ordenAparicion: null, campoMaestro: null, componente: null, ordenDescuento: null, textoImpreso: null, ...referencia,
})
export const operandoDeCondicion = ({ identificador, origen, referencia, magnitud, patron = null, grupo = null }) => ({
  identificador, origen, referencia: referenciaCompleta(referencia), magnitud, patron, grupo, valor: null, unidad: null, descripcion: 'operando de una condición ejecutable',
})

// Destino de un operando VALOR_DERIVADO (el mismo criterio que usa el catálogo).
export const destinoDeReferencia = (referencia) => {
  if (referencia?.claveConcepto != null) return `PIE.${referencia.claveConcepto}`
  if (referencia?.componente === 'descuento') return `descuento.${referencia.ordenDescuento}`
  return referencia?.componente ?? null
}

const errorDeOperando = (operando, destino) => {
  const { origen, referencia: r } = operando
  if (origen === 'TEXTO_DOCUMENTAL') return validarPatron(operando.patron, operando.grupo)
  if (operando.patron != null || operando.grupo != null) return 'sólo un operando TEXTO_DOCUMENTAL lleva patrón y grupo'
  if (origen === 'COLUMNA_DOCUMENTAL' && !Number.isInteger(r.ordenColumna)) return 'COLUMNA_DOCUMENTAL necesita ordenColumna'
  if (origen === 'APARICION_PIE' && !Number.isInteger(r.ordenAparicion)) return 'APARICION_PIE necesita ordenAparicion'
  if (origen === 'CONCEPTO_PIE' && !textoNoVacio(r.claveConcepto)) return 'CONCEPTO_PIE necesita claveConcepto'
  if (origen === 'DATO_MAESTRO_SES' && r.campoMaestro == null) return 'DATO_MAESTRO_SES necesita campoMaestro'
  if (origen === 'VALOR_DERIVADO') {
    if (r.componente == null && !textoNoVacio(r.claveConcepto)) return 'VALOR_DERIVADO necesita componente o claveConcepto'
    if (r.componente === 'descuento' && !Number.isInteger(r.ordenDescuento)) return 'un descuento derivado necesita ordenDescuento'
    if (destinoDeReferencia(r) === destino) return 'una condición no puede depender del valor que la propia derivación obtiene'
  }
  return null
}

// Vinculación obligatoria del catálogo con su origen: { respuestaOriginal } (la respuesta INTEGRAL_3 histórica) o
// { huellaCongelada } (registrada fuera del catálogo al extraerlo).
export const verificarVinculoCatalogo = (catalogo, vinculo = {}) => {
  if (vinculo?.respuestaOriginal != null) return verificarCatalogoContraRespuesta(catalogo, vinculo.respuestaOriginal)
  if (typeof vinculo?.huellaCongelada === 'string' && vinculo.huellaCongelada !== '') return verificarCatalogo(catalogo, { huellaEsperada: vinculo.huellaCongelada })
  return { integro: false, errores: ['falta vincular el catálogo con la respuesta original o con una huella congelada'] }
}

// Valida la respuesta de condiciones contra el catálogo. No ejecuta nada. Una condición defectuosa se rechaza sola: su
// derivación queda sin condición ejecutable y nunca será aplicable.
export const validarCondicionesContraCatalogo = (respuesta, catalogo, { autoria, vinculo } = {}) => {
  const errores = []
  const integridad = verificarVinculoCatalogo(catalogo, vinculo)
  if (!integridad.integro) errores.push(...integridad.errores.map((mensaje) => `catálogo: ${mensaje}`))
  if (!AUTORIAS_CONDICIONES.includes(autoria)) errores.push('la autoría debe ser FIXTURE_TECNICO o IA: la fija SES, no la respuesta')
  if (!validarEsquema(respuesta)) {
    return {
      valido: false,
      errores: [...errores, ...validarEsquema.errors.map(({ instancePath, message }) => `esquema: ${instancePath || '/'} ${message}`)],
      autoria: autoria ?? null,
      constantes: {},
      condiciones: new Map(),
      rechazadas: [],
      sinCondicion: [],
    }
  }
  if (respuesta.catalogoHuella !== catalogo.huella) errores.push('la respuesta corresponde a otro catálogo (la huella no coincide)')

  const constantes = {}
  for (const { nombre, valor, justificacion } of respuesta.constantes) {
    if (!esIdentificador(nombre)) errores.push(`la constante «${nombre}» no es un identificador admitido`)
    else if (Object.hasOwn(constantes, nombre)) errores.push(`la constante «${nombre}» está repetida`)
    else if (decimalONulo(valor) == null || !textoNoVacio(justificacion)) errores.push(`la constante «${nombre}» necesita un valor decimal y una justificación`)
    else constantes[nombre] = decimalONulo(valor)
  }

  const porId = new Map(catalogo.derivaciones.map((entrada) => [entrada.id, entrada]))
  const condiciones = new Map()
  const rechazadas = []
  const vistas = new Set()
  for (const item of respuesta.condiciones) {
    const entrada = porId.get(item.derivacionId)
    const problemas = []
    if (entrada == null) {
      rechazadas.push({ derivacionId: item.derivacionId, errores: ['la derivación no existe en el catálogo'] })
      continue
    }
    if (vistas.has(item.derivacionId)) {
      rechazadas.push({ derivacionId: item.derivacionId, errores: ['la derivación tiene más de una condición'] })
      condiciones.delete(item.derivacionId)
      continue
    }
    vistas.add(item.derivacionId)
    if (item.condicion == null) continue // la IA declara que no puede expresarla: queda sin condición ejecutable
    if (!textoNoVacio(item.condicion)) problemas.push('la condición está vacía')
    const propios = entrada.derivacion.operandos.map(({ identificador }) => identificador)
    const extras = []
    for (const operando of item.operandosCondicion) {
      if (!esIdentificador(operando.identificador)) problemas.push(`el operando «${operando.identificador}» no es un identificador admitido`)
      else if ([...propios, ...extras.map(({ identificador }) => identificador)].includes(operando.identificador)) problemas.push(`el operando «${operando.identificador}» repite un nombre de la derivación`)
      else if (Object.hasOwn(constantes, operando.identificador)) problemas.push(`el operando «${operando.identificador}» es a la vez operando y constante`)
      const problema = errorDeOperando(operando, entrada.destino)
      if (problema) problemas.push(`operando «${operando.identificador}»: ${problema}`)
      extras.push(operando)
    }
    for (const nombre of propios) if (Object.hasOwn(constantes, nombre)) problemas.push(`la constante «${nombre}» repite un operando de la derivación`)
    let arbol = null
    if (problemas.length === 0) {
      try {
        arbol = analizarCondicion(item.condicion)
        const declarados = new Set([...propios, ...extras.map(({ identificador }) => identificador), ...Object.keys(constantes)])
        for (const nombre of identificadoresDe(arbol).todos) if (!declarados.has(nombre)) problemas.push(`«${nombre}» no es un operando de la derivación, un operando de condición ni una constante`)
      } catch (error) {
        if (!(error instanceof ErrorEjecucionDerivacion)) throw error
        problemas.push(`${error.codigo}: ${error.message}`)
      }
    }
    if (problemas.length > 0) rechazadas.push({ derivacionId: item.derivacionId, errores: problemas })
    else condiciones.set(item.derivacionId, { derivacionId: item.derivacionId, destino: entrada.destino, texto: item.condicion, arbol, extras, motivo: item.motivo })
  }
  const sinCondicion = catalogo.derivaciones.filter(({ id }) => !condiciones.has(id)).map(({ id }) => id)
  return { valido: errores.length === 0, errores, autoria: autoria ?? null, constantes, condiciones, rechazadas, sinCondicion }
}
