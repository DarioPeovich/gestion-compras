import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  discrepanciasIvaMaestro,
  matrizCompatibilidadReview,
  proyectarEconomiaHaciaReview,
  simularCaminoNuevoComprobante,
  traducirReglasV2,
  validarReglasEnDocumento,
} from '../scripts/experimentos/proyeccionReviewLaboratorioIa.js'
import { reutilizarFormulasLaboratorioIa } from '../scripts/experimentos/reutilizacionFormulasLaboratorioIa.js'
import {
  datosDestinoLincolnV2,
  entradaDestinoLincoln,
  entradaOrigenLincoln,
  respuestaOrigenLincoln,
} from './helpers/laboratorioIaLincolnSintetico.mjs'

// Laboratorio IA — Experimento 3: continuidad V3 → Review V2 → NuevoComprobante. Facturas con la forma y los
// importes de las dos facturas reales de los experimentos 2 y 3 (proveedor, códigos y descripciones inventados). Sin
// OpenAI, base de datos ni red; la simulación usa matching y decisiones de PRUEBA y nunca persiste nada.

const V2 = 'compras_documento_v2'
const reutilizar = () => reutilizarFormulasLaboratorioIa({
  origen: { entrada: entradaOrigenLincoln(), respuesta: respuestaOrigenLincoln() },
  destino: { entrada: entradaDestinoLincoln() },
})
const componente = (proyeccion, numeroLinea, nombre) => proyeccion.renglones.find((renglon) => renglon.numeroLinea === numeroLinea)
  .economiaDocumental.find((item) => item.componente === nombre)
const NETOS = ['12902.36', '12902.36', '12081.14', '19484.07', '7822.53', '15645.07', '15645.07', '7822.53']
const COSTOS = ['2150.393333', '2150.393333', '2013.523333', '811.83625', '1303.755', '1303.755833', null, '1303.755']
const unidadesLeidas = (reutilizacion) => new Map(reutilizacion.renglones.map((renglon) => [renglon.numeroLinea,
  renglon.rasgos.presentacion.estado === 'RECONOCIDA' ? renglon.valores.find(({ componente: c }) => c === 'unidadesPorBulto').valor : null]))
const matchingDePrueba = (reutilizacion, extra = {}) => new Map([...unidadesLeidas(reutilizacion)].map(([numeroLinea, packCompra]) => [numeroLinea, {
  articuloId: 900000 + numeroLinea, esCombustible: false, packVenta: '1', packCompra, alicuotaIva: '21', ivaTipoId: 5, procedencia: 'SIMULADO', ...extra,
}]))
const PIE_DE_PRUEBA = { proveedorId: 999001, tributos: [{ tributo_id: 99, tributos_roles_id: 2, importe: '3129.15' }], impInterno: '4211.44', ivaTipoId: 5, alicuotaIva: '21' }

test('reproduce los 8 netos documentales y los proyecta como control documental verificado', () => {
  const reutilizacion = reutilizar()
  const proyeccion = proyectarEconomiaHaciaReview({ reutilizacion, ejecucionOrigen: 'origen-sintetico' })
  assert.deepEqual(proyeccion.renglones.map(({ numeroLinea }) => componente(proyeccion, numeroLinea, 'netoLinea').valor), NETOS)
  for (const { numeroLinea } of proyeccion.renglones) {
    const neto = componente(proyeccion, numeroLinea, 'netoLinea')
    assert.equal(neto.verificacion, 'CALCULADO_CON_REGLA_HEREDADA')
    // Review no tiene un neto documental donde guardarlo: queda como control, no se le pide al operador.
    assert.equal(neto.clasificacion, 'NO_REPRESENTABLE_EN_V2')
    assert.equal(neto.intervencion, null)
  }
  assert.match(componente(proyeccion, 7, 'netoLinea').condiciones.invariante, /no depende de la presentación/)
})

test('preserva los 7 costos calculables sin marcarlos verificados: dependen de una presentación que nadie verificó', () => {
  const proyeccion = proyectarEconomiaHaciaReview({ reutilizacion: reutilizar() })
  for (const [indice, esperado] of COSTOS.entries()) {
    if (esperado == null) continue
    const costo = componente(proyeccion, indice + 1, 'precioCostoUnitarioSes')
    assert.equal(costo.valor, esperado)
    assert.equal(costo.verificacion, 'CALCULADO_CON_REGLA_HEREDADA')
    assert.equal(costo.clasificacion, 'REQUIERE_OPERADOR')
    assert.equal(costo.intervencion, 'CONFIRMAR')
    assert.match(costo.motivoOperador, /ninguna conciliación verifica/)
  }
  // Las lecturas documentales sí quedan verificadas.
  for (const nombre of ['cantidadDocumental', 'precioDocumental', 'descuento 1', 'impuestoInterno']) {
    assert.equal(componente(proyeccion, 1, nombre).clasificacion, 'VERIFICADO', nombre)
  }
})

test('PET6 queda como decisión pendiente del operador y la simulación no la resuelve por su cuenta', async () => {
  const reutilizacion = reutilizar()
  const proyeccion = proyectarEconomiaHaciaReview({ reutilizacion })
  const renglon = proyeccion.renglones.find(({ numeroLinea }) => numeroLinea === 7)
  assert.equal(renglon.presentacion, null)
  assert.deepEqual(renglon.decisionesPendientes.map(({ componente: c }) => c), ['unidadesPorBulto', 'cantidadSes', 'precioCostoUnitarioSes', 'ivaAlicuota', 'ivaImporte'])
  for (const nombre of ['unidadesPorBulto', 'cantidadSes', 'precioCostoUnitarioSes']) {
    const item = componente(proyeccion, 7, nombre)
    assert.equal(item.verificacion, 'CALCULADO_CONDICIONAL')
    assert.equal(item.intervencion, 'DECIDIR')
    assert.match(item.motivoOperador, /«PET6» equivale a X6/)
  }
  // Sin decisión del operador, el renglón no obtiene Cantidad SES y no se llega a NuevoComprobante.
  const datos = await datosDestinoLincolnV2()
  const { reglas } = traducirReglasV2({ reutilizacion, datosDocumento: datos })
  const sinDecision = simularCaminoNuevoComprobante({ datosDocumento: datos, jsonSchemaVersion: V2, reutilizacion, reglas, matchingSimulado: matchingDePrueba(reutilizacion), pieSimulado: PIE_DE_PRUEBA })
  assert.equal(sinDecision.etapas[0].resultado, 'PARCIAL')
  assert.match(sinDecision.etapas[0].detalle, /renglones 7/)
  assert.equal(sinDecision.control, null)
  assert.equal(sinDecision.etapas.at(-1).resultado, 'ERROR')
})

test('conserva fórmula, plantilla, operandos, dependencias, condiciones y evidencia de cada valor', () => {
  const proyeccion = proyectarEconomiaHaciaReview({ reutilizacion: reutilizar(), ejecucionOrigen: 'origen-sintetico' })
  const costo = componente(proyeccion, 1, 'precioCostoUnitarioSes')
  assert.equal(costo.formula, 'redondear(p / u - d / q, dec)')
  assert.deepEqual(costo.derivacionOrigen, { ejecucion: 'origen-sintetico', renglones: [1, 3, 5], formulas: ['redondear(p / u - d / q, dec)', 'p / u - d / q'] })
  assert.deepEqual(costo.dependencias.sort(), ['cantidadSes', 'descuento 1', 'precioDocumental', 'unidadesPorBulto'])
  assert.ok(costo.dependenciasTransitivas.includes('cantidadDocumental'))
  assert.ok(costo.condiciones.ses.some((texto) => /presentación «X6»/.test(texto)))
  assert.deepEqual(costo.supuestos.map(({ procedencia }) => procedencia), ['INTERPRETADO_DE_TEXTO'])
  assert.equal(costo.magnitud, 'COSTO_POR_UNIDAD_FISICA')
  const precio = componente(proyeccion, 1, 'precioDocumental')
  assert.deepEqual(precio.origenDocumental, [{ identificador: 'p', procedencia: 'FUENTE_DOCUMENTAL', fuente: 'celda OCR renglón 1, columna 4 (P.UNIT)', valorUsado: '15545.01' }])
  assert.equal(precio.magnitud, 'POR_BULTO')
  const unidades = componente(proyeccion, 2, 'unidadesPorBulto')
  // Las condiciones semánticas de la IA viajan como texto, marcadas como no evaluadas; son las de la plantilla, que
  // agrupa los renglones X6 y X12 del origen.
  assert.deepEqual(unidades.condiciones.ia, ['X6', 'X12'].map((token) => ({ tipo: 'SEMANTICA', descripcion: `${token} identifica envases individuales`, evaluada: false })))
  assert.equal(unidades.origenDocumental[0].procedencia, 'INTERPRETADO_DE_TEXTO')
  assert.match(unidades.origenDocumental[0].fuente, /«X6» del renglón 2/)
  // Invalidaciones: lo que depende de la presentación y de la cantidad documental.
  const invalidaciones = proyeccion.renglones[0].invalidaciones
  assert.deepEqual(invalidaciones.CAMBIO_PRESENTACION, ['unidadesPorBulto', 'cantidadSes', 'precioCostoUnitarioSes', 'netoLinea', 'ivaImporte'])
  assert.ok(invalidaciones.CAMBIO_CANTIDAD_DOCUMENTAL.includes('cantidadSes'))
})

test('separa la economía documental de la operativa SES: sin matching ésta queda pendiente; la unidad física no es la de stock', () => {
  const reutilizacion = reutilizar()
  const sinMatching = proyectarEconomiaHaciaReview({ reutilizacion })
  for (const renglon of sinMatching.renglones) {
    assert.ok(renglon.economiaOperativaSes.every(({ estado, valor }) => estado === 'PENDIENTE_MATCHING' && valor === null))
    assert.ok(renglon.economiaDocumental.some(({ valor }) => valor != null))
  }
  // Con un maestro de prueba que vende de a 6 (pack de venta 6), la Cantidad SES ya no es la cantidad física.
  const maestros = matchingDePrueba(reutilizacion, { packVenta: '6' })
  const conMatching = proyectarEconomiaHaciaReview({ reutilizacion, maestros })
  const operativa = Object.fromEntries(conMatching.renglones[0].economiaOperativaSes.map((item) => [item.campo, item]))
  assert.equal(componente(conMatching, 1, 'cantidadSes').valor, '6')
  assert.equal(operativa.cantidadSes.valor, '1.000000')
  assert.equal(operativa.costoUnitarioSes.valor, '12902.360000')
})

test('no asigna artículos ficticios: la proyección deja el matching pendiente y la simulación no toca el documento', async () => {
  const reutilizacion = reutilizar()
  const proyeccion = proyectarEconomiaHaciaReview({ reutilizacion })
  assert.ok(proyeccion.renglones.every(({ matching }) => matching.estado === 'PENDIENTE' && matching.articuloId === null))
  const datos = await datosDestinoLincolnV2()
  const antes = JSON.stringify(datos)
  const { reglas } = traducirReglasV2({ reutilizacion, datosDocumento: datos })
  const simulacion = simularCaminoNuevoComprobante({
    datosDocumento: datos, jsonSchemaVersion: V2, reutilizacion, reglas,
    matchingSimulado: matchingDePrueba(reutilizacion), decisionesSimuladas: new Map([[7, { packCompra: '6' }]]), pieSimulado: PIE_DE_PRUEBA,
  })
  assert.equal(simulacion.simulado, true)
  assert.equal(JSON.stringify(datos), antes)
  assert.ok(datos.lineas.every(({ resolucionArticulo }) => resolucionArticulo.estado === 'PENDIENTE' && resolucionArticulo.articuloId === null))
  assert.ok(simulacion.items.every(({ descripcion }) => descripcion === 'ARTICULO SIMULADO (experimento)'))
})

test('detecta discrepancias entre el IVA documental y el maestro, y corrobora o contradice la presentación', () => {
  const reutilizacion = reutilizar()
  const tasa = reutilizacion.conciliacion.iva.tasaRedondeada
  assert.equal(tasa, '21')
  assert.equal(discrepanciasIvaMaestro({ reutilizacion, maestros: null }).estado, 'SIN_DATOS')
  const coherente = discrepanciasIvaMaestro({ reutilizacion, maestros: matchingDePrueba(reutilizacion), tasaIvaGlobal: tasa })
  assert.equal(coherente.estado, 'SIN_DISCREPANCIA')
  const mixto = matchingDePrueba(reutilizacion)
  mixto.set(4, { ...mixto.get(4), alicuotaIva: '10.5' })
  const discrepancia = discrepanciasIvaMaestro({ reutilizacion, maestros: mixto, tasaIvaGlobal: tasa })
  assert.equal(discrepancia.estado, 'DISCREPANCIA')
  assert.equal(discrepancia.renglones.find(({ numeroLinea }) => numeroLinea === 4).coincideConTasaGlobal, false)
  assert.equal(discrepancia.diferencia, '-2045.83')

  // Presentación corroborada por el pack de compra del maestro: el costo pasa a VERIFICADO (sólo confirmar).
  const corroborada = proyectarEconomiaHaciaReview({ reutilizacion, maestros: matchingDePrueba(reutilizacion) })
  assert.equal(componente(corroborada, 1, 'precioCostoUnitarioSes').clasificacion, 'VERIFICADO')
  assert.match(componente(corroborada, 1, 'precioCostoUnitarioSes').motivoOperador, /corroborada por el pack de compra del maestro/)
  // Pack de compra distinto: discrepancia que decide el operador.
  const contradicha = proyectarEconomiaHaciaReview({ reutilizacion, maestros: matchingDePrueba(reutilizacion, { packCompra: '12' }) })
  const costo = componente(contradicha, 1, 'precioCostoUnitarioSes')
  assert.deepEqual([costo.clasificacion, costo.intervencion], ['REQUIERE_OPERADOR', 'DECIDIR'])
  assert.match(costo.motivoOperador, /discrepancia: la presentación leída es 6 y el maestro informa pack de compra 12/)
})

test('traduce las plantillas a reglas V2 válidas e identifica lo que V2 no puede representar', async () => {
  const reutilizacion = reutilizar()
  const datos = await datosDestinoLincolnV2()
  const traduccion = traducirReglasV2({ reutilizacion, datosDocumento: datos })
  assert.deepEqual(traduccion.reglas, {
    PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL' }, { tipo: 'OPERADOR', valor: '-' }, { tipo: 'COLUMNA', encabezado: 'BONIF.', magnitudValor: 'TOTAL_LINEA' }] },
    IMP_INTERNO: { version: 1, tipo: 'COLUMNA', encabezado: 'IMP INT', magnitud: 'TOTAL_LINEA' },
  })
  assert.equal(traduccion.unificacion.aplicada, true)
  assert.deepEqual(traduccion.conflictos, [])
  assert.deepEqual(validarReglasEnDocumento({ datosDocumento: datos, jsonSchemaVersion: V2, reglas: traduccion.reglas }), { aceptadas: true, motivo: null })
  // Sin semántica de descuento la regla con y sin bonificación no se puede unificar: conflicto, no una elección.
  const sinDescuento = structuredClone(datos)
  sinDescuento.estructuraColumnasEconomicas.find(({ encabezadoObservado }) => encabezadoObservado === 'BONIF.').semantica = 'PRECIO_UNITARIO_FINAL'
  const conflicto = traducirReglasV2({ reutilizacion, datosDocumento: sinDescuento })
  assert.equal(conflicto.reglas.PRECIO_COSTO, undefined)
  assert.equal(conflicto.conflictos[0].destino, 'PRECIO_COSTO')

  const proyeccion = proyectarEconomiaHaciaReview({ reutilizacion })
  const matriz = matrizCompatibilidadReview({ proyeccion, traduccion })
  const fila = (prefijo) => matriz.find(({ campo }) => campo.startsWith(prefijo))
  assert.equal(fila('Procedencia V3').compatibilidad, 'REQUIERE_AMPLIACION')
  assert.equal(fila('Condiciones de aplicación').compatibilidad, 'NO_TRASLADABLE_SIN_PERDIDA')
  assert.equal(fila('netoLinea').compatibilidad, 'NO_TRASLADABLE_SIN_PERDIDA')
  assert.equal(fila('Invalidaciones').compatibilidad, 'REQUIERE_AMPLIACION')
  assert.equal(fila('Total Final Documental').compatibilidad, 'RECIBIBLE')
})

test('simulación hasta NuevoComprobante con datos de prueba: el evaluador V2 reproduce los costos y el Total SES queda en banda automática', async () => {
  const reutilizacion = reutilizar()
  const datos = await datosDestinoLincolnV2()
  const { reglas } = traducirReglasV2({ reutilizacion, datosDocumento: datos })
  const simulacion = simularCaminoNuevoComprobante({
    datosDocumento: datos, jsonSchemaVersion: V2, reutilizacion, reglas,
    matchingSimulado: matchingDePrueba(reutilizacion), decisionesSimuladas: new Map([[7, { packCompra: '6' }]]), pieSimulado: PIE_DE_PRUEBA,
  })
  assert.deepEqual(simulacion.etapas.map(({ resultado }) => resultado), ['COMPLETO', 'COMPLETO', 'VALIDO', 'NO_CONCILIADA', 'AUTOMATICA'])
  assert.ok(simulacion.comparacion.every(({ costoCoincide, materializada }) => costoCoincide && materializada))
  // Sin neto documental impreso no hay ajuste de precisión: la línea V2 es cantidad × costo.
  assert.deepEqual(simulacion.comparacion.map(({ diferenciaNeto }) => diferenciaNeto), ['-0.000002', '-0.000002', '-0.000002', '0.000000', '0.000000', '-0.000004', '-0.000004', '0.000000'])
  // La conciliación sólo falla en los totales impresos: la columna PRECIO incluye la percepción global.
  assert.deepEqual(simulacion.conciliacion.comprobaciones, { neto: true, iva: true, tributosLinea: true, total: true, totalesImpresos: false })
  assert.equal(simulacion.conciliacion.diferenciaTotalesImpresos, '3129.130000')
  assert.deepEqual([simulacion.control.totalSes, simulacion.control.clasificacion, simulacion.control.diferenciaAbsoluta], ['133549.797280', 'AUTOMATICA', '0.007280'])
  assert.equal(simulacion.fiscal.total, '133549.790000')
  assert.equal(simulacion.items.length, 8)
})

const congelar = (valor) => {
  if (valor && typeof valor === 'object') {
    Object.values(valor).forEach(congelar)
    Object.freeze(valor)
  }
  return valor
}
const sha256 = (contenido) => createHash('sha256').update(contenido).digest('hex')
const SCRIPT = fileURLToPath(new URL('../scripts/experimentos/proyectarReviewLaboratorioIa.mjs', import.meta.url))

test('no modifica ejecuciones históricas ni documentos: entradas congeladas y archivos con el mismo SHA-256', async () => {
  const reutilizacion = congelar(reutilizar())
  const datos = congelar(await datosDestinoLincolnV2())
  const { reglas } = traducirReglasV2({ reutilizacion, datosDocumento: datos })
  proyectarEconomiaHaciaReview({ reutilizacion })
  simularCaminoNuevoComprobante({
    datosDocumento: datos, jsonSchemaVersion: V2, reutilizacion, reglas,
    matchingSimulado: matchingDePrueba(reutilizacion), decisionesSimuladas: new Map([[7, { packCompra: '6' }]]), pieSimulado: PIE_DE_PRUEBA,
  })

  const directorio = await mkdtemp(path.join(tmpdir(), 'ses-proyeccion-'))
  try {
    const rutas = { origen: path.join(directorio, 'ejecucion.json'), ocr: path.join(directorio, 'ocr.json'), datos: path.join(directorio, 'documento.json'), informe: path.join(directorio, 'informe.md') }
    await writeFile(rutas.origen, JSON.stringify({ ejecucionId: 'sintetica', documento: { id: 'doc-origen' }, entrada: entradaOrigenLincoln(), respuestaOriginal: { json: respuestaOrigenLincoln() }, validacion: { valida: true } }))
    await writeFile(rutas.ocr, JSON.stringify({ entrada: entradaDestinoLincoln() }))
    await writeFile(rutas.datos, JSON.stringify({ datos_json: await datosDestinoLincolnV2(), json_schema_version: V2 }))
    const leerHashes = async () => Promise.all([rutas.origen, rutas.ocr, rutas.datos].map(async (ruta) => sha256(await readFile(ruta))))
    const antes = await leerHashes()
    const corrida = spawnSync(process.execPath, [SCRIPT, '--origen', rutas.origen, '--destino-ocr', rutas.ocr, '--destino-datos', rutas.datos, '--simular', '--salida', rutas.informe], { encoding: 'utf8' })
    assert.equal(corrida.status, 0, corrida.stderr)
    const informe = await readFile(rutas.informe, 'utf8')
    for (const seccion of ['## Etapa A — Reproducción', '## A. Proyección hacia Review', '## B. Compatibilidad con Review', '## C. Compatibilidad con NuevoComprobante', '## D. Riesgos']) assert.ok(informe.includes(seccion), seccion)
    assert.match(informe, /Simulación con datos de prueba/)
    const sobreEntrada = spawnSync(process.execPath, [SCRIPT, '--origen', rutas.origen, '--destino-ocr', rutas.ocr, '--destino-datos', rutas.datos, '--salida', rutas.origen], { encoding: 'utf8' })
    assert.notEqual(sobreEntrada.status, 0)
    assert.match(sobreEntrada.stderr, /--salida no puede ser un archivo de entrada/)
    assert.deepEqual(await leerHashes(), antes)
  } finally {
    await rm(directorio, { recursive: true, force: true })
  }
})

test('sin escrituras ni llamadas a OpenAI: el código sólo lee', async () => {
  for (const archivo of ['proyeccionReviewLaboratorioIa.js', 'proyectarReviewLaboratorioIa.mjs']) {
    const fuente = await readFile(new URL(`../scripts/experimentos/${archivo}`, import.meta.url), 'utf8')
    assert.doesNotMatch(fuente, /from ['"]openai['"]|clienteOpenAI|interpretacionIntegralFacturaService|laboratorioIaInterpretacionService|fetch\(|https?:\/\//, archivo)
    assert.doesNotMatch(fuente, /\$executeRaw|\$queryRaw|\$transaction|confirmacionRevision|comprobantes\.controller/, archivo)
    // Toda operación sobre un modelo de la base es findUnique (y sólo en el script, para leer el destino).
    const operaciones = [...fuente.matchAll(/\.(?:compras_\w+|sesEmpresa)\.(\w+)\(/g)].map(([, metodo]) => metodo)
    assert.deepEqual([...new Set(operaciones)], archivo.endsWith('.mjs') ? ['findUnique'] : [], archivo)
  }
})
