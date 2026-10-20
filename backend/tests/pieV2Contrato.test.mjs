import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  ESQUEMA_ENTRADA_PIE_V2,
  ESQUEMA_RESPUESTA_IA_PIE_V2,
  validarRespuestaIAPieV2,
} from '../src/domain/interpretacionPie/contratoPieV2.js'
import { verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { conRespuesta, generarEscenarioPie } from './helpers/generadorPieSintetico.mjs'

// Contrato v2 del pie: forma exacta de entrada y de respuesta de la IA, pureza del dominio y
// serialización. Documentos sintéticos con etiquetas aleatorias.

const recorrerObjetos = (esquema, visitar) => {
  if (esquema == null || typeof esquema !== 'object') return
  if (esquema.type === 'object' && esquema.properties) visitar(esquema)
  for (const valor of Object.values(esquema)) {
    if (Array.isArray(valor)) valor.forEach((item) => recorrerObjetos(item, visitar))
    else if (typeof valor === 'object') recorrerObjetos(valor, visitar)
  }
}

test('el esquema de la IA es estricto: todo objeto cierra sus propiedades y las exige todas', () => {
  let objetos = 0
  recorrerObjetos(ESQUEMA_RESPUESTA_IA_PIE_V2, (esquema) => {
    objetos += 1
    assert.equal(esquema.additionalProperties, false)
    assert.deepEqual([...esquema.required].sort(), Object.keys(esquema.properties).sort())
  })
  assert.ok(objetos >= 5)
  recorrerObjetos(ESQUEMA_ENTRADA_PIE_V2.properties.detalle, (esquema) => assert.equal(esquema.additionalProperties, false))
})

test('la respuesta coherente valida; campos extra, faltantes, ids sin forma o roles desconocidos no', () => {
  const { entrada } = generarEscenarioPie({}, 3)
  const respuesta = entrada.decisiones.ia
  assert.deepEqual(validarRespuestaIAPieV2(respuesta), { valida: true, errores: [] })
  const [primera] = respuesta.observaciones
  const variantes = [
    { ...respuesta, extra: 1 },
    { ...respuesta, observaciones: [{ ...primera, extra: true }] },
    { ...respuesta, observaciones: [(({ incluye: _incluye, ...resto }) => resto)(primera)] },
    { ...respuesta, observaciones: [{ ...primera, id: '4' }] },
    { ...respuesta, observaciones: [{ ...primera, rol: 'RESUMEN' }] },
    { ...respuesta, observaciones: [{ ...primera, operacion: { tipo: 'RESTA', objetivo: null, sumandos: [], columnas: [] } }] },
    { ...respuesta, observaciones: [{ ...primera, alicuotaIva: '21' }] },
  ]
  for (const variante of variantes) assert.equal(validarRespuestaIAPieV2(variante).valida, false, JSON.stringify(variante).slice(0, 120))
})

test('entrada inválida: no se evalúa y se informa como tal, sin lanzar', () => {
  const { entrada } = generarEscenarioPie({}, 3)
  const sinTolerancias = structuredClone(entrada)
  delete sinTolerancias.detalle.tolerancias
  const resultado = verificarPieV2(sinTolerancias)
  assert.equal(resultado.apto, false)
  assert.equal(resultado.motivoNoApto, 'ENTRADA_INVALIDA')
  assert.ok(resultado.errores.length > 0)
  assert.equal(verificarPieV2({ ...entrada, sobrante: 1 }).motivoNoApto, 'ENTRADA_INVALIDA')
  const destinoDesconocido = structuredClone(entrada)
  destinoDesconocido.detalle.tributosLinea[0].destino = 'OTRO_DESTINO'
  assert.equal(verificarPieV2(destinoDesconocido).motivoNoApto, 'ENTRADA_INVALIDA')
})

test('una respuesta de IA que no cumple el contrato vuelve la verificación NO_APLICABLE', () => {
  const { entrada } = generarEscenarioPie({}, 3)
  const resultado = verificarPieV2(conRespuesta(entrada, (ia) => ({ ...ia, estado: 'OK' })))
  assert.equal(resultado.verificacionV2.estado, 'NO_APLICABLE')
  assert.ok(resultado.verificacionV2.incoherencias.some(({ codigo }) => codigo === 'RESPUESTA_IA_INVALIDA'))
})

const congelar = (valor) => {
  if (valor && typeof valor === 'object') {
    Object.values(valor).forEach(congelar)
    Object.freeze(valor)
  }
  return valor
}

test('pureza: no muta la entrada (congelada) y la salida es serializable sin pérdida', () => {
  const { entrada } = generarEscenarioPie({}, 11)
  const copia = structuredClone(entrada)
  const resultado = verificarPieV2(congelar(entrada))
  assert.deepEqual(entrada, copia)
  assert.deepEqual(JSON.parse(JSON.stringify(resultado)), resultado)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA')
})

test('pureza: el módulo no hace I/O, no lee el entorno, no usa reloj ni azar y no depende de servicios', async () => {
  const carpeta = new URL('../src/domain/interpretacionPie/', import.meta.url)
  const archivos = (await readdir(carpeta)).filter((nombre) => nombre.endsWith('.js'))
  assert.ok(archivos.length >= 7)
  // La normalización de encabezados del perfil (también dominio puro) da la clave portable del pie aprendido.
  const permitidos = /^(?:\.\/[\w]+\.js|\.\.\/\.\.\/utils\/(?:decimalCompras|pieFacturaDocumentoCompras)\.js|\.\.\/interpretacionFactura\/normalizacion\.js|node:crypto|ajv\/dist\/2020\.js)$/
  for (const archivo of archivos) {
    const fuente = await readFile(new URL(archivo, carpeta), 'utf8')
    for (const [, origen] of fuente.matchAll(/from\s+'([^']+)'/g)) assert.match(origen, permitidos, `${archivo} importa ${origen}`)
    assert.doesNotMatch(fuente, /process\.env|Date\.now|new Date\(|Math\.random|fetch\(|prisma|readFile|writeFile|console\./, archivo)
  }
})

test('sin proveedores: el dominio y el generador no contienen nombres, CUIT ni reglas por proveedor', async () => {
  const archivos = (await readdir(new URL('../src/domain/interpretacionPie/', import.meta.url), { recursive: true }))
    .filter((nombre) => nombre.endsWith('.js'))
  assert.ok(archivos.some((nombre) => nombre.includes('entrada')), 'incluye el adaptador de P2')
  const fuentes = await Promise.all([
    ...archivos.map((nombre) => readFile(new URL(`../src/domain/interpretacionPie/${nombre.replaceAll('\\', '/')}`, import.meta.url), 'utf8')),
    readFile(new URL('./helpers/generadorPieSintetico.mjs', import.meta.url), 'utf8'),
  ])
  for (const fuente of fuentes) {
    assert.doesNotMatch(fuente, /trafigura|nanni|globalterra|baidist|maxiconsumo|cuit|proveedorId/i)
  }
})

test('integridad del detalle: cualquier clave duplicada vuelve la entrada no aplicable, sin último-gana ni suma', () => {
  const { entrada } = generarEscenarioPie({ renglones: 2, tributosLinea: ['ICL', 'IDC'] }, 12)
  const casos = [
    ['COLUMNA_DUPLICADA', (copia) => copia.detalle.columnas.push({ ...copia.detalle.columnas[0] })],
    ['RENGLON_DUPLICADO', (copia) => copia.detalle.renglones.push({ ...copia.detalle.renglones[0] })],
    ['CELDA_DUPLICADA', (copia) => copia.detalle.renglones[1].celdas.push({ ...copia.detalle.renglones[1].celdas[0] })],
    ['TRIBUTO_LINEA_DUPLICADO', (copia) => copia.detalle.tributosLinea.push({ ...copia.detalle.tributosLinea[0] })],
  ]
  for (const [codigo, duplicar] of casos) {
    const copia = structuredClone(entrada)
    duplicar(copia)
    const resultado = verificarPieV2(copia)
    assert.equal(resultado.apto, false, codigo)
    assert.equal(resultado.motivoNoApto, 'DETALLE_DUPLICADO', codigo)
    assert.deepEqual(resultado.errores.map(({ codigo: actual }) => actual), [codigo])
    assert.equal(resultado.verificacionV2, undefined, 'no se evalúa nada sobre un detalle ambiguo')
  }
  assert.equal(verificarPieV2(entrada).apto, true)
})
