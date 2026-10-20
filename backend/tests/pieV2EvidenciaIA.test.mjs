import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { VERSION_EVIDENCIA_IA_PIE_V2, construirEvidenciaIAPieV2 } from '../src/domain/interpretacionPie/evidenciaIAPieV2.js'
import { verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { generarEscenarioPie } from './helpers/generadorPieSintetico.mjs'

// P7B-2 — evidencia para la IA del pie v2: lista blanca exacta, sin datos prohibidos (ni anidados),
// determinística y sin mutar sus argumentos. Escenarios SINTÉTICOS.

const sinIA = (entrada, operador = []) => ({ ...structuredClone(entrada), decisiones: { ia: null, operador, resolucionesTributariasOperador: [] } })
const escenario = (opciones = {}, semilla = 7) => {
  const { entrada, ids } = generarEscenarioPie(opciones, semilla)
  return { entrada, ids, respuesta: entrada.decisiones.ia }
}
const decisionIA = (respuesta, id) => {
  const { id: _id, explicacion: _explicacion, ...decision } = respuesta.observaciones.find((item) => item.id === id)
  return decision
}
const evidenciaDe = (entrada) => construirEvidenciaIAPieV2({ entrada, resultadoSinIA: verificarPieV2(entrada) })

const congelar = (valor) => {
  if (valor && typeof valor === 'object') {
    Object.freeze(valor)
    for (const hijo of Object.values(valor)) congelar(hijo)
  }
  return valor
}
const clavesRecursivas = (valor, ruta = '', acumulado = []) => {
  if (Array.isArray(valor)) valor.forEach((item, indice) => clavesRecursivas(item, `${ruta}[${indice}]`, acumulado))
  else if (valor && typeof valor === 'object') {
    for (const [clave, hijo] of Object.entries(valor)) {
      acumulado.push(`${ruta}.${clave}`)
      clavesRecursivas(hijo, `${ruta}.${clave}`, acumulado)
    }
  }
  return acumulado
}

test('lista blanca exacta en todos los niveles', () => {
  const { entrada, ids, respuesta } = escenario()
  const operador = [{ id: ids.neto, decision: decisionIA(respuesta, ids.neto) }]
  const evidencia = evidenciaDe(sinIA(entrada, operador))
  assert.deepEqual(Object.keys(evidencia), ['version', 'observaciones', 'detalle', 'contrasteDocumental', 'decisionesOperador', 'decisionesPerfil', 'residuo'])
  assert.equal(evidencia.version, VERSION_EVIDENCIA_IA_PIE_V2)
  for (const observacion of evidencia.observaciones) {
    assert.deepEqual(Object.keys(observacion), ['id', 'orden', 'etiquetaImpresa', 'valorImpreso', 'valorNumerico', 'material'])
  }
  assert.deepEqual(Object.keys(evidencia.detalle), ['columnas', 'renglones', 'netoSes', 'ivaSes', 'tributosLinea', 'tolerancias'])
  for (const columna of evidencia.detalle.columnas) assert.deepEqual(Object.keys(columna), ['ordenColumna', 'encabezado', 'magnitud'])
  for (const renglon of evidencia.detalle.renglones) {
    assert.deepEqual(Object.keys(renglon), ['numeroLinea', 'cantidadDocumental', 'cantidadSes', 'celdas'])
    for (const celda of renglon.celdas) assert.deepEqual(Object.keys(celda), ['ordenColumna', 'valorNumerico'])
  }
  assert.deepEqual(Object.keys(evidencia.detalle.netoSes), ['NETO_GRAVADO', 'NETO_NO_GRAVADO', 'EXENTO'])
  assert.deepEqual(Object.keys(evidencia.detalle.tolerancias), ['neto', 'iva', 'tributosLinea'])
  assert.deepEqual(Object.keys(evidencia.contrasteDocumental), ['totalesExtraidos', 'ivaExtraido', 'tributosGlobalesExtraidos'])
  assert.deepEqual(Object.keys(evidencia.contrasteDocumental.totalesExtraidos), ['netoGravado', 'netoNoGravado', 'exento', 'iva', 'total', 'tributosTotalesExtraidos'])
  for (const tributo of evidencia.contrasteDocumental.tributosGlobalesExtraidos) {
    assert.deepEqual(Object.keys(tributo), ['codigoObservado', 'descripcionObservada', 'baseImponible', 'alicuota', 'importe'])
  }
  assert.deepEqual(evidencia.decisionesOperador, [{ id: ids.neto, fija: true, decision: decisionIA(respuesta, ids.neto) }])
  assert.ok(!evidencia.residuo.includes(ids.neto))
  // Los importes de SES y las observaciones son exactamente los de P2 y P1.
  assert.deepEqual(evidencia.detalle.netoSes, entrada.detalle.netoSes)
  assert.deepEqual(evidencia.detalle.ivaSes, entrada.detalle.ivaSes)
  assert.deepEqual(evidencia.observaciones.map(({ id }) => id), verificarPieV2(sinIA(entrada)).observaciones.map(({ id }) => id))
})

test('ningún campo prohibido, ni siquiera anidado, aunque la entrada los traiga', () => {
  const { entrada } = escenario()
  const contaminada = sinIA(entrada, [])
  // Lo que la evidencia NUNCA debe trasladar, plantado en todos los lugares posibles.
  contaminada.contexto = { documentoId: 'DOC-SECRETO-1', versionDatos: '2026-10-17T09:30:00.000Z' }
  contaminada.configuracionTributos = [{ identidadTributaria: { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-B' }, tributoSesId: 777, tributosRolesID: 2, origenConfiguracion: { fuente: 'IDENTIDAD_EMPRESA', id: 9, updatedAt: null } }]
  contaminada.documento.totalesExtraidos.razonSocial = 'EMISOR SECRETO SA'
  contaminada.documento.ivaExtraido[0].mapping = { id: 1 }
  contaminada.documento.tributosGlobalesExtraidos[0].tributoSesId = 777
  contaminada.detalle.renglones[0].celdas.push({ ordenColumna: 99, valorImpreso: 'DESCRIPCION DE ARTICULO SECRETA', valorNumerico: null })
  contaminada.detalle.renglones[0].descripcion = 'DESCRIPCION DE ARTICULO SECRETA'
  contaminada.detalle.columnas[0].semantica = 'DESCRIPCION'
  contaminada.encabezado = { numero: '12345678', proveedor: 'EMISOR SECRETO SA' }
  contaminada.decisiones.resolucionesTributariasOperador = []
  const evidencia = construirEvidenciaIAPieV2({ entrada: contaminada, resultadoSinIA: verificarPieV2(sinIA(entrada, [])) })
  const texto = JSON.stringify(evidencia)
  for (const prohibido of ['DOC-SECRETO-1', '2026-10-17T09:30:00.000Z', 'EMISOR SECRETO', 'DESCRIPCION DE ARTICULO SECRETA', '777', 'IDENTIDAD_EMPRESA']) {
    assert.equal(texto.includes(prohibido), false, prohibido)
  }
  const prohibidas = /\.(razonSocial|cuit|proveedor\w*|documentoId|versionDatos|contexto|configuracion\w*|catalogo\w*|tributoSesId|tributosRolesID|origenConfiguracion|mapping\w*|mapeo\w*|resolucionesTributariasOperador|explicacion|semantica|descripcion|valorImpreso)$/i
  for (const ruta of clavesRecursivas(evidencia)) {
    // valorImpreso sólo como texto impreso del pie (observaciones), nunca de celdas del detalle.
    if (/^\.observaciones\[\d+\]\.valorImpreso$/.test(ruta)) continue
    assert.doesNotMatch(ruta, prohibidas, ruta)
  }
  // "encabezado" sólo como encabezado de columna, nunca el del comprobante.
  for (const ruta of clavesRecursivas(evidencia).filter((item) => item.endsWith('.encabezado'))) {
    assert.match(ruta, /^\.detalle\.columnas\[\d+\]\.encabezado$/)
  }
})

test('determinística y sin mutar sus argumentos (congelados); serializable sin pérdida', () => {
  const { entrada } = escenario({ percepciones: 2 }, 11)
  const base = sinIA(entrada)
  const resultado = verificarPieV2(base)
  const copias = [structuredClone(base), structuredClone(resultado)]
  congelar(base)
  congelar(resultado)
  const primera = construirEvidenciaIAPieV2({ entrada: base, resultadoSinIA: resultado })
  const segunda = construirEvidenciaIAPieV2({ entrada: base, resultadoSinIA: resultado })
  assert.deepEqual(primera, segunda)
  assert.deepEqual([base, resultado], copias)
  assert.deepEqual(JSON.parse(JSON.stringify(primera)), primera)
})

test('residuo en la evidencia: sólo observaciones con importe sin decisión del operador', () => {
  const { entrada, ids, respuesta } = escenario({ sinImporte: 2 })
  const operador = [ids.neto, ids.total].map((id) => ({ id, decision: decisionIA(respuesta, id) }))
  const base = sinIA(entrada, operador)
  const resultado = verificarPieV2(base)
  const evidencia = construirEvidenciaIAPieV2({ entrada: base, resultadoSinIA: resultado })
  const materiales = resultado.observaciones.filter(({ material }) => material).map(({ id }) => id)
  assert.deepEqual(evidencia.residuo, materiales.filter((id) => id !== ids.neto && id !== ids.total))
  for (const id of [ids['sinImporte:0'], ids['sinImporte:1']]) assert.equal(evidencia.residuo.includes(id), false)
})

test('estático: el módulo de evidencia sólo importa dominio y no toca entorno, reloj, red ni base', async () => {
  for (const archivo of ['evidenciaIAPieV2.js', 'propuestaIAPieV2.js']) {
    const fuente = await readFile(new URL(`../src/domain/interpretacionPie/${archivo}`, import.meta.url), 'utf8')
    for (const [, origen] of fuente.matchAll(/from\s+'([^']+)'/g)) assert.match(origen, /^\.\/[\w]+\.js$/, `${archivo} importa ${origen}`)
    assert.doesNotMatch(fuente, /process\.env|Date\.now|new Date\(|Math\.random|fetch\(|prisma|openai|services\/|readFile|console\./i, archivo)
  }
})
