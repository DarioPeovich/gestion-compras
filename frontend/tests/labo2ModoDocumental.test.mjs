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

test('la pantalla pide el modo documental sólo en la variante experimental con modalidad (PROMPT_8.4); las demás interpretaciones no lo piden', async () => {
  const pantalla = await leer('../src/components/labo2/Labo2Page.jsx')
  // La selección existe en la pantalla pero únicamente se muestra y se exige con la familia FISCAL_MODALIDAD_1.
  assert.ok(pantalla.includes('¿Cómo expresa esta factura las cantidades'))
  assert.match(pantalla, /const usaOrientativa = interpretacion === FAMILIA_FISCAL_ORIENTATIVA \|\| interpretacion === FAMILIA_FISCAL_ORIENTATIVA_2 \|\| interpretacion === FAMILIA_FISCAL_ORIENTATIVA_3/)
  assert.match(pantalla, /const usaModalidad = interpretacion === FAMILIA_FISCAL_MODALIDAD \|\| usaOrientativa/)
  assert.match(pantalla, /\{usaModalidad && \(\s*<div className="mt-3 space-y-2">[\s\S]*?<ModoDocumental/)
  // Sin modalidad confirmada para la preparación vigente no se consulta: el botón y la función lo exigen.
  assert.ok(pantalla.includes('disabled={!datos?.preparada || (usaModalidad && !entradaVigente) || consultando || ocupado}'))
  assert.match(pantalla, /if \(usaModalidad && !entradaVigente\) return/)
  // El contexto comercial anterior queda fuera del recorrido con modalidad (sería una segunda señal de modalidad).
  assert.match(pantalla, /const usaContextoComercial = interpretacion !== FAMILIA_FISCAL_INCERTIDUMBRE && !usaModalidad && !usaAutonoma/)
  // La variante sin modalidad (PROMPT_8.8) no pide la selección Unidades/Packs/Mixto ni el contexto comercial, y su consulta no queda condicionada a ella.
  assert.match(pantalla, /const usaAutonoma = interpretacion === FAMILIA_FISCAL_AUTONOMA/)
  assert.equal(/usaModalidad = [^\n]*FAMILIA_FISCAL_AUTONOMA/.test(pantalla), false)
  assert.match(pantalla, /guardarModoDocumentalLabo2\(documentoId, modo\)/)
  // El navegador no aporta datos a la consulta salvo la selección de modelo y el contexto comercial opcional (ver labo2ContextoComercial.test.mjs).
  const servicio = await leer('../src/services/laboratorio2Service.js')
  assert.ok(servicio.includes('...(seleccion == null ? {} : { modelo: seleccion.modelo, razonamiento: seleccion.razonamiento })'))
})
