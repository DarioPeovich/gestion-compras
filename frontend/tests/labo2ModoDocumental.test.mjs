import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  OPCIONES_MODO_DOCUMENTAL, construirGuardadoModoGeneral, construirGuardadoModoRenglon, resumenModoDocumental,
} from '../src/components/labo2/labo2Estado.js'
import { guardarModoDocumentalLabo2 } from '../src/services/laboratorio2Service.js'

// Laboratorio 2 (frontend): confirmación del modo de facturación documental (UNIDADES / PACKS / MIXTO). Sin red ni IA.

const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')
const REQUERIDOS = [2, 3, 4]

test('las tres opciones son explícitas y la selección general no tiene valor predeterminado', () => {
  assert.deepEqual(OPCIONES_MODO_DOCUMENTAL.map(({ valor }) => valor), ['UNIDADES', 'PACKS', 'MIXTO'])
  assert.deepEqual(construirGuardadoModoGeneral('UNIDADES'), { cuerpo: { general: 'UNIDADES', renglones: {} } })
  assert.deepEqual(construirGuardadoModoGeneral('PACKS'), { cuerpo: { general: 'PACKS', renglones: {} } })
  assert.deepEqual(construirGuardadoModoGeneral('MIXTO'), { cuerpo: { general: 'MIXTO', renglones: {} } })
  for (const invalido of ['', null, undefined, 'unidades', 'AMBOS']) assert.ok(construirGuardadoModoGeneral(invalido).error)
  assert.deepEqual(resumenModoDocumental(null, REQUERIDOS), { confirmado: false, pendientes: 3 }, 'sin selección no se puede consultar')
})

test('UNIDADES y PACKS quedan confirmados para todos los renglones; MIXTO exige definirlos uno por uno', () => {
  assert.deepEqual(resumenModoDocumental({ general: 'UNIDADES', renglones: {} }, REQUERIDOS), { confirmado: true, pendientes: 0 })
  assert.deepEqual(resumenModoDocumental({ general: 'PACKS', renglones: {} }, REQUERIDOS), { confirmado: true, pendientes: 0 })
  assert.deepEqual(resumenModoDocumental({ general: 'MIXTO', renglones: {} }, REQUERIDOS), { confirmado: false, pendientes: 3 })
  assert.deepEqual(resumenModoDocumental({ general: 'MIXTO', renglones: { 2: 'UNIDAD', 3: 'PACK' } }, REQUERIDOS), { confirmado: false, pendientes: 1 })
  assert.deepEqual(resumenModoDocumental({ general: 'MIXTO', renglones: { 2: 'UNIDAD', 3: 'PACK', 4: 'PACK' } }, REQUERIDOS), { confirmado: true, pendientes: 0 })
})

test('MIXTO: cada renglón se fija y se cambia sin perder los demás; sólo existe en el modo Mixto', () => {
  const mixto = { general: 'MIXTO', renglones: { 2: 'UNIDAD' } }
  assert.deepEqual(construirGuardadoModoRenglon(mixto, 3, 'PACK'), { cuerpo: { general: 'MIXTO', renglones: { 2: 'UNIDAD', 3: 'PACK' } } })
  assert.deepEqual(construirGuardadoModoRenglon(mixto, 2, 'PACK'), { cuerpo: { general: 'MIXTO', renglones: { 2: 'PACK' } } }, 'cambiar la elección de un renglón')
  assert.ok(construirGuardadoModoRenglon(mixto, 3, '').error)
  assert.ok(construirGuardadoModoRenglon(mixto, 3, 'UNIDADES').error)
  assert.ok(construirGuardadoModoRenglon({ general: 'UNIDADES', renglones: {} }, 3, 'PACK').error)
  assert.ok(construirGuardadoModoRenglon(null, 3, 'PACK').error)
})

test('cambiar la selección general descarta el detalle por renglón de otra elección', () => {
  // Pasar de Mixto a Unidades y volver a Mixto no arrastra renglones viejos: el operador los vuelve a definir.
  assert.deepEqual(construirGuardadoModoGeneral('UNIDADES').cuerpo.renglones, {})
  assert.deepEqual(construirGuardadoModoGeneral('MIXTO').cuerpo.renglones, {})
})

test('el servicio guarda la decisión con PUT en la ruta propia y devuelve lo que confirmó el servidor', async () => {
  const servicio = await leer('../src/services/laboratorio2Service.js')
  assert.match(servicio, /guardarModoDocumentalLabo2[\s\S]*?`\$\{id\(documentoId\)\}\/modo-documental`, \{ method: 'PUT', cuerpo: modo \}/)
  assert.equal(typeof guardarModoDocumentalLabo2, 'function')
})

test('la pantalla pregunta antes de consultar, no preselecciona nada y reconstruye la entrada al cambiar', async () => {
  const pantalla = await leer('../src/components/labo2/Labo2Page.jsx')
  assert.match(pantalla, /¿Cómo expresa esta factura las cantidades de los artículos\?/)
  assert.match(pantalla, /type="radio" name="modo-documental"/)
  assert.doesNotMatch(pantalla, /defaultChecked/, 'sin valor predeterminado')
  assert.match(pantalla, /checked=\{modo\?\.general === opcion\.valor\}/, 'el estado sale del servidor (null = sin elegir)')
  assert.match(pantalla, /Modo documental del renglón/, 'selector por renglón en Mixto')
  assert.match(pantalla, /<option value="UNIDAD">Unidades<\/option>/)
  assert.match(pantalla, /<option value="PACK">Packs<\/option>/)
  // Guardar vuelve a pedir la preparación al servidor, que reconstruye la entrada.
  assert.match(pantalla, /await guardarModoDocumentalLabo2\(documentoId, modo\)\s*setVersionModo\(/)
  assert.match(pantalla, /\[documentoId, presentacionesCargadas, ocupado, firmaGuardado, versionModo\]/)
  // La consulta sigue exigiendo la entrada preparada: con modos pendientes el servidor no la prepara.
  assert.match(pantalla, /disabled=\{!datos\?\.preparada \|\| !entradaVigente \|\| consultando \|\| ocupado\}/)
  // Mientras se guarda o se reconstruye la entrada, la pantalla no representa la última confirmación: botón y control bloqueados.
  assert.match(pantalla, /const entradaVigente = preparacion\.version === versionModo && !guardandoModo/)
  assert.match(pantalla, /setPreparacion\(\{ cargando: false, datos, error: '', version: versionModo \}\)/)
  assert.match(pantalla, /bloqueado=\{guardandoModo \|\| consultando \|\| ocupado \|\| datos == null \|\| !entradaVigente\}/)
  // El navegador no aporta datos a la consulta: sigue enviando sólo modelo y razonamiento.
  const servicio = await leer('../src/services/laboratorio2Service.js')
  assert.match(servicio, /cuerpo: seleccion == null \? \{\} : \{ modelo: seleccion\.modelo, razonamiento: seleccion\.razonamiento \}/)
})
