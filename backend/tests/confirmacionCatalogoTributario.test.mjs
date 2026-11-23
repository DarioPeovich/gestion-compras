import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  cambiarCorreccionConceptoBorrador,
  cambiarTributoLocalBorrador,
  construirPayloadReverificacionIntegral,
  registrarBorradorIntegral,
  registrarResultadoReverificacion,
} from '../../frontend/src/components/documentos/borradorIntegralEstado.js'
import {
  DUPLICADO_ESTADOS,
  MAESTRO_ARTICULO_PROVEEDOR_ESTADOS,
  construirPayloadConfirmacion,
  crearEstadoDuplicado,
  crearEstadoRevision,
} from '../../frontend/src/components/documentos/revisionDocumentoComprasState.js'
import {
  aceptarSugerenciaIntegral,
  construirClaveInsumosIntegral,
  construirPayloadInterpretacionIntegral,
} from '../../frontend/src/components/documentos/sugerenciaIntegralEstado.js'
import { crearDocumentosComprasController } from '../src/controllers/documentosCompras.controller.js'
import { tributosConfirmadosPortables } from '../src/domain/interpretacionFactura/aprendizaje.js'
import { CatalogoTributarioNoDisponibleError } from '../src/services/catalogoTributarioEmpresaService.js'
import { crearConfirmacionRevisionDocumentoComprasService } from '../src/services/confirmacionRevisionDocumentoComprasService.js'
import { estadoSalidaDocumentoCompras } from '../src/services/listoParaRegistrarDocumentoComprasService.js'
import { guardarMappingsTributariosLocales } from '../src/services/perfilInterpretacionFacturaLocalService.js'
import { crearRevisionDocumentoComprasService } from '../src/services/revisionDocumentoComprasService.js'
import {
  ACTUALIZADO_REVERIFICACION,
  DOC_REVERIFICACION as DOC,
  MAESTROS_REVERIFICACION,
  claveConceptoPie as CLAVE,
  crearDbReverificacion,
  documentoReverificacion,
  respuestaReverificacion,
} from './helpers/reverificacionIntegralFixtures.mjs'

// 4.3e — Al confirmar Review, cada TRIBUTO_SES que se persistiría se valida contra el catálogo actual
// de la empresa (cargado antes de abrir la transacción). Camino integral corregido por el operador;
// el camino manual está en confirmacionRevisionDocumentoComprasService.test.mjs.

const CATALOGO_A = { tributos: new Set([31, 32, 33]), roles: new Set([1, 2]) }

// Review reverificado hasta APLICABLE con selecciones del catálogo A y el IVA como información.
const reviewAplicado = async () => {
  const datos = await documentoReverificacion()
  let estado = crearEstadoRevision({
    datos,
    sugerencias: { tipo: { tipo: { id: 1, descripAbrev: 'FacCmp_A' } }, proveedor: { proveedor: { id: 7 } }, lineas: [] },
    propuestasEconomicas: [],
    reglasEconomicasProveedor: {},
  })
  estado.tipo.confirmado = true
  estado.proveedor.confirmado = true
  Object.assign(estado.lineas[1], {
    seleccionado: { articuloId: 301, codigoSes: '301', descripcion: 'Artículo 301' },
    confirmado: true,
    origenSeleccion: 'BUSQUEDA_MANUAL',
    maestroArticuloProveedor: {
      ...estado.lineas[1].maestroArticuloProveedor,
      estado: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO, proveedorId: 7, articuloId: 301,
      packCantidad: '1', packCompra: '1.000000', relacionExiste: true, esCombustible: false, // Pack Compra ya resuelto (UNIDADES = 1)
    },
  })
  const revision = crearRevisionDocumentoComprasService({
    empresaHabilitadaIA: () => false, empresaHabilitadaIAIntegral: () => true, registrarIA: () => {},
    cargarTiposIva: async () => [], preseleccionar: async () => [],
    interpretacionIntegral: { consultarIA: async () => ({ respuesta: respuestaReverificacion(), metadatos: {} }) },
    cargarCatalogoTributario: async () => CATALOGO_A,
  })
  const db = crearDbReverificacion(datos)
  const cliente = (respuesta) => { const copia = structuredClone(respuesta); delete copia.metadatos; return copia }
  const clave = construirClaveInsumosIntegral(estado, DOC)
  estado = registrarBorradorIntegral(estado, cliente(await revision.sugerirInterpretacionIntegral({
    db, id: DOC, payload: construirPayloadInterpretacionIntegral(estado), empresaId: 'e', usuarioId: 'u',
  })), clave, DOC)
  estado = ['C_TX_A', 'C_TX_B', 'C_TX_C'].reduce(
    (actual, logico, indice) => cambiarTributoLocalBorrador(actual, logico, { tributoSesId: 31 + indice, tributosRolesID: 2 }), estado,
  )
  estado = cambiarCorreccionConceptoBorrador(estado, CLAVE(5), { clasificacion: 'INFORMACION_ADICIONAL' })
  const reverificada = await revision.verificarInterpretacionIntegral({
    db, id: DOC, payload: construirPayloadReverificacionIntegral(estado), empresaId: 'e', windevApiUrl: 'http://windev.test/',
  })
  estado = registrarResultadoReverificacion(estado, cliente(reverificada), clave, DOC)
  assert.equal(estado.borradorIntegral.resultado.estado, 'APLICABLE_INTEGRAL')
  const aplicado = aceptarSugerenciaIntegral(estado, undefined, { documentoId: DOC })
  const payload = construirPayloadConfirmacion({
    documento: { updatedAt: ACTUALIZADO_REVERIFICACION.toISOString() },
    estado: aplicado,
    duplicado: crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO),
  })
  return { datos, payload }
}

// Transacción simulada: sólo compromete si termina bien; registra si llegó a abrirse.
const crearDbConfirmacion = (datos) => {
  const comprometido = { documentos: [], mappingsTributarios: [], mappingsArticulos: [] }
  const control = { transacciones: 0 }
  const maestros = MAESTROS_REVERIFICACION.map((m) => ({ ...m, descripcion: 'Artículo 301' }))
  return {
    comprometido,
    control,
    compras_articulos_cache: { findMany: async () => maestros },
    compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 1 }) },
    $transaction: async (callback) => {
      control.transacciones += 1
      const pendiente = { documentos: [], mappingsTributarios: [], mappingsArticulos: [] }
      const mapping = () => ({
        findFirst: async () => null,
        create: async ({ data }) => { pendiente.mappingsArticulos.push(data); return { id: 1n, ...data } },
        update: async ({ data }) => ({ id: 1n, ...data }),
      })
      const tx = {
        compras_documentos: {
          findUnique: async () => ({ id: DOC, estado: 'PENDIENTE', datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2', updated_at: ACTUALIZADO_REVERIFICACION }),
          updateMany: async (args) => { pendiente.documentos.push(args); return { count: 1 } },
        },
        compras_comprobantes_tipo: { findUnique: async () => ({ id: 1, descrip_abrev: 'FacCmp_A' }) },
        compras_proveedores: { findFirst: async () => ({ id: 7, cuit: '30715770810' }), update: async () => ({}) },
        compras_articulos_cache: { findMany: async () => maestros },
        compras_interpretacion_economica_proveedor: { findMany: async () => [] },
        compras_articulos_mapeo_codigo_proveedor: mapping(),
        compras_articulos_mapeo_descripcion_proveedor: mapping(),
        compras_tributos_mapeo_proveedor: {
          findUnique: async () => null,
          upsert: async (args) => { pendiente.mappingsTributarios.push(args.create); return args.create },
        },
        compras_comprobantes: { findFirst: async () => null },
        compras_remitos: { findUnique: async () => null },
      }
      const resultado = await callback(tx)
      for (const clave of Object.keys(comprometido)) comprometido[clave].push(...pendiente[clave])
      return resultado
    },
  }
}
const confirmar = async ({ datos, payload, catalogo }) => {
  const db = crearDbConfirmacion(datos)
  const consultas = []
  const promesa = crearConfirmacionRevisionDocumentoComprasService({
    ahora: () => new Date('2026-10-11T12:00:00.000Z'),
    cargarTiposIva: async () => [],
    cargarCatalogoTributario: async (args) => { consultas.push(args); return catalogo() },
    // El mapping tributario se aprende con la función real, dentro de la transacción de la confirmación.
    aprendizajePerfil: {
      aprender: async ({ tx, datos: datosFinales, proveedorId }) => guardarMappingsTributariosLocales({
        db: tx, proveedorId, tributos: tributosConfirmadosPortables(datosFinales).tributos,
      }),
    },
  }).confirmarRevision({ db, id: DOC, usuarioId: 'u-1', payload, windevApiUrl: 'http://windev.test/' })
  return { db, consultas, promesa }
}

test('camino integral: selecciones válidas se confirman y su mapping se aprende en la misma transacción', async () => {
  const { datos, payload } = await reviewAplicado()
  const { db, consultas, promesa } = await confirmar({ datos, payload, catalogo: () => CATALOGO_A })
  const resultado = await promesa
  assert.equal(resultado.documento.listoParaRegistrar, true)
  assert.deepEqual(consultas, [{ windevApiUrl: 'http://windev.test/' }], 'una consulta, con la URL de la empresa')
  assert.equal(db.comprometido.documentos.length, 1)
  assert.deepEqual(db.comprometido.mappingsTributarios.map((m) => [m.tributo_logico, m.tributos_subtabla_id, m.tributos_roles_id]),
    [['C_TX_A', 31, 2], ['C_TX_B', 32, 2], ['C_TX_C', 33, 2]])
  // 4.3h — Contrato de salida: RESUELTO está listo para registrar; «completar en ingreso» es exclusivo
  // de CONTINGENCIA (la combinación inversa se fija en contingenciaReview.test.mjs).
  const persistido = db.comprometido.documentos[0].data.datos_json
  assert.equal(persistido.resultadoRevision.estado, 'RESUELTO')
  assert.deepEqual(estadoSalidaDocumentoCompras({ jsonSchemaVersion: 'compras_documento_v2', datos: persistido }),
    { listoParaRegistrar: true, listoParaCompletarEnIngreso: false })
  assert.deepEqual([resultado.documento.listoParaRegistrar, resultado.documento.listoParaCompletarEnIngreso], [true, false])
})

test('el catálogo cambió después de reverificar: la confirmación se rechaza sin escribir ni abrir la transacción', async () => {
  const { datos, payload } = await reviewAplicado()
  const casos = [
    [() => ({ tributos: new Set([31, 32]), roles: new Set([1, 2]) }), 400, /no existe en el catálogo de tributos/],
    [() => ({ tributos: new Set([31, 32, 33]), roles: new Set([1]) }), 400, /rol que no existe en el catálogo/],
    [() => { throw new CatalogoTributarioNoDisponibleError() }, 503, /catálogo tributario/],
  ]
  for (const [catalogo, status, motivo] of casos) {
    const { db, promesa } = await confirmar({ datos, payload, catalogo })
    await assert.rejects(promesa, (error) => error.status === status && motivo.test(error.message))
    assert.equal(db.control.transacciones, 0, 'ninguna escritura: la transacción no se abre')
    assert.deepEqual(db.comprometido, { documentos: [], mappingsTributarios: [], mappingsArticulos: [] })
  }
})

test('el controlador responde 503 comprensible si el catálogo no está disponible', async () => {
  const salida = {}
  const res = { status: (codigo) => { salida.status = codigo; return res }, json: (cuerpo) => { salida.cuerpo = cuerpo; return res } }
  await crearDocumentosComprasController({
    confirmacionService: { confirmarRevision: async () => { throw new CatalogoTributarioNoDisponibleError() } },
  }).confirmarRevision({ prismaEmpresa: {}, params: { id: DOC }, body: {}, auth: { usuarioId: 'u' }, contextoEmpresa: { windevApiUrl: null } },
    res, () => assert.fail('no debe llegar al manejador general'))
  assert.equal(salida.status, 503)
  assert.match(salida.cuerpo.error, /catálogo tributario/)
})

test('la validación usa sólo IDs del catálogo: ningún nombre, texto ni proveedor decide', async () => {
  const fuente = await readFile(new URL('../src/services/confirmacionRevisionDocumentoComprasService.js', import.meta.url), 'utf8')
  const inicio = fuente.indexOf('const validarTributosSesContraCatalogo')
  assert.ok(inicio >= 0)
  const bloque = fuente.slice(inicio, fuente.indexOf('\n}\n', inicio))
  assert.match(bloque, /catalogo\.tributos\.has\(resolucion\.tributoSesId\)/)
  assert.doesNotMatch(bloque, /nombre|descripcion|etiqueta|codigoObservado|proveedor/i)
})
