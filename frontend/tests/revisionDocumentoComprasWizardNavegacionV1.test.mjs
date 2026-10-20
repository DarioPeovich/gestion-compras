import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  construirConceptosPieFactura as construirConceptosPieFacturaBackend,
  pieFacturaListoParaRegistrar,
} from '../../backend/src/services/resolucionPieFacturaDocumentoComprasService.js'

import {
  avanzarPasoWizard,
  bonificacionPuedeAvanzar,
  bonificacionRequierePaso,
  cantidadesConvencionalesPuedenAvanzar,
  cantidadesNoConvencionalesPuedenAvanzar,
  columnasDetalleRevision,
  conceptoTieneContratoLegacySuficiente,
  conceptosEconomicosPuedenAvanzar,
  confirmarConceptoEconomico,
  correspondenciaArticuloResuelta,
  correspondenciasArticulosPuedenAvanzar,
  DUPLICADO_ESTADOS,
  encabezadoRevisionPuedeAvanzar,
  etiquetaSemanticaColumnaDetalle,
  lineasCantidadNoConvencional,
  mensajePendientePasoWizard,
  normalizarDecimalDocumental,
  PASOS_WIZARD_REVISION,
  pasosWizardRevision,
  pasoWizardInicial,
  retrocederPasoWizard,
  resolverTotalesEstructuralesClaros,
  resumenInterpretacionPuedeConfirmarse,
  totalesComprobantePuedenAvanzar,
} from '../src/components/documentos/revisionDocumentoComprasState.js'
import { construirConceptosPieFactura } from '../src/services/conceptosPieFactura.js'

const leerPagina = () => readFile(new URL(
  '../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url,
), 'utf8')

const leerColumnasDetalle = () => readFile(new URL(
  '../src/components/documentos/SESColumnasDetalleRevision.jsx', import.meta.url,
), 'utf8')

const leerCorrespondenciaArticulos = () => readFile(new URL(
  '../src/components/documentos/SESCorrespondenciaArticulosRevision.jsx', import.meta.url,
), 'utf8')

const leerResumenInterpretacion = () => readFile(new URL(
  '../src/components/documentos/SESResumenInterpretacionWizard.jsx', import.meta.url,
), 'utf8')

const leerBonificacion = () => readFile(new URL(
  '../src/components/documentos/SESBonificacionWizard.jsx', import.meta.url,
), 'utf8')

const encabezadoResuelto = () => ({
  tipo: { confirmado: true },
  proveedor: { confirmado: true },
  duplicado: { estado: DUPLICADO_ESTADOS.SIN_DUPLICADO },
})

// Ejemplo real Trafigura (obtenido de Network): deliberadamente sin columna Código, y en un
// orden de llegada distinto al de ordenColumna, para no asumir columnas fijas ni orden previo.
const columnasTrafigura = () => [
  { ordenColumna: 3, encabezadoObservado: 'PRECIO/UNI', semantica: 'PRECIO_UNITARIO_FINAL' },
  { ordenColumna: 1, encabezadoObservado: 'DESCRIPCIÓN', semantica: 'DESCRIPCION' },
  { ordenColumna: 8, encabezadoObservado: 'IDC', semantica: 'TRIBUTO_LINEA' },
  { ordenColumna: 2, encabezadoObservado: 'CANT/UNI', semantica: 'CANTIDAD' },
  { ordenColumna: 5, encabezadoObservado: '%IVA', semantica: 'IVA_ALICUOTA' },
  { ordenColumna: 4, encabezadoObservado: 'IMPORTE', semantica: 'NETO_LINEA' },
  { ordenColumna: 7, encabezadoObservado: 'ITC', semantica: 'TRIBUTO_LINEA' },
  { ordenColumna: 6, encabezadoObservado: 'IVA', semantica: 'IVA_IMPORTE' },
]

test('1. Paso 2 expone estructuraColumnasDetalle tal cual llega, sin asumir columnas fijas (Trafigura no tiene Código)', async () => {
  const columnas = columnasDetalleRevision({ estructuraColumnasDetalle: columnasTrafigura() })
  assert.equal(columnas.length, 8)
  assert.ok(!columnas.some((columna) => columna.semantica === 'CODIGO'))

  const pagina = await leerPagina()
  assert.match(pagina, /<SESColumnasDetalleRevision\s*\n\s*datos=\{estado\.datosDraft\}/)
})

test('2. respeta ordenColumna ascendente aunque el array no llegue ordenado', () => {
  const columnas = columnasDetalleRevision({ estructuraColumnasDetalle: columnasTrafigura() })
  assert.deepEqual(columnas.map((columna) => columna.ordenColumna), [1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepEqual(columnas.map((columna) => columna.encabezado), [
    'DESCRIPCIÓN', 'CANT/UNI', 'PRECIO/UNI', 'IMPORTE', '%IVA', 'IVA', 'ITC', 'IDC',
  ])
})

test('3. traduce cada semántica admitida a una etiqueta humana', () => {
  const traducciones = {
    CODIGO: 'Código',
    CANTIDAD: 'Cantidad',
    DESCRIPCION: 'Descripción',
    UNIDAD: 'Unidad',
    PRECIO_UNITARIO_LISTA: 'Precio unitario',
    DESCUENTO_PORCENTAJE: 'Bonificación / descuento %',
    DESCUENTO_IMPORTE: 'Bonificación / descuento',
    PRECIO_UNITARIO_FINAL: 'Precio unitario',
    NETO_LINEA: 'Importe neto',
    IMPORTE_TOTAL_LINEA: 'Importe total',
    IVA_ALICUOTA: 'Alícuota IVA',
    IVA_IMPORTE: 'Importe IVA',
    TRIBUTO_LINEA: 'Impuesto / tributo',
  }
  for (const [semantica, etiqueta] of Object.entries(traducciones)) {
    assert.equal(etiquetaSemanticaColumnaDetalle(semantica), etiqueta)
  }
  assert.equal(etiquetaSemanticaColumnaDetalle(null), 'Sin interpretar')
  assert.equal(etiquetaSemanticaColumnaDetalle('ALGO_DESCONOCIDO'), 'Sin interpretar')
})

test('4. wiring: la pantalla nunca imprime el enum interno, sólo la etiqueta traducida', async () => {
  // Cobertura detallada (incluida la interacción Cambiar/Confirmar/Cancelar) en
  // revisionDocumentoComprasColumnasDetalleCambiarV1.test.mjs; acá se verifica sólo lo esencial.
  const componente = await leerColumnasDetalle()
  assert.match(componente, /etiquetaSemanticaColumnaDetalle\(pregunta\.semantica\)/)
  assert.doesNotMatch(componente, /\{pregunta\.semantica\}/)
  assert.match(componente, /key=\{pregunta\.ordenColumna\}/)
})

test('5. estructura vacía o histórica no rompe y permite continuar hacia Paso 3.1', async () => {
  assert.deepEqual(columnasDetalleRevision({}), [])
  assert.deepEqual(columnasDetalleRevision({ estructuraColumnasDetalle: [] }), [])
  assert.deepEqual(columnasDetalleRevision(null), [])

  const componente = await leerColumnasDetalle()
  assert.match(componente, /Este documento fue procesado con una versión anterior/)

  // Con estructura vacía/histórica, columnasDetallePuedenAvanzar es true (ver test dedicado en
  // revisionDocumentoComprasColumnasDetalleCambiarV1.test.mjs), así que el gate del Paso 2 nunca
  // bloquea ese caso — el gate existe (para columnas pendientes reales), pero no para éste.
  const pagina = await leerPagina()
  assert.match(
    pagina,
    /pasoWizardActual !== 'COLUMNAS_DETALLE' \|\| columnasDetallePuedenAvanzarValor/,
  )
})

test('6a. navegación integra decisiones, totales y sábana final', () => {
  const pasos = PASOS_WIZARD_REVISION
  assert.equal(pasoWizardInicial(), 0)
  assert.equal(pasos[0], 'ENCABEZADO')

  // Orden aprobado: el matching de artículos va inmediatamente después del encabezado.
  const paso31 = avanzarPasoWizard(0, pasos.length)
  assert.equal(paso31, 1)
  assert.equal(pasos[paso31], 'CORRESPONDENCIA_ARTICULOS')

  const paso2 = avanzarPasoWizard(paso31, pasos.length)
  assert.equal(paso2, 2)
  assert.equal(pasos[paso2], 'COLUMNAS_DETALLE')

  const composicion = avanzarPasoWizard(paso2, pasos.length)
  assert.equal(composicion, 3)
  assert.equal(pasos[composicion], 'PACK_COMPRA_ARTICULOS')
  const cantidades = avanzarPasoWizard(composicion, pasos.length)
  assert.equal(pasos[cantidades], 'CANTIDADES_NO_CONVENCIONALES')

  const bonificacion = avanzarPasoWizard(cantidades, pasos.length)
  assert.equal(pasos[bonificacion], 'BONIFICACION')

  const totales = avanzarPasoWizard(bonificacion, pasos.length)
  assert.equal(pasos[totales], 'TOTALES_COMPROBANTE')

  const resumen = avanzarPasoWizard(totales, pasos.length)
  assert.equal(pasos[resumen], 'RESUMEN_INTERPRETACION')
  assert.equal(avanzarPasoWizard(resumen, pasos.length), resumen)
})

test('6d. Precio de costo aparece con o sin bonificación y exige un cálculo económico válido', () => {
  const estado = {
    datosDraft: {
      estructuraColumnasEconomicas: [
        {
          ordenColumna: 1,
          encabezadoObservado: 'P.UNIT',
          semantica: 'PRECIO_UNITARIO_LISTA',
          clasificacionSemantica: 'DIRECTA',
        },
        {
          ordenColumna: 2,
          encabezadoObservado: 'BONIF.',
          semantica: 'DESCUENTO_IMPORTE',
          clasificacionSemantica: 'DIRECTA',
        },
      ],
      lineas: [{ numeroLinea: 1, tipoLinea: 'ARTICULO', extraido: {} }],
    },
    reglasEconomicas: {},
    propuestasEconomicas: [],
  }
  assert.equal(bonificacionRequierePaso(estado), true)
  assert.ok(pasosWizardRevision(estado).includes('BONIFICACION'))
  assert.equal(bonificacionPuedeAvanzar(estado), false)

  estado.reglasEconomicas.PRECIO_COSTO = {
    version: 1,
    tipo: 'EXPRESION',
    tokens: [
      { tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL' },
      { tipo: 'OPERADOR', valor: '-' },
      { tipo: 'COLUMNA', encabezado: 'BONIF.', magnitudValor: 'TOTAL_LINEA' },
    ],
  }
  estado.propuestasEconomicas = [{
    numeroLinea: 1,
    estado: 'PROPUESTA',
    resolucionEconomica: {
      precioCosto: { estado: 'PROPUESTA', valorUnitarioSesPropuesto: '12.500000' },
    },
  }]
  assert.equal(bonificacionPuedeAvanzar(estado), true)

  // Una propuesta aislada no reemplaza el contrato que la produjo.
  estado.reglasEconomicas = {}
  assert.equal(bonificacionPuedeAvanzar(estado), false)
  estado.reglasEconomicas.PRECIO_COSTO = {
    version: 1,
    tipo: 'EXPRESION',
    tokens: [
      { tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL' },
      { tipo: 'OPERADOR', valor: '-' },
      { tipo: 'COLUMNA', encabezado: 'BONIF.', magnitudValor: 'TOTAL_LINEA' },
    ],
  }

  // Un precio visible no alcanza si falta el tipo fiscal: la propuesta completa todavía
  // no puede persistirse ni trasladarse al ingreso del comprobante.
  estado.datosDraft.lineas.push({ numeroLinea: 10, tipoLinea: 'ARTICULO', extraido: {} })
  estado.propuestasEconomicas.push({
    numeroLinea: 10,
    estado: 'AMBIGUA',
    motivo: 'TIPO_ARTICULO_NO_RESUELTO',
    resolucionEconomica: {
      precioCosto: { estado: 'PROPUESTA', valorUnitarioSesPropuesto: '10.000000' },
    },
  })
  assert.equal(bonificacionPuedeAvanzar(estado), false)

  estado.propuestasEconomicas[1].resolucionEconomica = null
  assert.equal(bonificacionPuedeAvanzar(estado), false)

  const sinBonificacion = {
    ...estado,
    datosDraft: {
      ...estado.datosDraft,
      estructuraColumnasEconomicas: [estado.datosDraft.estructuraColumnasEconomicas[0]],
    },
  }
  assert.equal(bonificacionRequierePaso(sinBonificacion), false)
  assert.ok(pasosWizardRevision(sinBonificacion).includes('BONIFICACION'))
  assert.equal(bonificacionPuedeAvanzar(sinBonificacion), false)
})

test('6j. Paso 3.3 espera cantidades convencionales y deriva las no convencionales a 3.4', () => {
  const estado = {
    datosDraft: { schemaVersion: 'compras_documento_v2', lineas: [
      { numeroLinea: 1, tipoLinea: 'ARTICULO', extraido: { cantidad: '2' } },
      { numeroLinea: 2, tipoLinea: 'ARTICULO', extraido: { cantidad: '0.018' } },
    ] },
    resolucionCantidadDocumento: { semanticaCantidad: 'PACK' },
    lineas: {
      1: { evaluandoCantidad: true, resolucionCantidad: null },
      2: { evaluandoCantidad: false, resolucionCantidad: { estado: 'AMBIGUA' } },
    },
  }
  assert.equal(cantidadesConvencionalesPuedenAvanzar(estado), false)
  estado.lineas[1] = {
    evaluandoCantidad: false,
    resolucionCantidad: { estado: 'PROPUESTA', cantidadSesPropuesta: '12.000000' },
  }
  assert.equal(cantidadesConvencionalesPuedenAvanzar(estado), true)
})

test('6k. La sábana no permite confirmar cantidades o precios incompletos', () => {
  const estado = {
    datosDraft: {
      estructuraColumnasEconomicas: [],
      lineas: [{ numeroLinea: 1, tipoLinea: 'ARTICULO', extraido: {} }],
      totalesExtraidos: { total: '100.000000' },
      ivaExtraido: [],
      tributosGlobalesExtraidos: [],
      resolucionesPieFactura: [{
        claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE',
        tipoResolucion: 'ESTRUCTURAL',
        conceptoEstructural: 'TOTAL_COMPROBANTE',
        tributoSesId: null,
        tributosRolesID: null,
      }],
    },
    lineas: {
      1: {
        confirmado: true,
        seleccionado: { articuloId: 1 },
        origenSeleccion: 'MAPPING_EXISTENTE',
        actualizacionArticuloProveedor: {
          usarPackCompra: true,
          packCompra: '6.000000',
        },
        resolucionCantidad: null,
      },
    },
    resolucionCantidadDocumento: { semanticaCantidad: 'PACK' },
    propuestasEconomicas: [],
  }
  assert.equal(resumenInterpretacionPuedeConfirmarse(estado), false)
  estado.lineas[1].resolucionCantidad = {
    estado: 'PROPUESTA', cantidadSesPropuesta: '6.000000',
  }
  assert.equal(resumenInterpretacionPuedeConfirmarse(estado), false)
  estado.reglasEconomicas = {
    PRECIO_COSTO: {
      version: 1,
      tipo: 'EXPRESION',
      tokens: [{ tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL' }],
    },
  }
  estado.propuestasEconomicas = [{
    numeroLinea: 1,
    estado: 'PROPUESTA',
    resolucionEconomica: {
      precioCosto: { estado: 'PROPUESTA', valorUnitarioSesPropuesto: '12.500000' },
    },
  }]
  assert.equal(resumenInterpretacionPuedeConfirmarse(estado), true)
})

test('6l. La sábana completa permite reconfirmar una revisión persistida todavía no registrable', async () => {
  const pantalla = await readFile(
    new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url),
    'utf8',
  )

  assert.match(
    pantalla,
    /const puedeConfirmarCambios = \(catalogosTributariosListos && cambiosRevisionConfirmables\)\s*\|\| \(resumenPuedeConfirmarse && !puedeContinuarIngreso\)/,
  )
})

test('6f. Paso 5 reúne lo aprendido y permite volver a cada decisión', async () => {
  const componente = await leerResumenInterpretacion()
  assert.match(componente, /Resumen de la interpretación/)
  assert.match(componente, /Columnas interpretadas/)
  assert.match(componente, /Artículos, presentaciones y cantidades/)
  assert.match(componente, /Precio de costo/)
  assert.match(componente, /Totales del comprobante/)
  assert.match(componente, /Cambiar artículos/)
  assert.match(componente, /Cambiar presentaciones/)
  assert.match(componente, /Cambiar cantidades/)
  assert.match(componente, /descripcionReglaPrecio/)
})

test('6i. Precio de costo muestra la misma evaluación que gobierna Siguiente', async () => {
  const componente = await readFile(new URL(
    '../src/components/documentos/SESBonificacionWizard.jsx', import.meta.url,
  ), 'utf8')
  assert.match(componente, /evaluacionFormulaPendiente\?\.propuestasEconomicas \?\? propuestasEconomicas/)
  assert.match(componente, /const resultados = propuestasVigentes/)
  assert.doesNotMatch(componente, /useState\(propuestasEconomicas\)/)
  assert.doesNotMatch(componente, /setPropuestas\(/)
  assert.match(componente, /TIPO_ARTICULO_NO_RESUELTO/)
  assert.match(componente, /¿Este artículo es combustible\?/)
  assert.match(componente, /No combustible/)
  assert.match(componente, /Recalcular con los tipos indicados/)
  assert.match(componente, /Recalcular con datos de WinDev/)
  assert.match(componente, /title="Precio de costo"/)
  assert.match(componente, /Sin descuento\/bonificación/)
})

test('6i. Precio de costo en la sábana vuelve siempre al paso económico', async () => {
  const componente = await leerResumenInterpretacion()
  assert.match(componente, /const pasoPrecio = 'BONIFICACION'/)
  assert.match(componente, /<Bloque titulo="Precio de costo" acciones=\{\[accion\(pasoPrecio\)\]\}>/)
})

test('6g. Paso 4 exige interpretar los totales materiales antes de la sábana', () => {
  const datos = {
    totalesExtraidos: { total: '100.000000', iva: '21.000000' },
    ivaExtraido: [],
    tributosGlobalesExtraidos: [],
    resolucionesPieFactura: [],
  }
  assert.equal(totalesComprobantePuedenAvanzar(datos), false)
  datos.resolucionesPieFactura = [
    {
      claveConcepto: 'ESTRUCTURAL:IVA_TOTAL',
      tipoResolucion: 'ESTRUCTURAL',
      conceptoEstructural: 'IVA_TOTAL',
      tributoSesId: null,
      tributosRolesID: null,
    },
    {
      claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE',
      tipoResolucion: 'ESTRUCTURAL',
      conceptoEstructural: 'TOTAL_COMPROBANTE',
      tributoSesId: null,
      tributosRolesID: null,
    },
  ]
  assert.equal(totalesComprobantePuedenAvanzar(datos), true)
})

test('6h. Paso 4 precarga como resueltos los totales estructurales claros', () => {
  const datos = {
    totalesExtraidos: { total: '121.000000', iva: '21.000000' },
    ivaExtraido: [],
    tributosGlobalesExtraidos: [],
    resolucionesPieFactura: [],
  }
  const resuelto = resolverTotalesEstructuralesClaros(datos)
  assert.equal(resuelto.resolucionesPieFactura.length, 2)
  assert.equal(totalesComprobantePuedenAvanzar(resuelto), true)
  assert.deepEqual(datos.resolucionesPieFactura, [])
})

test('6h. etiquetas sin importe no se convierten en cero ni crean pendientes económicos', async () => {
  const datos = {
    conceptosPieObservados: [
      {
        orden: 1,
        semantica: 'EXENTO',
        etiquetaObservada: 'Exento',
        valorObservado: null,
        valorDecimal: null,
      },
      {
        orden: 2,
        semantica: 'NETO_NO_GRAVADO',
        etiquetaObservada: 'No gravado',
        valorObservado: '',
        valorDecimal: null,
      },
    ],
    totalesExtraidos: { exento: null, netoNoGravado: null, total: '100.00' },
    ivaExtraido: [],
    tributosGlobalesExtraidos: [],
    resolucionesPieFactura: [{
      claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE',
      tipoResolucion: 'ESTRUCTURAL',
      conceptoEstructural: 'TOTAL_COMPROBANTE',
      tributoSesId: null,
      tributosRolesID: null,
    }],
  }

  const conceptos = construirConceptosPieFactura(datos)
  assert.equal(conceptos.some(({ claveConcepto }) => claveConcepto === 'ESTRUCTURAL:EXENTO'), false)
  assert.equal(conceptos.some(
    ({ claveConcepto }) => claveConcepto === 'ESTRUCTURAL:NETO_NO_GRAVADO',
  ), false)
  assert.equal(datos.conceptosPieObservados.length, 2)
  assert.equal(totalesComprobantePuedenAvanzar(datos), true)
  assert.equal(pieFacturaListoParaRegistrar(datos), true)

  const componente = await readFile(new URL(
    '../src/components/documentos/SESInterpretacionPieFactura.jsx', import.meta.url,
  ), 'utf8')
  assert.match(componente, /if \(valor == null \|\| String\(valor\)\.trim\(\) === ''\) return '—'/)
})

test('6h. cero explícito y un importe positivo conservan su significado documental', () => {
  const datos = {
    conceptosPieObservados: [
      {
        orden: 1,
        semantica: 'EXENTO',
        etiquetaObservada: 'Exento',
        valorObservado: '0,00',
        valorDecimal: 0,
      },
      {
        orden: 2,
        semantica: 'NETO_NO_GRAVADO',
        etiquetaObservada: 'No gravado',
        valorObservado: '0,00',
        valorDecimal: 0,
      },
      {
        orden: 3,
        semantica: 'NETO_GRAVADO',
        etiquetaObservada: 'Neto gravado',
        valorObservado: '125,50',
        valorDecimal: '125.50',
      },
    ],
    totalesExtraidos: { exento: null, netoNoGravado: null, total: '225.50' },
    ivaExtraido: [],
    tributosGlobalesExtraidos: [],
    resolucionesPieFactura: [],
  }

  const conceptos = construirConceptosPieFactura(datos)
  assert.equal(conceptos.find(
    ({ claveConcepto }) => claveConcepto === 'ESTRUCTURAL:EXENTO',
  )?.importe, '0')
  assert.equal(conceptos.find(
    ({ claveConcepto }) => claveConcepto === 'ESTRUCTURAL:NETO_NO_GRAVADO',
  )?.importe, '0')
  assert.equal(conceptos.find(
    ({ claveConcepto }) => claveConcepto === 'ESTRUCTURAL:NETO_GRAVADO',
  )?.importe, '125.50')
})

test('6h. Total observado seguro sigue visible y habilita el mismo contrato front/back', () => {
  const datos = {
    conceptosPieObservados: [{
      orden: 8,
      semantica: 'TOTAL_COMPROBANTE',
      valorObservado: '65787.1',
      valorDecimal: null,
      etiquetaObservada: 'Total',
    }],
    totalesExtraidos: { total: null },
    ivaExtraido: [],
    tributosGlobalesExtraidos: [],
    resolucionesPieFactura: [],
  }

  assert.equal(normalizarDecimalDocumental('65787.1'), '65787.1')
  const concepto = construirConceptosPieFactura(datos).find(
    (actual) => actual.claveConcepto === 'ESTRUCTURAL:TOTAL_COMPROBANTE',
  )
  assert.equal(concepto?.importe, '65787.1')
  assert.equal(concepto?.etiqueta, 'Total')
  assert.equal(concepto?.origenDocumental, 'conceptosPieObservados')
  assert.equal(totalesComprobantePuedenAvanzar(datos), false)

  const resuelto = resolverTotalesEstructuralesClaros(datos)
  assert.equal(totalesComprobantePuedenAvanzar(resuelto), true)
  assert.equal(pieFacturaListoParaRegistrar(resuelto), true)
})

test('6h. Total observado no parseable conserva evidencia y bloquea sin inventar importe', async () => {
  const datos = {
    conceptosPieObservados: [{
      orden: 1,
      semantica: 'TOTAL_COMPROBANTE',
      valorObservado: '65.787.10',
      valorDecimal: null,
      etiquetaObservada: 'Total',
    }],
    totalesExtraidos: { total: null },
    ivaExtraido: [],
    tributosGlobalesExtraidos: [],
    resolucionesPieFactura: [],
  }

  assert.equal(normalizarDecimalDocumental('65.787.10'), null)
  const concepto = construirConceptosPieFactura(datos).find(
    (actual) => actual.claveConcepto === 'ESTRUCTURAL:TOTAL_COMPROBANTE',
  )
  assert.equal(concepto?.importe, null)
  assert.equal(concepto?.valorObservado, '65.787.10')
  const resuelto = resolverTotalesEstructuralesClaros(datos)
  assert.equal(totalesComprobantePuedenAvanzar(resuelto), false)
  assert.equal(pieFacturaListoParaRegistrar(resuelto), false)

  const componente = await readFile(new URL(
    '../src/components/documentos/SESInterpretacionPieFactura.jsx', import.meta.url,
  ), 'utf8')
  assert.match(componente, /Corregí el importe desde “Revisar datos del documento”/)
})

test('6i. identidad estructural explícita agrupa apariciones sin usar importe ni etiqueta', () => {
  const datos = {
    totalesExtraidos: {
      netoGravado: '21.00', iva: '21.00', total: '42.00',
      tributosTotalesExtraidos: [{
        codigoObservado: null, descripcionObservada: 'Resumen', importe: '21.00',
      }],
    },
    ivaExtraido: [],
    tributosGlobalesExtraidos: [
      { codigoObservado: 'EVIDENCIA', descripcionObservada: null, importe: '999.00' },
      { codigoObservado: 'PERCEPCION', descripcionObservada: null, importe: '21.00' },
    ],
    resolucionesPieFactura: [
      { claveConcepto: 'ESTRUCTURAL:NETO_GRAVADO', tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_GRAVADO', tributoSesId: null, tributosRolesID: null },
      { claveConcepto: 'ESTRUCTURAL:IVA_TOTAL', tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'IVA_TOTAL', tributoSesId: null, tributosRolesID: null },
      { claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE', tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', tributoSesId: null, tributosRolesID: null },
      { claveConcepto: 'tributosGlobalesExtraidos:0', tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'IVA_TOTAL', tributoSesId: null, tributosRolesID: null },
    ],
  }
  const claves = construirConceptosPieFactura(datos).map((concepto) => concepto.claveConcepto)
  assert.deepEqual(
    construirConceptosPieFacturaBackend(datos).map((concepto) => concepto.claveConcepto),
    claves,
  )
  assert.equal(claves.filter((clave) => clave === 'ESTRUCTURAL:IVA_TOTAL').length, 1)
  assert.equal(claves.includes('tributosGlobalesExtraidos:0'), false)
  assert.ok(claves.includes('ESTRUCTURAL:NETO_GRAVADO'))
  assert.ok(claves.includes('tributosGlobalesExtraidos:1'))
  assert.ok(claves.includes('totalesExtraidos.tributosTotalesExtraidos:0'))
  assert.equal(totalesComprobantePuedenAvanzar(datos), false)
  assert.equal(pieFacturaListoParaRegistrar(datos), false)

  datos.resolucionesPieFactura.push(
    { claveConcepto: 'tributosGlobalesExtraidos:1', tipoResolucion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, tributoSesId: null, tributosRolesID: null },
    { claveConcepto: 'totalesExtraidos.tributosTotalesExtraidos:0', tipoResolucion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, tributoSesId: null, tributosRolesID: null },
  )
  assert.equal(totalesComprobantePuedenAvanzar(datos), true)
  assert.equal(pieFacturaListoParaRegistrar(datos), true)
})

test('6b. navegación vuelve desde 3.4 a composición y luego a matching', () => {
  const pasos = PASOS_WIZARD_REVISION
  const cantidades = 4
  assert.equal(pasos[cantidades], 'CANTIDADES_NO_CONVENCIONALES')

  const composicion = retrocederPasoWizard(cantidades)
  assert.equal(composicion, 3)
  assert.equal(pasos[composicion], 'PACK_COMPRA_ARTICULOS')

  const paso2 = retrocederPasoWizard(composicion)
  assert.equal(paso2, 2)
  assert.equal(pasos[paso2], 'COLUMNAS_DETALLE')

  const paso31 = retrocederPasoWizard(paso2)
  assert.equal(paso31, 1)
  assert.equal(pasos[paso31], 'CORRESPONDENCIA_ARTICULOS')

  const paso1 = retrocederPasoWizard(paso31)
  assert.equal(paso1, 0)
  assert.equal(pasos[paso1], 'ENCABEZADO')

  // Anterior queda bloqueado en el Paso 1.
  assert.equal(retrocederPasoWizard(paso1), paso1)
})

test('6c. 3.4 sólo aparece para cantidades PACK positivas menores que uno', () => {
  const estadoLincoln = {
    datosDraft: {
      lineas: [
        { numeroLinea: 1, tipoLinea: 'ARTICULO', extraido: { cantidad: '0.006' } },
        { numeroLinea: 2, tipoLinea: 'ARTICULO', extraido: { cantidad: '2' } },
      ],
    },
    lineas: {
      1: { resolucionCantidad: { estado: 'AMBIGUA', cantidadSesPropuesta: '0.144000' } },
      2: { resolucionCantidad: { estado: 'RESUELTA', cantidadSesPropuesta: '48' } },
    },
    resolucionCantidadDocumento: { semanticaCantidad: 'PACK' },
  }
  assert.deepEqual(
    lineasCantidadNoConvencional(estadoLincoln).map((linea) => linea.numeroLinea),
    [1],
  )
  assert.ok(pasosWizardRevision(estadoLincoln).includes('CANTIDADES_NO_CONVENCIONALES'))
  assert.equal(cantidadesNoConvencionalesPuedenAvanzar(estadoLincoln), false)

  estadoLincoln.lineas[1].resolucionCantidad = {
    estado: 'CONFIRMADA',
    cantidadSesConfirmada: '6',
  }
  assert.equal(cantidadesNoConvencionalesPuedenAvanzar(estadoLincoln), true)

  const estadoRojo = {
    ...estadoLincoln,
    datosDraft: {
      lineas: [{ numeroLinea: 1, tipoLinea: 'ARTICULO', extraido: { cantidad: '4' } }],
    },
  }
  assert.deepEqual(lineasCantidadNoConvencional(estadoRojo), [])
  assert.ok(!pasosWizardRevision(estadoRojo).includes('CANTIDADES_NO_CONVENCIONALES'))
})

test('6d. Paso 3.1 exige confirmación explícita y una identidad SES válida por artículo', () => {
  const datosDraft = {
    lineas: [
      { numeroLinea: 1, tipoLinea: 'ARTICULO' },
      { numeroLinea: 2, tipoLinea: 'CONCEPTO' },
    ],
  }
  const base = {
    datosDraft,
    lineas: {
      1: {
        confirmado: false,
        seleccionado: { articuloId: 101 },
        origenSeleccion: 'FUZZY',
      },
      2: { confirmado: true },
    },
  }
  assert.equal(correspondenciasArticulosPuedenAvanzar(base), false)
  assert.equal(correspondenciaArticuloResuelta(base.lineas[1]), false)
  assert.equal(correspondenciasArticulosPuedenAvanzar({
    ...base,
    lineas: { ...base.lineas, 1: { ...base.lineas[1], confirmado: true } },
  }), true)
  assert.equal(correspondenciasArticulosPuedenAvanzar({
    ...base,
    lineas: {
      ...base.lineas,
      1: { ...base.lineas[1], confirmado: true, origenSeleccion: null },
    },
  }), false)
})

test('6e. Paso 3.1 muestra todos los renglones, resueltos y pendientes, sin dominios posteriores', async () => {
  const componente = await leerCorrespondenciaArticulos()
  assert.match(componente, /const renglones = datos\.lineas\n/)
  assert.match(componente, />\s*No es un artículo\s*</)
  assert.match(componente, /correspondenciaArticuloResuelta\(estadoLinea\)/)
  assert.match(componente, /<Check /)
  assert.match(componente, />\s*Cambiar\s*</)
  assert.match(componente, />\s*Confirmar\s*</)
  assert.match(componente, /mostrarCosto=\{false\}/)
  assert.doesNotMatch(componente, /Cantidad SES|Pack Compra|Precio de Costo|IVA|pie fiscal/)
})

test('6c. Siguiente desde Encabezado sigue exigiendo tipo/proveedor/duplicado resueltos (sin regla nueva)', () => {
  assert.equal(encabezadoRevisionPuedeAvanzar(encabezadoResuelto()), true)
  assert.equal(encabezadoRevisionPuedeAvanzar({
    ...encabezadoResuelto(), tipo: { confirmado: false },
  }), false)
  assert.equal(encabezadoRevisionPuedeAvanzar({
    ...encabezadoResuelto(), duplicado: { estado: DUPLICADO_ESTADOS.DUPLICADO },
  }), false)
})

test('6c. Siguiente explica el primer pendiente real sin agregar gates ni bloquear propuestas opcionales', async () => {
  const estado = {
    tipo: { confirmado: true },
    proveedor: { confirmado: true },
    datosDraft: {
      estructuraColumnasDetalle: [
        { ordenColumna: 1, encabezadoObservado: 'Precio', semantica: 'PRECIO_UNITARIO_LISTA' },
        { ordenColumna: 2, encabezadoObservado: 'Imp.Int.', semantica: 'TRIBUTO_LINEA' },
      ],
      estructuraColumnasEconomicas: [],
      lineas: [],
    },
    lineas: {},
    reglasEconomicas: {},
    propuestasEconomicas: [],
  }
  assert.equal(
    mensajePendientePasoWizard({
      paso: 'COLUMNAS_DETALLE', estado, columnasDetalleOverrides: {},
    }),
    'Completá qué tributo representa y cómo está expresada la columna “Imp.Int.”.',
  )
  assert.equal(
    mensajePendientePasoWizard({ paso: 'BONIFICACION', estado }),
    'Completá la columna y la forma del Precio de costo.',
  )

  const pagina = await leerPagina()
  assert.match(pagina, /if \(!pasoWizardPuedeAvanzar\) \{\s*showToast\(\{ type: 'warning', message: mensajePasoPendiente \}\)/)
  // Sin gates nuevos salvo la espera de la preparación del pie v2 (sólo en su paso y con la capacidad).
  assert.match(pagina, /disabled=\{\s*pasoWizard === pasosWizard\.length - 1\s*\|\| esperandoFichasMaestras\s*\|\| \(usaPieV2 && pasoWizardActual === 'TOTALES_COMPROBANTE'\s*&& estadoPieV2\.estado === ESTADOS_PIE_V2_REVIEW\.CARGANDO\)\s*\}/)
  assert.match(pagina, /<p role="status"/)
})

test('Paso económico confirma conceptos por numeroLinea y muestra el pendiente contextual', async () => {
  const destino = (precio) => ({
    precioCosto: {
      estado: 'PROPUESTA', valorUnitarioDocumental: precio,
      valorUnitarioSesPropuesto: precio, valorUnitarioSesConfirmado: null,
      origen: 'EVIDENCIA_DOCUMENTAL', motivo: null,
    },
    ajustePrecisionNeto: {
      estado: 'PROPUESTA', netoDocumental: precio,
      valorPropuesto: '0.000000', valorConfirmado: null,
      origen: 'EVALUADOR', motivo: null,
    },
    iva: {
      estado: 'PROPUESTA', importeDocumental: '21.000000',
      alicuotaPropuesta: '21.000000', alicuotaConfirmada: null,
      ivaTipoIdConfirmado: 5, origen: 'EVIDENCIA_DOCUMENTAL', motivo: null,
    },
  })
  const estado = {
    datosDraft: { schemaVersion: 'compras_documento_v2', lineas: [
      { numeroLinea: 7, tipoLinea: 'CONCEPTO', extraido: { descripcion: 'Flete', cantidad: '1', precioUnitarioFinal: null, netoLinea: null } },
      { numeroLinea: 1, tipoLinea: 'CONCEPTO', extraido: { descripcion: 'Seguro', cantidad: '1', precioUnitarioFinal: null, netoLinea: null } },
    ] },
    lineas: { 7: { tipoLinea: 'CONCEPTO' }, 1: { tipoLinea: 'CONCEPTO' } },
    propuestasEconomicas: [
      { numeroLinea: 1, estado: 'PROPUESTA', motivo: null, resolucionEconomica: destino('200.000000') },
      { numeroLinea: 7, estado: 'PROPUESTA', motivo: null, resolucionEconomica: destino('100.000000') },
    ],
  }

  assert.equal(conceptosEconomicosPuedenAvanzar(estado), false)
  assert.equal(
    mensajePendientePasoWizard({ paso: 'BONIFICACION', estado }),
    'Confirmá la economía del concepto “Flete”.',
  )
  const uno = confirmarConceptoEconomico(estado, 7)
  assert.equal(uno.lineas[7].resolucionEconomicaConcepto.precioCosto.valorUnitarioSesConfirmado, '100.000000')
  assert.equal(conceptosEconomicosPuedenAvanzar(uno), false)
  const ambos = confirmarConceptoEconomico(uno, 1)
  assert.equal(conceptosEconomicosPuedenAvanzar(ambos), true)

  const componente = await leerBonificacion()
  assert.match(componente, />\s*Conceptos\s*</)
  assert.match(componente, />\s*Confirmar concepto\s*</)
})

test('CONCEPTO con IVA material sin alícuota no puede cerrar por el contrato legacy', () => {
  const linea = {
    tipoLinea: 'CONCEPTO',
    extraido: {
      cantidad: '1',
      precioUnitarioFinal: '2081.64',
      netoLinea: '2081.64',
      ivaImporte: '437.14',
      ivaAlicuota: null,
    },
  }
  assert.equal(conceptoTieneContratoLegacySuficiente(linea), false)
  assert.equal(conceptoTieneContratoLegacySuficiente({
    ...linea,
    extraido: { ...linea.extraido, ivaAlicuota: '21' },
  }), true)
})

test('7a. wiring: Paso 1 sigue reutilizando el mismo SESIdentificacionDocumento, sin duplicarlo', async () => {
  const pagina = await leerPagina()
  const ocurrencias = pagina.match(/<SESIdentificacionDocumento/g) ?? []
  assert.equal(ocurrencias.length, 1)
  assert.match(pagina, /const renderIdentificacion = \(permitirEdicionPersistida\) => \(\s*<SESIdentificacionDocumento/)
  assert.match(
    pagina,
    /pasoWizardActual === 'ENCABEZADO' && \(\s*<>\s*\{seccionEncabezadoSuperior\}\s*\{renderIdentificacion\(true\)\}\s*<\/>\s*\)\}/,
  )
})

test('7b. wiring: Paso 1 sigue usando los handlers existentes de identificación (sin reimplementar)', async () => {
  const pagina = await leerPagina()
  assert.match(pagina, /onConfirmarTipo=\{confirmarTipo\}/)
  assert.match(pagina, /onCambiarTipo=\{cambiarTipo\}/)
  assert.match(pagina, /onConfirmarProveedor=\{confirmarProveedor\}/)
  assert.match(pagina, /onCambiarProveedor=\{abrirCambioProveedor\}/)
  assert.match(pagina, /onSeleccionarProveedor=\{cambiarProveedor\}/)
  assert.match(pagina, /onAlternarDatosAbiertos=\{alternarDatosAbiertos\}/)
  assert.match(pagina, /onActualizarCampoEncabezado=\{actualizarEncabezado\}/)
  assert.match(pagina, /onReintentarDuplicado=\{reintentarDuplicado\}/)
})

test('7c. wiring: la navegación no reinicializa el estado principal del Review', async () => {
  const pagina = await leerPagina()
  assert.match(pagina, /const \[pasoWizard, setPasoWizard\] = useState\(pasoWizardInicial\(\)\)/)
  assert.match(pagina, /const \[estado, setEstado\] = useState\(null\)/)
  assert.match(
    pagina,
    /onClick=\{\(\) => setPasoWizard\(\(actual\) => retrocederPasoWizard\(actual\)\)\}/,
  )
  assert.match(
    pagina,
    /const avanzarWizard = async \(\) => \{\s*if \(esperandoFichasMaestras\) return\s*if \(!pasoWizardPuedeAvanzar\)/,
  )
  assert.doesNotMatch(pagina, /cambiarSemanticaCantidadDocumento\(estado, 'PACK'\)/)
})

test('7d. wiring: cada rama del Wizard muestra sólo lo que le corresponde (sin mezclar pasos)', async () => {
  const pagina = await leerPagina()
  const ramaEntre = (inicioMarca, finMarca) => {
    const inicio = pagina.indexOf(inicioMarca)
    const fin = pagina.indexOf(finMarca, inicio)
    assert.ok(inicio > -1 && fin > inicio, `no se encontraron los límites de rama (${inicioMarca})`)
    return pagina.slice(inicio, fin)
  }

  const ramaPaso1 = ramaEntre("{pasoWizardActual === 'ENCABEZADO' && (", "{pasoWizardActual === 'COLUMNAS_DETALLE' && (")
  assert.doesNotMatch(ramaPaso1, /SESColumnasDetalleRevision/)
  assert.doesNotMatch(ramaPaso1, /SESInterpretacionDocumento\b/)
  assert.doesNotMatch(ramaPaso1, /SESInterpretacionEconomica/)
  assert.doesNotMatch(ramaPaso1, /SESLineaArticuloRevision/)

  const ramaPaso2 = ramaEntre("{pasoWizardActual === 'COLUMNAS_DETALLE' && (", "{pasoWizardActual === 'CORRESPONDENCIA_ARTICULOS' && (")
  assert.match(ramaPaso2, /<SESColumnasDetalleRevision\s*\n\s*datos=\{estado\.datosDraft\}/)
  assert.doesNotMatch(ramaPaso2, /<SESIdentificacionDocumento/)
  assert.doesNotMatch(ramaPaso2, /SESInterpretacionDocumento\b/)
  assert.doesNotMatch(ramaPaso2, /SESInterpretacionEconomica/)
  assert.doesNotMatch(ramaPaso2, /SESLineaArticuloRevision/)
  assert.doesNotMatch(ramaPaso2, /Artículos y conceptos/)
  assert.doesNotMatch(ramaPaso2, /Resumen del documento/)

  const ramaPaso31 = ramaEntre("{pasoWizardActual === 'CORRESPONDENCIA_ARTICULOS' && (", "{pasoWizardActual === 'PACK_COMPRA_ARTICULOS' && (")
  assert.match(ramaPaso31, /<SESCorrespondenciaArticulosRevision/)
  assert.doesNotMatch(ramaPaso31, /SESInterpretacionDocumento\b/)
  assert.doesNotMatch(ramaPaso31, /SESInterpretacionEconomica/)
  assert.doesNotMatch(ramaPaso31, /SESLineaArticuloRevision/)

  const ramaPaso33 = ramaEntre("{pasoWizardActual === 'PACK_COMPRA_ARTICULOS' && (", "{pasoWizardActual === 'CANTIDADES_NO_CONVENCIONALES' && (")
  assert.match(ramaPaso33, /<SESComposicionArticulosWizard/)
  assert.doesNotMatch(ramaPaso33, /SESInterpretacionEconomica/)
  assert.doesNotMatch(ramaPaso33, /SESLineaArticuloRevision/)

  const ramaPaso34 = ramaEntre("{pasoWizardActual === 'CANTIDADES_NO_CONVENCIONALES' && (", "{pasoWizardActual === 'BONIFICACION' && (")
  assert.match(ramaPaso34, /<SESCantidadesNoConvencionalesWizard/)
  assert.doesNotMatch(ramaPaso34, /SESInterpretacionEconomica/)
  assert.doesNotMatch(ramaPaso34, /SESLineaArticuloRevision/)

  const ramaPaso35 = ramaEntre("{pasoWizardActual === 'BONIFICACION' && (", "{pasoWizardActual === 'TOTALES_COMPROBANTE' && usaPieV2 && (")
  assert.match(ramaPaso35, /<SESBonificacionWizard/)
  assert.doesNotMatch(ramaPaso35, /SESInterpretacionEconomica/)
  assert.doesNotMatch(ramaPaso35, /SESLineaArticuloRevision/)

  // Paso 4 v1 (sin la capacidad del pie v2): exactamente los controles de siempre.
  const ramaPaso4 = ramaEntre("{pasoWizardActual === 'TOTALES_COMPROBANTE' && !usaPieV2 && (", "{pasoWizardActual === 'RESUMEN_INTERPRETACION' && (")
  assert.match(ramaPaso4, /Interpretación de los totales del comprobante/)
  assert.match(ramaPaso4, /panelEtapaIA\('PIE'\)/)
  assert.match(ramaPaso4, /<SESInterpretacionPieFactura/)
  assert.match(ramaPaso4, /<SESConceptosPieObservados/)
  // Paso 4 v2: sólo el panel consolidado (ni IA por etapas ni controles v1 del pie).
  const ramaPaso4V2 = ramaEntre("{pasoWizardActual === 'TOTALES_COMPROBANTE' && usaPieV2 && (", "{pasoWizardActual === 'TOTALES_COMPROBANTE' && !usaPieV2 && (")
  assert.match(ramaPaso4V2, /<SESPieV2Revision/)
  assert.doesNotMatch(ramaPaso4V2, /panelEtapaIA|SESEtapaIA|SESInterpretacionPieFactura|SESConceptosPieObservados/)
})
