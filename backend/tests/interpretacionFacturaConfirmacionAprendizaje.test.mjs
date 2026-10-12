import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { crearConfirmacionRevisionDocumentoComprasService } from '../src/services/confirmacionRevisionDocumentoComprasService.js'
import { crearAprendizajePerfilInterpretacionFactura } from '../src/services/perfilInterpretacionFacturaLocalService.js'
import { crearGrupoDescuentos } from '../src/utils/descuentosComercialesAbsorbidos.js'

// Integración del aprendizaje con la confirmación de Review: momento, transacción y política.
const DOCUMENTO_ID = '33333333-3333-4333-8333-333333333333'
const USUARIO_ID = '22222222-2222-4222-8222-222222222222'
const UPDATED_AT = new Date('2026-08-24T10:00:00.000Z')
const FECHA = new Date('2026-08-24T11:00:00.000Z')
const REGLA_PROVEEDOR = {
  version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_SES' }],
}

const facturaV2 = async () => {
  const datos = JSON.parse(await readFile(new URL('./fixtures/comprasDocumentoV1.factura.json', import.meta.url), 'utf8'))
  datos.schemaVersion = 'compras_documento_v2'
  datos.estructuraColumnasEconomicas = [{
    ordenColumna: 4, encabezadoGrupoObservado: null, encabezadoObservado: 'P.UNIT',
    semantica: 'PRECIO_UNITARIO_LISTA', clasificacionSemantica: 'DIRECTA', fundamento: null,
  }]
  for (const linea of datos.lineas) {
    linea.extraido.importeTotalLinea = null
    linea.extraido.valoresEconomicosObservados = [{
      ordenColumna: 4, valorObservado: linea.extraido.precioUnitarioLista, valorDecimal: linea.extraido.precioUnitarioLista,
    }]
  }
  return datos
}

const cantidad = (valor = '1.000000') => ({
  estado: 'CONFIRMADA', cantidadSesPropuesta: valor, cantidadSesConfirmada: valor, origen: 'EVALUADOR', motivo: null,
})
const payloadPara = (datos, articulos = [[1, 101], [2, 202]]) => ({
  updatedAt: UPDATED_AT.toISOString(),
  datos: structuredClone(datos),
  tipoConfirmado: { tipoId: 1, codigoSes: 'FacCmp_A' },
  proveedorConfirmado: { proveedorId: 7 },
  articulosConfirmados: articulos.map(([numeroLinea, articuloId]) => ({
    numeroLinea, articuloId, origenSeleccion: 'BUSQUEDA_MANUAL', reemplazoMappingAceptado: false, resolucionCantidad: cantidad(),
  })),
})

const repositorioMapping = () => ({
  findFirst: async () => null,
  create: async ({ data }) => ({ id: 1n, ...data }),
  update: async ({ data }) => ({ id: 1n, ...data }),
})

// Prisma de prueba con transacción que sólo "compromete" las escrituras si el callback termina bien.
const crearDb = ({ datos, updateCount = 1 }) => {
  const comprometido = { documentos: [] }
  const crearTx = (pendiente) => ({
    compras_documentos: {
      findUnique: async () => ({
        id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: structuredClone(datos),
        json_schema_version: 'compras_documento_v2', updated_at: UPDATED_AT,
      }),
      updateMany: async (args) => {
        pendiente.documentos.push(args)
        return { count: updateCount }
      },
    },
    compras_comprobantes_tipo: { findUnique: async () => ({ id: 1, descrip_abrev: 'FacCmp_A' }) },
    compras_proveedores: { findFirst: async () => ({ id: 7, cuit: '30111111118' }), update: async () => ({}) },
    compras_articulos_cache: {
      findMany: async ({ where }) => [
        { hfsql_articulos_id: 101, descripcion: 'Articulo uno' },
        { hfsql_articulos_id: 202, descripcion: 'Articulo dos' },
      ].filter((item) => where.hfsql_articulos_id.in.includes(item.hfsql_articulos_id)),
    },
    compras_interpretacion_economica_proveedor: {
      findMany: async () => [{ destino: 'PRECIO_COSTO', definicion_json: REGLA_PROVEEDOR }],
    },
    compras_articulos_mapeo_codigo_proveedor: repositorioMapping(),
    compras_articulos_mapeo_descripcion_proveedor: repositorioMapping(),
    compras_comprobantes: { findFirst: async () => null },
    compras_remitos: { findUnique: async () => null },
  })
  const db = {
    comprometido,
    ...crearTx({ documentos: [] }),
    $transaction: async (callback) => {
      const pendiente = { documentos: [] }
      const tx = crearTx(pendiente)
      db.ultimaTx = tx
      const resultado = await callback(tx)
      comprometido.documentos.push(...pendiente.documentos)
      return resultado
    },
  }
  return db
}

const espia = (implementacion = async () => ({ estado: 'NO_APRENDIBLE', motivos: [] })) => {
  const llamadas = []
  return { llamadas, aprender: async (args) => { llamadas.push(args); return implementacion(args) } }
}
const confirmar = (db, payload, aprendizajePerfil) => crearConfirmacionRevisionDocumentoComprasService({
  ahora: () => FECHA, aprendizajePerfil,
}).confirmarRevision({ db, id: DOCUMENTO_ID, usuarioId: USUARIO_ID, payload })

test('el aprendizaje ocurre una vez, tras confirmar, dentro de la transacción y con las reglas efectivas', async () => {
  const datos = await facturaV2()
  const db = crearDb({ datos })
  const aprendizaje = espia()
  const resultado = await confirmar(db, payloadPara(datos), aprendizaje)
  assert.equal(aprendizaje.llamadas.length, 1)
  const [args] = aprendizaje.llamadas
  assert.equal(args.tx, db.ultimaTx, 'usa la transacción de la confirmación')
  assert.notEqual(args.tx, db)
  assert.deepEqual(args.datos, db.comprometido.documentos[0].data.datos_json, 'aprende del documento final persistido')
  assert.deepEqual(args.datos, resultado.datos)
  assert.deepEqual(args.reglasEconomicas, { PRECIO_COSTO: REGLA_PROVEEDOR }, 'regla efectiva proveniente del proveedor')
  assert.equal(args.jsonSchemaVersion, 'compras_documento_v2')
  assert.equal(args.proveedorId, 7)
  assert.equal(args.cuitProveedor, '30111111118')
  assert.equal(args.documentoId, DOCUMENTO_ID)
  assert.equal(args.usuarioId, USUARIO_ID)
  assert.equal(args.fecha, FECHA)
  // El resultado interno del aprendizaje no se agrega a la respuesta de la confirmación.
  assert.equal(Object.hasOwn(resultado, 'aprendizaje'), false)
})

test('una regla documental transitoria se compone sobre la del proveedor antes de aprender', async () => {
  const datos = await facturaV2()
  const transitoria = { IMP_INTERNO: { version: 1, tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitud: 'UNITARIO_DOCUMENTAL' } }
  const aprendizaje = espia()
  await confirmar(crearDb({ datos }), { ...payloadPara(datos), reglasEconomicasTransitorias: transitoria }, aprendizaje)
  assert.deepEqual(aprendizaje.llamadas[0].reglasEconomicas, { PRECIO_COSTO: REGLA_PROVEEDOR, ...transitoria })
})

test('un fallo antes de confirmar no aprende ni escribe', async () => {
  const datos = await facturaV2()
  const conflicto = crearDb({ datos, updateCount: 0 })
  const aprendizaje = espia()
  await assert.rejects(confirmar(conflicto, payloadPara(datos), aprendizaje), (e) => e.status === 409)
  const invalido = crearDb({ datos })
  await assert.rejects(confirmar(invalido, payloadPara(datos, [[1, 101]]), aprendizaje))
  assert.equal(aprendizaje.llamadas.length, 0)
  assert.deepEqual(conflicto.comprometido.documentos, [])
  assert.deepEqual(invalido.comprometido.documentos, [])
})

test('un error de persistencia del perfil revierte la confirmación completa', async () => {
  const datos = await facturaV2()
  const db = crearDb({ datos })
  const aprendizaje = espia(async () => { throw new Error('fallo de escritura del perfil') })
  await assert.rejects(confirmar(db, payloadPara(datos), aprendizaje), /fallo de escritura del perfil/)
  assert.deepEqual(db.comprometido.documentos, [], 'el documento no queda confirmado')
})

test('una revisión no aprendible se confirma igualmente con el aprendizaje real', async () => {
  const datos = await facturaV2()
  const db = crearDb({ datos })
  const eventos = []
  const aprendizaje = crearAprendizajePerfilInterpretacionFactura({ registrar: (evento) => eventos.push(evento) })
  const resultado = await confirmar(db, payloadPara(datos), aprendizaje)
  assert.equal(resultado.documento.estado, 'PENDIENTE')
  assert.equal(db.comprometido.documentos.length, 1)
  assert.equal(eventos.length, 1)
  assert.equal(eventos[0].estado, 'NO_APRENDIBLE')
  // Sin la tabla de perfiles en la transacción de prueba: no hubo ningún intento de escritura.
  assert.equal(Object.hasOwn(db.ultimaTx, 'compras_perfil_interpretacion_factura'), false)
})

test('una agrupación propuesta por un perfil se persiste como decisión del operador', async () => {
  const datos = await facturaV2()
  datos.lineas[0].extraido.netoLinea = '80750.00'
  const descuento = datos.lineas[1]
  descuento.tipoLinea = 'CONCEPTO'
  descuento.resolucionArticulo = {
    estado: 'NO_APLICA', articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null,
  }
  Object.assign(descuento.extraido, {
    descripcion: 'DESCUENTO', cantidad: null, precioUnitarioLista: null, descuentoPorcentaje: null, descuentoImporte: null,
    precioUnitarioFinal: null, netoLinea: '-1000.00', ivaAlicuota: '21.00', ivaImporte: null, importeTotalLinea: null,
    tributosExtraidos: [], valoresEconomicosObservados: [{ ordenColumna: 4, valorObservado: null, valorDecimal: null }],
  })
  const conPropuesta = {
    ...datos,
    interpretacionDescuentosConfirmada: { version: 1, grupos: [crearGrupoDescuentos(datos, 1, [2], 'PERFIL')] },
  }
  const db = crearDb({ datos })
  const resultado = await confirmar(db, payloadPara(conPropuesta, [[1, 101]]), espia())
  const persistida = db.comprometido.documentos[0].data.datos_json.interpretacionDescuentosConfirmada
  assert.equal(persistida.grupos[0].origen, 'OPERADOR')
  assert.equal(resultado.datos.interpretacionDescuentosConfirmada.grupos[0].origen, 'OPERADOR')
  assert.doesNotMatch(JSON.stringify(db.comprometido.documentos), /"PERFIL"/)
})
