import assert from 'node:assert/strict'
import test from 'node:test'

import { clasificarVerificacionEconomia } from '../src/services/clasificacionVerificacionEconomiaService.js'
import { DETENCIONES_CICLO_ECONOMIA, compararIntentosEconomia } from '../src/services/cicloAutocorreccionEconomiaService.js'
import {
  conciliarEconomiaDocumentoCompras,
  totalesImpresosDependenDelPie,
} from '../src/services/resolucionEconomicaRevisionDocumentoComprasService.js'
import { crearRevisionDocumentoComprasService } from '../src/services/revisionDocumentoComprasService.js'
import {
  CANTIDAD_CONFIRMADA, COLUMNAS_CONFIRMADAS, DOC, caso, col, crearDb, precio, respuestaEconomia,
} from './helpers/verificacionEconomiaEtapa.mjs'

// Review V3 — Paso 5. La comprobación `totalesImpresos` depende del alcance de los conceptos
// globales del pie, que en ECONOMIA todavía no está resuelto. Sin IA real.

const CORRECTA = () => respuestaEconomia()
const SOLO_PRECIO = () => respuestaEconomia({ precioCosto: precio(col(3)) }) // fórmula sin restar el impuesto interno
const PRECIO_MAS_II = () => respuestaEconomia({ precioCosto: precio(col(3), { tipo: 'OPERADOR', valor: '+' }, col(4)) }) // otra fórmula incorrecta
const CONTRADICE = () => respuestaEconomia({ impInterno: { estado: 'COLUMNA', ordenColumna: 4, magnitud: 'TOTAL_LINEA' } }) // aparta el tributo confirmado

// Caso de referencia (6 × (1200 − 200) = 6000; IVA 1260; II 1200; percepción global «PERC IIBB» 120,
// sin resolver; total 8580) con una columna impresa «TOTAL» por renglón (confirmada como
// IMPORTE_TOTAL_LINEA): los totales impresos de los renglones suman 8580 − 120 = 8460.
const COLUMNA_TOTAL = { ordenColumna: 6, encabezadoObservado: 'TOTAL', semantica: 'IMPORTE_TOTAL_LINEA' }
const documento = async ({ totalImpreso = '8460.00', globales } = {}) => {
  const datos = await caso.documento()
  datos.estructuraColumnasDetalle.push({ ...COLUMNA_TOTAL })
  datos.estructuraColumnasEconomicas.push({ ...COLUMNA_TOTAL, encabezadoGrupoObservado: null, clasificacionSemantica: 'DIRECTA', fundamento: null })
  for (const lista of ['valoresEconomicosObservados', 'valoresColumnasDetalleObservados']) {
    datos.lineas[0].extraido[lista].push({ ordenColumna: 6, valorObservado: totalImpreso, valorDecimal: totalImpreso })
  }
  datos.lineas[0].extraido.importeTotalLinea = totalImpreso
  if (globales !== undefined) {
    datos.tributosGlobalesExtraidos = globales
    datos.totalesExtraidos.total = (8460 + globales.reduce((suma, { importe }) => suma + Number(importe), 0)).toFixed(2)
  }
  return datos
}
const PAYLOAD = {
  etapa: 'ECONOMIA', proveedorId: 7, articulos: caso.articulos, clasificacionRenglones: [], cantidad: CANTIDAD_CONFIRMADA,
  columnas: [...COLUMNAS_CONFIRMADAS, { ordenColumna: 6, semantica: 'IMPORTE_TOTAL_LINEA', tributo: null }],
}
const codigos = (resultado) => resultado.pendientes.map(({ codigo }) => codigo)

// Conciliación directa (etapa final): una línea, neto 100, IVA 21 y un concepto global opcional.
const conciliar = ({ total, totalImpreso, global = null, resolucion = undefined }) => {
  const datos = {
    schemaVersion: 'compras_documento_v2',
    resolucionCantidadDocumento: { semanticaCantidad: 'UNIDADES' },
    totalesExtraidos: { netoGravado: '100', netoNoGravado: null, exento: null, iva: '21', total, tributosTotalesExtraidos: [] },
    tributosGlobalesExtraidos: global === null ? [] : [{ codigoObservado: 'CONCEPTO GLOBAL', descripcionObservada: null, baseImponible: null, alicuota: null, importe: global }],
    resolucionesPieFactura: resolucion === undefined ? [] : [{ claveConcepto: 'tributosGlobalesExtraidos:0', tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId: 1, tributosRolesID: resolucion }],
    lineas: [{
      numeroLinea: 1, tipoLinea: 'ARTICULO',
      extraido: { cantidad: '1', importeTotalLinea: totalImpreso },
      resolucionArticulo: { estado: 'RESUELTO', articuloId: 1 },
      resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesConfirmada: '1.000000' },
      resolucionEconomica: {
        precioCosto: { estado: 'CONFIRMADA', valorUnitarioSesConfirmado: '100.000000' },
        impInterno: { estado: 'CONFIRMADA', valorDocumental: '0.000000', magnitudDocumental: 'TOTAL_LINEA', valorUnitarioSesConfirmado: '0.000000' },
        ajustePrecisionNeto: { estado: 'CONFIRMADA', valorConfirmado: '0.000000' },
      },
    }],
  }
  const conciliacion = conciliarEconomiaDocumentoCompras({ datos, maestrosPorId: new Map([[1, { alicuota_iva: '21' }]]) })
  return { conciliacion, dependeDelPie: totalesImpresosDependenDelPie({ datos, conciliacion }) }
}

// Servicio con respuestas simuladas: V2 (una verificación) o V3 (ciclo).
const cicloV3 = (guion, v3 = true) => {
  const consultas = []
  const ciclos = []
  const servicio = crearRevisionDocumentoComprasService({
    empresaHabilitadaIA: () => true,
    registrarIA: () => {},
    cargarTiposIva: async () => [{ ivaTiposID: 5, alicuota: '21.00' }],
    reviewV3EconomiaHabilitado: () => v3,
    configCicloEconomiaV3: () => ({ presupuestoMs: 900_000, minimoSegundoIntentoMs: 120_000 }),
    registrarObservabilidadEconomia: ({ telemetria }) => ciclos.push(telemetria),
    ahora: () => 0,
    interpretacionEtapas: {
      consultarIA: async (argumentos) => {
        consultas.push(argumentos)
        return { respuesta: structuredClone(guion[consultas.length - 1]), metadatos: null }
      },
    },
  })
  const interpretar = async (datos) => {
    const db = crearDb(datos, caso.maestros)
    const resultado = await servicio.interpretarEtapa({ db, id: DOC, payload: PAYLOAD, empresaId: 'e', usuarioId: 'u', windevApiUrl: 'http://windev.test/' })
    return { resultado, escrituras: db.escrituras }
  }
  return { consultas, ciclos, interpretar }
}
const verificar = async ({ documento: datos, respuesta = CORRECTA() }) => (await cicloV3([respuesta], false).interpretar(datos)).resultado

test('1. percepción pendiente: totalesImpresos queda diferido al pie y no hace corregible la hipótesis', async () => {
  const resultado = await verificar({ documento: await documento() })
  assert.deepEqual(codigos(resultado), ['TOTALES_IMPRESOS_DEPENDEN_DEL_PIE'])
  const { comprobaciones, estado, totalEsperadoLineas, conceptosGlobalesExcluidosDeLineas } = resultado.calculos.conciliacionEconomica
  assert.deepEqual(comprobaciones, { neto: true, iva: true, tributosLinea: true, total: true, totalesImpresos: false }, 'la comprobación no se elimina')
  assert.equal(estado, 'NO_CONCILIADA')
  assert.deepEqual([totalEsperadoLineas, conceptosGlobalesExcluidosDeLineas], ['8580.000000', '0.000000'], 'nada se excluye sin resolución del pie')
  assert.equal(clasificarVerificacionEconomia(resultado).clasificacion, 'REQUIERE_DATOS_O_OPERADOR')
  // V3: una sola inferencia; la diferencia no dispara un segundo intento.
  const v3 = cicloV3([CORRECTA(), CORRECTA()])
  const { resultado: devuelto } = await v3.interpretar(await documento())
  assert.equal(v3.consultas.length, 1)
  assert.equal(v3.ciclos[0].detencion, DETENCIONES_CICLO_ECONOMIA.PRIMERA_NO_CORREGIBLE)
  assert.equal(devuelto.observabilidadEconomia.clasificacionSES, 'REQUIERE_DATOS_O_OPERADOR')
})

test('2. percepción resuelta: el total esperado de líneas es total − percepción y concilia (WINEROD como regresión)', () => {
  const { conciliacion, dependeDelPie } = conciliar({ total: '253382.47', totalImpreso: '247695.46', global: '5687.01', resolucion: 2 })
  assert.deepEqual([conciliacion.conceptosGlobalesExcluidosDeLineas, conciliacion.totalEsperadoLineas, conciliacion.diferenciaTotalesImpresos],
    ['5687.010000', '247695.460000', '0.000000'])
  assert.equal(conciliacion.estado, 'CONCILIADA')
  assert.equal(dependeDelPie, false)
  // Mismo documento antes de resolver el pie: no concilia todavía, pero la diferencia es del pie.
  const pendiente = conciliar({ total: '253382.47', totalImpreso: '247695.46', global: '5687.01' })
  assert.deepEqual([pendiente.conciliacion.estado, pendiente.conciliacion.comprobaciones.totalesImpresos, pendiente.dependeDelPie], ['NO_CONCILIADA', false, true])
})

test('3. sin conceptos globales pendientes: totalesImpresos se sigue comprobando como antes', async () => {
  // Sin conceptos globales y con totales impresos coherentes: concilia.
  const coherente = await verificar({ documento: await documento({ globales: [] }) })
  assert.deepEqual([coherente.estado, coherente.calculos.conciliacionEconomica.comprobaciones.totalesImpresos], ['VERIFICADA', true])
  // Sin conceptos globales y totales impresos incoherentes: CONCILIACION_NO_CIERRA como hasta ahora.
  const incoherente = await verificar({ documento: await documento({ globales: [], totalImpreso: '8400.00' }) })
  assert.deepEqual(codigos(incoherente), ['CONCILIACION_NO_CIERRA'])
  assert.equal(clasificarVerificacionEconomia(incoherente).clasificacion, 'RECHAZADA_CORREGIBLE')
  // Con un concepto global pendiente que NO explica la diferencia: tampoco se difiere.
  const noExplica = await verificar({ documento: await documento({ totalImpreso: '8400.00' }) })
  assert.deepEqual(codigos(noExplica), ['CONCILIACION_NO_CIERRA'])
  // Concepto resuelto con otro rol: no está pendiente ni se excluye.
  const resueltoOtroRol = conciliar({ total: '126', totalImpreso: '121', global: '5', resolucion: 1 })
  assert.deepEqual([resueltoOtroRol.conciliacion.totalEsperadoLineas, resueltoOtroRol.dependeDelPie], ['126.000000', false])
})

test('4. fórmula económica realmente incorrecta con percepción pendiente: sigue RECHAZADA_CORREGIBLE y V3 reintenta', async () => {
  const resultado = await verificar({ documento: await documento(), respuesta: SOLO_PRECIO() })
  assert.deepEqual(codigos(resultado), ['AJUSTE_PRECISION_NO_EXPLICADO'])
  assert.equal(clasificarVerificacionEconomia(resultado).clasificacion, 'RECHAZADA_CORREGIBLE')
  const v3 = cicloV3([SOLO_PRECIO(), CORRECTA()])
  const { resultado: devuelto } = await v3.interpretar(await documento())
  assert.equal(v3.consultas.length, 2, 'el error de la fórmula sí habilita la segunda inferencia')
  // La segunda (fórmula correcta) sólo conserva la comprobación diferida al pie: se selecciona y el
  // pendiente del pie sigue explícito en el resultado devuelto.
  assert.deepEqual([v3.ciclos[0].detencion, v3.ciclos[0].intentoSeleccionado], [DETENCIONES_CICLO_ECONOMIA.SEGUNDA_MEJORA_ESTRICTA, 2])
  assert.equal(v3.ciclos[0].intentos[1].clasificacion, 'REQUIERE_DATOS_O_OPERADOR')
  assert.deepEqual(codigos(devuelto), ['TOTALES_IMPRESOS_DEPENDEN_DEL_PIE'])
  assert.deepEqual(devuelto.propuesta, (await verificar({ documento: await documento(), respuesta: CORRECTA() })).propuesta)
  // Otra dimensión fallida además de totalesImpresos: nunca se difiere.
  const netoMal = conciliar({ total: '121', totalImpreso: '116', global: '5' })
  netoMal.conciliacion.comprobaciones.neto = false
  const datos = { schemaVersion: 'compras_documento_v2', totalesExtraidos: {}, tributosGlobalesExtraidos: [{ importe: '5' }] }
  assert.equal(totalesImpresosDependenDelPie({ datos, conciliacion: netoMal.conciliacion }), false)
})

test('5. concepto global que no es percepción: no se excluye automáticamente y queda pendiente de su semántica', () => {
  // Pendiente: la comprobación se difiere, pero el total esperado no lo excluye.
  const pendiente = conciliar({ total: '126', totalImpreso: '121', global: '5' })
  assert.deepEqual([pendiente.conciliacion.totalEsperadoLineas, pendiente.conciliacion.comprobaciones.totalesImpresos, pendiente.dependeDelPie],
    ['126.000000', false, true])
  // Resuelto como impuesto (no percepción): forma parte del total de líneas; si no lo está, no concilia.
  const impuesto = conciliar({ total: '126', totalImpreso: '121', global: '5', resolucion: 1 })
  assert.deepEqual([impuesto.conciliacion.estado, impuesto.dependeDelPie], ['NO_CONCILIADA', false])
  const impuestoEnLineas = conciliar({ total: '126', totalImpreso: '126', global: '5', resolucion: 1 })
  assert.equal(impuestoEnLineas.conciliacion.estado, 'CONCILIADA')
})

test('6. regresión V3: hipótesis repetida, máximo dos inferencias y sin escrituras con la percepción pendiente', async () => {
  const v3 = cicloV3([SOLO_PRECIO(), SOLO_PRECIO(), CORRECTA()])
  const { resultado, escrituras } = await v3.interpretar(await documento())
  assert.equal(v3.consultas.length, 2)
  assert.deepEqual([v3.ciclos[0].detencion, v3.ciclos[0].intentoSeleccionado], [DETENCIONES_CICLO_ECONOMIA.HIPOTESIS_REPETIDA, 1])
  assert.deepEqual(codigos(resultado), ['AJUSTE_PRECISION_NO_EXPLICADO'])
  assert.deepEqual(escrituras, [])
  // La segunda llamada recibe retroalimentación sólo por el diagnóstico corregible, no por el pie.
  const json = JSON.stringify(v3.consultas[1].retroalimentacion)
  assert.ok(json.includes('AJUSTE_PRECISION_NO_EXPLICADO'))
  assert.ok(!json.includes('TOTALES_IMPRESOS_DEPENDEN_DEL_PIE'))
})

// ── Selección entre intentos y diagnósticos mixtos ──

// Resultado SES sintético para comparar dimensiones: comprobaciones de conciliación fallidas,
// contradicciones y, opcionalmente, la comprobación diferida al pie. La clasificación es la real.
const COMPROBACIONES = ['neto', 'iva', 'tributosLinea', 'total', 'totalesImpresos']
const intento = ({ fallidas = [], contradicciones = [], diferido = false }) => {
  const diagnostico = (codigo) => ({ codigo, mensaje: codigo, renglones: [], columnas: [] })
  const resultado = {
    etapa: 'ECONOMIA', estado: 'CON_PENDIENTES', incoherencias: [],
    pendientes: [
      ...(fallidas.length > 0 ? [{ ambito: 'ECONOMIA', ...diagnostico('CONCILIACION_NO_CIERRA') }] : []),
      ...(diferido ? [{ ambito: 'ECONOMIA', ...diagnostico('TOTALES_IMPRESOS_DEPENDEN_DEL_PIE') }] : []),
    ],
    contradicciones: contradicciones.map(diagnostico),
    calculos: {
      propuestasEconomicas: [],
      conciliacionEconomica: {
        estado: 'NO_CONCILIADA', motivo: 'DIFERENCIA_DOCUMENTAL',
        comprobaciones: Object.fromEntries(COMPROBACIONES.map((nombre) => [nombre,
          !(fallidas.includes(nombre) || (diferido && nombre === 'totalesImpresos'))])),
      },
    },
  }
  return { resultado, clasificacion: clasificarVerificacionEconomia(resultado) }
}
const D = DETENCIONES_CICLO_ECONOMIA

test('sel 1. primera incorrecta y segunda corregida con el pie pendiente: se selecciona la segunda', () => {
  // La verificación real está en la prueba 4; aquí, la comparación por dimensiones.
  assert.equal(compararIntentosEconomia({ primero: intento({ fallidas: ['neto', 'total'] }), segundo: intento({ diferido: true }) }),
    D.SEGUNDA_MEJORA_ESTRICTA)
})

test('sel 2. ambas incorrectas: se conserva la que falla menos comprobaciones verificables', async () => {
  assert.equal(compararIntentosEconomia({ primero: intento({ fallidas: ['neto', 'total'] }), segundo: intento({ fallidas: ['total'] }) }), D.SEGUNDA_MEJORA_ESTRICTA)
  assert.equal(compararIntentosEconomia({ primero: intento({ fallidas: ['total'] }), segundo: intento({ fallidas: ['neto', 'total'] }) }), D.SEGUNDA_PEOR)
  assert.equal(compararIntentosEconomia({ primero: intento({ fallidas: ['neto'] }), segundo: intento({ fallidas: ['iva'] }) }), D.SEGUNDA_INCOMPARABLE)
  // Verificación real: dos fórmulas incorrectas con el mismo bloqueo → empate, se conserva la primera.
  const v3 = cicloV3([SOLO_PRECIO(), PRECIO_MAS_II()])
  await v3.interpretar(await documento())
  assert.deepEqual([v3.consultas.length, v3.ciclos[0].detencion, v3.ciclos[0].intentoSeleccionado], [2, D.SEGUNDA_EMPATE, 1])
})

test('sel 3. una segunda con contradicciones nuevas no se selecciona automáticamente', async () => {
  assert.equal(compararIntentosEconomia({
    primero: intento({ fallidas: ['neto'] }), segundo: intento({ fallidas: ['neto'], contradicciones: ['CONTRADICE_TRIBUTO_CONFIRMADO'] }),
  }), D.SEGUNDA_PEOR)
  // Aunque la segunda cierre la conciliación, cambiar un bloqueo por una contradicción nueva no es mejora.
  assert.equal(compararIntentosEconomia({
    primero: intento({ fallidas: ['neto'] }), segundo: intento({ contradicciones: ['CONTRADICE_TRIBUTO_CONFIRMADO'], diferido: true }),
  }), D.SEGUNDA_INCOMPARABLE)
  // Verificación real: la segunda contradice el tributo confirmado → se conserva la primera.
  const v3 = cicloV3([SOLO_PRECIO(), CONTRADICE()])
  const { resultado } = await v3.interpretar(await documento())
  assert.deepEqual([v3.ciclos[0].detencion, v3.ciclos[0].intentoSeleccionado], [D.SEGUNDA_INCOMPARABLE, 1])
  assert.deepEqual(resultado.contradicciones, [])
})

test('sel 4. primera válida con el pie pendiente: no hay segunda inferencia', async () => {
  const v3 = cicloV3([CORRECTA(), SOLO_PRECIO()])
  const { resultado } = await v3.interpretar(await documento())
  assert.equal(v3.consultas.length, 1)
  assert.equal(v3.ciclos[0].detencion, D.PRIMERA_NO_CORREGIBLE)
  assert.deepEqual(codigos(resultado), ['TOTALES_IMPRESOS_DEPENDEN_DEL_PIE'])
  assert.equal(resultado.observabilidadEconomia.clasificacionSES, 'REQUIERE_DATOS_O_OPERADOR')
})

test('sel 5. diagnósticos mixtos: el pendiente del pie no oculta un error corregible y conserva su causa', async () => {
  const resultado = await verificar({ documento: await documento(), respuesta: CONTRADICE() })
  const clasificacion = clasificarVerificacionEconomia(resultado)
  assert.equal(clasificacion.clasificacion, 'RECHAZADA_CORREGIBLE')
  assert.deepEqual(clasificacion.diagnosticos.map(({ codigo, categoria }) => [codigo, categoria]),
    [['TOTALES_IMPRESOS_DEPENDEN_DEL_PIE', 'DIFERIDO'], ['CONTRADICE_TRIBUTO_CONFIRMADO', 'CORREGIBLE']])
  // Sólo lo diferido: no corregible, con motivo explícito.
  const soloDiferido = clasificarVerificacionEconomia(await verificar({ documento: await documento() }))
  assert.deepEqual([soloDiferido.clasificacion, soloDiferido.motivo], ['REQUIERE_DATOS_O_OPERADOR', 'COMPROBACION_DIFERIDA'])
  // Lo que realmente requiere datos u operador sigue prevaleciendo sobre lo corregible.
  const requiere = intento({ fallidas: ['neto'], diferido: true })
  requiere.resultado.pendientes.push({ ambito: 'REGLAS', codigo: 'REGLA_VIGENTE_NO_CONTEMPLADA', mensaje: 'x', renglones: [], columnas: [] })
  assert.equal(clasificarVerificacionEconomia(requiere.resultado).clasificacion, 'REQUIERE_DATOS_O_OPERADOR')
  // V3: la contradicción habilita la segunda; la retroalimentación lleva ambos diagnósticos con su
  // categoría, y la segunda correcta (sólo lo diferido) se selecciona.
  const v3 = cicloV3([CONTRADICE(), CORRECTA()])
  const { resultado: devuelto } = await v3.interpretar(await documento())
  assert.equal(v3.consultas.length, 2)
  assert.deepEqual(v3.consultas[1].retroalimentacion.retroalimentacion.diagnosticos.map(({ codigo, categoria }) => [codigo, categoria]),
    [['TOTALES_IMPRESOS_DEPENDEN_DEL_PIE', 'DIFERIDO'], ['CONTRADICE_TRIBUTO_CONFIRMADO', 'CORREGIBLE']])
  assert.deepEqual([v3.ciclos[0].detencion, v3.ciclos[0].intentoSeleccionado], [D.SEGUNDA_MEJORA_ESTRICTA, 2])
  assert.deepEqual([codigos(devuelto), devuelto.contradicciones], [['TOTALES_IMPRESOS_DEPENDEN_DEL_PIE'], []])
})

