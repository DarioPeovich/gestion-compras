import assert from 'node:assert/strict'
import test from 'node:test'

import { construirPerfilInterpretacionFacturaDesdeRevisionConfirmada } from '../src/domain/interpretacionFactura/aprendizaje.js'
import { ESTADOS_RESOLUCION, crearResolvedorInterpretacionFactura } from '../src/domain/interpretacionFactura/resolvedor.js'
import {
  crearAprendizajePerfilInterpretacionFactura,
  crearFuentePerfilInterpretacionFacturaLocal,
  crearResolutorTributoLogicoLocal,
} from '../src/services/perfilInterpretacionFacturaLocalService.js'
import {
  CUIT_A,
  ENCABEZADOS_OBSERVADOS_BASE,
  SEMANTICAS_OBSERVADAS_BASE,
  VINCULOS_PIE_BASE,
  confirmarColumnas,
  confirmarDocumento,
  conSemanticaPie,
  crearDocumento,
} from './helpers/interpretacionFacturaFixtures.mjs'
import { crearEmpresa, crearEmpresaTransaccional } from './helpers/repositoriosPerfilEnMemoria.mjs'

const COL = (encabezado, magnitudValor = 'UNITARIO_DOCUMENTAL') => ({ tipo: 'COLUMNA', encabezado, magnitudValor })
const REGLAS = {
  PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [COL('Precio  Unit'), { tipo: 'OPERADOR', valor: '-' }, COL('Imp Int')] },
}
// Documento con la revisión confirmada tal como la materializa Review: snapshot completo de columnas
// y contrato del pie observado (salvo que se pida un documento histórico).
const confirmado = ({
  documento = {}, columnas = true, semanticasColumnas = SEMANTICAS_OBSERVADAS_BASE,
  pieTributo = { tributoSesId: 31, tributosRolesID: 7 }, pieObservado = undefined,
} = {}) => {
  const datos = crearDocumento(documento)
  const resultado = confirmarDocumento(columnas ? confirmarColumnas(datos, semanticasColumnas) : datos, { pieObservado })
  resultado.resolucionesPieFactura[2] = { ...resultado.resolucionesPieFactura[2], ...pieTributo }
  return resultado
}
const construir = (datos) => construirPerfilInterpretacionFacturaDesdeRevisionConfirmada({ datos, reglasEconomicas: REGLAS })
const codigos = (resultado) => resultado.motivos.map((motivo) => motivo.codigo)
const aprendizaje = crearAprendizajePerfilInterpretacionFactura({ registrar: () => {} })
const aprender = (tx, datos) => aprendizaje.aprender({
  tx, datos, jsonSchemaVersion: 'compras_documento_v2', reglasEconomicas: REGLAS, proveedorId: 501, cuitProveedor: CUIT_A,
  documentoId: '33333333-3333-4333-8333-333333333333', usuarioId: '22222222-2222-4222-8222-222222222222',
  fecha: new Date('2026-10-10T10:00:00Z'),
})

// ═════════════ Cambio 1: sólo se aprende lo confirmado por Review ═════════════
test('OCR con semánticas completas pero sin interpretación confirmada: NO_APRENDIBLE', async () => {
  const datos = confirmado({ columnas: false })
  datos.estructuraColumnasDetalle = datos.estructuraColumnasDetalle.map((columna) => ({
    ...columna, semantica: SEMANTICAS_OBSERVADAS_BASE[columna.encabezadoObservado],
  }))
  assert.ok(datos.estructuraColumnasDetalle.every((columna) => typeof columna.semantica === 'string'))
  assert.equal(datos.interpretacionColumnasDetalleConfirmada, undefined)
  assert.deepEqual(await construir(datos), {
    estado: 'NO_APRENDIBLE', motivos: [{ codigo: 'COLUMNAS_SIN_INTERPRETACION_CONFIRMADA', detalle: null }],
  })
})

test('una confirmación parcial de columnas no se aprende; la completa sí', async () => {
  const parcial = confirmado()
  parcial.interpretacionColumnasDetalleConfirmada.columnas = parcial.interpretacionColumnasDetalleConfirmada.columnas
    .filter((columna) => columna.ordenColumna !== 4)
  // Aunque el OCR sí tenga la semántica de esa columna, no completa el snapshot parcial.
  assert.equal(parcial.estructuraColumnasDetalle[3].semantica, 'PRECIO_UNITARIO_LISTA')
  assert.deepEqual((await construir(parcial)).motivos, [{ codigo: 'COLUMNAS_INTERPRETACION_NO_VIGENTE', detalle: 'COLUMNA_SIN_DECISION' }])
  assert.equal((await construir(confirmado())).estado, 'APRENDIBLE')
})

test('NO_APLICA confirmada se conserva en el perfil', async () => {
  const datos = confirmado({ semanticasColumnas: { ...SEMANTICAS_OBSERVADAS_BASE, Código: 'NO_APLICA' } })
  assert.deepEqual(datos.interpretacionColumnasDetalleConfirmada.columnas[0], { ordenColumna: 1, semantica: 'NO_APLICA' })
  const { estado, perfil } = await construir(datos)
  assert.equal(estado, 'APRENDIBLE')
  assert.deepEqual(perfil.columnas.find((columna) => columna.encabezado === 'CODIGO'), { encabezado: 'CODIGO', requerida: false, semantica: 'NO_APLICA' })
})

test('una columna anónima nunca se materializa: vacía se omite, con datos no se aprende', async () => {
  const vacia = confirmado({ documento: { encabezados: [...ENCABEZADOS_OBSERVADOS_BASE, ''] } })
  assert.equal(vacia.interpretacionColumnasDetalleConfirmada.columnas.some((columna) => columna.ordenColumna === 11), false)
  const resultado = await construir(vacia)
  assert.equal(resultado.estado, 'APRENDIBLE')
  assert.equal(resultado.perfil.columnas.length, 10)
  const material = confirmado({ documento: { encabezados: [...ENCABEZADOS_OBSERVADOS_BASE, ''] } })
  material.lineas[0].extraido.valoresColumnasDetalleObservados[10] = { ordenColumna: 11, valorObservado: '5', valorDecimal: '5' }
  assert.deepEqual(codigos(await construir(material)), ['COLUMNA_SIN_ENCABEZADO'])
})

test('la semántica OCR del pie no basta: sólo se aprende la relación que Review confirmó', async () => {
  // Sin contrato del pie observado (documento histórico), la semántica OCR no es autoridad.
  const historico = conSemanticaPie(confirmado({ pieObservado: null }))
  assert.deepEqual(codigos(await construir(historico)), ['PIE_OBSERVADO_SIN_INTERPRETACION_CONFIRMADA'])
  // Con el contrato confirmado, se aprende la relación aceptada aunque el OCR no tenga semántica.
  const { perfil } = await construir(confirmado())
  assert.deepEqual(perfil.pie.conceptos.filter((c) => c.clasificacion === 'ESTRUCTURAL').map((c) => [c.etiqueta, c.conceptoEstructural]), [
    ['SUBTOTAL NETO', 'NETO_GRAVADO'], ['TOTAL', 'TOTAL_COMPROBANTE'],
  ])
})

// ═════════════ Cambio 2 y 3: identidad tributaria portable y mapping local ═════════════
const TRIBUTO_LOGICO = 'E_PERCEPCION_IIBB'

test('un tributo confirmado crea el mapping local y el perfil sólo guarda la clave lógica', async () => {
  const { db, accesosLegacy } = crearEmpresa()
  const resultado = await aprender(db, confirmado())
  assert.equal(resultado.estado, 'CREADO')
  assert.deepEqual(resultado.mappingsTributarios, [{ tributoLogico: TRIBUTO_LOGICO, estado: 'CREADO' }])
  const [mapping] = db.compras_tributos_mapeo_proveedor.filas
  assert.equal(mapping.proveedor_id, 501)
  assert.equal(mapping.concepto_normalizado, TRIBUTO_LOGICO)
  assert.equal(mapping.tributo_logico, TRIBUTO_LOGICO)
  assert.equal(mapping.tributos_subtabla_id, 31)
  assert.equal(mapping.tributos_roles_id, 7)
  assert.equal(mapping.concepto_original_ultimo, 'Percepción IIBB')
  const perfil = db.compras_perfil_interpretacion_factura.filas[0].perfil_json
  assert.equal(perfil.pie.conceptos.find((c) => c.clasificacion === 'TRIBUTO').tributoLogico, TRIBUTO_LOGICO)
  assert.doesNotMatch(JSON.stringify(perfil), /tributoSesId|tributosRolesID|tributos_subtabla_id|tributos_roles_id|:31\b|:7\b/)
  assert.deepEqual(accesosLegacy, [])
})

test('una segunda confirmación idéntica no duplica; una corrección confirmada actualiza el mapping', async () => {
  const { db } = crearEmpresa()
  await aprender(db, confirmado())
  const segunda = await aprender(db, confirmado())
  assert.equal(segunda.estado, 'SIN_CAMBIOS')
  assert.deepEqual(segunda.mappingsTributarios, [{ tributoLogico: TRIBUTO_LOGICO, estado: 'SIN_CAMBIOS' }])
  assert.equal(db.compras_tributos_mapeo_proveedor.filas.length, 1)
  assert.deepEqual(db.compras_tributos_mapeo_proveedor.llamadas, ['upsert'])

  const corregida = await aprender(db, confirmado({ pieTributo: { tributoSesId: 32, tributosRolesID: 8 } }))
  assert.deepEqual(corregida.mappingsTributarios, [{ tributoLogico: TRIBUTO_LOGICO, estado: 'ACTUALIZADO' }])
  assert.equal(db.compras_tributos_mapeo_proveedor.filas.length, 1)
  assert.equal(db.compras_tributos_mapeo_proveedor.filas[0].tributos_subtabla_id, 32)
  assert.equal(db.compras_tributos_mapeo_proveedor.filas[0].tributos_roles_id, 8)
  // El perfil portable no cambia: la clave lógica es la misma.
  assert.equal(corregida.estado, 'SIN_CAMBIOS')
})

test('la misma clave lógica resuelve IDs distintos en cada empresa y nunca cruza empresas', async () => {
  const empresaA = crearEmpresa()
  const empresaB = crearEmpresa()
  await aprender(empresaA.db, confirmado({ pieTributo: { tributoSesId: 31, tributosRolesID: 7 } }))
  await aprender(empresaB.db, confirmado({ pieTributo: { tributoSesId: 55, tributosRolesID: 9 } }))
  const resolverA = crearResolutorTributoLogicoLocal({ db: empresaA.db, proveedorId: 501 })
  const resolverB = crearResolutorTributoLogicoLocal({ db: empresaB.db, proveedorId: 501 })
  assert.deepEqual(await resolverA({ tributoLogico: TRIBUTO_LOGICO }), { tributoSesId: 31, tributosRolesID: 7 })
  assert.deepEqual(await resolverB({ tributoLogico: TRIBUTO_LOGICO }), { tributoSesId: 55, tributosRolesID: 9 })
  // Ambos perfiles portables son idénticos: el conocimiento compartible no depende de la empresa.
  assert.equal(
    empresaA.db.compras_perfil_interpretacion_factura.filas[0].hash_canonico,
    empresaB.db.compras_perfil_interpretacion_factura.filas[0].hash_canonico,
  )
  // Una empresa sin mapping no ve el de otra; otro proveedor tampoco.
  const empresaC = crearEmpresa()
  assert.equal(await crearResolutorTributoLogicoLocal({ db: empresaC.db, proveedorId: 501 })({ tributoLogico: TRIBUTO_LOGICO }), null)
  assert.equal(await crearResolutorTributoLogicoLocal({ db: empresaA.db, proveedorId: 999 })({ tributoLogico: TRIBUTO_LOGICO }), null)
})

const reutilizar = (db) => crearResolvedorInterpretacionFactura({
  fuenteDocumento: { obtener: async () => null },
  fuenteLocal: crearFuentePerfilInterpretacionFacturaLocal({ db }),
  dependenciasLocales: {
    obtenerMaestroLinea: async () => ({ packVenta: '1' }),
    resolverTributoLogico: crearResolutorTributoLogicoLocal({ db, proveedorId: 501 }),
  },
}).resolver({ datos: conSemanticaPie(crearDocumento({ importes: [10, 20, 30] })) })

test('al reutilizar el perfil, el tributo se resuelve con el mapping de la empresa actual', async () => {
  const { db } = crearEmpresa()
  await aprender(db, confirmado())
  const { estado, propuesta } = await reutilizar(db)
  assert.equal(estado, ESTADOS_RESOLUCION.PERFIL_COMPATIBLE)
  assert.deepEqual(propuesta.resolucionesPie.find((r) => r.tipoResolucion === 'TRIBUTO_SES'), {
    claveConcepto: 'tributosGlobalesExtraidos:0', conceptoEstructural: null, tipoResolucion: 'TRIBUTO_SES', tributoSesId: 31, tributosRolesID: 7,
  })
  assert.equal(propuesta.pendientes.includes('PIE'), false)
})

test('sin mapping local al reutilizar, la propuesta queda bloqueada', async () => {
  const { db } = crearEmpresa()
  await aprender(db, confirmado())
  db.compras_tributos_mapeo_proveedor.filas[0].activo = false
  const { propuesta } = await reutilizar(db)
  assert.ok(propuesta.pendientes.includes('PIE'))
  assert.ok(propuesta.bloqueos.some((b) => b.codigo === 'TRIBUTO_LOGICO_SIN_CORRESPONDENCIA'))
  assert.equal(propuesta.resolucionesPie.some((r) => r.tipoResolucion === 'TRIBUTO_SES'), false)
})

test('un rollback no deja documento, mapping ni perfil', async () => {
  const empresa = crearEmpresaTransaccional()
  // Falla de persistencia del perfil después de escribir documento y mapping en la misma transacción.
  await assert.rejects(empresa.transaccion(async (tx) => {
    tx.documentos.push({ id: 'doc', estado: 'CONFIRMADO' })
    tx.compras_perfil_interpretacion_factura.upsert = async () => { throw new Error('fallo de persistencia') }
    await aprender(tx, confirmado())
  }), /fallo de persistencia/)
  assert.deepEqual(empresa.estado, { perfiles: [], mappings: [], documentos: [] })
  // La misma operación sin fallo compromete las tres escrituras juntas.
  await empresa.transaccion(async (tx) => {
    tx.documentos.push({ id: 'doc', estado: 'CONFIRMADO' })
    await aprender(tx, confirmado())
  })
  assert.equal(empresa.estado.documentos.length, 1)
  assert.equal(empresa.estado.mappings.length, 1)
  assert.equal(empresa.estado.perfiles.length, 1)
  assert.deepEqual(empresa.accesosLegacy, [])
})

test('tributos con la misma clave lógica e IDs distintos en un documento no aprenden ni mapean', async () => {
  const datos = confirmado({
    documento: {
      tributosGlobales: [
        { codigoObservado: 'IB', descripcionObservada: 'Percepción IIBB', importe: '1234.56' },
        { codigoObservado: 'IB', descripcionObservada: 'Percepción IIBB adicional', importe: '10.00' },
      ],
    },
  })
  datos.resolucionesPieFactura.push({
    claveConcepto: 'tributosGlobalesExtraidos:1', conceptoEstructural: null, tipoResolucion: 'TRIBUTO_SES', tributoSesId: 40, tributosRolesID: 7,
  })
  const { db } = crearEmpresa()
  const resultado = await aprender(db, datos)
  assert.equal(resultado.estado, 'NO_APRENDIBLE')
  assert.ok(resultado.motivos.some((m) => m.codigo === 'TRIBUTO_LOGICO_EN_CONFLICTO'))
  assert.equal(db.compras_tributos_mapeo_proveedor.filas.length, 0)
  assert.equal(db.compras_perfil_interpretacion_factura.filas.length, 0)
})

// ═════════════ Un pie ambiguo no impide confirmar ═════════════
test('un pie ambiguo no impide confirmar: el documento y el mapping válido se conservan, el perfil no', async () => {
  const empresa = crearEmpresaTransaccional()
  // Dos etiquetas impresas aceptadas como el mismo concepto estructural no identifican a ninguna.
  const datos = confirmado({
    documento: { pie: [['Subtotal neto', '98765.43'], ['Percepción IIBB', '1234.56'], ['Total', '99999.99'], ['Neto mercadería', '98765.43']] },
    pieObservado: { ...VINCULOS_PIE_BASE, 'Neto mercadería': 'ESTRUCTURAL:NETO_GRAVADO' },
  })
  const resultado = await empresa.transaccion(async (tx) => {
    tx.documentos.push({ id: 'doc', estado: 'CONFIRMADO' })
    return aprender(tx, datos)
  })
  assert.equal(resultado.estado, 'NO_APRENDIBLE')
  assert.deepEqual(resultado.motivos, [{ codigo: 'PIE_OBSERVADO_AMBIGUO', detalle: 'NETO_GRAVADO' }])
  assert.equal(empresa.estado.documentos.length, 1)
  assert.equal(empresa.estado.mappings.length, 1)
  assert.equal(empresa.estado.perfiles.length, 0)
})
