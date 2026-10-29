import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { aplicarCriteriosIntegral5 } from '../scripts/experimentos/criteriosIntegral5LaboratorioIa.js'
import { evaluarRespuestaIntegral5 } from '../scripts/experimentos/evaluacionIntegral5LaboratorioIa.js'
import {
  construirRepositorioReglasIntegral5,
  crearConfirmacionFixtureSintetica,
  evaluarReutilizacionReglasIntegral5,
  verificarRepositorioReglasIntegral5,
} from '../scripts/experimentos/reutilizacionReglasIntegral5.js'
import { entradaSintetica, FILAS, respuestaSintetica } from './helpers/laboratorioIaIntegral5Sintetica.mjs'

// Laboratorio IA — reutilización de las reglas REALES de INTEGRAL_5 sobre entradas sintéticas. Las confirmaciones son
// fixtures explícitos: no representan confirmación humana ni validación sobre otra factura real.

const baseEvidencia = path.join(process.env.USERPROFILE ?? '', '.ses-compras', 'experimentos')
const rutas = {
  entrada: path.join(baseEvidencia, 'integral-5-preparacion-3', 'entrada-integral-5.json'),
  respuesta: path.join(baseEvidencia, 'integral-5-ejecucion-1', 'respuesta-integral-5-1.json'),
  evaluacion: path.join(baseEvidencia, 'integral-5-ejecucion-1', 'evaluacion-integral-5-1.json'),
}
const evidenciaDisponible = Object.values(rutas).every(existsSync)
const soloConEvidencia = { skip: evidenciaDisponible ? false : 'requiere la evidencia local real de INTEGRAL_5' }

let entradaOrigen
let respuestaOrigen
let evaluacionOrigen
let repositorio
let confirmacionFixture
if (evidenciaDisponible) {
  entradaOrigen = JSON.parse(readFileSync(rutas.entrada, 'utf8'))
  const sobre = JSON.parse(readFileSync(rutas.respuesta, 'utf8'))
  respuestaOrigen = sobre.json
  evaluacionOrigen = JSON.parse(readFileSync(rutas.evaluacion, 'utf8'))
  repositorio = construirRepositorioReglasIntegral5({
    entrada: entradaOrigen,
    respuesta: respuestaOrigen,
    evaluacion: evaluacionOrigen,
    evidencia: { respuestaId: sobre.respuestaId, huellaArchivoRespuesta: 'verificada-por-el-script-de-preparacion' },
  })
  confirmacionFixture = crearConfirmacionFixtureSintetica(repositorio)
}

const fila = ({ cantidadTexto, cantidadNumero, precio = '120', bonificacion = null, impuestoInterno = '0', neto = null }) => ({
  numeroLinea: 1,
  codigoImpreso: 'SINT-1',
  descripcionImpresa: 'ARTICULO SINTETICO',
  cantidadImpresa: cantidadTexto,
  unidadImpresa: null,
  celdas: [
    ['SINT-1', null],
    [cantidadTexto, cantidadNumero],
    ['ARTICULO SINTETICO', null],
    [precio == null ? null : String(precio), precio == null ? null : String(precio)],
    [bonificacion == null ? null : String(bonificacion), bonificacion == null ? null : String(bonificacion)],
    [String(impuestoInterno), String(impuestoInterno)],
    [neto == null ? null : String(neto), neto == null ? null : String(neto)],
  ].map(([valorImpreso, valorNumerico], indice) => ({ ordenColumna: indice + 1, valorImpreso, valorNumerico })),
})

const entradaCaso = ({
  modo = 'PACK', unidades = 6, confirmada = true, cantidadTexto = '2.000', cantidadNumero = '2', precio = '60',
  bonificacion = '12', neto = '108', packVenta = null,
} = {}) => {
  const entrada = structuredClone(entradaOrigen)
  entrada.observadoEnDocumento.comprobante.numero = 99999999
  entrada.observadoEnDocumento.renglones = [fila({ cantidadTexto, cantidadNumero, precio, bonificacion, neto })]
  entrada.observadoEnDocumento.pie = { totales: { netoGravado: null, netoNoGravado: null, exento: null, iva: null, total: null }, iva: [], conceptos: [], apariciones: [] }
  entrada.conocidoPorSes.articulosPorRenglon = [{
    numeroLinea: 1,
    articuloSesId: 9001,
    origenAsociacion: 'CORRECCION_OPERADOR',
    maestro: {
      procedencia: 'MAESTRO_SES',
      disponible: true,
      descripcion: 'ARTICULO SINTETICO',
      alicuotaIva: '21',
      unidadesPorPackVenta: packVenta,
      unidadesPorPackCompra: null,
      relacionConProveedor: false,
      codigoProveedorEnMaestro: null,
    },
  }]
  entrada.confirmadoPorOperador = {
    origen: 'FIXTURE_SINTETICO',
    documentoId: 'documento-sintetico',
    renglones: confirmada ? [{ numeroLinea: 1, articuloSesId: 9001, modoFacturacion: modo, unidadesPorPackConfirmadas: unidades }] : [],
  }
  return entrada
}

const evaluar = (entrada, confirmacion = confirmacionFixture) => evaluarReutilizacionReglasIntegral5({ repositorio, confirmacion, entrada, numeroLinea: 1 })
const destino = (resultado, nombre) => resultado.destinos.find((item) => item.destino === nombre)

test('recupera 44 instancias históricas como 8 candidatas íntegras, sin IVA maestro ni confirmación productiva', soloConEvidencia, () => {
  assert.equal(repositorio.instanciasHistoricasIncluidas, 44)
  assert.equal(repositorio.reglas.length, 8)
  assert.deepEqual(Object.fromEntries(['cantidadDocumental', 'cantidadFisica', 'netoLinea', 'costoUnitarioFisico'].map((magnitud) => [magnitud, repositorio.reglas.filter((regla) => regla.magnitud === magnitud).length])), {
    cantidadDocumental: 2, cantidadFisica: 2, netoLinea: 3, costoUnitarioFisico: 1,
  })
  assert.ok(repositorio.reglas.every(({ estadoValidacion }) => estadoValidacion.tecnicamenteEjecutable && estadoValidacion.verificadaEnFacturaOriginal && !estadoValidacion.confirmadaPorOperador))
  assert.equal(repositorio.controlesFiscales.alicuotaIvaMaestraEsDatoSes, true)
  assert.equal(repositorio.controlesFiscales.reglasIvaIncluidas, false)
  assert.ok(!repositorio.reglas.some(({ magnitud }) => magnitud.startsWith('iva')))
  assert.deepEqual(verificarRepositorioReglasIntegral5(repositorio).errores, [])
})

test('las fórmulas y condiciones candidatas son textos originales de la respuesta, sin reescritura', soloConEvidencia, () => {
  const originales = respuestaOrigen.renglones.flatMap(({ derivaciones }) => derivaciones)
  for (const regla of repositorio.reglas) {
    assert.equal(regla.formulaOriginal, regla.derivacionOriginal.formula)
    assert.equal(regla.condicionJsOriginal, regla.derivacionOriginal.condicionJs)
    assert.ok(originales.some((derivacion) => JSON.stringify(derivacion) === JSON.stringify(regla.derivacionOriginal)))
  }
})

test('sin confirmación no habilita las reglas reales', soloConEvidencia, () => {
  const resultado = evaluar(entradaCaso(), null)
  assert.equal(resultado.estado, 'PENDIENTE')
  assert.equal(resultado.confirmacion.reglasHabilitadas, 0)
  assert.equal(resultado.reglasSeleccionadas.length, 0)
  assert.equal(resultado.limites.confirmacionReal, false)
})

test('otro proveedor o estructura documental queda fuera del catálogo sin evaluar reglas', soloConEvidencia, () => {
  const otroProveedor = entradaCaso()
  otroProveedor.observadoEnDocumento.comprobante.proveedorImpreso.cuit = '30-00000000-1'
  const porProveedor = evaluar(otroProveedor)
  assert.equal(porProveedor.estado, 'PENDIENTE')
  assert.deepEqual(porProveedor.compatibilidad.motivos, ['PROVEEDOR_DISTINTO'])
  assert.equal(porProveedor.reglasSeleccionadas.length, 0)

  const otrasColumnas = entradaCaso()
  otrasColumnas.observadoEnDocumento.columnas[3].encabezadoImpreso = 'OTRO PRECIO'
  const porFormato = evaluar(otrasColumnas)
  assert.equal(porFormato.estado, 'PENDIENTE')
  assert.ok(porFormato.compatibilidad.motivos.includes('ESTRUCTURA_COLUMNAS_DISTINTA'))
  assert.equal(porFormato.reglasSeleccionadas.length, 0)
})

const casosCorrectos = [
  {
    nombre: 'PACK 6 con 2.000 y bonificación',
    entrada: { unidades: 6, cantidadTexto: '2.000', cantidadNumero: '2', precio: '60', bonificacion: '12', neto: '108', packVenta: null },
    fisica: '12', costo: '9', cantidadSes: '12', costoSes: '9', neto: '108', packEfectivo: '1', nullComoUno: true,
  },
  {
    nombre: 'PACK 12 con 3.000 sin bonificación',
    entrada: { unidades: 12, cantidadTexto: '3.000', cantidadNumero: '3', precio: '120', bonificacion: null, neto: '360', packVenta: '6' },
    fisica: '36', costo: '10', cantidadSes: '6', costoSes: '60', neto: '360', packEfectivo: '6', nullComoUno: false,
  },
  {
    nombre: 'PACK 24 con cantidad no convencional 0.018',
    entrada: { unidades: 24, cantidadTexto: '0.018', cantidadNumero: '0.018', precio: '240', bonificacion: '0', neto: '180', packVenta: '3' },
    fisica: '18', costo: '10', cantidadSes: '6', costoSes: '30', neto: '180', packEfectivo: '3', nullComoUno: false,
  },
  {
    nombre: 'PACK 12 con cantidad no convencional 0.006',
    entrada: { unidades: 12, cantidadTexto: '0.006', cantidadNumero: '0.006', precio: '120', bonificacion: '0', neto: '60', packVenta: '12' },
    fisica: '6', costo: '10', cantidadSes: '0.5', costoSes: '120', neto: '60', packEfectivo: '12', nullComoUno: false,
  },
]

for (const caso of casosCorrectos) test(`reutiliza reglas reales: ${caso.nombre}`, soloConEvidencia, () => {
  const resultado = evaluar(entradaCaso(caso.entrada))
  assert.equal(resultado.estado, 'APLICADO')
  assert.deepEqual(resultado.resultadosEconomicos, { cantidadFisica: caso.fisica, netoLinea: caso.neto, costoUnitarioFisico: caso.costo })
  assert.deepEqual([resultado.conversionSes.packVentaEfectivo, resultado.conversionSes.packVentaNullComoUno], [caso.packEfectivo, caso.nullComoUno])
  assert.deepEqual([resultado.conversionSes.cantidadSes.valor, resultado.conversionSes.precioCostoUnitarioSes.valor], [caso.cantidadSes, caso.costoSes])
  assert.ok(resultado.reglasSeleccionadas.some(({ destino: magnitud }) => magnitud === 'cantidadFisica'))
  assert.ok(resultado.reglasDescartadas.length > 0)
  assert.equal(resultado.confirmacion.esFixtureSintetico, true)
  assert.equal(resultado.limites.validadaEnOtraFacturaReal, false)
  assert.equal(resultado.entradasIntactas, true)
})

for (const cantidadTexto of ['1.006', '1.500']) test(`cantidad ${cantidadTexto}: ninguna regla de cantidad física es aplicable`, soloConEvidencia, () => {
  const resultado = evaluar(entradaCaso({ unidades: cantidadTexto === '1.006' ? 24 : 6, cantidadTexto, cantidadNumero: cantidadTexto, precio: '100', bonificacion: null, neto: '100' }))
  assert.equal(resultado.estado, 'PENDIENTE')
  assert.equal(destino(resultado, 'cantidadFisica').estado, 'PENDIENTE')
  assert.equal(destino(resultado, 'costoUnitarioFisico').estado, 'PENDIENTE')
  assert.equal(resultado.resultadosEconomicos.cantidadFisica, null)
})

test('modo UNIDAD no aplica ninguna de las reglas exclusivas de PACK', soloConEvidencia, () => {
  const resultado = evaluar(entradaCaso({ modo: 'UNIDAD', unidades: null, cantidadTexto: '2.000', cantidadNumero: '2', precio: '60', bonificacion: null, neto: '120' }))
  assert.equal(destino(resultado, 'cantidadDocumental').estado, 'APLICADA')
  assert.equal(destino(resultado, 'cantidadFisica').estado, 'PENDIENTE')
  assert.equal(resultado.reglasSeleccionadas.some(({ destino: magnitud }) => magnitud === 'cantidadFisica'), false)
})

test('presentación sin confirmar deja cantidad y costo pendientes sin inventar el pack', soloConEvidencia, () => {
  const resultado = evaluar(entradaCaso({ confirmada: false }))
  assert.equal(resultado.estado, 'PENDIENTE')
  assert.equal(destino(resultado, 'cantidadFisica').estado, 'PENDIENTE')
  assert.ok(resultado.datosNoDisponibles.some(({ destino: magnitud, identificador }) => magnitud === 'cantidadFisica' && ['m', 'u'].includes(identificador)))
  assert.equal(resultado.resultadosEconomicos.cantidadFisica, null)
})

test('dato económico faltante deja neto y costo pendientes, pero conserva la cantidad verificable', soloConEvidencia, () => {
  const resultado = evaluar(entradaCaso({ precio: null, bonificacion: '0', neto: null }))
  assert.equal(destino(resultado, 'cantidadFisica').estado, 'APLICADA')
  assert.equal(destino(resultado, 'netoLinea').estado, 'PENDIENTE')
  assert.equal(destino(resultado, 'costoUnitarioFisico').estado, 'PENDIENTE')
  assert.ok(resultado.datosNoDisponibles.some(({ destino: magnitud, identificador }) => magnitud === 'netoLinea' && identificador === 'p'))
  assert.equal(resultado.resultadosEconomicos.costoUnitarioFisico, null)
})

test('dos condiciones verdaderas de alternativas distintas producen contradicción sin selección automática', () => {
  const respuesta = respuestaSintetica((valor) => {
    // Fixture técnico deliberado: no modifica ni se confunde con las reglas reales de INTEGRAL_5.
    valor.renglones[2].derivaciones[0].condicionJs = 'q !== null'
    valor.renglones[2].derivaciones[0].datosCondicion = [{
      identificador: 'q', origen: 'COLUMNA_DOCUMENTAL', referencia: { numeroLinea: null, ordenColumna: 2, claveConcepto: null, ordenAparicion: null, campoMaestro: null, campoPresentacion: null, componente: null, ordenDescuento: null, textoImpreso: null }, tipo: 'NUMERO', descripcion: 'fixture de contradicción',
    }]
  })
  const entrada = entradaSintetica()
  const evaluacionBase = evaluarRespuestaIntegral5({ entrada, respuesta })
  const evaluacion = { ...evaluacionBase, criterios: aplicarCriteriosIntegral5({ evaluacion: evaluacionBase }) }
  const repoFixture = construirRepositorioReglasIntegral5({ entrada, respuesta, evaluacion, evidencia: { tipoFuente: 'FIXTURE_TECNICO' } })
  const confirmacion = crearConfirmacionFixtureSintetica(repoFixture, { id: 'contradiccion-explicita' })
  const resultado = evaluarReutilizacionReglasIntegral5({ repositorio: repoFixture, confirmacion, entrada, numeroLinea: 1 })
  assert.equal(resultado.estado, 'CONTRADICCION')
  assert.equal(destino(resultado, 'cantidadFisica').estado, 'CONTRADICCION')
  assert.equal(resultado.resultadosEconomicos.cantidadFisica, null)
  assert.ok(resultado.contradicciones.some(({ destino: magnitud }) => magnitud === 'cantidadFisica'))
})

test('las huellas impiden ejecutar una regla o confirmación alterada', soloConEvidencia, () => {
  const alterado = structuredClone(repositorio)
  alterado.reglas[0].derivacionOriginal.formula = '0'
  assert.equal(verificarRepositorioReglasIntegral5(alterado).integro, false)
  assert.throws(() => evaluarReutilizacionReglasIntegral5({ repositorio: alterado, confirmacion: confirmacionFixture, entrada: entradaCaso(), numeroLinea: 1 }), /Repositorio inválido/)
  const confirmacionAlterada = structuredClone(confirmacionFixture)
  confirmacionAlterada.confirmaciones[0].huellaRegla = '0'.repeat(64)
  assert.throws(() => evaluar(entradaCaso(), confirmacionAlterada), /Confirmación inválida/)
})
