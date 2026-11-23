import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { construirPerfilInterpretacionFacturaDesdeRevisionConfirmada } from '../src/domain/interpretacionFactura/aprendizaje.js'
import { CLAVES_PROHIBIDAS_PERFIL, hashCanonicoPerfil } from '../src/domain/interpretacionFactura/perfil.js'
import { crearConfirmacionRevisionDocumentoComprasService } from '../src/services/confirmacionRevisionDocumentoComprasService.js'
import { crearAprendizajePerfilInterpretacionFactura } from '../src/services/perfilInterpretacionFacturaLocalService.js'
import {
  ESTADOS_DECISION_CONFIRMADA,
  evaluarPieObservadoConfirmado,
  evaluarSnapshotColumnasConfirmado,
} from '../src/utils/decisionesInterpretacionRevision.js'
import { crearGrupoDescuentos } from '../src/utils/descuentosComercialesAbsorbidos.js'
import { validarDocumentoCompras } from '../src/utils/documentoComprasValidator.js'
import {
  ENCABEZADOS_OBSERVADOS_BASE,
  SEMANTICAS_OBSERVADAS_BASE,
  VINCULOS_PIE_BASE,
  articulo,
  concepto,
  confirmarColumnas,
  confirmarDocumento,
  conSemanticaPie,
  crearDocumento,
} from './helpers/interpretacionFacturaFixtures.mjs'
import { crearRepoMappingTributario, crearRepoPerfiles } from './helpers/repositoriosPerfilEnMemoria.mjs'

// Etapa 3.2: Review materializa TODAS las decisiones aceptadas (snapshot de columnas y contrato del
// pie observado) y el aprendizaje consume exclusivamente esos contratos, nunca la semántica OCR.

const COL = (encabezado, magnitudValor = 'UNITARIO_DOCUMENTAL') => ({ tipo: 'COLUMNA', encabezado, magnitudValor })
const REGLAS = {
  PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [COL('Precio  Unit'), { tipo: 'OPERADOR', valor: '-' }, COL('Imp Int')] },
}
const construir = (datos) => construirPerfilInterpretacionFacturaDesdeRevisionConfirmada({ datos, reglasEconomicas: REGLAS })
const codigos = (resultado) => resultado.motivos.map((motivo) => motivo.codigo)
const { VIGENTE, AUSENTE, NO_VIGENTE } = ESTADOS_DECISION_CONFIRMADA

// La propuesta OCR queda en la estructura del documento; Review acepta o corrige y materializa el
// snapshot completo con la semántica efectiva (columnas) y el contrato del pie observado.
const conOcr = (datos, semanticas = SEMANTICAS_OBSERVADAS_BASE) => ({
  ...datos,
  estructuraColumnasDetalle: datos.estructuraColumnasDetalle.map((columna) => ({
    ...columna, semantica: semanticas[columna.encabezadoObservado] ?? null,
  })),
})
const revisado = ({ documento = {}, columnas = SEMANTICAS_OBSERVADAS_BASE, pie = VINCULOS_PIE_BASE } = {}) => (
  confirmarDocumento(confirmarColumnas(crearDocumento(documento), columnas), { pieObservado: pie })
)

// ═════════════ Columnas ═════════════
test('OCR correcto aceptado sin cambios: el snapshot completo se persiste y el perfil es aprendible', async () => {
  const ocr = conOcr(crearDocumento())
  // Review no cambió ninguna columna: la semántica efectiva es la propuesta OCR aceptada.
  const datos = confirmarDocumento(confirmarColumnas(ocr))
  assert.deepEqual(datos.estructuraColumnasDetalle, ocr.estructuraColumnasDetalle, 'la estructura no cambia')
  assert.equal(datos.interpretacionColumnasDetalleConfirmada.columnas.length, ENCABEZADOS_OBSERVADOS_BASE.length)
  assert.equal(evaluarSnapshotColumnasConfirmado(datos).estado, VIGENTE)
  const { estado, perfil } = await construir(datos)
  assert.equal(estado, 'APRENDIBLE')
  assert.equal(perfil.columnas.length, ENCABEZADOS_OBSERVADOS_BASE.length)
})

test('una columna corregida por el operador se aprende con la semántica corregida, no con la OCR', async () => {
  const ocr = conOcr(crearDocumento(), { ...SEMANTICAS_OBSERVADAS_BASE, 'Precio  Unit': 'PRECIO_UNITARIO_FINAL' })
  ocr.estructuraColumnasEconomicas = [{
    ordenColumna: 4, encabezadoGrupoObservado: null, encabezadoObservado: 'Precio  Unit',
    semantica: 'PRECIO_UNITARIO_FINAL', clasificacionSemantica: 'DIRECTA', fundamento: null,
  }]
  const datos = confirmarDocumento(confirmarColumnas(ocr, SEMANTICAS_OBSERVADAS_BASE))
  assert.equal(datos.interpretacionColumnasDetalleConfirmada.columnas[3].semantica, 'PRECIO_UNITARIO_LISTA')
  const { perfil } = await construir(datos)
  assert.equal(perfil.columnas.find((c) => c.encabezado === 'PRECIO UNIT').semantica, 'PRECIO_UNITARIO_LISTA')
  assert.doesNotMatch(JSON.stringify(perfil), /PRECIO_UNITARIO_FINAL/)
})

test('NO_APLICA queda explícitamente confirmada en el snapshot y en el perfil', async () => {
  const datos = revisado({ columnas: { ...SEMANTICAS_OBSERVADAS_BASE, UXB: 'NO_APLICA' } })
  assert.deepEqual(datos.interpretacionColumnasDetalleConfirmada.columnas[8], { ordenColumna: 9, semantica: 'NO_APLICA' })
  assert.equal(datos.estructuraColumnasDetalle[8].semantica, null)
  const { perfil } = await construir(datos)
  assert.deepEqual(perfil.columnas.find((c) => c.encabezado === 'UXB'), { encabezado: 'UXB', requerida: false, semantica: 'NO_APLICA' })
})

test('un snapshot parcial, duplicado, con orden inexistente o incoherente no es vigente', () => {
  const casos = [
    ['COLUMNA_SIN_DECISION', (columnas) => columnas.slice(1)],
    ['ORDEN_DUPLICADO', (columnas) => [...columnas, { ...columnas[0] }]],
    ['COLUMNA_INEXISTENTE', (columnas) => [...columnas, { ordenColumna: 99, semantica: 'NO_APLICA' }]],
    ['SEMANTICA_INVALIDA', (columnas) => columnas.map((c, i) => (i === 0 ? { ...c, semantica: 'OTRA' } : c))],
  ]
  for (const [motivo, alterar] of casos) {
    const datos = revisado()
    datos.interpretacionColumnasDetalleConfirmada.columnas = alterar(datos.interpretacionColumnasDetalleConfirmada.columnas)
    assert.equal(evaluarSnapshotColumnasConfirmado(datos).estado, NO_VIGENTE, motivo)
    assert.equal(evaluarSnapshotColumnasConfirmado(datos).motivo, motivo)
  }
  // Una decisión distinta de la semántica que quedó en la estructura (evidencia OCR) no es obsolescencia:
  // el snapshot es la autoridad sobre la interpretación aceptada.
  const corregido = revisado()
  corregido.interpretacionColumnasDetalleConfirmada.columnas[3] = { ...corregido.interpretacionColumnasDetalleConfirmada.columnas[3], semantica: 'PRECIO_UNITARIO_FINAL' }
  assert.equal(evaluarSnapshotColumnasConfirmado(corregido).estado, VIGENTE)
  // Una columna anónima no puede materializarse aunque exista en la estructura.
  const anonima = revisado({ documento: { encabezados: [...ENCABEZADOS_OBSERVADOS_BASE, ''] } })
  anonima.interpretacionColumnasDetalleConfirmada.columnas.push({ ordenColumna: 11, semantica: 'NO_APLICA' })
  assert.equal(evaluarSnapshotColumnasConfirmado(anonima).motivo, 'COLUMNA_INEXISTENTE')
  // Sin snapshot: histórico (AUSENTE); sin columnas identificables no hace falta.
  const historico = revisado()
  delete historico.interpretacionColumnasDetalleConfirmada
  assert.equal(evaluarSnapshotColumnasConfirmado(historico).estado, AUSENTE)
  assert.equal(evaluarSnapshotColumnasConfirmado({ estructuraColumnasDetalle: [] }).estado, VIGENTE)
})

test('una columna anónima con datos no se aprende silenciosamente', async () => {
  const datos = revisado({ documento: { encabezados: [...ENCABEZADOS_OBSERVADOS_BASE, ''] } })
  datos.lineas[0].extraido.valoresColumnasDetalleObservados[10] = { ordenColumna: 11, valorObservado: '5', valorDecimal: '5' }
  assert.equal(evaluarSnapshotColumnasConfirmado(datos).estado, VIGENTE, 'el snapshot cubre las identificables')
  assert.deepEqual(codigos(await construir(datos)), ['COLUMNA_SIN_ENCABEZADO'])
})

// ═════════════ Pie observado ═════════════
test('una etiqueta estructural propuesta por OCR y aceptada queda vinculada y se aprende', async () => {
  const datos = conSemanticaPie(revisado())
  assert.deepEqual(datos.interpretacionPieObservadoConfirmada.conceptos[0], {
    orden: 1, etiquetaObservada: 'Subtotal neto', clasificacion: 'ESTRUCTURAL',
    conceptoEstructural: 'NETO_GRAVADO', claveConcepto: 'ESTRUCTURAL:NETO_GRAVADO',
  })
  const { estado, perfil } = await construir(datos)
  assert.equal(estado, 'APRENDIBLE')
  assert.deepEqual(perfil.pie.conceptos.find((c) => c.etiqueta === 'SUBTOTAL NETO'), {
    clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_GRAVADO', etiqueta: 'SUBTOTAL NETO', requerido: false,
  })
})

test('la clasificación corregida por el operador se persiste y se aprende', async () => {
  // OCR propuso EXENTO para "Subtotal neto"; el operador la vinculó al neto gravado.
  const conOcrErronea = conSemanticaPie(revisado(), { 'Subtotal neto': 'EXENTO', Total: 'TOTAL_COMPROBANTE' })
  const { perfil } = await construir(conOcrErronea)
  assert.equal(perfil.pie.conceptos.find((c) => c.etiqueta === 'SUBTOTAL NETO').conceptoEstructural, 'NETO_GRAVADO')
  // El operador declaró el importe como información adicional: se aprende así.
  const informativo = revisado({ pie: { ...VINCULOS_PIE_BASE, 'Subtotal neto': 'INFORMACION_ADICIONAL' } })
  assert.equal(evaluarPieObservadoConfirmado(informativo).estado, VIGENTE)
  const corregido = await construir(informativo)
  assert.deepEqual(corregido.perfil.pie.conceptos.find((c) => c.etiqueta === 'SUBTOTAL NETO'), {
    clasificacion: 'INFORMACION_ADICIONAL', etiqueta: 'SUBTOTAL NETO', requerido: false,
  })
})

const PIE_DOS_NETOS = [['Subtotal neto', '98765.43'], ['Percepción IIBB', '1234.56'], ['Total', '99999.99'], ['Neto mercadería', '98765.43']]
const SEMANTICAS_DOS_NETOS = { 'Subtotal neto': 'NETO_GRAVADO', 'Neto mercadería': 'NETO_GRAVADO', Total: 'TOTAL_COMPROBANTE' }

test('dos etiquetas OCR con la misma semántica: sólo se aprende lo confirmado, nunca por coincidencia', async () => {
  const explicito = conSemanticaPie(revisado({
    documento: { pie: PIE_DOS_NETOS },
    pie: { ...VINCULOS_PIE_BASE, 'Neto mercadería': 'INFORMACION_ADICIONAL' },
  }), SEMANTICAS_DOS_NETOS)
  const { estado, perfil } = await construir(explicito)
  assert.equal(estado, 'APRENDIBLE')
  assert.equal(perfil.pie.conceptos.find((c) => c.etiqueta === 'SUBTOTAL NETO').conceptoEstructural, 'NETO_GRAVADO')
  assert.equal(perfil.pie.conceptos.find((c) => c.etiqueta === 'NETO MERCADERIA').clasificacion, 'INFORMACION_ADICIONAL')
  // Sin decisión sobre la segunda aparición, la semántica OCR coincidente no la completa.
  const parcial = conSemanticaPie(revisado({ documento: { pie: PIE_DOS_NETOS } }), SEMANTICAS_DOS_NETOS)
  const evaluacion = evaluarPieObservadoConfirmado(parcial)
  assert.deepEqual([evaluacion.estado, evaluacion.motivo, evaluacion.detalle, evaluacion.conceptos], [NO_VIGENTE, 'APARICION_SIN_DECISION', 4, []])
  assert.deepEqual((await construir(parcial)).motivos, [
    { codigo: 'PIE_OBSERVADO_INTERPRETACION_NO_VIGENTE', detalle: 'APARICION_SIN_DECISION' },
  ])
})

test('un contrato del pie parcial, duplicado, obsoleto o contradictorio nunca se infiere', async () => {
  const casos = [
    ['APARICION_SIN_DECISION', (datos) => { datos.interpretacionPieObservadoConfirmada.conceptos.pop() }],
    ['ORDEN_DUPLICADO', (datos) => { datos.interpretacionPieObservadoConfirmada.conceptos.push({ ...datos.interpretacionPieObservadoConfirmada.conceptos[0] }) }],
    ['APARICION_INEXISTENTE', (datos) => { datos.interpretacionPieObservadoConfirmada.conceptos[0].orden = 40 }],
    ['ETIQUETA_OBSOLETA', (datos) => { datos.conceptosPieObservados[0].etiquetaObservada = 'Subtotal' }],
    ['CONTRADICE_RESOLUCION', (datos) => { datos.interpretacionPieObservadoConfirmada.conceptos[0].conceptoEstructural = 'EXENTO' }],
    ['CONTRADICE_RESOLUCION', (datos) => {
      datos.resolucionesPieFactura[0] = { ...datos.resolucionesPieFactura[0], tipoResolucion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, tributosRolesID: null }
    }],
    ['CONCEPTO_INEXISTENTE', (datos) => { datos.interpretacionPieObservadoConfirmada.conceptos[1].claveConcepto = 'tributosGlobalesExtraidos:5' }],
    ['CONCEPTO_REQUERIDO', (datos) => { datos.interpretacionPieObservadoConfirmada.conceptos[1].claveConcepto = null }],
    ['APARICION_NO_MATERIAL', (datos) => { datos.conceptosPieObservados[0].valorDecimal = '0.00' }],
  ]
  for (const [motivo, alterar] of casos) {
    const datos = revisado()
    alterar(datos)
    assert.equal(evaluarPieObservadoConfirmado(datos).motivo, motivo, motivo)
    assert.deepEqual(codigos(await construir(datos)), ['PIE_OBSERVADO_INTERPRETACION_NO_VIGENTE'], motivo)
  }
})

test('un importe impreso cero o vacío no crea obligación de decidir', () => {
  for (const importe of [null, '0.00']) {
    const datos = revisado({ documento: { pie: [...PIE_DOS_NETOS.slice(0, 3), ['Neto mercadería', importe]] } })
    assert.equal(datos.interpretacionPieObservadoConfirmada.conceptos.length, 3)
    assert.equal(evaluarPieObservadoConfirmado(datos).estado, VIGENTE, String(importe))
  }
})

test('un documento histórico sin contrato del pie sigue siendo válido pero no aprende la asociación', async () => {
  const historico = conSemanticaPie(revisado({ pie: null }))
  assert.equal(Object.hasOwn(historico, 'interpretacionPieObservadoConfirmada'), false)
  const historicoValido = await facturaOcr()
  assert.doesNotThrow(() => validarDocumentoCompras({ datos: historicoValido, jsonSchemaVersion: 'compras_documento_v2' }))
  assert.equal(evaluarPieObservadoConfirmado(historico).estado, AUSENTE)
  assert.deepEqual(codigos(await construir(historico)), ['PIE_OBSERVADO_SIN_INTERPRETACION_CONFIRMADA'])
})

test('el validador V2 exige la forma exacta del contrato del pie y lo rechaza en V1', async () => {
  const valido = conDecisiones(await facturaOcr())
  const validar = (datos, jsonSchemaVersion = 'compras_documento_v2') => validarDocumentoCompras({ datos, jsonSchemaVersion })
  assert.doesNotThrow(() => validar(valido))
  const v1 = JSON.parse(await readFile(new URL('./fixtures/comprasDocumentoV1.factura.json', import.meta.url), 'utf8'))
  assert.doesNotThrow(() => validar(v1, 'compras_documento_v1'))
  assert.throws(() => validar({ ...v1, interpretacionPieObservadoConfirmada: PIE_INTEGRACION }, 'compras_documento_v1'))
  const alterar = (mutar) => {
    const copia = structuredClone(valido)
    mutar(copia.interpretacionPieObservadoConfirmada)
    return copia
  }
  for (const invalido of [
    alterar((contrato) => { contrato.version = 2 }),
    alterar((contrato) => { contrato.conceptos[0].importe = '98765.43' }),
    alterar((contrato) => { contrato.conceptos[0].tributoSesId = 31 }),
    alterar((contrato) => { contrato.conceptos[1].orden = contrato.conceptos[0].orden }),
    alterar((contrato) => { contrato.conceptos[0].etiquetaObservada = ' Subtotal neto' }),
    alterar((contrato) => { contrato.conceptos[0].clasificacion = 'NO_APLICA' }),
    alterar((contrato) => { contrato.conceptos[0].claveConcepto = null }),
    alterar((contrato) => { contrato.conceptos[1].clasificacion = 'TRIBUTO' }),
    alterar((contrato) => { contrato.conceptos[1].conceptoEstructural = 'OTRO' }),
  ]) {
    assert.throws(() => validar(invalido))
  }
})

// ═════════════ Integración con la confirmación de Review ═════════════
const DOCUMENTO_ID = '33333333-3333-4333-8333-333333333333'
const USUARIO_ID = '22222222-2222-4222-8222-222222222222'
const UPDATED_AT = new Date('2026-08-24T10:00:00.000Z')
const CUIT = '30715770810'
const REGLA_PROVEEDOR = {
  version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_SES' }],
}
const ENCABEZADOS_INTEGRACION = ['Código', 'Descripción', 'Cant', 'P.UNIT', 'Importe']
const SEMANTICAS_INTEGRACION = {
  Código: 'CODIGO', Descripción: 'DESCRIPCION', Cant: 'CANTIDAD', 'P.UNIT': 'PRECIO_UNITARIO_LISTA', Importe: 'NETO_LINEA',
}

// Factura V2 tal como queda después del OCR, sin tributos para que la economía sea inequívoca.
const facturaOcr = async () => {
  const datos = JSON.parse(await readFile(new URL('./fixtures/comprasDocumentoV1.factura.json', import.meta.url), 'utf8'))
  datos.schemaVersion = 'compras_documento_v2'
  datos.tributosGlobalesExtraidos = []
  datos.totalesExtraidos = { ...datos.totalesExtraidos, tributosTotalesExtraidos: [], total: '121907.50' }
  datos.estructuraColumnasDetalle = ENCABEZADOS_INTEGRACION.map((encabezadoObservado, indice) => ({
    ordenColumna: indice + 1, encabezadoObservado, semantica: SEMANTICAS_INTEGRACION[encabezadoObservado],
  }))
  datos.estructuraColumnasEconomicas = [{
    ordenColumna: 4, encabezadoGrupoObservado: null, encabezadoObservado: 'P.UNIT',
    semantica: 'PRECIO_UNITARIO_LISTA', clasificacionSemantica: 'DIRECTA', fundamento: null,
  }]
  datos.conceptosPieObservados = [
    { orden: 1, etiquetaObservada: 'SUBTOTAL', valorObservado: '100.750,00', valorDecimal: '100750.00', semantica: 'NETO_GRAVADO' },
    { orden: 2, etiquetaObservada: 'IVA 21%', valorObservado: '21.157,50', valorDecimal: '21157.50', semantica: 'IVA_TOTAL' },
    { orden: 3, etiquetaObservada: 'TOTAL', valorObservado: '121.907,50', valorDecimal: '121907.50', semantica: 'TOTAL_COMPROBANTE' },
    { orden: 4, etiquetaObservada: 'Son pesos', valorObservado: null, valorDecimal: null, semantica: null },
  ]
  datos.resolucionesPieFactura = ['NETO_GRAVADO', 'IVA_TOTAL', 'TOTAL_COMPROBANTE'].map((conceptoEstructural) => ({
    claveConcepto: `ESTRUCTURAL:${conceptoEstructural}`, tipoResolucion: 'ESTRUCTURAL', conceptoEstructural, tributoSesId: null, tributosRolesID: null,
  }))
  for (const linea of datos.lineas) {
    linea.extraido.importeTotalLinea = null
    linea.extraido.tributosExtraidos = []
    linea.extraido.valoresEconomicosObservados = [{
      ordenColumna: 4, valorObservado: linea.extraido.precioUnitarioLista, valorDecimal: linea.extraido.precioUnitarioLista,
    }]
    linea.extraido.valoresColumnasDetalleObservados = ENCABEZADOS_INTEGRACION.map((_, indice) => ({
      ordenColumna: indice + 1, valorObservado: 'x', valorDecimal: null,
    }))
  }
  return datos
}

// Lo que Review envía al confirmar: los contratos materializados desde el estado aceptado.
const SNAPSHOT_INTEGRACION = {
  version: 1, columnas: ENCABEZADOS_INTEGRACION.map((encabezado, indice) => ({ ordenColumna: indice + 1, semantica: SEMANTICAS_INTEGRACION[encabezado] })),
}
const PIE_INTEGRACION = {
  version: 1,
  conceptos: [
    { orden: 1, etiquetaObservada: 'SUBTOTAL', clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_GRAVADO', claveConcepto: 'ESTRUCTURAL:NETO_GRAVADO' },
    { orden: 2, etiquetaObservada: 'IVA 21%', clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'IVA_TOTAL', claveConcepto: 'ESTRUCTURAL:IVA_TOTAL' },
    { orden: 3, etiquetaObservada: 'TOTAL', clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE' },
  ],
}
const conDecisiones = (datos, { columnas = SNAPSHOT_INTEGRACION, pie = PIE_INTEGRACION } = {}) => ({
  ...datos,
  ...(columnas == null ? {} : { interpretacionColumnasDetalleConfirmada: structuredClone(columnas) }),
  ...(pie == null ? {} : { interpretacionPieObservadoConfirmada: structuredClone(pie) }),
})

const payloadPara = (datos, articulos = [[1, 101], [2, 202]]) => ({
  updatedAt: UPDATED_AT.toISOString(),
  datos: structuredClone(datos),
  tipoConfirmado: { tipoId: 1, codigoSes: 'FacCmp_A' },
  proveedorConfirmado: { proveedorId: 7 },
  resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null },
  articulosConfirmados: articulos.map(([numeroLinea, articuloId]) => ({
    numeroLinea, articuloId, origenSeleccion: 'BUSQUEDA_MANUAL', reemplazoMappingAceptado: false, esCombustible: false,
    resolucionCantidad: {
      estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000', cantidadSesConfirmada: '1.000000', origen: 'EVALUADOR', motivo: null,
    },
  })),
})

const repositorioMapping = () => ({
  findFirst: async () => null,
  create: async ({ data }) => ({ id: 1n, ...data }),
  update: async ({ data }) => ({ id: 1n, ...data }),
})

// Prisma de prueba: la transacción trabaja sobre copias y sólo las compromete si termina bien.
const crearDb = ({ datos, fallarPerfil = false, cuitProveedor = CUIT }) => {
  const comprometido = { documentos: [], perfiles: [], mappings: [] }
  const db = {
    comprometido,
    compras_articulos_cache: {
      findMany: async ({ where }) => [
        { hfsql_articulos_id: 101, descripcion: 'Articulo uno', imp_interno_monto: '0.000000', alicuota_iva: '21.00' },
        { hfsql_articulos_id: 202, descripcion: 'Articulo dos', imp_interno_monto: '0.000000', alicuota_iva: '21.00' },
      ].filter((item) => where.hfsql_articulos_id.in.includes(item.hfsql_articulos_id)),
    },
    compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 1 }) },
    $transaction: async (callback) => {
      const pendiente = { documentos: [], perfiles: structuredClone(comprometido.perfiles), mappings: structuredClone(comprometido.mappings) }
      const perfiles = crearRepoPerfiles(pendiente.perfiles)
      if (fallarPerfil) perfiles.upsert = async () => { throw new Error('fallo de persistencia del perfil') }
      const tx = {
        compras_documentos: {
          findUnique: async () => ({
            id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: structuredClone(datos),
            json_schema_version: 'compras_documento_v2', updated_at: UPDATED_AT,
          }),
          updateMany: async (args) => { pendiente.documentos.push(args); return { count: 1 } },
        },
        compras_comprobantes_tipo: { findUnique: async () => ({ id: 1, descrip_abrev: 'FacCmp_A' }) },
        compras_proveedores: { findFirst: async () => ({ id: 7, cuit: cuitProveedor }), update: async () => ({}) },
        compras_articulos_cache: db.compras_articulos_cache,
        compras_interpretacion_economica_proveedor: {
          findMany: async () => [{ destino: 'PRECIO_COSTO', definicion_json: REGLA_PROVEEDOR }],
        },
        compras_articulos_mapeo_codigo_proveedor: repositorioMapping(),
        compras_articulos_mapeo_descripcion_proveedor: repositorioMapping(),
        compras_comprobantes: { findFirst: async () => null },
        compras_remitos: { findUnique: async () => null },
        compras_perfil_interpretacion_factura: perfiles,
        compras_tributos_mapeo_proveedor: crearRepoMappingTributario(pendiente.mappings),
      }
      const resultado = await callback(tx)
      comprometido.documentos.push(...pendiente.documentos)
      comprometido.perfiles = pendiente.perfiles
      comprometido.mappings = pendiente.mappings
      return resultado
    },
  }
  return db
}

const confirmar = (db, payload, eventos = []) => crearConfirmacionRevisionDocumentoComprasService({
  ahora: () => new Date('2026-08-24T11:00:00.000Z'),
  aprendizajePerfil: crearAprendizajePerfilInterpretacionFactura({ registrar: (evento) => eventos.push(evento) }),
}).confirmarRevision({ db, id: DOCUMENTO_ID, usuarioId: USUARIO_ID, payload })

test('confirmar una revisión con todas las decisiones explícitas genera el perfil', async () => {
  const ocr = await facturaOcr()
  const db = crearDb({ datos: ocr })
  const eventos = []
  const resultado = await confirmar(db, payloadPara(conDecisiones(ocr)), eventos)
  assert.equal(db.comprometido.documentos.length, 1)
  assert.deepEqual(eventos.map((evento) => [evento.estado, evento.motivos]), [['CREADO', []]])
  const [fila] = db.comprometido.perfiles
  assert.equal(fila.hash_canonico, hashCanonicoPerfil(fila.perfil_json))
  assert.deepEqual(fila.perfil_json.pie.conceptos.map((c) => [c.etiqueta, c.conceptoEstructural]), [
    ['IVA 21%', 'IVA_TOTAL'], ['SUBTOTAL', 'NETO_GRAVADO'], ['TOTAL', 'TOTAL_COMPROBANTE'],
  ])
  // El documento persistido conserva los contratos confirmados tal como los materializó Review.
  const persistido = db.comprometido.documentos[0].data.datos_json
  assert.deepEqual(persistido.interpretacionColumnasDetalleConfirmada, SNAPSHOT_INTEGRACION)
  assert.deepEqual(persistido.interpretacionPieObservadoConfirmada, PIE_INTEGRACION)
  assert.deepEqual(resultado.datos.interpretacionPieObservadoConfirmada, PIE_INTEGRACION)
})

test('el perfil JSON confirmado no contiene IDs locales, importes, números de línea ni posiciones', async () => {
  const ocr = await facturaOcr()
  const db = crearDb({ datos: ocr })
  await confirmar(db, payloadPara(conDecisiones(ocr)))
  const serializado = JSON.stringify(db.comprometido.perfiles[0].perfil_json)
  for (const clave of [...CLAVES_PROHIBIDAS_PERFIL, 'orden', 'ordenColumna', 'numeroLinea', 'claveConcepto', 'etiquetaObservada']) {
    assert.equal(serializado.includes(`"${clave}"`), false, clave)
  }
  for (const valor of ['100750', '21157', '121907', '850.000000', '101', '202', DOCUMENTO_ID, USUARIO_ID, 'Proveedor Ejemplo']) {
    assert.equal(serializado.includes(valor), false, valor)
  }
})

test('la confirmación rechaza contratos parciales, duplicados, inventados u obsoletos sin completarlos', async () => {
  const ocr = await facturaOcr()
  const parcialColumnas = { ...SNAPSHOT_INTEGRACION, columnas: SNAPSHOT_INTEGRACION.columnas.slice(1) }
  const duplicadoColumnas = { ...SNAPSHOT_INTEGRACION, columnas: [...SNAPSHOT_INTEGRACION.columnas, SNAPSHOT_INTEGRACION.columnas[0]] }
  const parcialPie = { ...PIE_INTEGRACION, conceptos: PIE_INTEGRACION.conceptos.slice(1) }
  const obsoletoPie = structuredClone(PIE_INTEGRACION)
  obsoletoPie.conceptos[0].etiquetaObservada = 'SUB TOTAL'
  for (const [decisiones, mensaje] of [
    [{ columnas: parcialColumnas }, /columnas del detalle/],
    [{ columnas: duplicadoColumnas }, /no son válidos/],
    [{ pie: parcialPie }, /conceptos del pie/],
    [{ pie: obsoletoPie }, /conceptos del pie/],
  ]) {
    const db = crearDb({ datos: ocr })
    await assert.rejects(confirmar(db, payloadPara(conDecisiones(ocr, decisiones))), (error) => error.status === 400 && mensaje.test(error.message))
    // Un error de contrato revierte documento, mappings y perfil.
    assert.deepEqual(db.comprometido, { documentos: [], perfiles: [], mappings: [] })
  }
})

test('sin el contrato obligatorio de columnas o del pie la confirmación se rechaza sin escribir', async () => {
  const ocr = await facturaOcr()
  for (const [decisiones, mensaje] of [
    [{ columnas: null }, /^Falta la interpretación confirmada de las columnas del detalle$/],
    [{ pie: null }, /^Falta la interpretación confirmada de los conceptos impresos del pie$/],
    [{ columnas: null, pie: null }, /^Falta la interpretación confirmada de las columnas del detalle$/],
  ]) {
    const db = crearDb({ datos: ocr })
    const eventos = []
    await assert.rejects(
      confirmar(db, payloadPara(conDecisiones(ocr, decisiones)), eventos),
      (error) => error.status === 400 && mensaje.test(error.message),
    )
    assert.deepEqual(db.comprometido, { documentos: [], perfiles: [], mappings: [] })
    assert.deepEqual(eventos, [], 'no se intentó aprender')
  }
})

test('sin columnas identificables ni conceptos impresos materiales no se exigen contratos vacíos', async () => {
  const ocr = await facturaOcr()
  // Sin estructura de columnas (o sólo anónimas) y con un pie impreso sin importes.
  const conCeldas = (datos, celdas) => ({
    ...datos,
    lineas: datos.lineas.map((linea) => {
      const extraido = { ...linea.extraido }
      if (celdas == null) delete extraido.valoresColumnasDetalleObservados
      else extraido.valoresColumnasDetalleObservados = structuredClone(celdas)
      return { ...linea, extraido }
    }),
  })
  const sinDecisiones = conCeldas({ ...ocr, conceptosPieObservados: [{ ...ocr.conceptosPieObservados[3] }] }, null)
  delete sinDecisiones.estructuraColumnasDetalle
  const anonimas = conCeldas({
    ...sinDecisiones,
    estructuraColumnasDetalle: [{ ordenColumna: 1, encabezadoObservado: '', semantica: null }],
  }, [{ ordenColumna: 1, valorObservado: null, valorDecimal: null }])
  for (const datos of [sinDecisiones, anonimas]) {
    const db = crearDb({ datos })
    await confirmar(db, payloadPara(conDecisiones(datos, { columnas: null, pie: null })))
    const persistido = db.comprometido.documentos[0].data.datos_json
    assert.equal(Object.hasOwn(persistido, 'interpretacionColumnasDetalleConfirmada'), false)
    assert.equal(Object.hasOwn(persistido, 'interpretacionPieObservadoConfirmada'), false)
  }
})

test('NO_APRENDIBLE por otra limitación legítima no impide confirmar con contratos vigentes', async () => {
  const ocr = await facturaOcr()
  // El proveedor confirmado tiene otro CUIT: el perfil no se aprende, la confirmación sí ocurre.
  const db = crearDb({ datos: ocr, cuitProveedor: '30222222229' })
  const eventos = []
  await confirmar(db, payloadPara(conDecisiones(ocr)), eventos)
  assert.equal(db.comprometido.documentos.length, 1)
  assert.deepEqual(eventos.map((evento) => [evento.estado, evento.motivos]), [['NO_APRENDIBLE', ['CUIT_NO_COINCIDE_CON_PROVEEDOR']]])
  assert.deepEqual(db.comprometido.perfiles, [])
})

// Documento histórico: persistido antes de existir los contratos (sin snapshot ni contrato del pie).
test('abrir un documento histórico no escribe nada ni le agrega contratos', async () => {
  const historico = await facturaOcr()
  const escrituras = []
  const repositorio = (modelo) => new Proxy({}, {
    get: (_objetivo, metodo) => async (args) => {
      if (/^(find|count|aggregate|groupBy)/.test(String(metodo))) {
        if (modelo === 'compras_documentos' && metodo === 'findUnique') {
          return {
            id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: structuredClone(historico), json_schema_version: 'compras_documento_v2',
            updated_at: UPDATED_AT, pdf_nombre_original: 'factura.pdf', pdf_page_count: 1,
          }
        }
        return String(metodo).startsWith('findMany') ? [] : null
      }
      escrituras.push(`${modelo}.${String(metodo)}`)
      return args
    },
  })
  const db = new Proxy({}, {
    get: (_objetivo, propiedad) => {
      if (propiedad === '$queryRaw') return async () => []
      return String(propiedad).startsWith('$')
        ? async () => { escrituras.push(String(propiedad)) }
        : repositorio(String(propiedad))
    },
  })
  const { crearRevisionDocumentoComprasService } = await import('../src/services/revisionDocumentoComprasService.js')
  const revision = await crearRevisionDocumentoComprasService({
    preseleccionar: async () => [], cargarTiposIva: async () => [], empresaHabilitadaIA: () => false,
  }).obtenerRevision({ db, id: DOCUMENTO_ID })
  assert.deepEqual(escrituras, [])
  assert.deepEqual(revision.datos, historico)
  assert.equal(Object.hasOwn(revision.datos, 'interpretacionColumnasDetalleConfirmada'), false)
  assert.equal(Object.hasOwn(revision.datos, 'interpretacionPieObservadoConfirmada'), false)
})

test('un documento histórico reabierto con el frontend actual materializa los contratos y se confirma', async () => {
  const historico = await facturaOcr()
  const {
    construirPayloadConfirmacion, crearEstadoActualizacionArticuloProveedor, crearEstadoDuplicado,
    DUPLICADO_ESTADOS, resolverTotalesEstructuralesClaros,
  } = await import('../../frontend/src/components/documentos/revisionDocumentoComprasState.js')
  const lineaConfirmada = (articuloId) => ({
    confirmado: true, seleccionado: { articuloId }, origenSeleccion: 'BUSQUEDA_MANUAL', reemplazoMappingAceptado: false,
    maestroArticuloProveedor: { esCombustible: false, relacionExiste: true, packCompra: '1.000000' }, // Pack Compra ya resuelto (UNIDADES = 1)
    actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
    resolucionCantidad: {
      estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000', cantidadSesConfirmada: '1.000000', origen: 'EVALUADOR', motivo: null,
    },
  })
  const estado = {
    datosDraft: resolverTotalesEstructuralesClaros(historico),
    reglasEconomicas: { PRECIO_COSTO: REGLA_PROVEEDOR },
    tipo: { confirmado: true, seleccionado: { id: 1, descripAbrev: 'FacCmp_A' } },
    proveedor: { confirmado: true, seleccionado: { id: 7 } },
    lineas: { 1: lineaConfirmada(101), 2: lineaConfirmada(202) },
    resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null },
  }
  const payload = construirPayloadConfirmacion({
    documento: { updatedAt: UPDATED_AT.toISOString() }, estado, duplicado: crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO),
  })
  assert.deepEqual(payload.datos.interpretacionColumnasDetalleConfirmada, SNAPSHOT_INTEGRACION)
  assert.deepEqual(payload.datos.interpretacionPieObservadoConfirmada, PIE_INTEGRACION)
  assert.equal(Object.hasOwn(estado.datosDraft, 'interpretacionPieObservadoConfirmada'), false, 'el borrador no cambia')
  const db = crearDb({ datos: historico })
  const eventos = []
  await confirmar(db, payload, eventos)
  assert.equal(db.comprometido.documentos.length, 1)
  assert.deepEqual(eventos.map((evento) => evento.estado), ['CREADO'])
})

test('un error real de persistencia revierte documento, mappings y perfil', async () => {
  const ocr = await facturaOcr()
  const db = crearDb({ datos: ocr, fallarPerfil: true })
  await assert.rejects(confirmar(db, payloadPara(conDecisiones(ocr))), /fallo de persistencia del perfil/)
  assert.deepEqual(db.comprometido, { documentos: [], perfiles: [], mappings: [] })
})

// ═════════════ Origen de la propuesta ═════════════
test('la decisión aceptada se aprende igual si la propuesta vino del OCR, de un perfil LOCAL o de IA', async () => {
  const base = { documento: { renglones: [articulo('6', '600.00'), concepto('-60.00')] } }
  const aceptado = (origen, mutarPropuesta) => {
    const propuesta = crearDocumento(base.documento)
    mutarPropuesta(propuesta)
    const confirmado = confirmarColumnas(propuesta)
    return confirmarDocumento(confirmado, {
      agrupaciones: { version: 1, grupos: [crearGrupoDescuentos(confirmado, 1, [2], origen)] },
    })
  }
  // OCR: la semántica proviene de la estructura extraída.
  const ocr = aceptado('OPERADOR', (datos) => Object.assign(datos, conSemanticaPie(conOcr(datos))))
  // LOCAL: el perfil propuso la interpretación (la estructura no traía semántica OCR).
  const local = aceptado('OPERADOR', () => {})
  // IA: la agrupación de descuentos fue sugerida por la IA contextual.
  const ia = aceptado('IA', () => {})
  const reglas = {
    PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [COL('Importe', 'TOTAL_LINEA'), { tipo: 'OPERADOR', valor: '-' }, COL('Descuento comercial asociado', 'TOTAL_LINEA')] },
  }
  const hashes = []
  for (const datos of [ocr, local, ia]) {
    const resultado = await construirPerfilInterpretacionFacturaDesdeRevisionConfirmada({ datos, reglasEconomicas: reglas })
    assert.equal(resultado.estado, 'APRENDIBLE')
    assert.doesNotMatch(JSON.stringify(resultado.perfil), /"IA"|"OCR"|"PERFIL"|"LOCAL"|origen/)
    hashes.push(hashCanonicoPerfil(resultado.perfil))
  }
  assert.equal(new Set(hashes).size, 1, 'mismo perfil para la misma decisión aceptada')
})
