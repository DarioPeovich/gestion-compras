import assert from 'node:assert/strict'
import test from 'node:test'

import { crearDocumentosComprasController } from '../src/controllers/documentosCompras.controller.js'
import { CatalogoTributarioNoDisponibleError } from '../src/services/catalogoTributarioEmpresaService.js'
import { crearRevisionDocumentoComprasService } from '../src/services/revisionDocumentoComprasService.js'
import { aplicarCorreccionesPieIntegral, controlarTributosPieIntegral } from '../src/services/verificacionInterpretacionIntegralService.js'
import { construirDocumentoIntegral } from './helpers/interpretacionIntegralFixtures.mjs'

// 4.3a–4.3b — Borrador de una propuesta integral PARCIAL y reverificación sin IA. Fixtures
// genéricos con la forma del caso real: cinco tributos del pie en tres identidades portables, un
// concepto clasificado por la IA como un estructural ya informado y una aparición vinculada.
// La IA está simulada y la base es un doble que rechaza toda escritura.

const DOC = '44444444-4444-4444-8444-444444444444'
const EMPRESA = '11111111-1111-4111-8111-111111111111'
const ACTUALIZADO = new Date('2026-10-11T10:00:00.000Z')
const PAYLOAD = {
  proveedorId: 7,
  articulos: [{ numeroLinea: 1, articuloId: 301, esCombustible: false, packVenta: '1.000000', unidadesPorPresentacion: null }],
}
const MAESTROS = [{ hfsql_articulos_id: 301, imp_interno_monto: '0.000000', imp_transf_comb: null, imp_dioxido_carbono: null, alicuota_iva: '21.00', extra: { es_combustible: false } }]
const CATALOGO = { tributos: new Set([31, 32, 33, 34]), roles: new Set([1, 2, 3]) }

// 10 × 100 = 1000 de neto, IVA 210, tributos del pie 19 y total 1229. El concepto 5 repite el IVA.
const documento = () => construirDocumentoIntegral({
  columnas: [
    { orden: 1, encabezado: 'COL A', economica: false, semanticaOcr: 'CANTIDAD' },
    { orden: 2, encabezado: 'COL B', economica: false, semanticaOcr: 'DESCRIPCION' },
    { orden: 3, encabezado: 'COL C', economica: true, semanticaOcr: 'PRECIO_UNITARIO_FINAL' },
    { orden: 4, encabezado: 'COL D', economica: true, semanticaOcr: 'NETO_LINEA' },
  ],
  lineas: [{ numeroLinea: 1, tipo: 'ARTICULO', descripcion: 'Producto R', cantidad: '10', neto: '1000.00', celdas: { 1: '10', 2: 'Producto R', 3: '100.00', 4: '1000.00' } }],
  neto: '1000.00', iva: '210.00', total: '1229.00',
  tributosGlobales: [
    ['TX A', '5.00'], ['TX A', '5.00'], ['TX B', '3.00'], ['TX B', '2.00'], ['TX C', '4.00'], ['IMP V', '210.00'],
  ].map(([codigoObservado, importe]) => ({ codigoObservado, descripcionObservada: null, baseImponible: null, alicuota: null, importe })),
  apariciones: [[1, 'NETO', '1000.00', 'NETO_GRAVADO'], [2, 'IVA', '210.00', 'IVA_TOTAL'], [3, 'TX C', '4.00'], [4, 'TOTAL', '1229.00', 'TOTAL_COMPROBANTE']],
})
const CLAVE = (indice) => `tributosGlobalesExtraidos:${indice}`
const respuestaIA = ({ concepto5 = { clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'IVA_TOTAL' }, extra = {} } = {}) => ({
  estado: 'RESUELTO',
  requiereOperador: false,
  ambiguedades: [],
  controles: [{ descripcion: 'cálculo propio de la IA: 987654.32', valor: '987654.32' }],
  columnas: [
    { ordenColumna: 1, semantica: 'CANTIDAD' }, { ordenColumna: 2, semantica: 'DESCRIPCION' },
    { ordenColumna: 3, semantica: 'PRECIO_UNITARIO_FINAL' }, { ordenColumna: 4, semantica: 'NETO_LINEA' },
  ],
  cantidad: { semantica: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null },
  renglones: [{ numeroLinea: 1, rol: 'ARTICULO', articuloAsociado: null }],
  reglas: {
    precioCosto: { estado: 'PROPUESTA', tokens: [{ tipo: 'COLUMNA', ordenColumna: 3, magnitud: 'UNITARIO_DOCUMENTAL' }] },
    impInterno: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
    icl: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
    idc: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
  },
  pie: {
    conceptos: [
      ...[0, 1, 2, 3, 4].map((indice) => ({ claveConcepto: CLAVE(indice), clasificacion: 'TRIBUTO', conceptoEstructural: null })),
      { claveConcepto: CLAVE(5), ...concepto5 },
    ],
    apariciones: [
      { orden: 1, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_GRAVADO', claveConcepto: null },
      { orden: 2, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'IVA_TOTAL', claveConcepto: null },
      { orden: 3, clasificacion: 'TRIBUTO', conceptoEstructural: null, claveConcepto: CLAVE(4) },
      { orden: 4, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', claveConcepto: null },
    ],
  },
  ...extra,
})

const crearDb = (datos, { mappings = {}, actualizado = ACTUALIZADO } = {}) => {
  const escrituras = []
  const escribir = (nombre) => async () => { escrituras.push(nombre); throw new Error(`escritura ${nombre}`) }
  return {
    escrituras,
    compras_documentos: {
      findUnique: async () => ({ id: DOC, estado: 'PENDIENTE', datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2', updated_at: actualizado }),
      update: escribir('documento.update'), updateMany: escribir('documento.updateMany'),
    },
    compras_proveedores: { findFirst: async ({ where }) => (where.id === 7 ? { id: 7 } : null) },
    compras_articulos_cache: { findMany: async () => MAESTROS },
    compras_tributos_mapeo_proveedor: {
      findFirst: async ({ where }) => {
        const fila = mappings[where.tributo_logico]
        return fila ? { activo: true, proveedor_id: 7, tributo_logico: where.tributo_logico, ...fila } : null
      },
      upsert: escribir('mapeoTributario.upsert'), create: escribir('mapeoTributario.create'),
    },
    compras_interpretacion_economica_proveedor: { findMany: async () => [], create: escribir('regla.create') },
    compras_perfil_interpretacion_factura: { create: escribir('perfil.create'), upsert: escribir('perfil.upsert') },
  }
}
const crearServicio = ({ respuesta = respuestaIA(), catalogo = async () => CATALOGO } = {}) => {
  const llamadasIA = []
  const guarda = []
  const servicio = crearRevisionDocumentoComprasService({
    empresaHabilitadaIA: () => false,
    empresaHabilitadaIAIntegral: () => true,
    registrarIA: () => {},
    cargarTiposIva: async () => [],
    preseleccionar: async () => [],
    guardaIA: { ejecutar: async (_clave, operacion) => { guarda.push('ejecutar'); return operacion() }, activas: () => 0 },
    interpretacionIntegral: { consultarIA: async () => { llamadasIA.push(1); return { respuesta: structuredClone(respuesta), metadatos: { modelo: 'm' } } } },
    cargarCatalogoTributario: catalogo,
  })
  return { servicio, llamadasIA, guarda }
}
const sugerir = async (opciones = {}) => {
  const datos = await documento()
  const db = crearDb(datos, opciones)
  const { servicio, llamadasIA } = crearServicio(opciones)
  const resultado = await servicio.sugerirInterpretacionIntegral({ db, id: DOC, payload: structuredClone(PAYLOAD), empresaId: EMPRESA, usuarioId: 'u' })
  return { resultado, datos, db, llamadasIA }
}
const reverificar = async ({ borrador, correcciones = {}, db, catalogo, huella, payload } = {}) => {
  const { servicio, llamadasIA, guarda } = crearServicio({ catalogo })
  const cuerpo = payload ?? {
    ...structuredClone(PAYLOAD),
    huellaInsumos: huella ?? borrador.huellaInsumos,
    decisiones: structuredClone(borrador.decisiones),
    correccionesOperador: { tributosLocales: [], pieConceptos: [], pieApariciones: [], ...correcciones },
  }
  const resultado = await servicio.verificarInterpretacionIntegral({ db, id: DOC, payload: cuerpo, empresaId: EMPRESA, windevApiUrl: 'http://windev.test/' })
  return { resultado, llamadasIA, guarda, cuerpo }
}
const SELECCIONES = [
  { tributoLogico: 'C_TX_A', tributoSesId: 31, tributosRolesID: 2 },
  { tributoLogico: 'C_TX_B', tributoSesId: 32, tributosRolesID: 2 },
  { tributoLogico: 'C_TX_C', tributoSesId: 33, tributosRolesID: 2 },
]
const IVA_COMO_INFORMACION = { claveConcepto: CLAVE(5), clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null }
const codigos = (resultado) => resultado.bloqueos.map((item) => item.codigo)

// ═════════════ 4.3a — borrador de la propuesta PARCIAL ═════════════
test('PARCIAL devuelve un borrador estructurado sin respuesta cruda, controles ni metadatos de la IA', async () => {
  const { resultado, db, llamadasIA } = await sugerir()
  assert.equal(resultado.estado, 'PARCIAL')
  assert.equal(llamadasIA.length, 1)
  assert.deepEqual(db.escrituras, [])
  const { borrador } = resultado
  assert.deepEqual(Object.keys(borrador).sort(), ['correccionesOperador', 'decisiones', 'documentoId', 'huellaInsumos', 'pendientesCorregibles', 'version'])
  assert.equal(borrador.documentoId, DOC)
  assert.match(borrador.huellaInsumos, /^[0-9a-f]{64}$/)
  assert.deepEqual(Object.keys(borrador.decisiones).sort(), ['ambiguedades', 'cantidad', 'columnas', 'estado', 'pie', 'reglas', 'renglones', 'requiereOperador'])
  const texto = JSON.stringify(borrador)
  assert.doesNotMatch(texto, /controles|descripcion|987654|metadatos|modelo|tributoSesId|tributosRolesID/)
  assert.deepEqual(borrador.correccionesOperador, { tributosLocales: [], pieConceptos: [], pieApariciones: [] })
})

test('los tributos sin correspondencia se agrupan por tributoLogico con referencias exactas', async () => {
  const { resultado } = await sugerir()
  assert.deepEqual(codigos(resultado).filter((c) => c === 'TRIBUTO_SIN_CORRESPONDENCIA_LOCAL').length, 5)
  assert.ok(codigos(resultado).includes('PIE_ESTRUCTURAL_DUPLICADO'))
  assert.deepEqual(resultado.borrador.pendientesCorregibles, [
    { tipo: 'TRIBUTO_LOCAL', tributoLogico: 'C_TX_A', clavesConcepto: [CLAVE(0), CLAVE(1)], aparicionesVinculadas: [] },
    { tipo: 'TRIBUTO_LOCAL', tributoLogico: 'C_TX_B', clavesConcepto: [CLAVE(2), CLAVE(3)], aparicionesVinculadas: [] },
    { tipo: 'TRIBUTO_LOCAL', tributoLogico: 'C_TX_C', clavesConcepto: [CLAVE(4)], aparicionesVinculadas: [3] },
    {
      tipo: 'PIE_CONCEPTO', claveConcepto: CLAVE(5), codigo: 'PIE_ESTRUCTURAL_DUPLICADO',
      decisionIA: { clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'IVA_TOTAL' }, aparicionesVinculadas: [],
    },
  ])
})

test('APLICABLE conserva su contrato y NO_APLICABLE no fabrica borrador', async () => {
  const mappings = { C_TX_A: { tributos_subtabla_id: 31, tributos_roles_id: 2 }, C_TX_B: { tributos_subtabla_id: 32, tributos_roles_id: 2 }, C_TX_C: { tributos_subtabla_id: 33, tributos_roles_id: 2 } }
  const aplicable = await sugerir({ mappings, respuesta: respuestaIA({ concepto5: { clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null } }) })
  assert.equal(aplicable.resultado.estado, 'APLICABLE_INTEGRAL', JSON.stringify(aplicable.resultado.bloqueos))
  assert.equal(Object.hasOwn(aplicable.resultado, 'borrador'), false)
  assert.deepEqual(Object.keys(aplicable.resultado).sort(), [
    'advertencias', 'aplicable', 'bloqueos', 'clasificacionRenglones', 'conciliacionEconomica', 'estado', 'interpretacionPieObservado',
    'metadatos', 'obligacionesPendientes', 'propuesta', 'propuestasEconomicas', 'requiereOperador',
  ])
  const noAplicable = await sugerir({ respuesta: { ...respuestaIA(), estado: 'NO_SE_PUEDE_INFERIR' } })
  assert.equal(noAplicable.resultado.estado, 'NO_APLICABLE')
  assert.equal(Object.hasOwn(noAplicable.resultado, 'borrador'), false)
})

// ═════════════ 4.3b — reverificación sin IA ═════════════
test('reverificación vigente sin correcciones: mismo PARCIAL, sin IA, sin guarda y sin escrituras', async () => {
  const { resultado: original, datos } = await sugerir()
  const db = crearDb(datos)
  const { resultado, llamadasIA, guarda } = await reverificar({ borrador: original.borrador, db })
  assert.equal(resultado.estado, 'PARCIAL')
  assert.deepEqual(codigos(resultado), codigos(original))
  assert.deepEqual(resultado.borrador.pendientesCorregibles, original.borrador.pendientesCorregibles)
  assert.deepEqual([llamadasIA.length, guarda.length, db.escrituras.length], [0, 0, 0])
  assert.equal(resultado.metadatos, null)
})

test('tres selecciones locales y la corrección del duplicado llegan a APLICABLE_INTEGRAL sin otra inferencia', async () => {
  const { resultado: original, datos } = await sugerir()
  const db = crearDb(datos)
  const { resultado, llamadasIA } = await reverificar({
    borrador: original.borrador, db, correcciones: { tributosLocales: SELECCIONES, pieConceptos: [IVA_COMO_INFORMACION] },
  })
  assert.equal(resultado.estado, 'APLICABLE_INTEGRAL', JSON.stringify(resultado.bloqueos))
  assert.equal(Object.hasOwn(resultado, 'borrador'), false)
  assert.equal(resultado.conciliacionEconomica.estado, 'CONCILIADA')
  const tributos = resultado.propuesta.resolucionesPie.filter((item) => item.tipoResolucion === 'TRIBUTO_SES')
  assert.deepEqual(tributos.map((item) => [item.claveConcepto, item.tributoSesId, item.tributosRolesID]),
    [[CLAVE(0), 31, 2], [CLAVE(1), 31, 2], [CLAVE(2), 32, 2], [CLAVE(3), 32, 2], [CLAVE(4), 33, 2]])
  assert.deepEqual(resultado.propuesta.resolucionesPie.find((item) => item.claveConcepto === CLAVE(5)).tipoResolucion, 'INFORMACION_ADICIONAL')
  assert.deepEqual([llamadasIA.length, db.escrituras.length], [0, 0])
})

test('si aún falta algo sigue PARCIAL con un borrador actualizado que conserva las correcciones', async () => {
  const { resultado: original, datos } = await sugerir()
  const correcciones = { tributosLocales: SELECCIONES.slice(0, 2), pieConceptos: [IVA_COMO_INFORMACION] }
  const { resultado } = await reverificar({ borrador: original.borrador, db: crearDb(datos), correcciones })
  assert.equal(resultado.estado, 'PARCIAL')
  assert.deepEqual(codigos(resultado), ['TRIBUTO_SIN_CORRESPONDENCIA_LOCAL'])
  assert.deepEqual(resultado.borrador.pendientesCorregibles.map((item) => item.tributoLogico ?? item.claveConcepto), ['C_TX_C'])
  assert.deepEqual(resultado.borrador.correccionesOperador, { ...correcciones, pieApariciones: [] })
  assert.deepEqual(resultado.borrador.decisiones, original.borrador.decisiones, 'las decisiones de la IA quedan separadas de las correcciones')
})

test('un cambio semántico del operador provoca un recálculo completo', async () => {
  const { resultado: original, datos } = await sugerir()
  // El operador decide que el concepto 5 es un tributo: aparece su propia identidad pendiente.
  const comoTributo = await reverificar({
    borrador: original.borrador, db: crearDb(datos),
    correcciones: { tributosLocales: SELECCIONES, pieConceptos: [{ claveConcepto: CLAVE(5), clasificacion: 'TRIBUTO', conceptoEstructural: null }] },
  })
  assert.equal(comoTributo.resultado.estado, 'PARCIAL')
  assert.deepEqual(comoTributo.resultado.borrador.pendientesCorregibles.map((item) => item.tributoLogico), ['C_IMP_V'])
  // Con su selección, SES recalcula: el importe ahora suma como tributo y la conciliación cambia.
  const conSeleccion = await reverificar({
    borrador: original.borrador, db: crearDb(datos),
    correcciones: {
      tributosLocales: [...SELECCIONES, { tributoLogico: 'C_IMP_V', tributoSesId: 34, tributosRolesID: 2 }],
      pieConceptos: [{ claveConcepto: CLAVE(5), clasificacion: 'TRIBUTO', conceptoEstructural: null }],
    },
  })
  const comoInformacion = await reverificar({
    borrador: original.borrador, db: crearDb(datos), correcciones: { tributosLocales: SELECCIONES, pieConceptos: [IVA_COMO_INFORMACION] },
  })
  const excluidos = (r) => [r.resultado.conciliacionEconomica.conceptosGlobalesExcluidosDeLineas, r.resultado.conciliacionEconomica.totalEsperadoLineas]
  assert.deepEqual(excluidos(comoInformacion), ['19.000000', '1210.000000'])
  assert.deepEqual(excluidos(conSeleccion), ['229.000000', '1000.000000'], 'la decisión del operador cambia el cálculo de SES')
  // El IVA repetido contado como tributo excede lo que el total deja: no puede ser aplicable.
  assert.equal(conSeleccion.resultado.estado, 'PARCIAL')
  assert.deepEqual(codigos(conSeleccion.resultado), ['TRIBUTOS_PIE_NO_CONCILIAN'])
  assert.deepEqual(conSeleccion.resultado.conciliacionEconomica.tributosPie, {
    conceptos: [0, 1, 2, 3, 4, 5].map(CLAVE),
    tributosPieResueltos: '229.000000', residuoSinTributosLinea: '19.000000', residuoConTributosLinea: '19.000000',
    diferencia: '210.000000', tolerancia: '0.060000', concilia: false,
  })
  assert.equal(comoInformacion.resultado.estado, 'APLICABLE_INTEGRAL')
  assert.equal(comoInformacion.resultado.conciliacionEconomica.tributosPie.concilia, true)
  assert.equal(comoInformacion.resultado.conciliacionEconomica.tributosPie.tributosPieResueltos, '19.000000')
})

test('huella vigente se acepta; documento, proveedor o artículos cambiados dan 409', async () => {
  const { resultado: original, datos } = await sugerir()
  await assert.doesNotReject(reverificar({ borrador: original.borrador, db: crearDb(datos) }))
  const casos = [
    { db: crearDb(datos, { actualizado: new Date('2026-10-11T11:00:00.000Z') }) },
    { db: crearDb(datos), payload: { ...structuredClone(PAYLOAD), articulos: [{ ...PAYLOAD.articulos[0], packVenta: '2.000000' }], huellaInsumos: original.borrador.huellaInsumos, decisiones: original.borrador.decisiones, correccionesOperador: { tributosLocales: [], pieConceptos: [], pieApariciones: [] } } },
    { db: crearDb(datos), huella: 'a'.repeat(64) },
  ]
  for (const caso of casos) {
    await assert.rejects(reverificar({ borrador: original.borrador, ...caso }), (error) => error.status === 409)
  }
})

test('rechazos 400: fuera del conjunto corregible, duplicadas, contradictorias o catálogo ajeno', async () => {
  const { resultado: original, datos } = await sugerir()
  const casos = {
    'concepto no corregible': { pieConceptos: [{ claveConcepto: CLAVE(0), clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null }] },
    'aparición no corregible': { pieApariciones: [{ orden: 3, clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, claveConcepto: null }] },
    'tributo no pendiente': { tributosLocales: [{ tributoLogico: 'C_OTRO', tributoSesId: 31, tributosRolesID: 2 }] },
    'selección duplicada': { tributosLocales: [SELECCIONES[0], { ...SELECCIONES[0], tributoSesId: 32 }] },
    'concepto duplicado': { pieConceptos: [IVA_COMO_INFORMACION, IVA_COMO_INFORMACION] },
    'clasificación inválida': { pieConceptos: [{ claveConcepto: CLAVE(5), clasificacion: 'PENDIENTE', conceptoEstructural: null }] },
    'total como estructural posicional': { pieConceptos: [{ claveConcepto: CLAVE(5), clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE' }] },
    'tributo fuera del catálogo': { tributosLocales: [{ ...SELECCIONES[0], tributoSesId: 99 }] },
    'rol fuera del catálogo': { tributosLocales: [{ ...SELECCIONES[0], tributosRolesID: 9 }] },
    'rol no soportado por el cálculo': { tributosLocales: [{ ...SELECCIONES[0], tributosRolesID: 3 }] },
    'tributo después de reclasificar': { tributosLocales: [SELECCIONES[0]], pieConceptos: [] },
  }
  // El último caso no es inválido: sirve de control (debe aceptarse).
  for (const [nombre, correcciones] of Object.entries(casos)) {
    const db = crearDb(datos)
    const intento = reverificar({ borrador: original.borrador, db, correcciones })
    if (nombre === 'tributo después de reclasificar') await assert.doesNotReject(intento, nombre)
    else await assert.rejects(intento, (error) => error.status === 400, nombre)
    assert.deepEqual(db.escrituras, [], nombre)
  }
  const decisionesAlteradas = structuredClone(original.borrador.decisiones)
  decisionesAlteradas.pie.conceptos[0].clasificacion = 'OTRA'
  await assert.rejects(reverificar({
    borrador: { ...original.borrador, decisiones: decisionesAlteradas }, db: crearDb(datos),
  }), (error) => error.status === 400, 'decisiones alteradas')
})

test('catálogo caído o inválido: 503 controlado y cero escrituras', async () => {
  const { resultado: original, datos } = await sugerir()
  const db = crearDb(datos)
  await assert.rejects(reverificar({
    borrador: original.borrador, db, catalogo: async () => { throw new CatalogoTributarioNoDisponibleError() },
    correcciones: { tributosLocales: SELECCIONES },
  }), (error) => error instanceof CatalogoTributarioNoDisponibleError && error.status === 503)
  assert.deepEqual(db.escrituras, [])
  // El controlador lo traduce a un 503 con mensaje comprensible.
  const salida = {}
  const res = { status: (codigo) => { salida.status = codigo; return res }, json: (cuerpo) => { salida.cuerpo = cuerpo; return res } }
  await crearDocumentosComprasController({
    revisionService: { verificarInterpretacionIntegral: async () => { throw new CatalogoTributarioNoDisponibleError() } },
  }).verificarInterpretacionIntegral({ prismaEmpresa: db, params: { id: DOC }, body: {}, contextoEmpresa: { empresaId: EMPRESA, windevApiUrl: null } }, res, () => assert.fail('no debe llegar al manejador general'))
  assert.equal(salida.status, 503)
  assert.match(salida.cuerpo.error, /catálogo tributario/)
})

test('coherencia concepto/apariciones: la corrección se propaga sólo a las apariciones vinculadas', () => {
  const base = respuestaIA()
  base.pie.apariciones.push({ orden: 9, clasificacion: 'TRIBUTO', conceptoEstructural: null, claveConcepto: CLAVE(5) })
  const antes = JSON.stringify(base)
  const corregida = aplicarCorreccionesPieIntegral({ respuesta: base, pieConceptos: [IVA_COMO_INFORMACION], pieApariciones: [] })
  assert.deepEqual(corregida.pie.apariciones.find((a) => a.orden === 9),
    { orden: 9, clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, claveConcepto: CLAVE(5) })
  assert.deepEqual(corregida.pie.apariciones.filter((a) => a.orden !== 9), base.pie.apariciones.filter((a) => a.orden !== 9), 'las no vinculadas no cambian')
  assert.equal(JSON.stringify(base), antes, 'la respuesta original no se muta')
  assert.throws(() => aplicarCorreccionesPieIntegral({
    respuesta: base, pieConceptos: [IVA_COMO_INFORMACION],
    pieApariciones: [{ orden: 9, clasificacion: 'TRIBUTO', conceptoEstructural: null, claveConcepto: CLAVE(5) }],
  }), (error) => error.status === 400, 'una aparición vinculada no se corrige por separado')
})

test('inmutabilidad: el payload, el borrador y el documento no se modifican', async () => {
  const { resultado: original, datos } = await sugerir()
  const datosAntes = JSON.stringify(datos)
  const borradorAntes = JSON.stringify(original.borrador)
  const { cuerpo } = await reverificar({
    borrador: original.borrador, db: crearDb(datos), correcciones: { tributosLocales: SELECCIONES, pieConceptos: [IVA_COMO_INFORMACION] },
  })
  const cuerpoAntes = JSON.stringify(cuerpo)
  await reverificar({ payload: cuerpo, db: crearDb(datos) })
  assert.equal(JSON.stringify(cuerpo), cuerpoAntes)
  assert.equal(JSON.stringify(original.borrador), borradorAntes)
  assert.equal(JSON.stringify(datos), datosAntes)
})

// ═════════════ 4.3b.1 — tributos del pie resueltos frente al residuo del total ═════════════
// Control puro: los conceptos y su clasificación vienen dados (como los dejaría la IA o el operador);
// SES sólo suma y compara.
const conPie = async ({ importes, resoluciones, apariciones = [] }) => {
  const datos = await construirDocumentoIntegral({
    columnas: [
      { orden: 1, encabezado: 'COL A', economica: false, semanticaOcr: 'CANTIDAD' },
      { orden: 2, encabezado: 'COL B', economica: true, semanticaOcr: 'NETO_LINEA' },
    ],
    lineas: [{ numeroLinea: 1, tipo: 'ARTICULO', descripcion: 'Producto S', cantidad: '1', neto: '100.00', celdas: { 1: '1', 2: '100.00' } }],
    neto: '100.00', iva: '21.00', total: '130.00',
    tributosGlobales: importes.map((importe, indice) => ({ codigoObservado: `T${indice}`, descripcionObservada: null, baseImponible: null, alicuota: null, importe })),
    apariciones,
  })
  datos.resolucionesPieFactura = resoluciones.map(([indice, tipoResolucion, extra = {}]) => ({
    claveConcepto: CLAVE(indice), tipoResolucion, conceptoEstructural: null, tributoSesId: null, tributosRolesID: null, ...extra,
  }))
  return datos
}
const TRIBUTO = (tributoSesId = 31, tributosRolesID = 2) => ({ tributoSesId, tributosRolesID })
const controlar = (datos, { noDistribuidos = '9.000000', lineaDocumental = '0.000000' } = {}) => controlarTributosPieIntegral({
  datos, conciliacion: { tributosGlobalesNoDistribuidos: noDistribuidos, tributosLineaDocumentales: lineaDocumental },
})

test('control del pie: sólo suman los conceptos resueltos como TRIBUTO_SES con tributo y rol locales', async () => {
  const datos = await conPie({
    importes: ['4.00', '5.00', '21.00', '7.00', '0.00'],
    resoluciones: [
      [0, 'TRIBUTO_SES', TRIBUTO()],
      [1, 'TRIBUTO_SES', TRIBUTO(32)],
      [2, 'ESTRUCTURAL', { conceptoEstructural: 'NETO_NO_GRAVADO' }],
      [3, 'INFORMACION_ADICIONAL'],
      [4, 'TRIBUTO_SES', TRIBUTO(33)],
    ],
  })
  const control = controlar(datos)
  assert.deepEqual(control.conceptos, [CLAVE(0), CLAVE(1)], 'ni estructural, ni información adicional, ni importe no material')
  assert.equal(control.tributosPieResueltos, '9.000000')
  assert.equal(control.concilia, true)
  // Un concepto sin tributo/rol locales (pendiente) no fabrica importe.
  const sinMapping = await conPie({ importes: ['4.00', '5.00'], resoluciones: [[0, 'TRIBUTO_SES', TRIBUTO()], [1, 'TRIBUTO_SES', { tributoSesId: null, tributosRolesID: null }]] })
  assert.deepEqual(controlar(sinMapping).conceptos, [CLAVE(0)])
  assert.equal(controlar(sinMapping).concilia, false)
})

test('control del pie: el importe se suma una vez por concepto aunque tenga varias apariciones', async () => {
  const datos = await conPie({
    importes: ['9.00'],
    resoluciones: [[0, 'TRIBUTO_SES', TRIBUTO()]],
    apariciones: [[1, 'T0', '9.00'], [2, 'T0 repetido', '9.00']],
  })
  assert.equal(controlar(datos).tributosPieResueltos, '9.000000')
  assert.equal(controlar(datos).concilia, true)
})

test('control del pie: respeta el signo documental', async () => {
  const datos = await conPie({ importes: ['-5.00', '14.00'], resoluciones: [[0, 'TRIBUTO_SES', TRIBUTO()], [1, 'TRIBUTO_SES', TRIBUTO(32)]] })
  assert.equal(controlar(datos).tributosPieResueltos, '9.000000')
  assert.equal(controlar(datos).concilia, true)
  const negativo = await conPie({ importes: ['-9.00'], resoluciones: [[0, 'TRIBUTO_SES', TRIBUTO()]] })
  assert.equal(controlar(negativo).concilia, false, 'no se toma el valor absoluto')
  assert.equal(controlar(negativo, { noDistribuidos: '-9.000000' }).concilia, true)
})

test('control del pie: tolerancia documental de un centavo por importe sumado', async () => {
  const datos = await conPie({ importes: ['4.00', '5.00'], resoluciones: [[0, 'TRIBUTO_SES', TRIBUTO()], [1, 'TRIBUTO_SES', TRIBUTO(32)]] })
  assert.equal(controlar(datos, { noDistribuidos: '9.020000' }).concilia, true, 'dentro del margen (2 × 0,01)')
  assert.equal(controlar(datos, { noDistribuidos: '9.030000' }).concilia, false, 'fuera del margen')
  assert.equal(controlar(datos, { noDistribuidos: '9.030000' }).tolerancia, '0.020000')
})

test('control del pie: acepta un pie que repite los tributos de línea, y sólo esas dos identidades', async () => {
  // Residuo sin tributos de línea 3; con ellos, 9 (6 de línea): el pie lista los 9.
  const datos = await conPie({ importes: ['6.00', '3.00'], resoluciones: [[0, 'TRIBUTO_SES', TRIBUTO()], [1, 'TRIBUTO_SES', TRIBUTO(32)]] })
  const repite = controlar(datos, { noDistribuidos: '3.000000', lineaDocumental: '6.000000' })
  assert.deepEqual([repite.residuoSinTributosLinea, repite.residuoConTributosLinea, repite.concilia], ['3.000000', '9.000000', true])
  assert.equal(controlar(datos, { noDistribuidos: '2.000000', lineaDocumental: '6.000000' }).concilia, false)
})

// ═════════════ 4.3c precheck — una corrección del operador sigue siendo revisable ═════════════
test('una corrección equivocada se revisa sobre el borrador actualizado y llega a APLICABLE sin IA', async () => {
  const { resultado: original, datos } = await sugerir()
  const ivaTributo = { claveConcepto: CLAVE(5), clasificacion: 'TRIBUTO', conceptoEstructural: null }
  const IVA_SEL = { tributoLogico: 'C_IMP_V', tributoSesId: 34, tributosRolesID: 2 }
  // 1. El operador clasifica el duplicado como tributo y le asigna mapping: SES lo bloquea.
  const equivocada = await reverificar({
    borrador: original.borrador, db: crearDb(datos), correcciones: { tributosLocales: [...SELECCIONES, IVA_SEL], pieConceptos: [ivaTributo] },
  })
  assert.equal(equivocada.resultado.estado, 'PARCIAL')
  assert.deepEqual(codigos(equivocada.resultado), ['TRIBUTOS_PIE_NO_CONCILIAN'])
  const actualizado = equivocada.resultado.borrador
  assert.deepEqual(actualizado.decisiones, original.borrador.decisiones, 'la propuesta original se conserva')
  assert.deepEqual(actualizado.correccionesOperador.pieConceptos, [ivaTributo], 'la corrección vigente viaja en el borrador')
  // 2. Sobre ese borrador actualizado cambia la misma corrección a información adicional.
  const revisada = await reverificar({
    borrador: actualizado, db: crearDb(datos), correcciones: { tributosLocales: SELECCIONES, pieConceptos: [IVA_COMO_INFORMACION] },
  })
  assert.equal(revisada.resultado.estado, 'APLICABLE_INTEGRAL', JSON.stringify(revisada.resultado.bloqueos))
  assert.deepEqual([equivocada.llamadasIA.length, revisada.llamadasIA.length], [0, 0])
  // 3. También puede quitar la corrección y volver al estado inicial.
  const sinCorreccion = await reverificar({ borrador: actualizado, db: crearDb(datos) })
  assert.deepEqual(codigos(sinCorreccion.resultado), codigos(original))
})
