import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

import { destinoDe, idDerivacion } from './catalogoDerivacionesIntegral3.js'

// Laboratorio IA — experimento INTEGRAL_4: condiciones JavaScript que la IA declara junto con cada derivación. AISLADO:
// prepara esas condiciones para el adaptador de selección (adaptadorCondicionesDerivaciones.js) y las evalúa en un proceso
// hijo (ejecutorCondicionesJs.mjs). No traduce las condiciones a ninguna gramática: se ejecutan tal cual.
//
//  - Cada dato de la condición se lee del documento y del contexto SES en el renglón evaluado, con el mismo recorrido que
//    los operandos (el adaptador): NUMERO como número JavaScript (o null), TEXTO como el texto impreso (o null).
//  - Validación estática, sin ejecutar: nombres de datos, orígenes y referencias, y que la expresión compile.
//  - Una condición null con su explicación no es aplicable: su derivación nunca se selecciona.
// Experimental y sólo para la computadora de desarrollo: node:vm no es un aislamiento de seguridad.

export const VERSION_CONDICIONES_JS = 'LABORATORIO_IA_CONDICIONES_JS_1'
export const LIMITE_CONDICION_MS = 100
const RUTA_EJECUTOR = fileURLToPath(new URL('./ejecutorCondicionesJs.mjs', import.meta.url))
const IDENTIFICADOR_JS = /^[A-Za-z_$][\w$]*$/

// Ejecuta un lote de condiciones en un proceso hijo con límite por expresión y por proceso. Un fallo del proceso deja todo
// el lote en ERROR: nunca se interpreta como verdadero ni falso.
export const ejecutarCondicionesJs = (casos, { limiteMs = LIMITE_CONDICION_MS } = {}) => {
  if (casos.length === 0) return []
  const proceso = spawnSync(process.execPath, ['--max-old-space-size=128', RUTA_EJECUTOR], {
    input: JSON.stringify({ limiteMs, casos }),
    encoding: 'utf8',
    timeout: 5_000 + casos.length * limiteMs,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
    // Sin variables de entorno heredadas (credenciales, conexiones): sólo lo que Windows necesita para iniciar Node.
    env: process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {},
  })
  const fallo = (motivo) => casos.map(({ clave }) => ({ clave, estado: 'ERROR', error: `PROCESO: ${motivo}` }))
  if (proceso.error) return fallo(proceso.error.code === 'ETIMEDOUT' ? 'tiempo agotado del proceso' : proceso.error.message)
  if (proceso.status !== 0) return fallo(`terminó con código ${proceso.status}: ${String(proceso.stderr).slice(0, 300)}`)
  try {
    const resultados = JSON.parse(proceso.stdout)
    const porClave = new Map(resultados.map((resultado) => [resultado.clave, resultado]))
    return casos.map(({ clave }) => porClave.get(clave) ?? { clave, estado: 'ERROR', error: 'PROCESO: sin resultado' })
  } catch {
    return fallo('salida ilegible')
  }
}

const errorDeDato = (dato, destino) => {
  const { origen, tipo, referencia: r } = dato
  if (origen === 'DESCRIPCION_DOCUMENTAL' && tipo !== 'TEXTO') return 'un dato de la descripción es TEXTO'
  if (origen === 'VALOR_DERIVADO' && tipo !== 'NUMERO') return 'un valor derivado es NUMERO'
  if (origen === 'COLUMNA_DOCUMENTAL' && !Number.isInteger(r.ordenColumna)) return 'COLUMNA_DOCUMENTAL necesita ordenColumna'
  if (origen === 'APARICION_PIE' && !Number.isInteger(r.ordenAparicion)) return 'APARICION_PIE necesita ordenAparicion'
  if (origen === 'CONCEPTO_PIE' && !r.claveConcepto) return 'CONCEPTO_PIE necesita claveConcepto'
  if (origen === 'DATO_MAESTRO_SES' && !r.campoMaestro) return 'DATO_MAESTRO_SES necesita campoMaestro'
  if (origen === 'VALOR_DERIVADO') {
    if (r.componente == null && !r.claveConcepto) return 'VALOR_DERIVADO necesita componente o claveConcepto'
    if (r.componente === 'descuento' && !Number.isInteger(r.ordenDescuento)) return 'un descuento derivado necesita ordenDescuento'
    const dependencia = r.claveConcepto != null ? `PIE.${r.claveConcepto}` : r.componente === 'descuento' ? `descuento.${r.ordenDescuento}` : r.componente
    if (dependencia === destino) return 'la condición no puede depender del valor que la propia derivación obtiene'
  }
  return null
}

// Condiciones de cada derivación de una respuesta INTEGRAL_4, por el id del catálogo.
const condicionesDeRespuesta = (respuesta) => [
  ...(respuesta.renglones ?? []).flatMap((renglon) => (renglon.derivaciones ?? []).map((derivacion) => ({
    objetivo: { numeroLinea: renglon.numeroLinea, componente: derivacion.componente, ordenDescuento: derivacion.componente === 'descuento' ? derivacion.ordenDescuento : null },
    derivacion,
  }))),
  ...(respuesta.pie?.derivaciones ?? []).map((derivacion) => ({ objetivo: { claveConcepto: derivacion.claveConcepto }, derivacion })),
].map(({ objetivo, derivacion }) => ({
  id: idDerivacion(objetivo),
  destino: destinoDe(objetivo),
  condicionJs: derivacion.condicionJs ?? null,
  datosCondicion: derivacion.datosCondicion ?? [],
  explicacion: derivacion.explicacionCondicionJs ?? '',
  narrativas: derivacion.condiciones ?? [],
}))

// Preparado para el adaptador: mismas piezas que prepararCondiciones (validacion.condiciones, constantes) más evaluarLote.
// `registro` acumula cada evaluación (renglón, derivación, datos, resultado y error) para el informe.
export const prepararCondicionesJs = ({ catalogo, respuesta, limiteMs = LIMITE_CONDICION_MS }) => {
  const ids = new Set(catalogo.derivaciones.map(({ id }) => id))
  const condiciones = new Map()
  const rechazadas = []
  const abstenciones = []
  const declaradas = condicionesDeRespuesta(respuesta)
  for (const item of declaradas) {
    if (!ids.has(item.id)) {
      rechazadas.push({ derivacionId: item.id, errores: ['la derivación no está en el catálogo'] })
      continue
    }
    if (item.condicionJs == null) {
      const formato = item.datosCondicion.length > 0 || item.explicacion.trim() === '' ? ['una condición null lleva datosCondicion vacío y su explicación'] : []
      if (formato.length > 0) rechazadas.push({ derivacionId: item.id, errores: formato })
      else abstenciones.push({ derivacionId: item.id, explicacion: item.explicacion })
      continue
    }
    const errores = []
    if (item.condicionJs.trim() === '') errores.push('la condición está vacía')
    const nombres = item.datosCondicion.map(({ identificador }) => identificador)
    for (const dato of item.datosCondicion) {
      if (!IDENTIFICADOR_JS.test(dato.identificador)) errores.push(`«${dato.identificador}» no es un identificador JavaScript`)
      const problema = errorDeDato(dato, item.destino)
      if (problema) errores.push(`dato «${dato.identificador}»: ${problema}`)
    }
    for (const repetido of new Set(nombres.filter((nombre, indice) => nombres.indexOf(nombre) !== indice))) errores.push(`el dato «${repetido}» está repetido`)
    try {
      // Sólo compila (no ejecuta): detecta errores de sintaxis y sentencias, que no son una única expresión.
      new vm.Script(`'use strict';\n(${item.condicionJs}\n)`, { filename: 'condicion.js' })
    } catch (error) {
      errores.push(`la condición no es una expresión JavaScript válida: ${error.message}`)
    }
    if (errores.length > 0) {
      rechazadas.push({ derivacionId: item.id, errores })
      continue
    }
    condiciones.set(item.id, {
      derivacionId: item.id,
      destino: item.destino,
      js: item.condicionJs,
      nombres,
      tipos: Object.fromEntries(item.datosCondicion.map(({ identificador, tipo }) => [identificador, tipo])),
      extras: item.datosCondicion.map(({ identificador, origen, referencia, tipo }) => ({ identificador, origen, referencia, magnitud: 'OTRA', tipo, patron: null, grupo: null })),
    })
  }
  const registro = []
  const evaluarLote = (lote) => {
    const casos = lote.map(({ id, condicion, valores }) => ({
      clave: id,
      expresion: condicion.js,
      datos: Object.fromEntries(condicion.nombres.map((nombre) => {
        const valor = valores[nombre] ?? null
        return [nombre, valor == null ? null : condicion.tipos[nombre] === 'NUMERO' ? Number(valor) : String(valor)]
      })),
    }))
    const resultados = ejecutarCondicionesJs(casos, { limiteMs })
    const porId = {}
    resultados.forEach((resultado, indice) => {
      porId[resultado.clave] = resultado.estado
      registro.push({ objetivo: lote[indice].objetivo, derivacionId: resultado.clave, datos: casos[indice].datos, estado: resultado.estado, error: resultado.error ?? null })
    })
    return porId
  }
  return {
    version: VERSION_CONDICIONES_JS,
    catalogo,
    validacion: {
      valido: true,
      errores: [],
      constantes: {},
      condiciones,
      rechazadas,
      sinCondicion: catalogo.derivaciones.filter(({ id }) => !condiciones.has(id)).map(({ id }) => id),
    },
    declaradas,
    abstenciones,
    evaluarLote,
    registro,
    advertencias: [],
  }
}
