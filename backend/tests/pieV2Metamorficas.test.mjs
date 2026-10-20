import assert from 'node:assert/strict'
import test from 'node:test'

import { verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { crearAzar, generarEscenarioPie } from './helpers/generadorPieSintetico.mjs'

// Propiedades del pie v2 sobre muchos pies sintéticos: lo que SES registraría (identidad E1,
// tributos resueltos) y el estado de la verificación no dependen del orden de lectura, de las
// etiquetas, de observaciones informativas o sin importe ni de repeticiones declaradas.

const registrable = (resultado) => ({
  estado: resultado.verificacionV2.estado,
  e1: resultado.identidad.e1 && (({ terminos, resultado: cierre, calculado, impreso }) => ({ terminos, cierre, calculado, impreso }))(resultado.identidad.e1),
  tributos: resultado.tributosGlobales
    .map(({ clave, estado, tributoSesId, tributosRolesID, importe }) => ({ clave, estado, tributoSesId, tributosRolesID, importe }))
    .sort((a, b) => a.clave.localeCompare(b.clave) || a.importe.localeCompare(b.importe)),
})

const opcionesAleatorias = (azar) => ({
  renglones: 1 + Math.floor(azar() * 6),
  alicuotas: azar() < 0.5 ? ['21.000000'] : ['21.000000', '10.500000', '27.000000'].slice(0, 1 + Math.floor(azar() * 3)),
  desgloseIva: azar() < 0.7,
  tributosLinea: ['IMP_INTERNO', 'ICL', 'IDC'].filter(() => azar() < 0.6),
  percepciones: Math.floor(azar() * 4),
  repeticionesTotal: Math.floor(azar() * 3),
  informativos: Math.floor(azar() * 3),
  sinImporte: Math.floor(azar() * 3),
})

test('propiedad: 200 pies sintéticos coherentes quedan VERIFICADA y E1 cierra exacto', () => {
  const azar = crearAzar(2026)
  for (let semilla = 1; semilla <= 200; semilla += 1) {
    const opciones = opcionesAleatorias(azar)
    const resultado = verificarPieV2(generarEscenarioPie(opciones, semilla).entrada)
    assert.equal(resultado.verificacionV2.estado, 'VERIFICADA', `semilla ${semilla} ${JSON.stringify(opciones)} ${JSON.stringify(resultado.verificacionV2)}`)
    assert.equal(resultado.identidad.e1.resultado, 'EXACTA', `semilla ${semilla}`)
  }
})

test('metamórfica: permutar el orden de lectura no cambia ids, estado ni lo registrable', () => {
  for (let semilla = 1; semilla <= 30; semilla += 1) {
    const { entrada } = generarEscenarioPie({ percepciones: 2, repeticionesTotal: 2, informativos: 2 }, semilla)
    const azar = crearAzar(semilla * 7)
    const permutada = structuredClone(entrada)
    const lista = permutada.documento.conceptosPieObservados
    for (let indice = lista.length - 1; indice > 0; indice -= 1) {
      const otro = Math.floor(azar() * (indice + 1))
      ;[lista[indice], lista[otro]] = [lista[otro], lista[indice]]
    }
    lista.forEach((item, indice) => { item.orden = indice + 1 })
    const original = verificarPieV2(entrada)
    const resultado = verificarPieV2(permutada)
    assert.deepEqual(new Set(resultado.observaciones.map(({ id }) => id)), new Set(original.observaciones.map(({ id }) => id)))
    assert.deepEqual(registrable(resultado), registrable(original))
  }
})

test('metamórfica: etiquetas aleatorias distintas → mismo estado y mismo registro', () => {
  for (let semilla = 1; semilla <= 30; semilla += 1) {
    const a = verificarPieV2(generarEscenarioPie({ percepciones: 2 }, semilla).entrada)
    const b = verificarPieV2(generarEscenarioPie({ percepciones: 2, semillaEtiquetas: semilla * 31 + 5 }, semilla).entrada)
    assert.deepEqual(registrable(b), registrable(a))
  }
})

test('metamórfica: agregar informativos, sin importe o repeticiones declaradas del total no cambia el registro', () => {
  for (let semilla = 1; semilla <= 30; semilla += 1) {
    const base = verificarPieV2(generarEscenarioPie({ informativos: 0, sinImporte: 0, repeticionesTotal: 0, barajar: false }, semilla).entrada)
    const ampliado = verificarPieV2(generarEscenarioPie({ informativos: 3, sinImporte: 3, repeticionesTotal: 3, barajar: false }, semilla).entrada)
    assert.deepEqual(registrable(ampliado), registrable(base))
  }
})

test('metamórfica: con y sin resumen impreso de los tributos de línea, el registro es el mismo', () => {
  for (let semilla = 1; semilla <= 30; semilla += 1) {
    const sin = verificarPieV2(generarEscenarioPie({ tributosLinea: ['ICL', 'IDC'], resumenTributos: false, barajar: false }, semilla).entrada)
    const con = verificarPieV2(generarEscenarioPie({ tributosLinea: ['ICL', 'IDC'], resumenTributos: true, barajar: false }, semilla).entrada)
    assert.deepEqual(registrable(con), registrable(sin))
  }
})
