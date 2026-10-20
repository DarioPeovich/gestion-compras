import assert from 'node:assert/strict'
import test from 'node:test'

import {
  CorreccionPieNoProyectableError,
  reconciliarProyeccionesPie,
  sincronizarCorreccionPie,
} from '../src/services/sincronizacionPieDocumentalService.js'
import { crearVerificacionDocumentalService } from '../src/services/verificacionDocumentalService.js'

const DOCUMENTO_ID = '55555555-5555-4555-8555-555555555555'

const tributo = (codigoObservado, descripcionObservada, importe) => ({
  importe, alicuota: null, baseImponible: null, codigoObservado, descripcionObservada,
})

const resoluciones = () => [
  { claveConcepto: 'ESTRUCTURAL:NETO_GRAVADO', tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_GRAVADO', tributoSesId: null, tributosRolesID: null },
  { claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE', tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', tributoSesId: null, tributosRolesID: null },
  { claveConcepto: 'tributosGlobalesExtraidos:2', tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId: 1, tributosRolesID: 2 },
]

// Estructura real de Lincoln 0004-00254179 antes de la corrección documental.
const datosLincoln = () => ({
  schemaVersion: 'compras_documento_v2',
  totalesExtraidos: {
    iva: '28115.20', total: '175568.63', exento: null, netoGravado: '133801.88', netoNoGravado: null,
    tributosTotalesExtraidos: [
      tributo(null, 'IMP INTERNOS', '9555.09'),
      tributo(null, 'PER. ING.BRU.BSAS', '0.00'),
      tributo('PER. 5329', null, '4015.46'),
    ],
  },
  tributosGlobalesExtraidos: [
    tributo(null, 'IMP INTERNOS', '9555.09'),
    tributo(null, 'PER. ING.BRU.BSAS', '0.00'),
    tributo('PER. 5329', null, '4015.46'),
  ],
  ivaExtraido: [{ importe: '28115.20', alicuota: null, baseImponible: null }],
  conceptosPieObservados: [
    { orden: 1, semantica: 'NETO_GRAVADO', valorDecimal: '133801.88', valorObservado: '133801.88', etiquetaObservada: 'SUBTOTAL' },
    { orden: 2, semantica: null, valorDecimal: '9555.09', valorObservado: '9555.09', etiquetaObservada: 'IMP INTERNOS' },
    { orden: 3, semantica: 'IVA_TOTAL', valorDecimal: '28115.20', valorObservado: '28115.20', etiquetaObservada: 'IVA INSCRIPTO' },
    { orden: 4, semantica: null, valorDecimal: '0.00', valorObservado: '0.00', etiquetaObservada: 'PER. ING.BRU.BSAS' },
    { orden: 5, semantica: null, valorDecimal: '4015.46', valorObservado: '4015.46', etiquetaObservada: 'PER. 5329' },
    { orden: 6, semantica: 'TOTAL_COMPROBANTE', valorDecimal: '175568.63', valorObservado: '175568.63', etiquetaObservada: 'TOTAL' },
  ],
  resolucionesPieFactura: resoluciones(),
})

// Maxiconsumo A 3152-614915: varias apariciones documentales de IVA, incluidas filas cero.
// La evidencia no define una identidad 1:1 con ivaExtraido y Verificación no debe inventarla.
const datosMaxiconsumo = () => ({
  schemaVersion: 'compras_documento_v2',
  totalesExtraidos: {
    iva: '11141.37', total: '65787.10', exento: null,
    netoGravado: '53054.14', netoNoGravado: '0.00', tributosTotalesExtraidos: [],
  },
  tributosGlobalesExtraidos: [],
  ivaExtraido: [
    { importe: '11141.37', alicuota: '21.00', baseImponible: '53054.14' },
    { importe: '0.00', alicuota: '10.50', baseImponible: '0.00' },
  ],
  conceptosPieObservados: [
    { orden: 1, semantica: 'NETO_GRAVADO', valorDecimal: '53054.14', valorObservado: '53054.14', etiquetaObservada: 'Gravado' },
    { orden: 2, semantica: 'NETO_NO_GRAVADO', valorDecimal: '0.00', valorObservado: '0.00', etiquetaObservada: 'No Gravado' },
    { orden: 3, semantica: 'IVA_TOTAL', valorDecimal: '11141.37', valorObservado: '11141.37', etiquetaObservada: 'I.V.A. Inscripto 21%' },
    { orden: 4, semantica: 'IVA_TOTAL', valorDecimal: '0.00', valorObservado: '0.00', etiquetaObservada: 'I.V.A. Inscripto 10.5%' },
    { orden: 5, semantica: 'IVA_TOTAL', valorDecimal: '0.00', valorObservado: '0.00', etiquetaObservada: 'I.V.A. No Inscr.' },
    { orden: 6, semantica: 'TOTAL_COMPROBANTE', valorDecimal: '65787.10', valorObservado: '65787.10', etiquetaObservada: 'Total' },
  ],
  resolucionesPieFactura: [],
})

const concepto = (datos, orden) => datos.conceptosPieObservados.find((item) => item.orden === orden)

test('corregir NETO_GRAVADO propaga el importe a totalesExtraidos.netoGravado', () => {
  const datos = datosLincoln()
  const resultado = sincronizarCorreccionPie({ datos, anterior: concepto(datos, 1), nuevoValor: '133881.88' })

  assert.equal(resultado.totalesExtraidos.netoGravado, '133881.88')
  assert.equal(resultado.totalesExtraidos.total, '175568.63')
  assert.equal(datos.totalesExtraidos.netoGravado, '133801.88')
})

test('corregir un tributo inequívoco propaga el importe a ambas proyecciones de tributos', () => {
  const datos = datosLincoln()
  const resultado = sincronizarCorreccionPie({ datos, anterior: concepto(datos, 5), nuevoValor: '4016.46' })

  assert.equal(resultado.tributosGlobalesExtraidos[2].importe, '4016.46')
  assert.equal(resultado.totalesExtraidos.tributosTotalesExtraidos[2].importe, '4016.46')
  assert.equal(resultado.tributosGlobalesExtraidos[0].importe, '9555.09')
})

test('corregir IVA_TOTAL sincroniza totalesExtraidos.iva y la única fila de ivaExtraido', () => {
  const datos = datosLincoln()
  const resultado = sincronizarCorreccionPie({ datos, anterior: concepto(datos, 3), nuevoValor: '28116.20' })

  assert.equal(resultado.totalesExtraidos.iva, '28116.20')
  assert.deepEqual(resultado.ivaExtraido, [{ importe: '28116.20', alicuota: null, baseImponible: null }])
})

test('IVA con varias filas no se distribuye silenciosamente', () => {
  const datos = datosLincoln()
  datos.ivaExtraido = [
    { importe: '28000.00', alicuota: '21', baseImponible: null },
    { importe: '115.20', alicuota: '10.5', baseImponible: null },
  ]
  assert.throws(
    () => sincronizarCorreccionPie({ datos, anterior: concepto(datos, 3), nuevoValor: '28116.20' }),
    CorreccionPieNoProyectableError,
  )
})

test('coincidencias ambiguas se rechazan en lugar de elegir una', () => {
  const datos = datosLincoln()
  datos.tributosGlobalesExtraidos.push(tributo('PER. 5329', null, '4015.46'))
  assert.throws(
    () => sincronizarCorreccionPie({ datos, anterior: concepto(datos, 5), nuevoValor: '4016.46' }),
    /más de un tributo con la misma etiqueta e importe/,
  )

  const dosNetos = datosLincoln()
  dosNetos.conceptosPieObservados.push({
    orden: 7, semantica: 'NETO_GRAVADO', valorDecimal: '0.00', valorObservado: '0.00', etiquetaObservada: 'SUBTOTAL',
  })
  assert.throws(
    () => sincronizarCorreccionPie({ datos: dosNetos, anterior: concepto(dosNetos, 1), nuevoValor: '133881.88' }),
    /más de un concepto con la misma interpretación/,
  )
})

test('un tributo sin vínculo inequívoco pero con el mismo importe se rechaza', () => {
  const datos = datosLincoln()
  datos.tributosGlobalesExtraidos[2] = tributo('PERC 5329 RG', null, '4015.46')
  assert.throws(
    () => sincronizarCorreccionPie({ datos, anterior: concepto(datos, 5), nuevoValor: '4016.46' }),
    /no se puede identificar inequívocamente/,
  )
})

test('una proyección que no coincide con el valor observado anterior se rechaza', () => {
  const datos = datosLincoln()
  datos.totalesExtraidos.netoGravado = '133000.00'
  assert.throws(
    () => sincronizarCorreccionPie({ datos, anterior: concepto(datos, 1), nuevoValor: '133881.88' }),
    /no coincide con el valor observado anterior/,
  )
})

const crearDb = (documento, escrituras) => {
  const db = {
    // La verificación opera en una transacción (barrera del pie v2 y control optimista).
    $transaction: async (callback) => callback(db),
    compras_documentos: {
      findFirst: async ({ where }) => (where.id === documento.id && where.estado === documento.estado ? documento : null),
      updateMany: async ({ data }) => {
        escrituras.push(structuredClone(data))
        return { count: 1 }
      },
    },
  }
  return db
}

const correccionesPie = (datos, cambios) => ({
  pie: {
    conceptosPieObservados: datos.conceptosPieObservados.map((item) => {
      const valor = cambios[item.orden] ?? item.valorDecimal
      return { orden: item.orden, etiquetaObservada: item.etiquetaObservada, valorObservado: valor, valorDecimal: valor }
    }),
  },
})

test('Lincoln: Verificación persiste 133881.88 y 4016.46 en evidencia y proyecciones, conservando resoluciones', async () => {
  const datos = datosLincoln()
  const escrituras = []
  const db = crearDb({ id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datos }, escrituras)

  await crearVerificacionDocumentalService().confirmarVerificacion({
    db, id: DOCUMENTO_ID, confirmada: true,
    correcciones: correccionesPie(datos, { 1: '133881.88', 5: '4016.46' }),
  })

  const persistido = escrituras[0].datos_json
  assert.equal(persistido.conceptosPieObservados[0].valorDecimal, '133881.88')
  assert.equal(persistido.conceptosPieObservados[4].valorDecimal, '4016.46')
  assert.equal(persistido.totalesExtraidos.netoGravado, '133881.88')
  assert.equal(persistido.tributosGlobalesExtraidos[2].importe, '4016.46')
  assert.equal(persistido.totalesExtraidos.tributosTotalesExtraidos[2].importe, '4016.46')
  assert.equal(persistido.totalesExtraidos.total, '175568.63')
  assert.deepEqual(persistido.resolucionesPieFactura, resoluciones())
})

test('una corrección no proyectable devuelve 422 y no persiste nada', async () => {
  const datos = datosLincoln()
  datos.tributosGlobalesExtraidos.push(tributo('PER. 5329', null, '4015.46'))
  const escrituras = []
  const db = crearDb({ id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datos }, escrituras)

  await assert.rejects(
    crearVerificacionDocumentalService().confirmarVerificacion({
      db, id: DOCUMENTO_ID, confirmada: true,
      correcciones: correccionesPie(datos, { 1: '133881.88', 5: '4016.46' }),
    }),
    (error) => error.status === 422 && /PER\. 5329/.test(error.message),
  )
  assert.equal(escrituras.length, 0)
})

test('un tributo con la misma etiqueta pero importe divergente se rechaza en lugar de ignorarse', () => {
  const datos = datosLincoln()
  datos.conceptosPieObservados[4].valorDecimal = '4016.46'
  assert.throws(
    () => sincronizarCorreccionPie({ datos, anterior: concepto(datos, 5), nuevoValor: '4016.40' }),
    /importe normalizado del tributo no coincide/,
  )
})

// Estado real actual de Lincoln: evidencia ya corregida, proyecciones históricas divergentes.
const datosLincolnDivergente = () => {
  const datos = datosLincoln()
  datos.conceptosPieObservados[0] = { ...datos.conceptosPieObservados[0], valorDecimal: '133881.88', valorObservado: '133881.88' }
  datos.conceptosPieObservados[4] = { ...datos.conceptosPieObservados[4], valorDecimal: '4016.46', valorObservado: '4016.46' }
  return datos
}

test('Lincoln: Confirmar datos del documento reconcilia 133801.88/4015.46 → 133881.88/4016.46 sin correcciones nuevas', async () => {
  const datos = datosLincolnDivergente()
  const escrituras = []
  const db = crearDb({ id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datos }, escrituras)

  await crearVerificacionDocumentalService().confirmarVerificacion({
    db, id: DOCUMENTO_ID, confirmada: true, correcciones: correccionesPie(datos, {}),
  })

  const persistido = escrituras[0].datos_json
  assert.equal(persistido.totalesExtraidos.netoGravado, '133881.88')
  assert.equal(persistido.tributosGlobalesExtraidos[2].importe, '4016.46')
  assert.equal(persistido.totalesExtraidos.tributosTotalesExtraidos[2].importe, '4016.46')
  assert.equal(persistido.totalesExtraidos.iva, '28115.20')
  assert.equal(persistido.totalesExtraidos.total, '175568.63')
  assert.deepEqual(persistido.resolucionesPieFactura, resoluciones())
})

test('Maxiconsumo: múltiples filas IVA sin edición confirman sin elegir ni reescribir evidencia', async () => {
  const datos = datosMaxiconsumo()
  const original = structuredClone(datos)
  const escrituras = []
  const db = crearDb({ id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datos }, escrituras)

  await crearVerificacionDocumentalService().confirmarVerificacion({
    db, id: DOCUMENTO_ID, confirmada: true, correcciones: correccionesPie(datos, {}),
  })

  const persistido = escrituras[0].datos_json
  assert.deepEqual(persistido.conceptosPieObservados, original.conceptosPieObservados)
  assert.deepEqual(persistido.ivaExtraido, original.ivaExtraido)
  assert.deepEqual(persistido.totalesExtraidos, original.totalesExtraidos)
  assert.deepEqual(persistido.verificacionDocumental, { confirmada: true })
})

test('Maxiconsumo: editar un IVA ambiguo sigue rechazando sin persistir ni alterar evidencia', async () => {
  const datos = datosMaxiconsumo()
  const original = structuredClone(datos)
  const escrituras = []
  const db = crearDb({ id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datos }, escrituras)

  await assert.rejects(
    crearVerificacionDocumentalService().confirmarVerificacion({
      db, id: DOCUMENTO_ID, confirmada: true,
      correcciones: correccionesPie(datos, { 3: '11141.38' }),
    }),
    (error) => error.status === 422 && /más de un concepto con la misma interpretación/.test(error.message),
  )
  assert.equal(escrituras.length, 0)
  assert.deepEqual(datos, original)
})

test('desconfirmar Verificación no reconcilia proyecciones', async () => {
  const datos = datosLincolnDivergente()
  const escrituras = []
  const db = crearDb({ id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datos }, escrituras)
  await crearVerificacionDocumentalService().confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: false })
  assert.equal(escrituras[0].datos_json.totalesExtraidos.netoGravado, '133801.88')
})

test('reconciliar un pie ya alineado no cambia nada, aunque repita semánticas', () => {
  const datos = datosLincoln()
  assert.deepEqual(reconciliarProyeccionesPie(datos), datos)

  // Caso Rojo: dos NETO_GRAVADO y dos IVA_TOTAL consistentes con las proyecciones.
  const rojo = {
    totalesExtraidos: { netoGravado: '255057.15', iva: null, total: null, tributosTotalesExtraidos: [] },
    tributosGlobalesExtraidos: [],
    ivaExtraido: [
      { importe: '53562.00', alicuota: '21.00', baseImponible: '255057.15' },
      { importe: '0.00', alicuota: '10.50', baseImponible: '0.00' },
    ],
    conceptosPieObservados: [
      { orden: 1, semantica: 'NETO_GRAVADO', valorDecimal: '255057.15', etiquetaObservada: 'SUBTOTAL PRUEBA' },
      { orden: 2, semantica: 'IVA_TOTAL', valorDecimal: '53562.00', etiquetaObservada: 'I.V.A. 21.00 %' },
      { orden: 3, semantica: 'NETO_GRAVADO', valorDecimal: '0.00', etiquetaObservada: 'SUBTOTAL' },
      { orden: 4, semantica: 'IVA_TOTAL', valorDecimal: '0.00', etiquetaObservada: 'I.V.A:10.50 %' },
      { orden: 5, semantica: 'TOTAL_COMPROBANTE', valorDecimal: null, etiquetaObservada: 'TOTAL' },
    ],
  }
  assert.deepEqual(reconciliarProyeccionesPie(rojo), rojo)
})

test('una divergencia histórica ambigua no bloquea confirmar ni elige una proyección', async () => {
  const datos = datosLincolnDivergente()
  datos.tributosGlobalesExtraidos.push(tributo('PER. 5329', null, '1.00'))
  const original = structuredClone(datos)
  const escrituras = []
  const db = crearDb({ id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datos }, escrituras)

  await crearVerificacionDocumentalService().confirmarVerificacion({
    db, id: DOCUMENTO_ID, confirmada: true,
  })
  assert.deepEqual(escrituras[0].datos_json.tributosGlobalesExtraidos, original.tributosGlobalesExtraidos)
  assert.deepEqual(escrituras[0].datos_json.conceptosPieObservados, original.conceptosPieObservados)

  const dosNetos = datosLincolnDivergente()
  dosNetos.conceptosPieObservados.push({ orden: 7, semantica: 'NETO_GRAVADO', valorDecimal: '1.00', etiquetaObservada: 'OTRO' })
  const reconciliado = reconciliarProyeccionesPie(dosNetos)
  assert.equal(reconciliado.totalesExtraidos.netoGravado, '133801.88')
  assert.deepEqual(reconciliado.conceptosPieObservados, dosNetos.conceptosPieObservados)
})
