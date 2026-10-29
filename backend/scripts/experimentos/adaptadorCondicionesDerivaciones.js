import {
  crearEjecutorDerivaciones,
  ErrorEjecucionDerivacion,
  evaluarCondicion,
  identificadoresDe,
  trasladarDerivacion,
} from '../../src/domain/laboratorioIa/ejecutorDerivaciones.js'
import { VERSION_RESPUESTA_LABORATORIO_IA } from '../../src/domain/laboratorioIa/contratoInterpretacionIntegral.js'
import { decimalDesde } from '../../src/utils/decimalCompras.js'
import { jsonCanonico } from './catalogoDerivacionesIntegral3.js'
import { destinoDeReferencia, operandoDeCondicion, validarCondicionesContraCatalogo } from './contratoCondicionesDerivaciones.js'

// Laboratorio IA — adaptador experimental: vincula cada condición ejecutable con la fórmula ORIGINAL de INTEGRAL_3 y
// permite seleccionar la fórmula aplicable en un renglón (o en el pie). AISLADO, puro y en memoria: no consulta a
// OpenAI, no persiste nada y no participa del circuito operativo.
//
// SES no decide qué fórmula corresponde: sólo evalúa las condiciones que se le entregan, con la lógica de tres valores
// del intérprete, y aplica la regla de reglasCondicionalesLaboratorioIa.js: exactamente una alternativa verdadera →
// esa fórmula; ninguna → PENDIENTE; varias → CONTRADICCION (se abstiene). No depende del orden ni de ningún proveedor.
//
// INTEGRAL_3 declara una derivación por renglón: un mismo destino repite la misma fórmula en varios renglones. Dos
// derivaciones son la MISMA alternativa si, trasladadas al renglón evaluado, el ejecutor leería exactamente los mismos
// datos con la misma fórmula (claveEquivalencia). Es una comparación estructural, no económica: fórmulas distintas, o
// iguales con otros operandos u otras constantes, son alternativas distintas aunque den el mismo número. Si sólo una
// alternativa tiene condiciones verdaderas, se ejecutan todas sus instancias y deben dar el mismo resultado.
//
// No reimplementa la lectura de operandos ni la aritmética: delega en el ejecutor de derivaciones.
//  - Cada operando (de la derivación o de la condición) se lee con una derivación de sondeo cuya fórmula es su propio
//    identificador, de modo que se resuelve con las reglas, referencias y procedencias del ejecutor.
//  - La fórmula original se ejecuta tal cual (trasladada al renglón evaluado; nunca se reescribe).
//  - Los valores derivados salen de las alternativas ya seleccionadas en ese mismo renglón.
//  - Un operando TEXTO_DOCUMENTAL de una condición se lee como en las reglas IA: patrón seguro (validarPatron), sin
//    banderas, sobre los primeros 200 caracteres del texto impreso, primera coincidencia, grupo numérico.
// Las condiciones del ejemplo de pruebas locales son fixtures técnicos (autoria FIXTURE_TECNICO): no son de la IA.
//
// Otras formas de condición (por ejemplo, JavaScript) usan el mismo recorrido: el preparado declara `evaluarLote`, que
// recibe las condiciones de un destino con los datos ya leídos y devuelve VERDADERA, FALSA o ERROR por derivación. Cada
// condición declara `nombres` (los datos que necesita) y `extras` (de dónde salen); un extra con tipo TEXTO se lee como
// texto impreso, sin convertirlo en número.

export const VERSION_ADAPTADOR_CONDICIONES = 'LABORATORIO_IA_ADAPTADOR_CONDICIONES_1'
export const ESTADOS_SELECCION_DERIVACION = Object.freeze(['APLICADA', 'PENDIENTE', 'CONTRADICCION', 'SIN_CANDIDATAS'])

const textoDeErrores = (errores) => errores.map(({ codigo, mensaje }) => `${codigo}: ${mensaje}`).join('; ')
// Mismo límite que reglasCondicionalesLaboratorioIa.js para el texto al que se aplica un patrón.
const LARGO_MAXIMO_TEXTO = 200
const decimalONulo = (valor) => {
  try {
    return valor == null || String(valor).trim() === '' ? null : decimalDesde(String(valor).trim()).toFixed()
  } catch {
    return null
  }
}

// Lo que el ejecutor lee de cada operando, por origen (ejecutorDerivaciones.js, resolverOperando). Lo demás (por ejemplo,
// el texto impreso anotado en una celda o el valor que la IA declaró para una celda) es documentación y no se compara:
// el ejecutor vuelve a leer el dato de la fuente. El valor declarado sólo cuenta donde el ejecutor lo usa como dato.
const CAMPOS_LEIDOS = Object.freeze({
  COLUMNA_DOCUMENTAL: ['numeroLinea', 'ordenColumna'],
  APARICION_PIE: ['ordenAparicion'],
  CONCEPTO_PIE: ['claveConcepto'],
  DATO_MAESTRO_SES: ['numeroLinea', 'campoMaestro'],
  DESCRIPCION_DOCUMENTAL: ['numeroLinea', 'ordenColumna', 'textoImpreso'],
  VALOR_DERIVADO: ['numeroLinea', 'componente', 'ordenDescuento', 'claveConcepto'],
})
const USA_VALOR_DECLARADO = new Set(['CONSTANTE', 'DESCRIPCION_DOCUMENTAL', 'OTRA'])
export const claveEquivalencia = (derivacion) => jsonCanonico({
  tipo: derivacion.tipo,
  formula: derivacion.formula ?? null,
  operandos: (derivacion.operandos ?? [])
    .map(({ identificador, origen, referencia, magnitud, valor }) => ({
      identificador,
      origen,
      magnitud,
      referencia: Object.fromEntries((CAMPOS_LEIDOS[origen] ?? []).map((campo) => [campo, referencia?.[campo] ?? null])),
      ...(USA_VALOR_DECLARADO.has(origen) ? { valor: decimalONulo(valor) ?? valor ?? null } : {}),
    }))
    .sort((a, b) => (a.identificador < b.identificador ? -1 : a.identificador > b.identificador ? 1 : 0)),
})

// Condiciones listas para evaluar: valida la respuesta contra el catálogo y la vinculación del catálogo con su origen
// ({ respuestaOriginal } o { huellaCongelada }, obligatoria).
export const prepararCondiciones = ({ catalogo, respuesta, autoria, vinculo }) => {
  const validacion = validarCondicionesContraCatalogo(respuesta, catalogo, { autoria, vinculo })
  return {
    version: VERSION_ADAPTADOR_CONDICIONES,
    catalogo,
    validacion,
    advertencias: [
      ...(autoria === 'FIXTURE_TECNICO' ? ['Condiciones de prueba técnica: no son de la IA. Prueban la conexión, no la economía ni la reutilización entre facturas.'] : []),
    ],
  }
}

// Evalúa todos los destinos de un ámbito: un renglón ({ numeroLinea }) o el pie ({ pie: true }).
//  - `candidatas` (opcional): filtro explícito del que llama sobre las entradas del catálogo. Por omisión, todas las del ámbito.
export const evaluarAmbito = ({ preparado, entrada, ambito, candidatas = () => true }) => {
  const { catalogo, validacion } = preparado
  if (!validacion.valido) return { ambito, evaluado: false, errores: validacion.errores, destinos: [] }
  const enPie = ambito.pie === true
  const numeroLinea = enPie ? null : ambito.numeroLinea
  const delAmbito = catalogo.derivaciones.filter((item) => (enPie ? item.objetivo.claveConcepto != null : item.objetivo.numeroLinea != null) && candidatas(item))
  const porDestino = new Map()
  for (const item of delAmbito) porDestino.set(item.destino, [...(porDestino.get(item.destino) ?? []), item])

  const seleccionadas = new Map() // destino → derivación trasladada que ya se aplicó (para los valores derivados)
  const resultados = new Map()
  const enCurso = []

  // El ejecutor trabaja sobre una respuesta sintética con las alternativas ya aplicadas en este ámbito.
  const nuevoEjecutor = () => {
    const aplicadas = [...seleccionadas.values()]
    return crearEjecutorDerivaciones({
      entrada,
      compararConDeclarado: false,
      respuesta: {
        version: VERSION_RESPUESTA_LABORATORIO_IA,
        renglones: enPie ? [] : [{ numeroLinea, derivaciones: aplicadas.map(({ derivacion }) => derivacion) }],
        pie: { conceptos: [], derivaciones: enPie ? aplicadas.map(({ derivacion }) => derivacion) : [] },
      },
    })
  }
  const trasladar = (item) => {
    const desde = enPie ? null : item.objetivo.numeroLinea
    const hacia = enPie ? null : numeroLinea
    const condicion = validacion.condiciones.get(item.id)
    return {
      derivacion: trasladarDerivacion(item.derivacion, { desde, hacia }),
      extras: trasladarDerivacion({ operandos: (condicion?.extras ?? []).map((extra) => ({ ...operandoDeCondicion(extra), ...(extra.tipo == null ? {} : { tipo: extra.tipo }) })) }, { desde, hacia }).operandos,
    }
  }
  const objetivoDe = (item) => (enPie ? { claveConcepto: item.objetivo.claveConcepto } : { ...item.objetivo, numeroLinea })

  // Número capturado por un patrón seguro en el texto impreso de una celda (o de la descripción, sin ordenColumna).
  const leerTexto = ({ referencia, patron, grupo }) => {
    const linea = referencia.numeroLinea ?? numeroLinea
    const renglon = (entrada?.observadoEnDocumento?.renglones ?? []).find((item) => item.numeroLinea === linea)
    if (renglon == null) return null
    const texto = referencia.ordenColumna == null
      ? renglon.descripcionImpresa
      : (renglon.celdas ?? []).find((celda) => celda.ordenColumna === referencia.ordenColumna)?.valorImpreso
    return decimalONulo(new RegExp(patron).exec(String(texto ?? '').slice(0, LARGO_MAXIMO_TEXTO))?.[grupo])
  }
  // Texto impreso tal cual (dato de tipo TEXTO): celda, descripción, etiqueta del pie o campo del maestro.
  const leerTextoImpreso = ({ origen, referencia }) => {
    const observado = entrada?.observadoEnDocumento ?? {}
    const linea = referencia.numeroLinea ?? numeroLinea
    const renglon = (observado.renglones ?? []).find((item) => item.numeroLinea === linea)
    const celda = () => (renglon?.celdas ?? []).find((item) => item.ordenColumna === referencia.ordenColumna)?.valorImpreso ?? null
    if (origen === 'COLUMNA_DOCUMENTAL') return celda()
    if (origen === 'DESCRIPCION_DOCUMENTAL') return referencia.ordenColumna == null ? renglon?.descripcionImpresa ?? null : celda()
    if (origen === 'APARICION_PIE') return (observado.pie?.apariciones ?? []).find((item) => item.orden === referencia.ordenAparicion)?.etiquetaImpresa ?? null
    if (origen === 'CONCEPTO_PIE') return (observado.pie?.conceptos ?? []).find((item) => item.claveConcepto === referencia.claveConcepto)?.descripcionImpresa ?? null
    if (origen === 'DATO_MAESTRO_SES') {
      const maestro = (entrada?.conocidoPorSes?.articulosPorRenglon ?? []).find((item) => item.numeroLinea === linea)?.maestro
      const valor = maestro?.disponible === true ? maestro[referencia.campoMaestro] : null
      return valor == null ? null : String(valor)
    }
    return null
  }
  // Lee un operando con el ejecutor (derivación de sondeo cuya fórmula es el propio identificador).
  // Con `soloExtras` (condiciones que declaran sus propios datos) no se leen los operandos de la fórmula.
  const leerOperando = (ejecutor, item, derivacionTrasladada, extras, identificador, soloExtras = false) => {
    const textual = extras.find((operando) => operando.identificador === identificador && operando.origen === 'TEXTO_DOCUMENTAL')
    if (textual) return leerTexto(textual)
    const impreso = extras.find((operando) => operando.identificador === identificador && operando.tipo === 'TEXTO')
    if (impreso) return leerTextoImpreso(impreso)
    const sondeo = { tipo: 'FORMULA', formula: identificador, operandos: soloExtras ? extras : [...derivacionTrasladada.operandos, ...extras], condiciones: [], reutilizacion: 'NO_DETERMINADA', motivo: 'lectura de un operando' }
    const lectura = ejecutor.ejecutarDerivacion(sondeo, objetivoDe(item))
    return lectura.estado === 'NO_REPRODUCIBLE' ? null : lectura.valorReconstruido
  }

  const resolver = (destino) => {
    if (resultados.has(destino)) return resultados.get(destino)
    const items = porDestino.get(destino) ?? []
    const base = { destino, estado: 'SIN_CANDIDATAS', derivacionId: null, valor: null, ejecucion: null, condiciones: {}, descartadas: [], motivo: null }
    if (enCurso.includes(destino)) return { ...base, estado: 'PENDIENTE', motivo: `dependencia circular: ${[...enCurso, destino].join(' → ')}` }
    enCurso.push(destino)
    const evaluables = items.filter((item) => validacion.condiciones.has(item.id))
    const descartadas = items.filter((item) => !validacion.condiciones.has(item.id)).map(({ id }) => ({ derivacionId: id, motivo: 'sin condición ejecutable válida' }))
    const traslados = new Map(evaluables.map((item) => [item.id, trasladar(item)]))
    // Primero los valores de los que dependen los operandos de las candidatas (de la derivación y de su condición).
    for (const { derivacion, extras } of traslados.values()) {
      for (const operando of [...derivacion.operandos, ...extras]) {
        if (operando.origen !== 'VALOR_DERIVADO') continue
        const dependencia = destinoDeReferencia(operando.referencia)
        if (dependencia !== destino && porDestino.has(dependencia)) resolver(dependencia)
      }
    }
    const ejecutor = nuevoEjecutor()
    const condiciones = {}
    const lecturas = {}
    const lote = []
    for (const item of evaluables) {
      const condicion = validacion.condiciones.get(item.id)
      const { derivacion, extras } = traslados.get(item.id)
      const valores = new Map(Object.entries(validacion.constantes))
      for (const nombre of condicion.nombres ?? identificadoresDe(condicion.arbol).todos) {
        if (!valores.has(nombre)) valores.set(nombre, leerOperando(ejecutor, item, derivacion, extras, nombre, condicion.nombres != null))
      }
      lecturas[item.id] = Object.fromEntries([...valores].filter(([nombre]) => !Object.hasOwn(validacion.constantes, nombre)))
      if (preparado.evaluarLote) {
        lote.push({ id: item.id, condicion, valores: lecturas[item.id], objetivo: objetivoDe(item) })
        continue
      }
      try {
        condiciones[item.id] = evaluarCondicion(condicion.arbol, valores)
      } catch (error) {
        if (!(error instanceof ErrorEjecucionDerivacion)) throw error
        condiciones[item.id] = 'ERROR'
      }
    }
    if (lote.length > 0) Object.assign(condiciones, preparado.evaluarLote(lote))
    enCurso.pop()
    const completo = { ...base, condiciones, descartadas }
    let resultado
    if (items.length === 0) resultado = base
    else {
      // Todas las condiciones se evalúan siempre: el resultado no depende del orden de las derivaciones.
      const verdaderas = evaluables.filter(({ id }) => condiciones[id] === 'VERDADERA')
      // Alternativas: instancias verdaderas agrupadas por equivalencia estructural (ids ordenados, sin depender del orden).
      const alternativas = new Map()
      for (const item of verdaderas) {
        const clave = claveEquivalencia(traslados.get(item.id).derivacion)
        alternativas.set(clave, [...(alternativas.get(clave) ?? []), item].sort((a, b) => (a.id < b.id ? -1 : 1)))
      }
      if (alternativas.size > 1) {
        resultado = {
          ...completo, estado: 'CONTRADICCION',
          motivo: `varias alternativas distintas con condición verdadera: ${[...alternativas.values()].map((grupo) => grupo.map(({ id }) => id).join(' = ')).sort().join(' | ')}`,
        }
      } else if (verdaderas.length === 0) {
        const dudosas = Object.entries(condiciones).filter(([, valor]) => valor !== 'FALSA').map(([id]) => id)
        resultado = {
          ...completo, estado: 'PENDIENTE',
          motivo: evaluables.length === 0
            ? 'ninguna derivación tiene una condición ejecutable'
            : dudosas.length > 0 ? `condición indeterminada o con error (falta un dato): ${dudosas.join(', ')}` : 'ninguna condición es verdadera',
        }
      } else {
        // Una sola alternativa: se ejecutan todas sus instancias; deben dar el mismo resultado.
        const [instancias] = [...alternativas.values()]
        const ejecuciones = instancias.map((item) => ejecutor.ejecutarDerivacion(traslados.get(item.id).derivacion, objetivoDe(item)))
        const [elegida] = instancias
        const [ejecucion] = ejecuciones
        const firma = ({ estado, valorReconstruido, supuestos }) => jsonCanonico({ estado, valorReconstruido, supuestos })
        const elegido = {
          ...completo,
          derivacionId: elegida.id,
          derivacionesEquivalentes: instancias.map(({ id }) => id),
          lecturasCondicion: lecturas[elegida.id],
        }
        if (ejecuciones.some((otra) => firma(otra) !== firma(ejecucion))) {
          resultado = { ...elegido, derivacionId: null, estado: 'CONTRADICCION', motivo: `las instancias equivalentes ${instancias.map(({ id }) => id).join(', ')} no producen el mismo resultado` }
        } else if (ejecucion.estado === 'NO_REPRODUCIBLE') {
          resultado = { ...elegido, estado: 'PENDIENTE', ejecucion: resumenEjecucion(ejecucion), motivo: `la fórmula de ${elegida.id} no se pudo ejecutar: ${textoDeErrores(ejecucion.errores)}` }
        } else {
          seleccionadas.set(destino, traslados.get(elegida.id))
          resultado = { ...elegido, estado: 'APLICADA', valor: ejecucion.valorReconstruido, ejecucion: resumenEjecucion(ejecucion) }
        }
      }
    }
    resultados.set(destino, resultado)
    return resultado
  }

  const destinos = [...porDestino.keys()].map(resolver)
  return { ambito, evaluado: true, errores: [], destinos }
}

const resumenEjecucion = (ejecucion) => ({
  estado: ejecucion.estado,
  formula: ejecucion.formula,
  supuestos: ejecucion.supuestos,
  dependencias: ejecucion.dependencias,
  errores: ejecucion.errores,
})
