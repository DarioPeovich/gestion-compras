import assert from 'node:assert/strict'
import test from 'node:test'

import { PieV2Error } from '../src/domain/interpretacionPie/erroresPieV2.js'
import { superarVigentePieV2 } from '../src/domain/interpretacionPie/persistenciaPieV2.js'
import { crearConfirmacionRevisionDocumentoComprasService } from '../src/services/confirmacionRevisionDocumentoComprasService.js'
import { crearAprendizajePerfilInterpretacionFactura } from '../src/services/perfilInterpretacionFacturaLocalService.js'
import { crearRepoMappingTributario, crearRepoPerfiles } from './helpers/repositoriosPerfilEnMemoria.mjs'
import { FECHA_2, NATURALEZA, USUARIO, bloqueVigente, documentoV2Base } from './helpers/pieV2Persistido.mjs'

// R1 — una confirmación v1 o de contingencia nunca fabrica, reemplaza ni elimina el pie v2: con un
// vigente se bloquea; sin vigente, el bloque y su historia se restauran tal cual desde lo persistido,
// aunque el cliente no los envíe.

const DOCUMENTO_ID = '33333333-3333-4333-8333-333333333333'
const UPDATED_AT = new Date('2026-08-24T10:00:00.000Z')
const REGLA_PROVEEDOR = { version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_SES' }] }
const SEMANTICAS = { Código: 'CODIGO', Descripción: 'DESCRIPCION', Cant: 'CANTIDAD', 'P.UNIT': 'PRECIO_UNITARIO_LISTA', Importe: 'NETO_LINEA' }
const conDecisionesV1 = (datos) => ({
  ...datos,
  interpretacionColumnasDetalleConfirmada: {
    version: 1, columnas: ['Código', 'Descripción', 'Cant', 'P.UNIT', 'Importe'].map((encabezado, indice) => ({ ordenColumna: indice + 1, semantica: SEMANTICAS[encabezado] })),
  },
  interpretacionPieObservadoConfirmada: {
    version: 1,
    conceptos: [
      { orden: 1, etiquetaObservada: 'SUBTOTAL', clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_GRAVADO', claveConcepto: 'ESTRUCTURAL:NETO_GRAVADO' },
      { orden: 2, etiquetaObservada: 'IVA 21%', clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'IVA_TOTAL', claveConcepto: 'ESTRUCTURAL:IVA_TOTAL' },
      { orden: 3, etiquetaObservada: 'TOTAL', clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE' },
    ],
  },
})
const payloadPara = (datos, extra = {}) => ({
  updatedAt: UPDATED_AT.toISOString(),
  datos: structuredClone(datos),
  tipoConfirmado: { tipoId: 1, codigoSes: 'FacCmp_A' },
  proveedorConfirmado: { proveedorId: 7 },
  resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null },
  articulosConfirmados: [[1, 101], [2, 202]].map(([numeroLinea, articuloId]) => ({
    numeroLinea, articuloId, origenSeleccion: 'BUSQUEDA_MANUAL', reemplazoMappingAceptado: false, esCombustible: false,
    resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000', cantidadSesConfirmada: '1.000000', origen: 'EVALUADOR', motivo: null },
  })),
  ...extra,
})
const repositorioMapping = () => ({ findFirst: async () => null, create: async ({ data }) => ({ id: 1n, ...data }), update: async ({ data }) => ({ id: 1n, ...data }) })

const JSON_UPDATED_AT = new Date('2026-08-24T10:30:00.000Z')

// Prisma de prueba: la transacción trabaja sobre copias y sólo compromete si termina bien. La escritura
// evalúa su `where` contra la fila guardada; `cambioConcurrente` modifica la fila DESPUÉS de la lectura
// transaccional (por ejemplo, una Verificación Documental que cambia json_updated_at y conserva updated_at).
const crearDb = ({ datos, cambioConcurrente = null }) => {
  const comprometido = { documentos: [] }
  const fila = { id: DOCUMENTO_ID, estado: 'PENDIENTE', updated_at: UPDATED_AT, json_updated_at: JSON_UPDATED_AT }
  const articulos = [
    { hfsql_articulos_id: 101, descripcion: 'Articulo uno', imp_interno_monto: '0.000000', alicuota_iva: '21.00' },
    { hfsql_articulos_id: 202, descripcion: 'Articulo dos', imp_interno_monto: '0.000000', alicuota_iva: '21.00' },
  ]
  const db = {
    comprometido,
    compras_articulos_cache: { findMany: async ({ where }) => articulos.filter((item) => where.hfsql_articulos_id.in.includes(item.hfsql_articulos_id)) },
    compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 1 }) },
    $transaction: async (callback) => {
      const pendiente = []
      const tx = {
        compras_documentos: {
          findUnique: async () => {
            const leida = { ...fila, datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2' }
            if (cambioConcurrente) Object.assign(fila, cambioConcurrente)
            return leida
          },
          updateMany: async (args) => {
            const coincide = Object.entries(args.where).every(([clave, valor]) => (
              valor instanceof Date ? fila[clave]?.getTime() === valor.getTime() : fila[clave] === valor
            ))
            if (!coincide) return { count: 0 }
            pendiente.push(args)
            return { count: 1 }
          },
        },
        compras_comprobantes_tipo: { findUnique: async () => ({ id: 1, descrip_abrev: 'FacCmp_A' }) },
        compras_proveedores: { findFirst: async () => ({ id: 7, cuit: '30715770810' }), update: async () => ({}) },
        compras_articulos_cache: db.compras_articulos_cache,
        compras_interpretacion_economica_proveedor: { findMany: async () => [{ destino: 'PRECIO_COSTO', definicion_json: REGLA_PROVEEDOR }] },
        compras_articulos_mapeo_codigo_proveedor: repositorioMapping(),
        compras_articulos_mapeo_descripcion_proveedor: repositorioMapping(),
        compras_comprobantes: { findFirst: async () => null },
        compras_remitos: { findUnique: async () => null },
        compras_perfil_interpretacion_factura: crearRepoPerfiles([]),
        compras_tributos_mapeo_proveedor: crearRepoMappingTributario([]),
      }
      const resultado = await callback(tx)
      comprometido.documentos.push(...pendiente)
      return resultado
    },
  }
  return db
}

const confirmar = (db, payload) => crearConfirmacionRevisionDocumentoComprasService({
  ahora: () => new Date('2026-10-16T15:00:00.000Z'),
  aprendizajePerfil: crearAprendizajePerfilInterpretacionFactura({ registrar: () => {} }),
}).confirmarRevision({ db, id: DOCUMENTO_ID, usuarioId: USUARIO, payload })

const rechazoPieV2 = async (promesa) => {
  try {
    await promesa
  } catch (error) {
    assert.ok(error instanceof PieV2Error, `se esperaba PieV2Error y llegó ${error?.name}: ${error?.message}`)
    return { code: error.code, status: error.status }
  }
  assert.fail('se esperaba un rechazo')
}
const historial = () => superarVigentePieV2({ bloque: bloqueVigente(), fecha: FECHA_2, usuarioId: USUARIO, motivo: 'DESCARTE_EXPLICITO' })
const persistido = (db) => db.comprometido.documentos[0].data.datos_json

test('base: una confirmación v1 sin pie v2 funciona igual que antes', async () => {
  const datos = conDecisionesV1(await documentoV2Base())
  const db = crearDb({ datos })
  await confirmar(db, payloadPara(datos))
  assert.equal(db.comprometido.documentos.length, 1)
  assert.equal(Object.hasOwn(persistido(db), 'interpretacionPieV2'), false)
})

test('con un pie v2 vigente, confirmar por v1 o por contingencia devuelve PIE_V2_VIGENTE (409) sin escribir', async () => {
  const datos = { ...conDecisionesV1(await documentoV2Base()), interpretacionPieV2: bloqueVigente() }
  const db = crearDb({ datos })
  assert.deepEqual(await rechazoPieV2(confirmar(db, payloadPara(datos))), { code: 'PIE_V2_VIGENTE', status: 409 })
  const sinBloque = payloadPara(datos)
  delete sinBloque.datos.interpretacionPieV2
  assert.equal((await rechazoPieV2(confirmar(db, sinBloque))).code, 'PIE_V2_VIGENTE', 'omitirlo no lo saltea')
  const contingencia = payloadPara(datos, { salidaRevision: { estado: 'CONTINGENCIA', motivosContingencia: ['DECISION_OPERADOR'] } })
  assert.equal((await rechazoPieV2(confirmar(db, contingencia))).code, 'PIE_V2_VIGENTE')
  assert.equal(db.comprometido.documentos.length, 0)
})

test('smuggling: un bloque v2 armado por el cliente (válido o no) se rechaza con PIE_V2_BLOQUE_CLIENTE_NO_PERMITIDO', async () => {
  const datos = conDecisionesV1(await documentoV2Base())
  const db = crearDb({ datos })
  for (const bloque of [historial(), bloqueVigente(), { version: 1, vigente: null, superados: [], extra: true }, null]) {
    const payload = payloadPara(datos)
    payload.datos.interpretacionPieV2 = bloque
    assert.deepEqual(await rechazoPieV2(confirmar(db, payload)), { code: 'PIE_V2_BLOQUE_CLIENTE_NO_PERMITIDO', status: 400 })
  }
  assert.equal(db.comprometido.documentos.length, 0)
})

test('tras el descarte, una confirmación v1 preserva TODO el historial aunque el cliente viejo no lo envíe', async () => {
  const bloque = historial()
  const datos = { ...conDecisionesV1(await documentoV2Base()), interpretacionPieV2: bloque }
  const sinBloque = payloadPara(datos)
  delete sinBloque.datos.interpretacionPieV2
  const db = crearDb({ datos })
  await confirmar(db, sinBloque)
  assert.deepEqual(persistido(db).interpretacionPieV2, bloque)
  const eco = crearDb({ datos })
  await confirmar(eco, payloadPara(datos))
  assert.deepEqual(persistido(eco).interpretacionPieV2, bloque, 'un eco idéntico también se acepta')
})

test('el cliente no puede alterar ni eliminar parte de la historia persistida', async () => {
  const bloque = historial()
  const datos = { ...conDecisionesV1(await documentoV2Base()), interpretacionPieV2: bloque }
  const db = crearDb({ datos })
  const alterados = [
    { ...bloque, superados: [] },
    { ...bloque, superados: [{ ...bloque.superados[0], motivo: 'RECONFIRMACION_V2' }] },
    { ...bloque, superados: [{ ...bloque.superados[0], superadoPorUsuarioId: '44444444-4444-4444-8444-444444444444' }] },
  ]
  for (const alterado of alterados) {
    const payload = payloadPara(datos)
    payload.datos.interpretacionPieV2 = alterado
    assert.equal((await rechazoPieV2(confirmar(db, payload))).code, 'PIE_V2_BLOQUE_CLIENTE_NO_PERMITIDO')
  }
  assert.equal(db.comprometido.documentos.length, 0)
})

test('naturaleza del neto confirmada: se preserva; un camino v1 no puede crearla ni modificarla', async () => {
  const base = conDecisionesV1(await documentoV2Base())
  const datos = { ...base, lineas: base.lineas.map((linea, indice) => (indice === 0 ? { ...linea, resolucionNaturalezaNeto: { ...NATURALEZA } } : linea)) }
  const omitida = payloadPara(datos)
  delete omitida.datos.lineas[0].resolucionNaturalezaNeto
  const db = crearDb({ datos })
  await confirmar(db, omitida)
  assert.deepEqual(persistido(db).lineas[0].resolucionNaturalezaNeto, NATURALEZA)
  assert.equal(Object.hasOwn(persistido(db).lineas[1], 'resolucionNaturalezaNeto'), false)

  const modificada = payloadPara(datos)
  modificada.datos.lineas[0].resolucionNaturalezaNeto = { ...NATURALEZA, naturaleza: 'NETO_NO_GRAVADO' }
  assert.equal((await rechazoPieV2(confirmar(crearDb({ datos }), modificada))).code, 'PIE_V2_BLOQUE_CLIENTE_NO_PERMITIDO')
  const creada = payloadPara(datos)
  creada.datos.lineas[1].resolucionNaturalezaNeto = { ...NATURALEZA }
  assert.equal((await rechazoPieV2(confirmar(crearDb({ datos }), creada))).code, 'PIE_V2_BLOQUE_CLIENTE_NO_PERMITIDO')
})

// ── Concurrencia con dos tokens (R1C): updated_at y json_updated_at leídos en la transacción ──

const contingencia = (datos) => payloadPara(datos, { salidaRevision: { estado: 'CONTINGENCIA', motivosContingencia: ['DECISION_OPERADOR'] } })

test('confirmación normal y contingencia condicionan la escritura por updated_at y json_updated_at', async () => {
  const datos = conDecisionesV1(await documentoV2Base())
  for (const payload of [payloadPara(datos), contingencia(datos)]) {
    const db = crearDb({ datos })
    await confirmar(db, payload)
    assert.equal(db.comprometido.documentos.length, 1)
    assert.deepEqual(db.comprometido.documentos[0].where, {
      id: DOCUMENTO_ID, estado: 'PENDIENTE', updated_at: UPDATED_AT, json_updated_at: JSON_UPDATED_AT,
    })
  }
})

test('un cambio concurrente de json_updated_at con updated_at igual produce conflicto y no escribe', async () => {
  const datos = conDecisionesV1(await documentoV2Base())
  for (const payload of [payloadPara(datos), contingencia(datos)]) {
    const db = crearDb({ datos, cambioConcurrente: { json_updated_at: new Date('2026-08-24T10:45:00.000Z') } })
    await assert.rejects(confirmar(db, payload), (error) => error.status === 409 && /modificado/.test(error.message))
    assert.equal(db.comprometido.documentos.length, 0)
  }
})

test('contrato del frontend sin cambios: el payload de confirmación no admite un token json_updated_at', async () => {
  const datos = conDecisionesV1(await documentoV2Base())
  const conToken = { ...payloadPara(datos), jsonUpdatedAt: JSON_UPDATED_AT.toISOString() }
  await assert.rejects(confirmar(crearDb({ datos }), conToken), (error) => error.status === 400)
})
