import assert from 'node:assert/strict'
import test from 'node:test'

import { escrituraPieV2Habilitada } from '../src/config/pieV2Config.js'
import { construirEntradaPieV2 } from '../src/domain/interpretacionPie/entrada/entradaPieV2.js'
import { ERRORES_PIE_V2, PieV2Error } from '../src/domain/interpretacionPie/erroresPieV2.js'
import { prepararObservacionesPieV2 } from '../src/domain/interpretacionPie/observacionesPieV2.js'
import {
  confirmarVigentePieV2,
  reconstruirDecisionesPieV2,
  superarVigentePieV2,
  validarInterpretacionPieV2Persistida,
} from '../src/domain/interpretacionPie/persistenciaPieV2.js'
import { verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { CatalogoTributarioNoDisponibleError } from '../src/services/catalogoTributarioEmpresaService.js'
import { confirmarInterpretacionPieV2 } from '../src/services/confirmacionPieV2Service.js'
import { crearConfirmacionRevisionDocumentoComprasService } from '../src/services/confirmacionRevisionDocumentoComprasService.js'
import { crearAprendizajePerfilInterpretacionFactura } from '../src/services/perfilInterpretacionFacturaLocalService.js'
import { crearRevisionDocumentoComprasService } from '../src/services/revisionDocumentoComprasService.js'
import { validarDocumentoCompras } from '../src/utils/documentoComprasValidator.js'
import { crearRepoMappingTributario, crearRepoPerfiles } from './helpers/repositoriosPerfilEnMemoria.mjs'
import { FECHA_1, FECHA_2, NATURALEZA, USUARIO, bloqueVigente, documentoV2Base, resultadoConfirmable } from './helpers/pieV2Persistido.mjs'

// R2 — confirmación del pie v2 del lado del servidor, detrás de la bandera por empresa. Documentos y
// configuraciones SINTÉTICOS (ningún proveedor real). La base simulada sólo compromete las escrituras de
// una transacción que termina bien, y su escritura evalúa el `where` contra la fila guardada.

const DOCUMENTO_ID = '77777777-7777-4777-8777-777777777777'
const EMPRESA = '55555555-5555-4555-8555-555555555555'
const OTRA_EMPRESA = '66666666-6666-4666-8666-666666666666'
const UPDATED_AT = new Date('2026-10-16T09:00:00.000Z')
const JSON_UPDATED_AT = new Date('2026-10-16T09:30:00.000Z')
const AHORA = new Date('2026-10-17T12:00:00.000Z')

const IIBB_BA = Object.freeze({ clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-B' })
const IMPUESTO_INTERNO = Object.freeze({ clase: 'IMPUESTO_INTERNO', impuesto: null, jurisdiccion: null })
const IDENTIDAD_IIBB = Object.freeze({
  id: 9, clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-B', tributo_ses_id: 55, tributos_roles_id: 2, activo: true,
  updated_at: new Date('2026-10-01T00:00:00.000Z'),
})
const DESTINO_IMP_INTERNO = Object.freeze({
  id: 3, destino: 'IMP_INTERNO', tributo_ses_id: 77, tributos_roles_id: 1, updated_at: new Date('2026-10-02T00:00:00.000Z'),
})
const CATALOGO = () => ({ tributos: new Set([55, 56, 77]), roles: new Set([1, 2]) })
const REGLA_PROVEEDOR = { version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_SES' }] }
const ARTICULOS = [
  { hfsql_articulos_id: 101, descripcion: 'Articulo uno', imp_interno_monto: '0.000000', alicuota_iva: '21.00' },
  { hfsql_articulos_id: 202, descripcion: 'Articulo dos', imp_interno_monto: '0.000000', alicuota_iva: '21.00' },
]
const SEMANTICAS = { Código: 'CODIGO', Descripción: 'DESCRIPCION', Cant: 'CANTIDAD', 'P.UNIT': 'PRECIO_UNITARIO_LISTA', Importe: 'NETO_LINEA' }

// ── Documentos sintéticos ──
const documentoBase = async () => ({
  ...(await documentoV2Base()),
  verificacionDocumental: { confirmada: true },
  interpretacionColumnasDetalleConfirmada: {
    version: 1, columnas: Object.keys(SEMANTICAS).map((encabezado, indice) => ({ ordenColumna: indice + 1, semantica: SEMANTICAS[encabezado] })),
  },
})
// Un tributo global impreso en el pie (y, con `legacy`, su proyección en tributosGlobalesExtraidos).
const documentoConTributo = async ({ etiqueta = 'PERC IIBB', legacy = true } = {}) => {
  const datos = await documentoBase()
  const [subtotal, iva] = datos.conceptosPieObservados
  datos.conceptosPieObservados = [
    subtotal, iva,
    { orden: 3, etiquetaObservada: etiqueta, valorObservado: '1.000,00', valorDecimal: '1000.00', semantica: null },
    { orden: 4, etiquetaObservada: 'TOTAL', valorObservado: '122.907,50', valorDecimal: '122907.50', semantica: 'TOTAL_COMPROBANTE' },
  ]
  datos.totalesExtraidos = { ...datos.totalesExtraidos, total: '122907.50' }
  datos.tributosGlobalesExtraidos = legacy
    ? [{ codigoObservado: null, descripcionObservada: etiqueta, baseImponible: null, alicuota: null, importe: '1000.00' }]
    : []
  return datos
}
// Decisión v1 del pie observado (camino v1 y huella de referencia).
const pieObservadoV1 = (datos) => ({
  version: 1,
  conceptos: datos.conceptosPieObservados.filter(({ semantica }) => semantica != null).map(({ orden, etiquetaObservada, semantica }) => ({
    orden, etiquetaObservada, clasificacion: 'ESTRUCTURAL', conceptoEstructural: semantica, claveConcepto: `ESTRUCTURAL:${semantica}`,
  })),
})

// ── Decisiones del operador (contrato v2) ──
const DECISION = Object.freeze({ rol: 'COMPONENTE', concepto: null, incluye: [], alicuotaIva: null, identidadTributaria: null, operacion: null })
const POR_ETIQUETA = Object.freeze({
  SUBTOTAL: { concepto: 'NETO_GRAVADO' },
  'IVA 21%': { concepto: 'IVA', alicuotaIva: '21.000000' },
  'PERC IIBB': { concepto: 'TRIBUTO', identidadTributaria: IIBB_BA },
  'IMP INT': { concepto: 'TRIBUTO', identidadTributaria: IMPUESTO_INTERNO },
  TOTAL: { rol: 'TOTAL', concepto: 'TOTAL_COMPROBANTE' },
})
const observaciones = (datos) => prepararObservacionesPieV2(datos.conceptosPieObservados).observaciones
const idDe = (datos, etiqueta) => observaciones(datos).find(({ etiquetaImpresa }) => etiquetaImpresa === etiqueta).id
const decisionesPara = (datos) => observaciones(datos).map(({ id, etiquetaImpresa }) => ({
  id, decision: structuredClone({ ...DECISION, ...POR_ETIQUETA[etiquetaImpresa] }),
}))

// ── Base de datos simulada ──
const crearDb = ({
  datos, identidades = [IDENTIDAD_IIBB], destinos = [DESTINO_IMP_INTERNO], perfiles = [], mappingsTributarios = [],
  alAbrirTransaccion = null, cambioDocumento = null,
}) => {
  const estado = {
    fila: { id: DOCUMENTO_ID, estado: 'PENDIENTE', updated_at: UPDATED_AT, json_updated_at: JSON_UPDATED_AT },
    identidades: structuredClone(identidades),
    destinos: structuredClone(destinos),
    perfiles: structuredClone(perfiles),
    mappingsTributarios: structuredClone(mappingsTributarios),
  }
  const comprometido = { documentos: [], mappingsArticulo: [], proveedores: [], upsertsMappingTributario: 0, upsertsPerfil: 0 }
  const registro = { transacciones: 0, consultasConfiguracion: [] }
  const db = {
    estado,
    comprometido,
    registro,
    compras_articulos_cache: { findMany: async ({ where }) => ARTICULOS.filter((item) => where.hfsql_articulos_id.in.includes(item.hfsql_articulos_id)) },
    compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 1 }) },
    compras_tributos_identidad_empresa: {
      findMany: async ({ where }) => structuredClone(estado.identidades.filter((fila) => where?.activo !== true || fila.activo === true)),
    },
    compras_tributos_destino_empresa: { findMany: async () => structuredClone(estado.destinos) },
    $transaction: async (callback) => {
      registro.transacciones += 1
      // Otro proceso cambia la configuración después de la lectura previa a la transacción.
      if (alAbrirTransaccion) alAbrirTransaccion(estado)
      const pendiente = { documentos: [], mappingsArticulo: [], proveedores: [] }
      const perfilesCopia = structuredClone(estado.perfiles)
      const mappingsCopia = structuredClone(estado.mappingsTributarios)
      const repoPerfiles = crearRepoPerfiles(perfilesCopia)
      const repoMappings = crearRepoMappingTributario(mappingsCopia)
      const repoMappingArticulo = () => ({
        findFirst: async () => null,
        create: async ({ data }) => { pendiente.mappingsArticulo.push(data); return data },
        update: async ({ data }) => { pendiente.mappingsArticulo.push(data); return data },
      })
      const tx = {
        compras_documentos: {
          findUnique: async () => {
            const leida = { ...estado.fila, datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2' }
            if (cambioDocumento) Object.assign(estado.fila, cambioDocumento)
            return leida
          },
          updateMany: async (args) => {
            const coincide = Object.entries(args.where).every(([clave, valor]) => (
              valor instanceof Date ? estado.fila[clave]?.getTime() === valor.getTime() : estado.fila[clave] === valor
            ))
            if (!coincide) return { count: 0 }
            pendiente.documentos.push(structuredClone(args))
            return { count: 1 }
          },
        },
        compras_comprobantes_tipo: { findUnique: async () => ({ id: 1, descrip_abrev: 'FacCmp_A' }) },
        compras_proveedores: {
          findFirst: async () => ({ id: 7, cuit: '30715770810' }),
          update: async (args) => { pendiente.proveedores.push(args); return {} },
        },
        compras_articulos_cache: db.compras_articulos_cache,
        compras_interpretacion_economica_proveedor: { findMany: async () => [{ destino: 'PRECIO_COSTO', definicion_json: REGLA_PROVEEDOR }] },
        compras_articulos_mapeo_codigo_proveedor: repoMappingArticulo(),
        compras_articulos_mapeo_descripcion_proveedor: repoMappingArticulo(),
        compras_comprobantes: { findFirst: async () => null },
        compras_remitos: { findUnique: async () => null },
        compras_perfil_interpretacion_factura: repoPerfiles,
        compras_tributos_mapeo_proveedor: repoMappings,
        // Revalidación de configuración (FOR SHARE).
        $queryRaw: async (strings, ...valores) => {
          const sql = strings.join('?')
          registro.consultasConfiguracion.push(sql)
          assert.match(sql, /FOR SHARE/)
          const [id] = valores
          if (sql.includes('compras_tributos_identidad_empresa')) return structuredClone(estado.identidades.filter((fila) => fila.id === id))
          if (sql.includes('compras_tributos_destino_empresa')) return structuredClone(estado.destinos.filter((fila) => fila.id === id))
          throw new Error(`consulta inesperada: ${sql}`)
        },
      }
      const resultado = await callback(tx)
      comprometido.documentos.push(...pendiente.documentos)
      comprometido.mappingsArticulo.push(...pendiente.mappingsArticulo)
      comprometido.proveedores.push(...pendiente.proveedores)
      comprometido.upsertsMappingTributario += repoMappings.llamadas.length
      comprometido.upsertsPerfil += repoPerfiles.llamadas.length
      estado.perfiles = perfilesCopia
      estado.mappingsTributarios = mappingsCopia
      return resultado
    },
  }
  return db
}
const sinEscrituras = (db) => {
  assert.deepEqual(db.comprometido.documentos, [])
  assert.deepEqual(db.comprometido.mappingsArticulo, [])
  assert.deepEqual(db.comprometido.proveedores, [])
  assert.equal(db.comprometido.upsertsMappingTributario, 0)
  assert.equal(db.comprometido.upsertsPerfil, 0)
}
const persistido = (db) => db.comprometido.documentos[0].data.datos_json

// ── Servicio con la bandera evaluada por la configuración real ──
const registroAprendizaje = []
const ENTORNO_HABILITADO = Object.freeze({ SES_PIE_V2_EMPRESAS_HABILITADAS: EMPRESA })
const servicio = ({ entorno = ENTORNO_HABILITADO, cargarCatalogoTributario = async () => CATALOGO() } = {}) => (
  crearConfirmacionRevisionDocumentoComprasService({
    ahora: () => AHORA,
    aprendizajePerfil: crearAprendizajePerfilInterpretacionFactura({ registrar: (evento) => registroAprendizaje.push(evento) }),
    cargarCatalogoTributario,
    escrituraPieV2: (empresaId) => escrituraPieV2Habilitada(empresaId, entorno),
  })
)
const confirmar = (db, payload, opciones = {}) => servicio(opciones)
  .confirmarRevision({ db, id: DOCUMENTO_ID, usuarioId: USUARIO, payload, empresaId: Object.hasOwn(opciones, 'empresaId') ? opciones.empresaId : EMPRESA })

const sinBloque = (datos) => {
  const copia = structuredClone(datos)
  delete copia.interpretacionPieV2
  return copia
}
const payloadV1 = (datos, extra = {}) => ({
  updatedAt: UPDATED_AT.toISOString(),
  datos: sinBloque(datos),
  tipoConfirmado: { tipoId: 1, codigoSes: 'FacCmp_A' },
  proveedorConfirmado: { proveedorId: 7 },
  resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null },
  articulosConfirmados: [[1, 101], [2, 202]].map(([numeroLinea, articuloId]) => ({
    numeroLinea, articuloId, origenSeleccion: 'BUSQUEDA_MANUAL', reemplazoMappingAceptado: false, esCombustible: false,
    resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000', cantidadSesConfirmada: '1.000000', origen: 'EVALUADOR', motivo: null },
  })),
  ...extra,
})

// Huella de referencia, derivada en forma INDEPENDIENTE del camino v2: los renglones de una confirmación
// v1 del documento base (la economía final no depende del pie) con la evidencia del pie del documento,
// por P2 y P1 con la versión de datos leída.
let renglonesV1 = null
const datosConfirmadosV1 = async () => {
  if (renglonesV1 == null) {
    const base = { ...(await documentoBase()), interpretacionPieObservadoConfirmada: pieObservadoV1(await documentoBase()) }
    const db = crearDb({ datos: base })
    await confirmar(db, payloadV1(base))
    renglonesV1 = persistido(db)
  }
  return structuredClone(renglonesV1)
}
const huellaEsperada = async (datos) => {
  const confirmados = await datosConfirmadosV1()
  for (const campo of ['conceptosPieObservados', 'totalesExtraidos', 'ivaExtraido', 'tributosGlobalesExtraidos', 'verificacionDocumental']) {
    confirmados[campo] = structuredClone(datos[campo])
  }
  const { entrada } = construirEntradaPieV2({
    datos: confirmados,
    maestros: ARTICULOS.map(({ hfsql_articulos_id: articuloId, alicuota_iva: alicuotaIva }) => ({ articuloId, alicuotaIva })),
    catalogoTributario: { tributos: [], roles: [] },
    contexto: { documentoId: DOCUMENTO_ID, versionDatos: JSON_UPDATED_AT.toISOString() },
  })
  return verificarPieV2(entrada).huellaInsumos
}
const solicitudPara = async (datos, { decisiones = decisionesPara(datos), resoluciones = [], huella = null } = {}) => ({
  huellaInsumos: huella ?? await huellaEsperada(datos),
  decisiones,
  resolucionesTributariasOperador: resoluciones,
})
const payloadV2 = async (datos, opciones = {}) => payloadV1(datos, { pieV2: await solicitudPara(datos, opciones) })

const rechazoPieV2 = async (promesa, codigo) => {
  try {
    await promesa
  } catch (error) {
    assert.ok(error instanceof PieV2Error, `se esperaba PieV2Error y llegó ${error?.name}: ${error?.message}`)
    assert.equal(error.code, codigo)
    assert.equal(error.status, ERRORES_PIE_V2[codigo].status)
    assert.equal(error.message, ERRORES_PIE_V2[codigo].mensaje)
    return error
  }
  assert.fail(`se esperaba ${codigo}`)
}

// ═══ A. Bandera ═══

test('A. sin la empresa habilitada, pieV2 devuelve 403 PIE_V2_NO_HABILITADO sin escribir ni aprender', async () => {
  const datos = await documentoBase()
  const payload = await payloadV2(datos)
  for (const opciones of [{ entorno: {} }, { entorno: { SES_PIE_V2_EMPRESAS_HABILITADAS: '' } },
    { entorno: { SES_PIE_V2_EMPRESAS_HABILITADAS: 'no-uuid' } }, { entorno: { SES_PIE_V2_EMPRESAS_HABILITADAS: EMPRESA + ',x' } },
    { empresaId: OTRA_EMPRESA }, { empresaId: null }]) {
    const db = crearDb({ datos })
    await rechazoPieV2(confirmar(db, payload, opciones), 'PIE_V2_NO_HABILITADO')
    assert.equal(db.registro.transacciones, 0, 'nunca abre la transacción')
    sinEscrituras(db)
  }
  // También con un pieV2 malformado: la bandera se evalúa primero y nunca se degrada a v1.
  const db = crearDb({ datos })
  await rechazoPieV2(confirmar(db, payloadV1(datos, { pieV2: { basura: true } }), { entorno: {} }), 'PIE_V2_NO_HABILITADO')
  sinEscrituras(db)
})

test('A. sin payload pieV2 la confirmación v1 funciona igual (también con la empresa habilitada)', async () => {
  const datos = { ...(await documentoBase()), interpretacionPieObservadoConfirmada: pieObservadoV1(await documentoBase()) }
  for (const entorno of [{}, ENTORNO_HABILITADO]) {
    const db = crearDb({ datos })
    const resultado = await confirmar(db, payloadV1(datos), { entorno })
    assert.equal(db.comprometido.documentos.length, 1)
    assert.equal(Object.hasOwn(persistido(db), 'interpretacionPieV2'), false)
    assert.deepEqual(persistido(db).interpretacionPieObservadoConfirmada, datos.interpretacionPieObservadoConfirmada)
    assert.deepEqual(persistido(db).resolucionesPieFactura, datos.resolucionesPieFactura)
    assert.equal(resultado.documento.listoParaRegistrar, true)
    assert.equal(db.registro.consultasConfiguracion.length, 0)
  }
})

// ═══ B. Contrato ═══

test('B. forma válida: la solicitud exacta se acepta', async () => {
  const datos = await documentoBase()
  const db = crearDb({ datos })
  await confirmar(db, await payloadV2(datos))
  assert.equal(db.comprometido.documentos.length, 1)
})

test('B. claves adicionales en cada nivel, origen/explicación e IDs inválidos → 400 PIE_V2_SOLICITUD_INVALIDA', async () => {
  const datos = await documentoBase()
  const valida = await solicitudPara(datos, { resoluciones: [{ id: idDe(datos, 'SUBTOTAL'), tributoSesId: 55, tributosRolesID: 2 }] })
  const variantes = [
    (s) => { s.extra = 1 },
    (s) => { delete s.huellaInsumos },
    (s) => { s.decisiones[0].extra = 1 },
    (s) => { s.decisiones[0].decision.extra = 1 },
    (s) => { s.decisiones[0].decision.origen = 'OPERADOR' },
    (s) => { s.decisiones[0].decision.origen = 'IA' },
    (s) => { s.decisiones[0].decision.explicacion = 'texto de la IA' },
    (s) => { s.resolucionesTributariasOperador[0].extra = 1 },
    (s) => { s.decisiones[0].id = 'obs:NO-HEX' },
    (s) => { s.decisiones[0].id = 'linea-1' },
    (s) => { s.resolucionesTributariasOperador[0].id = 'obs:123' },
    (s) => { s.resolucionesTributariasOperador[0].tributoSesId = 0 },
    (s) => { s.resolucionesTributariasOperador[0].tributosRolesID = -2 },
    (s) => { s.resolucionesTributariasOperador[0].tributoSesId = 1.5 },
    (s) => { s.resolucionesTributariasOperador[0].tributoSesId = '55' },
    (s) => { s.huellaInsumos = 'A'.repeat(64) },
    (s) => { s.huellaInsumos = 'abc' },
    (s) => { s.decisiones = {} },
    (s) => { s.decisiones[0].decision.rol = 'INVENTADO' },
  ]
  for (const variar of variantes) {
    const solicitud = structuredClone(valida)
    variar(solicitud)
    const db = crearDb({ datos })
    await rechazoPieV2(confirmar(db, payloadV1(datos, { pieV2: solicitud })), 'PIE_V2_SOLICITUD_INVALIDA')
    sinEscrituras(db)
  }
  for (const pieV2 of [null, [], 'x']) {
    await rechazoPieV2(confirmar(crearDb({ datos }), payloadV1(datos, { pieV2 })), 'PIE_V2_SOLICITUD_INVALIDA')
  }
})

test('B. pieV2 con salida CONTINGENCIA → 400 PIE_V2_CONTINGENCIA_NO_PERMITIDA', async () => {
  const datos = await documentoBase()
  const db = crearDb({ datos })
  const payload = payloadV1(datos, {
    pieV2: await solicitudPara(datos), salidaRevision: { estado: 'CONTINGENCIA', motivosContingencia: ['DECISION_OPERADOR'] },
  })
  await rechazoPieV2(confirmar(db, payload), 'PIE_V2_CONTINGENCIA_NO_PERMITIDA')
  sinEscrituras(db)
})

test('B. datos.interpretacionPieV2 enviado por el cliente se rechaza siempre en v2, aun idéntico al persistido', async () => {
  const persistidoVigente = { ...(await documentoBase()), interpretacionPieV2: bloqueVigente() }
  for (const bloque of [persistidoVigente.interpretacionPieV2, null, { version: 1, vigente: null, superados: [] }]) {
    const payload = await payloadV2(persistidoVigente)
    payload.datos.interpretacionPieV2 = structuredClone(bloque)
    const db = crearDb({ datos: persistidoVigente })
    await rechazoPieV2(confirmar(db, payload), 'PIE_V2_BLOQUE_CLIENTE_NO_PERMITIDO')
    sinEscrituras(db)
  }
  // Sin bloque persistido, el cliente tampoco puede crearlo.
  const datos = await documentoBase()
  const payload = await payloadV2(datos)
  payload.datos.interpretacionPieV2 = bloqueVigente()
  await rechazoPieV2(confirmar(crearDb({ datos }), payload), 'PIE_V2_BLOQUE_CLIENTE_NO_PERMITIDO')
})

test('B. naturaleza del neto fabricada o modificada en datos → PIE_V2_BLOQUE_CLIENTE_NO_PERMITIDO', async () => {
  const base = await documentoBase()
  const conNaturaleza = { ...base, lineas: base.lineas.map((linea, indice) => (indice === 0 ? { ...linea, resolucionNaturalezaNeto: { ...NATURALEZA } } : linea)) }
  const fabricada = await payloadV2(base)
  fabricada.datos.lineas[1].resolucionNaturalezaNeto = { ...NATURALEZA }
  const db = crearDb({ datos: base })
  await rechazoPieV2(confirmar(db, fabricada), 'PIE_V2_BLOQUE_CLIENTE_NO_PERMITIDO')
  sinEscrituras(db)
  const modificada = await payloadV2(conNaturaleza)
  modificada.datos.lineas[0].resolucionNaturalezaNeto = { ...NATURALEZA, naturaleza: 'NETO_NO_GRAVADO' }
  await rechazoPieV2(confirmar(crearDb({ datos: conNaturaleza }), modificada), 'PIE_V2_BLOQUE_CLIENTE_NO_PERMITIDO')
})

test('B. la evidencia documental que lee P2 no puede alterarse desde el payload', async () => {
  const datos = await documentoBase()
  const alteraciones = [
    (d) => { d.conceptosPieObservados[0].valorDecimal = '100751.00' },
    (d) => { d.totalesExtraidos.total = '1.00' },
    (d) => { d.tributosGlobalesExtraidos = [{ codigoObservado: null, descripcionObservada: 'X', baseImponible: null, alicuota: null, importe: '1.00' }] },
    (d) => { d.verificacionDocumental = { confirmada: false } },
    (d) => { d.lineas[0].extraido.cantidad = '9' },
  ]
  for (const alterar of alteraciones) {
    const payload = await payloadV2(datos)
    alterar(payload.datos)
    const db = crearDb({ datos })
    await rechazoPieV2(confirmar(db, payload), 'PIE_V2_EVIDENCIA_CLIENTE_NO_PERMITIDA')
    sinEscrituras(db)
  }
})

// ═══ C. Camino feliz ═══

test('C. P2 → P1 en el servidor: vigente persistido, decisiones del operador y compatibilidad v1 materializada', async () => {
  const datos = await documentoConTributo()
  const db = crearDb({ datos })
  // El cliente envía resoluciones v1 y pie observado propios: no se usan.
  const payload = await payloadV2(datos)
  payload.datos.interpretacionPieObservadoConfirmada = pieObservadoV1(datos)
  const resultadoHttp = await confirmar(db, payload)
  const final = persistido(db)

  const bloque = final.interpretacionPieV2
  assert.equal(validarInterpretacionPieV2Persistida(bloque).valida, true)
  assert.deepEqual(bloque.superados, [])
  assert.deepEqual([bloque.vigente.estado, bloque.vigente.confirmadaEn, bloque.vigente.confirmadaPorUsuarioId], ['VIGENTE', AHORA.toISOString(), USUARIO])
  const { resultado } = bloque.vigente
  assert.equal(resultado.huellaInsumos, payload.pieV2.huellaInsumos, 'la huella coincide con la del operador')
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA')
  for (const observacion of resultado.observaciones) {
    assert.equal(observacion.decision.origen, observacion.material ? 'OPERADOR' : 'SES_ESTRUCTURAL')
    assert.equal(observacion.explicacion, null)
  }
  assert.deepEqual(resultado.tributosGlobales.map(({ estado, fuente, tributoSesId, tributosRolesID }) => [estado, fuente, tributoSesId, tributosRolesID]),
    [['RESUELTO', 'CONFIGURACION', 55, 2]])
  // El pie v2 confirmado ya no se materializa como resoluciones v1: la compatibilidad del resultado
  // queda sólo como información y el documento final no lleva resolucionesPieFactura.
  assert.equal(resultado.compatibilidadV1.materializada, true)
  assert.equal(Object.hasOwn(final, 'resolucionesPieFactura'), false)
  assert.equal(Object.hasOwn(final, 'interpretacionPieObservadoConfirmada'), false)
  assert.doesNotThrow(() => validarDocumentoCompras({ datos: final, jsonSchemaVersion: 'compras_documento_v2' }))
  // Escritura condicionada por ambos tokens y respuesta del contrato existente.
  assert.deepEqual(db.comprometido.documentos[0].where, { id: DOCUMENTO_ID, estado: 'PENDIENTE', updated_at: UPDATED_AT, json_updated_at: JSON_UPDATED_AT })
  assert.equal(resultadoHttp.documento.listoParaRegistrar, true)
  assert.deepEqual(resultadoHttp.datos, final)
  // Revalidó sólo la configuración usada.
  assert.equal(db.registro.consultasConfiguracion.length, 1)
  assert.match(db.registro.consultasConfiguracion[0], /compras_tributos_identidad_empresa/)
})

test('C. la decisión que GET reconstruye desde el vigente es exactamente la que confirmó el operador', async () => {
  const datos = await documentoConTributo()
  const db = crearDb({ datos })
  const payload = await payloadV2(datos)
  await confirmar(db, payload)
  const reconstruidas = reconstruirDecisionesPieV2(persistido(db).interpretacionPieV2)
  assert.equal(reconstruidas.huellaInsumos, payload.pieV2.huellaInsumos)
  const porId = (lista) => [...lista].sort((a, b) => (a.id < b.id ? -1 : 1))
  assert.deepEqual(porId(reconstruidas.decisionesOperador), porId(payload.pieV2.decisiones))
  assert.deepEqual(reconstruidas.resolucionesTributariasOperador, [])
})

// ═══ D. Reconfirmación ═══

test('D. reconfirmación: el vigente anterior pasa íntegro a superados con RECONFIRMACION_V2 y la historia no se trunca', async () => {
  const anterior = superarVigentePieV2({ bloque: bloqueVigente(), fecha: FECHA_2, usuarioId: USUARIO, motivo: 'DESCARTE_EXPLICITO' })
  const conHistoria = confirmarVigentePieV2({ bloque: anterior, resultado: resultadoConfirmable({}, 2), fecha: '2026-10-16T15:00:00.000Z', usuarioId: USUARIO })
  const datos = { ...(await documentoBase()), interpretacionPieV2: conHistoria }
  const db = crearDb({ datos })
  await confirmar(db, await payloadV2(datos))
  const bloque = persistido(db).interpretacionPieV2
  assert.equal(bloque.superados.length, 2)
  assert.deepEqual(bloque.superados[0], conHistoria.superados[0], 'la historia previa queda intacta')
  assert.deepEqual(bloque.superados[1], {
    ...conHistoria.vigente, estado: 'SUPERADO', superadoEn: AHORA.toISOString(), superadoPorUsuarioId: USUARIO, motivo: 'RECONFIRMACION_V2',
  })
  assert.equal(bloque.vigente.confirmadaEn, AHORA.toISOString())
  assert.equal(validarInterpretacionPieV2Persistida(bloque).valida, true)
  assert.notEqual(bloque.vigente.resultado.huellaInsumos, conHistoria.vigente.resultado.huellaInsumos)
  assert.ok(conHistoria.superados[0].confirmadaEn >= FECHA_1)
})

// ═══ E. Rechazos ═══

test('E. P2 no construible → 422 PIE_V2_NO_CONFIRMABLE sin escrituras parciales', async () => {
  const datos = { ...(await documentoBase()), verificacionDocumental: { confirmada: false } }
  const db = crearDb({ datos })
  await rechazoPieV2(confirmar(db, await payloadV2(datos, { huella: 'a'.repeat(64) })), 'PIE_V2_NO_CONFIRMABLE')
  sinEscrituras(db)
})

test('E. pendiente (observación sin decisión) o incoherencia (dos totales, id desconocido) → 422 sin escrituras', async () => {
  const datos = await documentoBase()
  const decisiones = decisionesPara(datos)
  const variantes = [
    decisiones.slice(1),
    decisiones.map((item) => (item.decision.concepto === 'NETO_GRAVADO' ? { ...item, decision: { ...DECISION, rol: 'TOTAL', concepto: 'TOTAL_COMPROBANTE' } } : item)),
    [...decisiones, { id: 'obs:0000000000000000', decision: { ...DECISION, rol: 'INFORMATIVO' } }],
    decisiones.map((item) => (item.decision.concepto === 'NETO_GRAVADO' ? { ...item, decision: { ...DECISION, rol: 'PENDIENTE' } } : item)),
  ]
  for (const variante of variantes) {
    const db = crearDb({ datos })
    await rechazoPieV2(confirmar(db, await payloadV2(datos, { decisiones: variante })), 'PIE_V2_NO_CONFIRMABLE')
    sinEscrituras(db)
  }
})

test('E. compatibilidad v1 no materializable (sin proyección legacy del tributo): con v2 VERIFICADA se confirma igual', async () => {
  // La proyección v1 es sólo informativa: su imposibilidad nunca bloquea un pie v2 verificado.
  const datos = await documentoConTributo({ legacy: false })
  const db = crearDb({ datos })
  const respuesta = await confirmar(db, await payloadV2(datos))
  const { resultado } = persistido(db).interpretacionPieV2.vigente
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA')
  assert.equal(resultado.compatibilidadV1.materializada, false)
  assert.equal(Object.hasOwn(persistido(db), 'resolucionesPieFactura'), false)
  assert.equal(respuesta.documento.listoParaRegistrar, true)
})

test('E. huella distinta → 409 PIE_V2_HUELLA_CAMBIO sin escribir ni aprender', async () => {
  const datos = await documentoBase()
  const db = crearDb({ datos })
  await rechazoPieV2(confirmar(db, await payloadV2(datos, { huella: 'f'.repeat(64) })), 'PIE_V2_HUELLA_CAMBIO')
  sinEscrituras(db)
})

test('E. contradicción, ambigüedad, pendiente, incoherencia u origen IA en el resultado → PIE_V2_NO_CONFIRMABLE (materializada false no bloquea)', async () => {
  // Con respuestaIA = null no pueden surgir: se inyecta el resultado para ejercitar la compuerta.
  const datos = await datosConfirmadosV1()
  const parametros = async () => ({
    datos,
    maestros: ARTICULOS.map(({ hfsql_articulos_id: articuloId, alicuota_iva: alicuotaIva }) => ({ articuloId, alicuotaIva })),
    configuracionTributos: [],
    catalogoTributario: { tributos: [], roles: [] },
    solicitud: { huellaInsumos: await huellaEsperada(datos), decisiones: decisionesPara(datos), resolucionesTributariasOperador: [] },
    contexto: { documentoId: DOCUMENTO_ID, versionDatos: JSON_UPDATED_AT.toISOString() },
    fecha: AHORA.toISOString(),
    usuarioId: USUARIO,
  })
  const nota = { codigo: 'X', mensaje: 'x', ids: [] }
  const alteraciones = [
    (r) => { r.verificacionV2.contradicciones.push(nota) },
    (r) => { r.ambiguedades.push({ ids: [r.observaciones[0].id], descripcion: 'x' }) },
    (r) => { r.verificacionV2.pendientes.push(nota) },
    (r) => { r.verificacionV2.incoherencias.push(nota) },
    (r) => { r.observaciones[0].decision.origen = 'IA' },
    (r) => { r.observaciones[0].explicacion = 'explicación de la IA' },
  ]
  const base = await parametros()
  assert.equal(confirmarInterpretacionPieV2(base).resultado.verificacionV2.estado, 'VERIFICADA')
  for (const alterar of alteraciones) {
    const verificar = (entrada) => {
      const resultado = verificarPieV2(entrada)
      alterar(resultado)
      return resultado
    }
    assert.throws(
      () => confirmarInterpretacionPieV2({ ...base, verificar }),
      (error) => error instanceof PieV2Error && error.code === 'PIE_V2_NO_CONFIRMABLE',
    )
  }
  // Una compatibilidad v1 no materializada es sólo información: no impide confirmar.
  const sinV1 = (entrada) => ({ ...verificarPieV2(entrada), compatibilidadV1: { materializada: false, resolucionesPieFactura: null, motivos: [] } })
  assert.equal(confirmarInterpretacionPieV2({ ...base, verificar: sinV1 }).resultado.compatibilidadV1.materializada, false)
})

// ═══ F. Catálogo y configuración ═══

test('F. catálogo caído → 503 antes de abrir la transacción', async () => {
  const datos = await documentoConTributo()
  const db = crearDb({ datos })
  await assert.rejects(confirmar(db, await payloadV2(datos), {
    cargarCatalogoTributario: async () => { throw new CatalogoTributarioNoDisponibleError() },
  }), (error) => error instanceof CatalogoTributarioNoDisponibleError && error.status === 503)
  assert.equal(db.registro.transacciones, 0)
  sinEscrituras(db)
})

test('F. configuración portable inválida → 409 antes de abrir la transacción', async () => {
  const datos = await documentoConTributo()
  const db = crearDb({ datos, identidades: [IDENTIDAD_IIBB, { ...IDENTIDAD_IIBB, id: 10 }] })
  await assert.rejects(confirmar(db, await payloadV2(datos)), (error) => error.status === 409 && error.code === 'CONFIGURACION_TRIBUTARIA_INVALIDA')
  assert.equal(db.registro.transacciones, 0)
  sinEscrituras(db)
})

test('F. cambio o desactivación concurrente de la IDENTIDAD_EMPRESA usada → 409 PIE_V2_CONFIGURACION_CAMBIO', async () => {
  const datos = await documentoConTributo()
  const cambios = [
    (estado) => { estado.identidades[0].updated_at = new Date('2026-10-17T11:00:00.000Z') },
    (estado) => { estado.identidades[0].activo = false },
    (estado) => { estado.identidades[0].tributo_ses_id = 56 },
    (estado) => { estado.identidades = [] },
  ]
  for (const alAbrirTransaccion of cambios) {
    const db = crearDb({ datos, alAbrirTransaccion })
    await rechazoPieV2(confirmar(db, await payloadV2(datos)), 'PIE_V2_CONFIGURACION_CAMBIO')
    sinEscrituras(db)
  }
})

test('F. cambio concurrente de la DESTINO_EMPRESA usada → 409; sin cambios se confirma con DESTINO_EMPRESA', async () => {
  const datos = await documentoConTributo({ etiqueta: 'IMP INT' })
  const db = crearDb({ datos })
  await confirmar(db, await payloadV2(datos))
  const [tributo] = persistido(db).interpretacionPieV2.vigente.resultado.tributosGlobales
  assert.deepEqual([tributo.fuente, tributo.configuracion.fuente, tributo.tributoSesId], ['CONFIGURACION', 'DESTINO_EMPRESA', 77])
  assert.match(db.registro.consultasConfiguracion[0], /compras_tributos_destino_empresa/)
  for (const alAbrirTransaccion of [
    (estado) => { estado.destinos[0].updated_at = new Date('2026-10-17T11:00:00.000Z') },
    (estado) => { estado.destinos[0].tributos_roles_id = 2 },
  ]) {
    const enCarrera = crearDb({ datos, alAbrirTransaccion })
    await rechazoPieV2(confirmar(enCarrera, await payloadV2(datos)), 'PIE_V2_CONFIGURACION_CAMBIO')
    sinEscrituras(enCarrera)
  }
})

test('F. una selección explícita del operador no depende de ninguna fila de configuración', async () => {
  const datos = await documentoConTributo()
  const resoluciones = [{ id: idDe(datos, 'PERC IIBB'), tributoSesId: 56, tributosRolesID: 2 }]
  const db = crearDb({ datos, alAbrirTransaccion: (estado) => { estado.identidades[0].activo = false; estado.destinos = [] } })
  await confirmar(db, await payloadV2(datos, { resoluciones }))
  const { resultado } = persistido(db).interpretacionPieV2.vigente
  assert.deepEqual(resultado.tributosGlobales.map(({ fuente, tributoSesId }) => [fuente, tributoSesId]), [['OPERADOR', 56]])
  assert.deepEqual(resultado.seleccionesTributarias, [{ ...resoluciones[0], estado: 'APLICADA' }])
  assert.equal(db.registro.consultasConfiguracion.length, 0, 'no revalida configuración')
  assert.equal(Object.hasOwn(persistido(db), 'resolucionesPieFactura'), false, 'la salida es el vigente v2, no resoluciones v1')
})

// ═══ G. Concurrencia documental ═══

test('G. cambio de updated_at o sólo de json_updated_at → 409 sin escribir', async () => {
  const datos = await documentoBase()
  for (const cambioDocumento of [
    { updated_at: new Date('2026-10-16T10:00:00.000Z') },
    { json_updated_at: new Date('2026-10-16T10:00:00.000Z') },
  ]) {
    const db = crearDb({ datos, cambioDocumento })
    await assert.rejects(confirmar(db, await payloadV2(datos)), (error) => error.status === 409 && /modificado/.test(error.message))
    sinEscrituras(db)
  }
  // La versión del payload desactualizada se rechaza antes de interpretar.
  const db = crearDb({ datos })
  const payload = await payloadV2(datos)
  payload.updatedAt = '2026-10-15T00:00:00.000Z'
  await assert.rejects(confirmar(db, payload), (error) => error.status === 409)
  sinEscrituras(db)
})

// ═══ H. Aprendizaje ═══

// Documento con tributo confirmado por v1 (resolución TRIBUTO_SES e interpretación observada v1).
const documentoConTributoV1 = async () => {
  const datos = await documentoConTributo()
  datos.resolucionesPieFactura = [
    ...datos.resolucionesPieFactura,
    { claveConcepto: 'tributosGlobalesExtraidos:0', conceptoEstructural: null, tipoResolucion: 'TRIBUTO_SES', tributoSesId: 55, tributosRolesID: 2 },
  ]
  const pie = pieObservadoV1(datos)
  pie.conceptos.push({ orden: 3, etiquetaObservada: 'PERC IIBB', clasificacion: 'TRIBUTO', conceptoEstructural: null, claveConcepto: 'tributosGlobalesExtraidos:0' })
  pie.conceptos.sort((a, b) => a.orden - b.orden)
  datos.interpretacionPieObservadoConfirmada = pie
  return datos
}
const ultimoAprendizaje = () => registroAprendizaje.at(-1)

test('H. una confirmación v1 sigue aprendiendo el mapping tributario y la asociación etiqueta → tributo', async () => {
  const datos = await documentoConTributoV1()
  const db = crearDb({ datos })
  await confirmar(db, payloadV1(datos))
  assert.equal(db.comprometido.upsertsMappingTributario, 1)
  assert.deepEqual(db.estado.mappingsTributarios.map(({ tributos_subtabla_id: id, tributos_roles_id: rol }) => [id, rol]), [[55, 2]])
  assert.ok(db.estado.perfiles[0].perfil_json.pie.conceptos.some(({ etiqueta, clasificacion }) => etiqueta === 'PERC IIBB' && clasificacion === 'TRIBUTO'))
})

test('H. confirmación v2 sin perfil activo: ningún mapping tributario; aprende columnas, cantidad y reglas sin pie; conserva el matching', async () => {
  const datos = await documentoConTributo()
  const db = crearDb({ datos })
  await confirmar(db, await payloadV2(datos))
  assert.equal(db.comprometido.upsertsMappingTributario, 0)
  assert.deepEqual(db.estado.mappingsTributarios, [])
  // El pie v2 no se convierte en aprendizaje v1, pero eso no descarta las secciones seguras confirmadas
  // por el operador: el perfil se guarda con la sección de pie AUSENTE (null), nunca vacía ni inventada.
  assert.deepEqual([ultimoAprendizaje().estado, ultimoAprendizaje().mappingsTributarios], ['CREADO', []])
  const [perfil] = db.estado.perfiles
  assert.equal(perfil.perfil_json.pie, null)
  assert.deepEqual(perfil.perfil_json.columnas.map(({ encabezado, semantica }) => [encabezado, semantica]).sort(), [
    ['CANT', 'CANTIDAD'], ['CODIGO', 'CODIGO'], ['DESCRIPCION', 'DESCRIPCION'], ['IMPORTE', 'NETO_LINEA'], ['P.UNIT', 'PRECIO_UNITARIO_LISTA'],
  ])
  assert.ok(perfil.perfil_json.reglas.PRECIO_COSTO)
  assert.equal(db.comprometido.mappingsArticulo.length, 2, 'el matching de artículos se aprende igual')
  assert.equal(db.comprometido.documentos.length, 1)
})

test('H. confirmación v2 con perfil activo: conserva su pie exacto, re-aprende el resto y no toca el mapping tributario', async () => {
  // Perfil y mapping reales de una confirmación v1 previa del mismo proveedor.
  const previo = crearDb({ datos: await documentoConTributoV1() })
  await confirmar(previo, payloadV1(await documentoConTributoV1()))
  const [perfilV1] = previo.estado.perfiles
  const columnasAprendidas = structuredClone(perfilV1.perfil_json.columnas)
  // Se altera el perfil activo: una declaración extra en el pie (debe conservarse) y una columna menos
  // (debe re-aprenderse desde el documento).
  const { hashCanonicoPerfil } = await import('../src/domain/interpretacionFactura/perfil.js')
  perfilV1.perfil_json.pie.conceptos.push({ etiqueta: 'LEYENDA PREVIA', requerido: false, clasificacion: 'INFORMACION_ADICIONAL' })
  perfilV1.perfil_json.columnas = perfilV1.perfil_json.columnas.slice(1)
  perfilV1.hash_canonico = hashCanonicoPerfil(perfilV1.perfil_json)
  const pieActivo = structuredClone(perfilV1.perfil_json.pie)

  const datos = await documentoConTributo()
  const db = crearDb({ datos, perfiles: [perfilV1], mappingsTributarios: previo.estado.mappingsTributarios })
  await confirmar(db, await payloadV2(datos))
  const [perfil] = db.estado.perfiles
  assert.deepEqual(perfil.perfil_json.pie, pieActivo, 'el pie no aprende ni desaprende')
  assert.deepEqual(perfil.perfil_json.columnas, columnasAprendidas, 'las columnas se re-aprenden del documento')
  assert.equal(perfil.revision, perfilV1.revision + 1)
  assert.equal(db.comprometido.upsertsMappingTributario, 0)
  assert.deepEqual(db.estado.mappingsTributarios, previo.estado.mappingsTributarios)
})

// ═══ I. GET /revision ═══

const dbRevision = (datos) => ({
  compras_documentos: {
    findUnique: async () => ({
      id: DOCUMENTO_ID, estado: 'PENDIENTE', pdf_nombre_original: 'factura.pdf', pdf_page_count: 1,
      datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2', updated_at: UPDATED_AT,
    }),
  },
  compras_comprobantes_tipo: { findMany: async () => [{ id: 1, descripcion: 'Factura A', descrip_abrev: 'FacCmp_A', letra: 'A', cbte_fiscal: true }] },
  compras_proveedores: { findFirst: async () => null },
  compras_articulos_mapeo_codigo_proveedor: { findFirst: async () => null },
  compras_articulos_mapeo_descripcion_proveedor: { findFirst: async () => null },
  compras_articulos_cache: { findUnique: async () => null, findMany: async () => [] },
  compras_interpretacion_economica_proveedor: { findMany: async () => [] },
  $queryRaw: async () => [],
})
const revision = (datos, { entorno = {}, empresaId = EMPRESA } = {}) => crearRevisionDocumentoComprasService({
  escrituraPieV2: (id) => escrituraPieV2Habilitada(id, entorno),
}).obtenerRevision({ db: dbRevision(datos), id: DOCUMENTO_ID, empresaId })

test('I. capacidad confirmacionPieV2: true sólo para la empresa habilitada, false por defecto', async () => {
  const datos = await documentoBase()
  assert.equal((await revision(datos, { entorno: ENTORNO_HABILITADO })).capacidades.confirmacionPieV2, true)
  assert.equal((await revision(datos, { entorno: ENTORNO_HABILITADO, empresaId: OTRA_EMPRESA })).capacidades.confirmacionPieV2, false)
  assert.equal((await revision(datos)).capacidades.confirmacionPieV2, false)
  const porDefecto = await crearRevisionDocumentoComprasService().obtenerRevision({ db: dbRevision(datos), id: DOCUMENTO_ID, empresaId: EMPRESA })
  assert.equal(porDefecto.capacidades.confirmacionPieV2, false, 'sin la variable de entorno, ninguna empresa')
})

test('I. con la bandera apagada se sigue mostrando y reconstruyendo un vigente', async () => {
  const bloque = bloqueVigente()
  const datos = { ...(await documentoBase()), interpretacionPieV2: bloque }
  const respuesta = await revision(datos)
  assert.equal(respuesta.capacidades.confirmacionPieV2, false)
  assert.deepEqual(respuesta.datos.interpretacionPieV2, bloque, 'el bloque sigue legible')
  assert.deepEqual(respuesta.estadoPieV2, {
    vigente: true,
    confirmadaEn: bloque.vigente.confirmadaEn,
    confirmadaPorUsuarioId: bloque.vigente.confirmadaPorUsuarioId,
    decisiones: reconstruirDecisionesPieV2(bloque),
  })
  assert.ok(respuesta.estadoPieV2.decisiones.decisionesOperador.length > 0)
})

test('I. sin bloque, o sólo con historia, el estado es el vacío definido por P1', async () => {
  const vacio = { vigente: false, confirmadaEn: null, confirmadaPorUsuarioId: null, decisiones: reconstruirDecisionesPieV2(null) }
  assert.deepEqual(vacio.decisiones, { huellaInsumos: null, decisionesOperador: [], resolucionesTributariasOperador: [] })
  assert.deepEqual((await revision(await documentoBase(), { entorno: ENTORNO_HABILITADO })).estadoPieV2, vacio)
  const historial = superarVigentePieV2({ bloque: bloqueVigente(), fecha: FECHA_2, usuarioId: USUARIO, motivo: 'DESCARTE_EXPLICITO' })
  assert.deepEqual((await revision({ ...(await documentoBase()), interpretacionPieV2: historial })).estadoPieV2, vacio)
})

// ═══ Controlador y límites de R2 ═══

const respuestaHttp = () => {
  const res = { statusCode: 200, cuerpo: null }
  res.status = (codigo) => { res.statusCode = codigo; return res }
  res.json = (cuerpo) => { res.cuerpo = cuerpo; return res }
  return res
}

test('controlador: la confirmación recibe empresaId del contexto y los errores v2 se responden cerrados', async () => {
  const { crearDocumentosComprasController } = await import('../src/controllers/documentosCompras.controller.js')
  const llamadas = []
  const controller = crearDocumentosComprasController({
    confirmacionService: { confirmarRevision: async (args) => { llamadas.push(args); throw new PieV2Error('PIE_V2_NO_HABILITADO') } },
    revisionService: { obtenerRevision: async () => { throw new PieV2Error('PIE_V2_PERSISTIDO_INVALIDO') } },
    asegurarActualizacionArticulos: async () => ({ usandoCacheAnterior: false }),
  })
  const req = {
    prismaEmpresa: {}, params: { id: DOCUMENTO_ID }, body: { pieV2: {} }, auth: { usuarioId: USUARIO },
    contextoEmpresa: { empresaId: EMPRESA, windevApiUrl: 'http://windev.test', postgresDatabase: 'empresa_test' },
  }
  const res = respuestaHttp()
  await controller.confirmarRevision(req, res, (error) => assert.fail(`no debe llegar al middleware genérico: ${error}`))
  assert.equal(llamadas[0].empresaId, EMPRESA)
  assert.deepEqual([res.statusCode, res.cuerpo], [403, { ok: false, error: ERRORES_PIE_V2.PIE_V2_NO_HABILITADO.mensaje, code: 'PIE_V2_NO_HABILITADO' }])
  const get = respuestaHttp()
  await controller.obtenerRevision(req, get, (error) => assert.fail(`no debe llegar al middleware genérico: ${error}`))
  assert.deepEqual([get.statusCode, get.cuerpo.code], [409, 'PIE_V2_PERSISTIDO_INVALIDO'])
})

test('mensajes públicos de R2: fijos y sin datos fiscales ni documentales', () => {
  for (const codigo of ['PIE_V2_NO_HABILITADO', 'PIE_V2_SOLICITUD_INVALIDA', 'PIE_V2_CONTINGENCIA_NO_PERMITIDA', 'PIE_V2_HUELLA_CAMBIO',
    'PIE_V2_NO_CONFIRMABLE', 'PIE_V2_CONFIGURACION_CAMBIO', 'PIE_V2_EVIDENCIA_CLIENTE_NO_PERMITIDA']) {
    const { status, mensaje } = ERRORES_PIE_V2[codigo]
    assert.ok([400, 403, 409, 422].includes(status), codigo)
    assert.doesNotMatch(mensaje.replaceAll('pie v2', 'pie'), /\d|obs:|\$\{/, codigo)
  }
  assert.deepEqual(['PIE_V2_NO_HABILITADO', 'PIE_V2_SOLICITUD_INVALIDA', 'PIE_V2_CONTINGENCIA_NO_PERMITIDA', 'PIE_V2_HUELLA_CAMBIO',
    'PIE_V2_NO_CONFIRMABLE', 'PIE_V2_CONFIGURACION_CAMBIO'].map((codigo) => ERRORES_PIE_V2[codigo].status), [403, 400, 400, 409, 422, 409])
})

test('límites de R2: sin IA, sin mapping por proveedor como autoridad y sin HTTP dentro de la transacción', async () => {
  const { readFile } = await import('node:fs/promises')
  const fuente = await readFile(new URL('../src/services/confirmacionPieV2Service.js', import.meta.url), 'utf8')
  const importaciones = [...fuente.matchAll(/from '([^']+)'/g)].map(([, modulo]) => modulo)
  for (const modulo of importaciones) assert.doesNotMatch(modulo, /openai|iaContextual|interpretacion(Integral|Contextual|Etapas)|windevHttp|fetch/i, modulo)
  assert.doesNotMatch(fuente, /compras_tributos_mapeo_proveedor\.|fetch\(|process\.env/)
  assert.match(fuente, /respuestaIA: null/)
  // La preparación (catálogo HTTP + configuración) ocurre antes de abrir la transacción.
  const confirmacion = await readFile(new URL('../src/services/confirmacionRevisionDocumentoComprasService.js', import.meta.url), 'utf8')
  assert.ok(confirmacion.indexOf('await prepararConfirmacionPieV2(') < confirmacion.indexOf('return db.$transaction('))
})

// ═══ R2C. Configuración portable inválida: status y código estables en HTTP ═══

test('R2C. controlador: ConfiguracionTributariaPortableError → 409 { ok: false, error, code: CONFIGURACION_TRIBUTARIA_INVALIDA }', async () => {
  const { crearDocumentosComprasController } = await import('../src/controllers/documentosCompras.controller.js')
  const { ConfiguracionTributariaPortableError } = await import('../src/services/tributosIdentidadEmpresaService.js')
  const req = (prismaEmpresa, body) => ({
    prismaEmpresa, params: { id: DOCUMENTO_ID }, body, auth: { usuarioId: USUARIO },
    contextoEmpresa: { empresaId: EMPRESA, windevApiUrl: 'http://windev.test', postgresDatabase: 'empresa_test' },
  })
  const esperado = (cuerpo) => {
    assert.deepEqual(Object.keys(cuerpo).sort(), ['code', 'error', 'ok'])
    assert.equal(cuerpo.ok, false)
    assert.equal(cuerpo.code, 'CONFIGURACION_TRIBUTARIA_INVALIDA')
    assert.equal(typeof cuerpo.error, 'string')
    assert.doesNotMatch(cuerpo.error, /\d|AR-|IIBB|tributo_ses_id/, 'mensaje seguro: sin IDs ni datos fiscales')
  }
  const sinMiddleware = (error) => assert.fail(`no debe llegar al middleware genérico: ${error}`)

  // 1. Error aislado del servicio.
  const aislado = crearDocumentosComprasController({
    confirmacionService: {
      confirmarRevision: async () => { throw new ConfiguracionTributariaPortableError('CONFIGURACION_TRIBUTARIA_INVALIDA', 'fila 9 inválida') },
    },
  })
  const res = respuestaHttp()
  await aislado.confirmarRevision(req({}, {}), res, sinMiddleware)
  assert.equal(res.statusCode, 409)
  esperado(res.cuerpo)
  assert.doesNotMatch(res.cuerpo.error, /fila 9/, 'el mensaje es el del contrato, no el interno')

  // 2. Servicio R2 real con una configuración portable inválida (identidad activa duplicada).
  const datos = await documentoConTributo()
  const db = crearDb({ datos, identidades: [IDENTIDAD_IIBB, { ...IDENTIDAD_IIBB, id: 10 }] })
  const real = crearDocumentosComprasController({ confirmacionService: servicio() })
  const http = respuestaHttp()
  await real.confirmarRevision(req(db, await payloadV2(datos)), http, sinMiddleware)
  assert.equal(http.statusCode, 409)
  esperado(http.cuerpo)
  assert.equal(db.registro.transacciones, 0)
  sinEscrituras(db)
})
