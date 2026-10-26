import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

import {
  analizarCondicion,
  analizarFormula,
  ErrorEjecucionDerivacion,
  evaluarCondicion,
  evaluarFormula,
} from '../src/domain/laboratorioIa/ejecutorDerivaciones.js'
import { evaluarReglasCondicionales, validarPatron } from '../scripts/experimentos/reglasCondicionalesLaboratorioIa.js'

// Laboratorio IA — Paso 1 (resultado A): SES ejecuta reglas con condiciones ejecutables. Las reglas de estas pruebas
// están ESCRITAS A MANO (autoria MANUAL_PRUEBA_EJECUTOR): prueban el ejecutor, no que la IA pueda generarlas.
// Los documentos son los OCR reales de las dos facturas Lincoln, leídos de sus ejecuciones guardadas del laboratorio
// (sólo lectura; si no están en esta máquina, esas pruebas se omiten). Sin OpenAI, base de datos ni red.

const CARPETA = path.join(homedir(), '.ses-compras', 'laboratorio-ia', '603a6243-4c30-469d-a321-0f06fa0dbe7f')
const ORIGEN = path.join(CARPETA, 'b4c39069-840f-4af7-b1aa-cd7dc8c20d51', '562fdb8f-6709-4224-a07d-73102beccc0f.json') // A 0004-00254179
const DESTINO = path.join(CARPETA, '4308698e-32ed-4f4b-bf77-7fc80e56ef62', 'bac7e6b6-9ac0-4613-b360-d663aeacb66f.json') // A 0004-00257592
const sinFacturasReales = !existsSync(ORIGEN) || !existsSync(DESTINO)
const conFacturas = { skip: sinFacturasReales ? 'las ejecuciones Lincoln no están en esta máquina' : false }

const leerEntrada = async (ruta) => JSON.parse(await readFile(ruta, 'utf8')).entrada
const reglasManuales = async () => JSON.parse(await readFile(new URL('./fixtures/laboratorioIaReglasCondicionalesManuales.json', import.meta.url), 'utf8'))
const evaluar = async (ruta, cambiar = (reglas) => reglas) => evaluarReglasCondicionales({ entrada: await leerEntrada(ruta), conjunto: cambiar(await reglasManuales()) })
const valor = (resultado, numeroLinea, destino) => resultado.renglones.find((renglon) => renglon.numeroLinea === numeroLinea).valores.find((item) => item.destino === destino)
const columna = (resultado, destino, campo = 'valor') => resultado.renglones.map((renglon) => valor(resultado, renglon.numeroLinea, destino)[campo])
const regla = (reglas, destino) => reglas.reglas.find((item) => item.destino === destino)
const condicion = (texto) => analizarCondicion(texto)
const rechaza = (accion, codigo) => assert.throws(accion, (error) => error instanceof ErrorEjecucionDerivacion && error.codigo === codigo)

test('gramática: comparaciones, conectores con lógica de tres valores, existe() y parte entera o decimal', () => {
  const valores = new Map([['q', '0.018'], ['u', '24'], ['cero', '0'], ['mil', '1000'], ['d', null]])
  assert.equal(evaluarCondicion(condicion('parteDecimal(q) > cero y parteDecimal(q) * mil < u'), valores), 'VERDADERA')
  assert.equal(evaluarCondicion(condicion('parteDecimal(q) = cero'), valores), 'FALSA')
  assert.equal(evaluarCondicion(condicion('d > cero'), valores), 'INDETERMINADA', 'falta el operando')
  assert.equal(evaluarCondicion(condicion('d > cero y q > u'), valores), 'FALSA', 'FALSA y INDETERMINADA es FALSA')
  assert.equal(evaluarCondicion(condicion('d > cero o q < u'), valores), 'VERDADERA', 'VERDADERA o INDETERMINADA es VERDADERA')
  assert.equal(evaluarCondicion(condicion('no d > cero'), valores), 'INDETERMINADA')
  assert.equal(evaluarCondicion(condicion('no existe(d) y existe(q)'), valores), 'VERDADERA')
  assert.equal(evaluarCondicion(condicion('(q > cero o d > cero) y no (q >= u)'), valores), 'VERDADERA')
  assert.equal(evaluarCondicion(condicion('(q + u) * mil != cero'), valores), 'VERDADERA', 'el paréntesis también agrupa aritmética')
  assert.equal(evaluarFormula(analizarFormula('parteEntera(q) * u + parteDecimal(q) * mil'), { q: '2.006', u: '24', mil: '1000' }).toFixed(), '54')
  rechaza(() => evaluarCondicion(condicion('z > cero'), valores), 'IDENTIFICADOR_NO_DECLARADO')
  // Las fórmulas siguen sin admitir comparaciones; las condiciones exigen comparar y no admiten literales ni código.
  for (const texto of ['a = b', 'a < b', 'existe(a)', 'a y b']) rechaza(() => analizarFormula(texto), 'EXPRESION_NO_ADMITIDA')
  for (const texto of ['q', 'q > 0', 'q > cero y', 'existe(q + u)', 'y > cero', 'max(q, u) > cero', 'q > u > cero', 'q => u', 'q == u', 'q > cero && u > cero', 'process.exit(1)']) {
    rechaza(() => analizarCondicion(texto), 'EXPRESION_NO_ADMITIDA')
  }
})

test('patrones de texto: sólo un subconjunto seguro', () => {
  assert.equal(validarPatron('(\\d+)X(\\d+)', 2), null)
  assert.equal(validarPatron('X(\\d+)', 1), null)
  assert.match(validarPatron('(\\d+)X\\1', 1), /retroreferencias/)
  assert.match(validarPatron('(?<=PET)X(\\d+)', 1), /lookarounds/)
  assert.match(validarPatron('((\\d+)+)X', 1), /cuantificadores anidados/)
  assert.match(validarPatron('X(\\d+)', 2), /grupo 2 no existe/)
  assert.match(validarPatron('X(', 1), /no es una expresión regular válida/)
  assert.match(validarPatron('X'.repeat(101), 1), /entre 1 y 100/)
})

test('facturas Lincoln: una única alternativa por valor, con 1.000, 2.000, 0.018 y 0.006', conFacturas, async () => {
  const origen = await evaluar(ORIGEN)
  assert.equal(origen.conjuntoValido, true)
  assert.deepEqual(origen.reglasRechazadas, [])
  assert.deepEqual(columna(origen, 'cantidadFisica', 'alternativa'), [...Array(9).fill('BULTOS_COMPLETOS'), 'BULTOS_Y_SUELTAS', 'BULTOS_Y_SUELTAS'])
  // Los mismos valores que la IA declaró para esta factura (contrato V3), obtenidos de reglas y operandos variables.
  assert.deepEqual(columna(origen, 'unidadesPorPresentacion'), ['6', '6', '6', '6', '6', '6', '24', '12', '12', '24', '24'])
  assert.deepEqual(columna(origen, 'cantidadFisica'), ['6', '12', '6', '6', '6', '6', '24', '12', '12', '18', '6'])
  assert.deepEqual(columna(origen, 'costoUnidadFisica'), ['1998.158333', '2059.573333', '2033.66', '2033.66', '0', '0', '1358.7425', '901.405', '929.235', '772.372917', '715.655'])
  assert.deepEqual(columna(origen, 'netoLinea'), ['11988.95', '24714.88', '12201.96', '12201.96', '0', '0', '32609.82', '10816.86', '11150.82', '13902.71', '4293.93'])
  assert.deepEqual(columna(origen, 'unidadesPorPresentacion', 'alternativa'), ['PACK_SIMPLE', 'PACK_SIMPLE', 'PACK_SIMPLE', 'PACK_SIMPLE', 'PACK_SIMPLE', 'PACK_SIMPLE', 'PACK_COMPUESTO', 'PACK_SIMPLE', 'PACK_SIMPLE', 'PACK_COMPUESTO', 'PACK_COMPUESTO'])
  assert.deepEqual(columna(origen, 'bonificacionLinea', 'alternativa').filter((id) => id === 'SIN_BONIFICACION').length, 3)

  const destino = await evaluar(DESTINO)
  assert.deepEqual(columna(destino, 'cantidadFisica'), ['6', '6', '6', '24', '6', '12', null, '6'])
  assert.deepEqual(columna(destino, 'costoUnidadFisica'), ['2150.393333', '2150.393333', '2013.523333', '811.83625', '1303.755', '1303.755833', null, '1303.755'])
  assert.deepEqual(columna(destino, 'netoLinea'), ['12902.36', '12902.36', '12081.14', '19484.07', '7822.53', '15645.07', null, '7822.53'])
})

test('ninguna condición verdadera y operandos faltantes: PET6 queda pendiente, sin elegir', conFacturas, async () => {
  const destino = await evaluar(DESTINO)
  const unidades = valor(destino, 7, 'unidadesPorPresentacion')
  assert.deepEqual([unidades.estado, unidades.alternativa, unidades.motivo], ['PENDIENTE', null, 'ninguna condición es verdadera'])
  assert.deepEqual(unidades.condiciones, { PACK_COMPUESTO: 'FALSA', PACK_SIMPLE: 'FALSA' })
  const cantidad = valor(destino, 7, 'cantidadFisica')
  assert.deepEqual([cantidad.estado, cantidad.alternativa], ['PENDIENTE', 'BULTOS_COMPLETOS'])
  assert.match(cantidad.motivo, /falta el operando u/)
  assert.equal(valor(destino, 7, 'costoUnidadFisica').estado, 'PENDIENTE')
  assert.equal(valor(destino, 7, 'bonificacionLinea').valor, '5496.91', 'lo que no depende de la presentación sigue calculándose')

  // Una condición que usa un dato ausente sin existe() queda INDETERMINADA: pendiente, nunca falsa por omisión.
  const indeterminada = await evaluar(ORIGEN, (reglas) => {
    const bonificacion = regla(reglas, 'bonificacionLinea')
    bonificacion.alternativas = [
      { id: 'IMPORTE_IMPRESO', condicion: 'd > cero', formula: 'd', supuestos: [] },
      { id: 'IMPORTE_CERO', condicion: 'd = cero', formula: 'cero', supuestos: [] },
    ]
    return reglas
  })
  const sinBonificacion = valor(indeterminada, 3, 'bonificacionLinea')
  assert.equal(sinBonificacion.estado, 'PENDIENTE')
  assert.deepEqual(sinBonificacion.condiciones, { IMPORTE_IMPRESO: 'INDETERMINADA', IMPORTE_CERO: 'INDETERMINADA' })
  assert.match(sinBonificacion.motivo, /indeterminada/)
})

test('condiciones superpuestas: CONTRADICCION en los renglones donde ambas valen, sin elegir', conFacturas, async () => {
  const superpuestas = await evaluar(ORIGEN, (reglas) => {
    regla(reglas, 'cantidadFisica').alternativas[0].condicion = 'q > cero'
    return reglas
  })
  assert.deepEqual(columna(superpuestas, 'cantidadFisica', 'estado'), [...Array(9).fill('APLICADA'), 'CONTRADICCION', 'CONTRADICCION'])
  const contradiccion = valor(superpuestas, 10, 'cantidadFisica')
  assert.equal(contradiccion.valor, null)
  assert.match(contradiccion.motivo, /BULTOS_COMPLETOS, BULTOS_Y_SUELTAS/)
  // Lo que depende de una contradicción tampoco se calcula.
  assert.equal(valor(superpuestas, 10, 'netoLinea').estado, 'PENDIENTE')
})

test('el resultado no depende del orden de las alternativas ni de las reglas', conFacturas, async () => {
  const resumen = (resultado) => resultado.renglones.map(({ valores }) => valores.map(({ destino, estado, alternativa, valor: v }) => `${destino}:${estado}:${alternativa}:${v}`).sort())
  const normal = await evaluar(ORIGEN)
  const invertido = await evaluar(ORIGEN, (reglas) => ({
    ...reglas,
    reglas: [...reglas.reglas].reverse().map((item) => ({ ...item, alternativas: [...item.alternativas].reverse() })),
  }))
  assert.deepEqual(resumen(invertido), resumen(normal))
})

test('condición, supuesto y control separados: una condición verdadera no confirma el supuesto', conFacturas, async () => {
  const origen = await evaluar(ORIGEN)
  // X6 = 6 unidades: la condición se cumple, pero el supuesto sólo lo corrobora el maestro.
  const unidades = valor(origen, 1, 'unidadesPorPresentacion')
  assert.deepEqual([unidades.estado, unidades.verificacion], ['APLICADA', 'PROPUESTA'])
  assert.deepEqual(unidades.supuestos.map(({ id, estado }) => [id, estado]), [['S_UNIDADES', 'SIN_CORROBORAR']])
  assert.equal(valor(origen, 1, 'costoUnidadFisica').verificacion, 'PROPUESTA', 'el supuesto se hereda por dependencia')
  // Sin supuestos (lectura de la celda): VERIFICADO.
  assert.equal(valor(origen, 1, 'bonificacionLinea').verificacion, 'VERIFICADO')
  // 0.018 = 18 unidades sueltas: el control de PRECIO lo corrobora; el valor sigue siendo propuesta por 4X6 = 24.
  const sueltas = valor(origen, 10, 'cantidadFisica')
  assert.deepEqual(sueltas.supuestos.map(({ id, estado, heredado }) => [id, estado, heredado]), [['S_SUELTAS', 'CORROBORADO', false], ['S_PACKS', 'SIN_CORROBORAR', true]])
  assert.equal(sueltas.verificacion, 'PROPUESTA')
  assert.deepEqual(origen.renglones.find(({ numeroLinea }) => numeroLinea === 10).controles, [{ destino: 'cantidadFisica', control: 'C_PRECIO_RENGLON', resultado: 'VERDADERA' }])
  // El control sólo se evalúa donde el supuesto está activo.
  assert.deepEqual(origen.renglones.find(({ numeroLinea }) => numeroLinea === 1).controles, [])

  // Si el importe impreso no cierra, el control refuta el supuesto y todo lo que depende de él.
  const entrada = await leerEntrada(ORIGEN)
  const celdaPrecio = entrada.observadoEnDocumento.renglones.find(({ numeroLinea }) => numeroLinea === 10).celdas.find(({ ordenColumna }) => ordenColumna === 7)
  celdaPrecio.valorNumerico = '19000.00'
  const refutado = evaluarReglasCondicionales({ entrada, conjunto: await reglasManuales() })
  assert.equal(valor(refutado, 10, 'cantidadFisica').supuestos[0].estado, 'REFUTADO')
  assert.deepEqual(['cantidadFisica', 'costoUnidadFisica', 'netoLinea'].map((destino) => valor(refutado, 10, destino).verificacion), ['REFUTADO', 'REFUTADO', 'REFUTADO'])
})

test('validación estática: literales, identificadores, patrones, controles y constantes defectuosos', conFacturas, async () => {
  const defectuosas = await evaluar(DESTINO, (reglas) => {
    regla(reglas, 'netoLinea').alternativas[0].formula = 'redondear(cf * c * 1000, 2)'
    regla(reglas, 'bonificacionLinea').alternativas[1].condicion = 'no existe(z)'
    regla(reglas, 'unidadesPorPresentacion').operandos.n.patron = '(?<=PET)X(\\d+)'
    regla(reglas, 'cantidadFisica').controles[0].corrobora = ['S_INEXISTENTE']
    reglas.constantes.importe = { valor: '1137.82', justificacion: 'importe del renglón 1' }
    return reglas
  })
  const errores = Object.fromEntries(defectuosas.reglasRechazadas.map(({ destino, errores: lista }) => [destino, lista.join(' | ')]))
  assert.match(errores.netoLinea, /Número incrustado/)
  assert.match(errores.bonificacionLinea, /«z» no es un operando ni una constante declarados/)
  assert.match(errores.unidadesPorPresentacion, /lookarounds/)
  assert.match(errores.cantidadFisica, /corrobora «S_INEXISTENTE»/)
  assert.ok(defectuosas.advertencias.some((texto) => /«importe» \(1137.82\) coincide con un valor impreso/.test(texto)))
  // Lo que depende de una regla rechazada no se calcula.
  assert.deepEqual([...new Set(columna(defectuosas, 'costoUnidadFisica', 'estado'))], ['PENDIENTE'])

  const sinAutoria = evaluarReglasCondicionales({ entrada: await leerEntrada(DESTINO), conjunto: { ...(await reglasManuales()), autoria: 'DESCONOCIDA' } })
  assert.equal(sinAutoria.conjuntoValido, false)
  const duplicada = await evaluar(DESTINO, (reglas) => ({ ...reglas, reglas: [...reglas.reglas, regla(reglas, 'netoLinea')] }))
  assert.match(duplicada.reglasRechazadas.find(({ destino }) => destino === 'netoLinea').errores[0], /más de una regla/)
})

test('las reglas manuales quedan identificadas como tales', conFacturas, async () => {
  const resultado = await evaluar(DESTINO)
  assert.equal(resultado.autoria, 'MANUAL_PRUEBA_EJECUTOR')
  assert.match(resultado.advertencias[0], /no la capacidad de la IA/)
})

test('el motor no tiene conocimiento del documento: todo está en los datos de la regla', async () => {
  const motor = await readFile(new URL('../scripts/experimentos/reglasCondicionalesLaboratorioIa.js', import.meta.url), 'utf8')
  // Ni presentaciones, ni columnas, ni etiquetas, ni proveedores, ni constantes de una factura.
  assert.doesNotMatch(motor, /X\d|\bPET|Lincoln|BONIF|P\.UNIT|\bPRECIO\b|\bCANTIDAD\b|\bDESCRIPCION\b|SUBTOTAL|\bIVA\b|5329|1000|bulto|sueltas/i)
  for (const archivo of ['../scripts/experimentos/reglasCondicionalesLaboratorioIa.js', '../src/domain/laboratorioIa/ejecutorDerivaciones.js']) {
    const fuente = await readFile(new URL(archivo, import.meta.url), 'utf8')
    assert.doesNotMatch(fuente, /\beval\s*\(|new\s+Function|\bFunction\s*\(|\bvm\b|import\s*\(|fetch\(|prisma|from ['"]openai/i, archivo)
  }
})

test('no modifica las ejecuciones guardadas ni las reglas', conFacturas, async () => {
  const sha = async (ruta) => createHash('sha256').update(await readFile(ruta)).digest('hex')
  const antes = [await sha(ORIGEN), await sha(DESTINO)]
  const conjunto = await reglasManuales()
  const copia = JSON.stringify(conjunto)
  evaluarReglasCondicionales({ entrada: await leerEntrada(ORIGEN), conjunto })
  evaluarReglasCondicionales({ entrada: await leerEntrada(DESTINO), conjunto })
  assert.equal(JSON.stringify(conjunto), copia)
  assert.deepEqual([await sha(ORIGEN), await sha(DESTINO)], antes)
})
