import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  avanzarPasoWizard,
  columnasDetalleRevision,
  DUPLICADO_ESTADOS,
  encabezadoRevisionPuedeAvanzar,
  etiquetaSemanticaColumnaDetalle,
  PASOS_WIZARD_REVISION,
  pasoWizardInicial,
  retrocederPasoWizard,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const leerPagina = () => readFile(new URL(
  '../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url,
), 'utf8')

const leerColumnasDetalle = () => readFile(new URL(
  '../src/components/documentos/SESColumnasDetalleRevision.jsx', import.meta.url,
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
    PRECIO_UNITARIO_FINAL: 'Precio unitario final',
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

test('5. estructura vacía o histórica no rompe y permite continuar hacia Review V1', async () => {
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
    /disabled=\{\s*pasoWizard === PASOS_WIZARD_REVISION\.length - 1\s*\|\|\s*\(pasoWizard === 0 && !encabezadoPuedeAvanzar\)\s*\|\|\s*\(pasoWizard === 1 && !columnasDetallePuedenAvanzarValor\)\s*\}/,
  )
})

test('6a. navegación Paso 1 → Paso 2 → Review V1 (Siguiente)', () => {
  assert.equal(pasoWizardInicial(), 0)
  assert.equal(PASOS_WIZARD_REVISION[0], 'ENCABEZADO')

  const paso2 = avanzarPasoWizard(0, PASOS_WIZARD_REVISION.length)
  assert.equal(paso2, 1)
  assert.equal(PASOS_WIZARD_REVISION[paso2], 'COLUMNAS_DETALLE')

  const reviewV1 = avanzarPasoWizard(paso2, PASOS_WIZARD_REVISION.length)
  assert.equal(reviewV1, 2)
  assert.equal(PASOS_WIZARD_REVISION[reviewV1], 'REVIEW_V1_TRANSITORIO')

  // No hay Paso 4 todavía: Siguiente no avanza más allá de Review V1.
  assert.equal(avanzarPasoWizard(reviewV1, PASOS_WIZARD_REVISION.length), reviewV1)
})

test('6b. navegación Review V1 → Paso 2 → Paso 1 (Anterior)', () => {
  const paso2 = retrocederPasoWizard(2)
  assert.equal(paso2, 1)
  assert.equal(PASOS_WIZARD_REVISION[paso2], 'COLUMNAS_DETALLE')

  const paso1 = retrocederPasoWizard(paso2)
  assert.equal(paso1, 0)
  assert.equal(PASOS_WIZARD_REVISION[paso1], 'ENCABEZADO')

  // Anterior queda bloqueado en el Paso 1.
  assert.equal(retrocederPasoWizard(paso1), paso1)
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

test('7a. wiring: Paso 1 sigue reutilizando el mismo SESIdentificacionDocumento, sin duplicarlo', async () => {
  const pagina = await leerPagina()
  const ocurrencias = pagina.match(/<SESIdentificacionDocumento/g) ?? []
  assert.equal(ocurrencias.length, 1)
  assert.match(pagina, /const renderIdentificacion = \(permitirEdicionPersistida\) => \(\s*<SESIdentificacionDocumento/)
  assert.match(
    pagina,
    /pasoWizard === 0 && \(\s*<>\s*\{seccionEncabezadoSuperior\}\s*\{renderIdentificacion\(true\)\}\s*<\/>\s*\)\}/,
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
    /onClick=\{\(\) => setPasoWizard\(\s*\(actual\) => avanzarPasoWizard\(actual, PASOS_WIZARD_REVISION\.length\),\s*\)\}/,
  )
})

test('7d. wiring: cada rama del Wizard muestra sólo lo que le corresponde (sin mezclar pasos)', async () => {
  const pagina = await leerPagina()
  const ramaEntre = (inicioMarca, finMarca) => {
    const inicio = pagina.indexOf(inicioMarca)
    const fin = pagina.indexOf(finMarca, inicio)
    assert.ok(inicio > -1 && fin > inicio, `no se encontraron los límites de rama (${inicioMarca})`)
    return pagina.slice(inicio, fin)
  }

  const ramaPaso1 = ramaEntre('{pasoWizard === 0 && (', '{pasoWizard === 1 && (')
  assert.doesNotMatch(ramaPaso1, /SESColumnasDetalleRevision/)
  assert.doesNotMatch(ramaPaso1, /SESInterpretacionDocumento\b/)
  assert.doesNotMatch(ramaPaso1, /SESInterpretacionEconomica/)
  assert.doesNotMatch(ramaPaso1, /SESLineaArticuloRevision/)

  const ramaPaso2 = ramaEntre('{pasoWizard === 1 && (', '{pasoWizard === 2 && (')
  assert.match(ramaPaso2, /<SESColumnasDetalleRevision\s*\n\s*datos=\{estado\.datosDraft\}/)
  assert.doesNotMatch(ramaPaso2, /<SESIdentificacionDocumento/)
  assert.doesNotMatch(ramaPaso2, /SESInterpretacionDocumento\b/)
  assert.doesNotMatch(ramaPaso2, /SESInterpretacionEconomica/)
  assert.doesNotMatch(ramaPaso2, /SESLineaArticuloRevision/)
  assert.doesNotMatch(ramaPaso2, /Artículos y conceptos/)
  assert.doesNotMatch(ramaPaso2, /Resumen del documento/)
})
