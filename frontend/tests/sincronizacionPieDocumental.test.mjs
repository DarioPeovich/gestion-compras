import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  actualizarConceptoPieObservado,
  construirConceptosPieFactura,
  CorreccionPieNoProyectableError,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const tributo = (codigoObservado, descripcionObservada, importe) => ({
  importe, alicuota: null, baseImponible: null, codigoObservado, descripcionObservada,
})

const resoluciones = [
  { claveConcepto: 'ESTRUCTURAL:NETO_GRAVADO', tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_GRAVADO', tributoSesId: null, tributosRolesID: null },
  { claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE', tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', tributoSesId: null, tributosRolesID: null },
  { claveConcepto: 'tributosGlobalesExtraidos:2', tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId: 1, tributosRolesID: 2 },
]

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
    { orden: 5, semantica: null, valorDecimal: '4015.46', valorObservado: '4015.46', etiquetaObservada: 'PER. 5329' },
    { orden: 6, semantica: 'TOTAL_COMPROBANTE', valorDecimal: '175568.63', valorObservado: '175568.63', etiquetaObservada: 'TOTAL' },
  ],
  resolucionesPieFactura: structuredClone(resoluciones),
})

const datosMaxiconsumo = () => ({
  totalesExtraidos: {
    iva: '11141.37', total: '65787.10', netoGravado: '53054.14', netoNoGravado: '0.00',
    tributosTotalesExtraidos: [],
  },
  tributosGlobalesExtraidos: [],
  ivaExtraido: [
    { importe: '11141.37', alicuota: '21.00', baseImponible: '53054.14' },
    { importe: '0.00', alicuota: '10.50', baseImponible: '0.00' },
  ],
  conceptosPieObservados: [
    { orden: 1, semantica: 'IVA_TOTAL', valorDecimal: '11141.37', valorObservado: '11141.37', etiquetaObservada: 'I.V.A. Inscripto 21%' },
    { orden: 2, semantica: 'IVA_TOTAL', valorDecimal: '0.00', valorObservado: '0.00', etiquetaObservada: 'I.V.A. Inscripto 10.5%' },
    { orden: 3, semantica: 'IVA_TOTAL', valorDecimal: '0.00', valorObservado: '0.00', etiquetaObservada: 'I.V.A. No Inscr.' },
  ],
})

test('Lincoln en memoria: Paso 7 y Sábana ven 133881.88 y 4016.46 tras corregir en Verificación', () => {
  const neto = actualizarConceptoPieObservado({
    datos: datosLincoln(), orden: 1, campo: 'valorObservado', valor: '133881.88',
  })
  const corregido = actualizarConceptoPieObservado({
    datos: neto, orden: 5, campo: 'valorObservado', valor: '4016.46',
  })
  const importes = Object.fromEntries(construirConceptosPieFactura(corregido)
    .map((concepto) => [concepto.claveConcepto, concepto.importe]))

  assert.equal(corregido.conceptosPieObservados[0].valorDecimal, '133881.88')
  assert.equal(importes['ESTRUCTURAL:NETO_GRAVADO'], '133881.88')
  assert.equal(importes['tributosGlobalesExtraidos:2'], '4016.46')
  assert.equal(importes['ESTRUCTURAL:TOTAL_COMPROBANTE'], '175568.63')
  assert.deepEqual(corregido.resolucionesPieFactura, resoluciones)
})

test('editar sólo la etiqueta no altera proyecciones', () => {
  const datos = datosLincoln()
  const resultado = actualizarConceptoPieObservado({ datos, orden: 1, campo: 'etiquetaObservada', valor: 'SUBTOTAL NETO' })
  assert.equal(resultado.conceptosPieObservados[0].etiquetaObservada, 'SUBTOTAL NETO')
  assert.deepEqual(resultado.totalesExtraidos, datos.totalesExtraidos)
})

test('una corrección ambigua se rechaza sin modificar el estado en memoria', () => {
  const datos = datosLincoln()
  datos.tributosGlobalesExtraidos.push(tributo('PER. 5329', null, '4015.46'))
  const original = structuredClone(datos)
  assert.throws(
    () => actualizarConceptoPieObservado({ datos, orden: 5, campo: 'valorObservado', valor: '4016.46' }),
    CorreccionPieNoProyectableError,
  )
  assert.deepEqual(datos, original)
})

test('la sincronización del frontend es espejo exacto de la del backend', async () => {
  const [frontend, backend] = await Promise.all([
    readFile(new URL('../src/services/sincronizacionPieDocumental.js', import.meta.url), 'utf8'),
    readFile(new URL('../../backend/src/services/sincronizacionPieDocumentalService.js', import.meta.url), 'utf8'),
  ])
  const sinEncabezado = (fuente) => fuente.replace(/^\/\/ Espejo exacto de .*$/m, '')
  assert.equal(sinEncabezado(frontend), sinEncabezado(backend))
})

test('Verificación muestra el rechazo del pie en lugar de aplicarlo', async () => {
  const fuente = await readFile(
    new URL('../src/components/documentos/SESVerificacionDocumental.jsx', import.meta.url), 'utf8',
  )
  assert.match(fuente, /error instanceof CorreccionPieNoProyectableError/)
  assert.match(fuente, /onGuardar=\{\(v\) => corregirConceptoPie\(concepto\.orden, 'valorObservado', v\)\}/)
  assert.match(fuente, /\{errorPie && <p className="text-sm text-red-600">\{errorPie\}<\/p>\}/)
})

test('Sábana muestra Total comprobante después de los demás conceptos del pie', async () => {
  const fuente = await readFile(
    new URL('../src/components/documentos/SESResumenInterpretacionWizard.jsx', import.meta.url), 'utf8',
  )
  const resto = fuente.indexOf('.filter((concepto) => concepto.claveConcepto !== CLAVE_TOTAL_COMPROBANTE)')
  const total = fuente.indexOf('.filter((concepto) => concepto.claveConcepto === CLAVE_TOTAL_COMPROBANTE)')
  assert.ok(resto > 0 && total > resto)
})

test('Lincoln en memoria: Confirmar datos del documento reconcilia proyecciones divergentes', async () => {
  const { reconciliarProyeccionesPie } = await import('../src/components/documentos/revisionDocumentoComprasState.js')
  const datos = datosLincoln()
  datos.conceptosPieObservados[0] = { ...datos.conceptosPieObservados[0], valorDecimal: '133881.88', valorObservado: '133881.88' }
  datos.conceptosPieObservados[1] = { ...datos.conceptosPieObservados[1], valorDecimal: '4016.46', valorObservado: '4016.46' }

  const reconciliado = reconciliarProyeccionesPie(datos)
  const importes = Object.fromEntries(construirConceptosPieFactura(reconciliado)
    .map((concepto) => [concepto.claveConcepto, concepto.importe]))
  assert.equal(importes['ESTRUCTURAL:NETO_GRAVADO'], '133881.88')
  assert.equal(importes['tributosGlobalesExtraidos:2'], '4016.46')
  assert.deepEqual(reconciliado.resolucionesPieFactura, resoluciones)

  const fuente = await readFile(
    new URL('../src/components/documentos/SESVerificacionDocumental.jsx', import.meta.url), 'utf8',
  )
  assert.match(fuente, /reconciliado = reconciliarProyeccionesPie\(datos\)/)
  assert.match(fuente, /onActualizarDatos\(\(\) => actualizarVerificacionDocumental\(reconciliado, true\)\)/)
})

test('Maxiconsumo en memoria: confirmar varias apariciones IVA y ceros no fabrica una corrección', async () => {
  const { reconciliarProyeccionesPie } = await import('../src/components/documentos/revisionDocumentoComprasState.js')
  const datos = datosMaxiconsumo()
  const original = structuredClone(datos)

  assert.deepEqual(reconciliarProyeccionesPie(datos), original)
  assert.deepEqual(datos, original)
})
