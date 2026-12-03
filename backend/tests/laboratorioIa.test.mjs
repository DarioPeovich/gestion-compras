import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { ENV_LABORATORIO_IA_HABILITADO, laboratorioIaHabilitado } from '../src/config/laboratorioIaConfig.js'
import { crearLaboratorioIaController } from '../src/controllers/laboratorioIa.controller.js'
import { exigirLaboratorioIaHabilitado } from '../src/routes/laboratorioIa.routes.js'
import { construirEvidenciaIntegral } from '../src/services/interpretacionIntegralFacturaService.js'
import { crearLaboratorioIaService } from '../src/services/laboratorioIaService.js'
import { documentoV2Base } from './helpers/pieV2Persistido.mjs'

// Laboratorio IA (Etapa 1): contexto documental y matching, en sólo lectura. Documentos sintéticos.

const ID_PENDIENTE = '11111111-1111-4111-8111-111111111111'
const ID_PROCESADO = '22222222-2222-4222-8222-222222222222'
const ID_SIN_OCR = '33333333-3333-4333-8333-333333333333'
const ID_ANULADO = '44444444-4444-4444-8444-444444444444'

const documentosBase = async () => {
  const pendiente = await documentoV2Base()
  pendiente.lineas[0].resolucionArticulo = {
    estado: 'RESUELTO', articuloId: 501, codigoSes: '501', descripcionSes: 'NAFTA SUPER', esCombustible: true, origenMatch: 'SELECCION_OPERADOR',
  }
  const fila = (id, estado, datos) => ({
    id, estado, pdf_nombre_original: `${id}.pdf`, pdf_page_count: 1,
    json_schema_version: datos == null ? null : datos.schemaVersion, datos_json: datos,
    ocr_fecha: null, ocr_proveedor: null, ocr_modelo: null, created_at: new Date('2026-10-24T10:00:00.000Z'), procesado_at: null,
    proveedor: { id: 7, razon_social: 'Proveedor Local', cuit: '30715770810' },
  })
  return [
    fila(ID_PENDIENTE, 'PENDIENTE', pendiente),
    fila(ID_PROCESADO, 'PROCESADO', structuredClone(pendiente)),
    fila(ID_SIN_OCR, 'PENDIENTE', null),
    fila(ID_ANULADO, 'ANULADO', structuredClone(pendiente)),
  ]
}

// Base de la empresa que sólo admite lecturas de compras_documentos: cualquier otra tabla u operación
// (escrituras, transacciones, SQL crudo) falla la prueba.
const LECTURAS = new Set(['findMany', 'findUnique'])
const baseSoloLectura = (filas, llamadas = []) => new Proxy({}, {
  get: (_, tabla) => {
    if (tabla !== 'compras_documentos') throw new Error(`acceso no permitido: ${String(tabla)}`)
    return new Proxy({}, {
      get: (__, operacion) => {
        if (!LECTURAS.has(operacion)) throw new Error(`operación no permitida: ${String(operacion)}`)
        return async (argumentos) => {
          llamadas.push({ operacion, argumentos })
          if (operacion === 'findUnique') return structuredClone(filas.find(({ id }) => id === argumentos.where.id) ?? null)
          return structuredClone(filas.filter(({ estado }) => argumentos.where.estado.in.includes(estado)))
        }
      },
    })
  },
})

const servicio = crearLaboratorioIaService()

test('listado: pendientes y procesados de la empresa, sin cambiar la bandeja operativa', async () => {
  const filas = await documentosBase()
  const llamadas = []
  const documentos = await servicio.listarDocumentos({ db: baseSoloLectura(filas, llamadas) })
  assert.deepEqual(documentos.map(({ id, estado }) => [id, estado]), [
    [ID_PENDIENTE, 'PENDIENTE'], [ID_PROCESADO, 'PROCESADO'], [ID_SIN_OCR, 'PENDIENTE'],
  ])
  assert.deepEqual(llamadas[0].argumentos.where, { estado: { in: ['PENDIENTE', 'PROCESADO'] } })
  const [pendiente] = documentos
  assert.equal(pendiente.versionOcr, 'compras_documento_v2')
  assert.deepEqual(pendiente.proveedor, {
    id: 7, razonSocial: 'Proveedor Local', cuit: '30715770810', razonSocialImpresa: 'Proveedor Ejemplo S.A.', cuitImpreso: '30715770810',
  })
  assert.deepEqual([pendiente.comprobante.categoria, pendiente.comprobante.letra, pendiente.comprobante.puntoVenta, pendiente.comprobante.numero],
    ['FACTURA', 'A', 12, 34567])
  // La bandeja operativa sigue listando sólo PENDIENTE.
  const bandeja = await readFile(new URL('../src/services/documentosComprasService.js', import.meta.url), 'utf8')
  assert.match(bandeja, /const listarPendientes = async \(\{ db \}\) => \{\n\s+const documentos = await db\.compras_documentos\.findMany\(\{\n\s+where: \{ estado: 'PENDIENTE' \}/)
})

test('contexto de una factura PENDIENTE con OCR v2: evidencia impresa y matching tal como está', async () => {
  const filas = await documentosBase()
  const contexto = await servicio.obtenerContexto({ db: baseSoloLectura(filas), id: ID_PENDIENTE })
  assert.equal(contexto.ocrV2, true)
  assert.deepEqual(contexto.evidencia, construirEvidenciaIntegral(filas[0].datos_json).evidenciaDocumental)
  assert.deepEqual(contexto.matching.map(({ numeroLinea, resolucionArticulo }) => [numeroLinea, resolucionArticulo.estado, resolucionArticulo.articuloId]), [
    [1, 'RESUELTO', 501], [2, 'PENDIENTE', null],
  ])
  assert.equal(contexto.matching[0].resolucionArticulo.esCombustible, true)
  // Ni costos históricos ni resoluciones económicas viajan al laboratorio.
  const json = JSON.stringify(contexto)
  assert.doesNotMatch(json, /precio_costo|precioCosto|resolucionEconomica|resolucionCantidad/)
})

test('contexto de una factura PROCESADA: se puede consultar, sin exigir estado PENDIENTE', async () => {
  const contexto = await servicio.obtenerContexto({ db: baseSoloLectura(await documentosBase()), id: ID_PROCESADO })
  assert.equal(contexto.documento.estado, 'PROCESADO')
  assert.equal(contexto.matching.length, 2)
})

test('sin OCR: el contexto lo informa sin reconstruir nada', async () => {
  const contexto = await servicio.obtenerContexto({ db: baseSoloLectura(await documentosBase()), id: ID_SIN_OCR })
  assert.deepEqual([contexto.evidencia, contexto.ocrV2, contexto.matching, contexto.documento.versionOcr], [null, false, [], null])
})

test('documento inexistente, de otro estado o con ID inválido: no se expone', async () => {
  const db = baseSoloLectura(await documentosBase())
  await assert.rejects(servicio.obtenerContexto({ db, id: '55555555-5555-4555-8555-555555555555' }), { status: 404 })
  await assert.rejects(servicio.obtenerContexto({ db, id: ID_ANULADO }), { status: 404 })
  await assert.rejects(servicio.obtenerContexto({ db, id: 'no-es-uuid' }), { status: 400 })
})

test('aislamiento multiempresa: el controlador sólo usa la base de la empresa autenticada', async () => {
  const filasA = await documentosBase()
  const usadas = []
  const controller = crearLaboratorioIaController({
    service: {
      listarDocumentos: async ({ db }) => { usadas.push(db); return [] },
      obtenerContexto: async ({ db, id }) => { usadas.push(db); return servicio.obtenerContexto({ db, id }) },
    },
  })
  const dbA = baseSoloLectura(filasA)
  const dbB = baseSoloLectura([]) // la empresa B no tiene el documento de A
  const responder = () => {
    const res = { cuerpo: null, json: (cuerpo) => { res.cuerpo = cuerpo } }
    return res
  }
  const resA = responder()
  await controller.obtenerContexto({ prismaEmpresa: dbA, params: { id: ID_PENDIENTE } }, resA, assert.fail)
  assert.equal(resA.cuerpo.documento.id, ID_PENDIENTE)
  let errorB = null
  await controller.obtenerContexto({ prismaEmpresa: dbB, params: { id: ID_PENDIENTE } }, responder(), (error) => { errorB = error })
  assert.equal(errorB.status, 404)
  assert.deepEqual(usadas, [dbA, dbB])
})

test('bandera: deshabilitado por defecto; sin ella los endpoints responden 404 sin autenticar ni leer', async () => {
  assert.equal(laboratorioIaHabilitado({}), false)
  assert.equal(laboratorioIaHabilitado({ [ENV_LABORATORIO_IA_HABILITADO]: '1' }), false)
  assert.equal(laboratorioIaHabilitado({ [ENV_LABORATORIO_IA_HABILITADO]: 'true' }), true)
  const respuesta = { estado: null, cuerpo: null, status(codigo) { this.estado = codigo; return this }, json(cuerpo) { this.cuerpo = cuerpo } }
  let siguio = false
  exigirLaboratorioIaHabilitado({ habilitado: () => false })({}, respuesta, () => { siguio = true })
  assert.deepEqual([respuesta.estado, siguio], [404, false])
  exigirLaboratorioIaHabilitado({ habilitado: () => true })({}, respuesta, () => { siguio = true })
  assert.equal(siguio, true)
})

test('rutas: cadena empresarial completa, lecturas y sin servicios de escritura', async () => {
  const [rutas, indice, servicioFuente, controlador] = await Promise.all([
    readFile(new URL('../src/routes/laboratorioIa.routes.js', import.meta.url), 'utf8'),
    readFile(new URL('../index.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/services/laboratorioIaService.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/controllers/laboratorioIa.controller.js', import.meta.url), 'utf8'),
  ])
  assert.match(rutas, /router\.use\(exigirLaboratorioSalvoOperativas\(OPERATIVAS\), autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa, exigirOcrEnOperativas\(OPERATIVAS\)\)/)
  // Presentaciones UNIDAD / PACK (Laboratorio 1, paso 1): un GET para recuperarlas, un PUT por renglón y un POST que informa el cambio de artículo, todos sobre el
  // archivo JSON del laboratorio.
  // Etapa 2: los POST reciben el matching elegido en pantalla y el PUT las decisiones; sólo escriben los
  // archivos JSON experimentales del laboratorio, nunca datos productivos. El último POST reverifica una
  // ejecución guardada sin escribir nada.
  assert.deepEqual([...rutas.matchAll(/router\.(\w+)\(/g)].map(([, metodo]) => metodo), ['use', 'use', 'get', 'get', 'get', 'put', 'post', 'post', 'get', 'post', 'get', 'get', 'put', 'post'])
  // El segundo `use` es la guardia de reserva de la factura (Etapa 1 de las interfaces operativas): sólo actúa sobre mutaciones.
  assert.match(rutas, /router\.use\('\/documentos\/:id', exigirReservaEnMutaciones\)/)
  assert.match(indice, /app\.use\('\/api\/laboratorio-ia', laboratorioIaRouter\)/)
  for (const fuente of [servicioFuente, controlador]) {
    assert.doesNotMatch(fuente, /\.(create|update|upsert|delete|createMany|updateMany|deleteMany)\(|\$transaction|\$executeRaw|\$queryRaw/)
  }
  // Sólo depende de lectores: ni Review, ni confirmación, aprendizaje, sincronización, OCR o IA.
  const importados = (fuente) => [...fuente.matchAll(/^import .* from '(.+)'$/gm)].map(([, modulo]) => modulo)
  assert.deepEqual(importados(servicioFuente), [
    'node:crypto', '../schemas/comprasDocumentoV2.schema.js', './documentStorage.js', './documentosComprasService.js', './interpretacionIntegralFacturaService.js',
    // Resolución de proveedor por CUIT exacto: el resolver único ya existente (sólo lectura).
    './resolucionDocumentoComprasService.js',
  ])
  // Del almacenamiento documental (Etapa 2, PDF original) sólo la lectura.
  assert.deepEqual([...servicioFuente.matchAll(/crearStorage\(\)\.(\w+)/g)].map(([, operacion]) => operacion), ['openReadStream'])
  assert.doesNotMatch(servicioFuente, /\.(put|moveToTrash|restoreFromTrash|deleteTrash)\(/)
  assert.deepEqual(importados(controlador), ['../services/laboratorioIaEntradaIntegral5Service.js', '../services/laboratorioIaInterpretacionService.js', '../services/laboratorioIaPresentacionesService.js', '../services/laboratorioIaService.js'])
  // El servicio de presentaciones no escribe en la base ni consulta a la IA, a HFSQL o a Review.
  const presentaciones = await readFile(new URL('../src/services/laboratorioIaPresentacionesService.js', import.meta.url), 'utf8')
  // `db` sólo se le pasa al lector de contexto; este servicio no accede a ninguna tabla.
  assert.doesNotMatch(presentaciones.replace(/^\s*\/\/.*$/gm, ''), /\bdb\.\w+|prisma|\$transaction|\$executeRaw|\$queryRaw|openai|windev|hfsql|Review/i)
  assert.doesNotMatch(servicioFuente, /consultarIA|crearServicio|extraerDocumento|crearDocumento|eliminar/)
  // Paso 2.1: la entrada INTEGRAL_5 sólo compone lecturas; no accede a tablas, no consulta a la IA ni ejecuta fórmulas.
  const entradaIntegral5 = (await Promise.all([
    readFile(new URL('../src/services/laboratorioIaEntradaIntegral5Service.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/domain/laboratorioIa/preparacionEntradaIntegral5.js', import.meta.url), 'utf8'),
  ])).map((fuente) => fuente.replace(/^\s*\/\/.*$/gm, '')).join('\n')
  assert.doesNotMatch(entradaIntegral5, /\bdb\.\w+|prisma|\$transaction|openai|crearCliente|responses\.create|writeFile|ejecuciones\.crear|ejecutarDerivaciones|crearEjecutorDerivaciones|prepararCondicionesJs|node:vm/i)
})

// Resolución temprana del proveedor SES por CUIT exacto (sin proveedor_id en el documento). Sólo lectura.
const CUIT_SIN_ASOCIAR = '30710998252'
const documentoSinProveedor = async () => {
  const [base] = await documentosBase()
  base.proveedor = null
  base.datos_json.proveedorExtraido = { ...base.datos_json.proveedorExtraido, cuit: CUIT_SIN_ASOCIAR }
  return base
}
// Base de empresa con proveedores locales; el SQL crudo del resolver real devuelve las coincidencias activas por CUIT.
const baseConProveedores = (filas, proveedores, consultasSql = []) => {
  const base = baseSoloLectura(filas)
  return new Proxy({}, {
    get: (_, nombre) => {
      if (nombre === '$queryRaw') {
        return async (consulta) => {
          consultasSql.push(consulta)
          return proveedores.filter(({ activo, cuit }) => activo && cuit.replace(/\D/g, '') === CUIT_SIN_ASOCIAR).map(({ id }) => ({ id }))
        }
      }
      if (nombre === 'compras_proveedores') {
        return { findUnique: async ({ where }) => structuredClone(proveedores.find(({ id }) => id === where.id) ?? null) }
      }
      return base[nombre]
    },
  })
}

test('proveedor por CUIT: una única coincidencia activa identifica al proveedor SES sin persistir nada', async () => {
  const fila = await documentoSinProveedor()
  const consultas = []
  const db = baseConProveedores([fila], [{ id: 2689, razon_social: 'GIUSEPPE DE LA TOSCANA S.A.', cuit: '30-71099825-2', activo: true }], consultas)
  const { documento } = await servicio.obtenerContexto({ db, id: ID_PENDIENTE })
  assert.deepEqual([documento.proveedor.id, documento.proveedor.razonSocial, documento.proveedor.cuit], [2689, 'GIUSEPPE DE LA TOSCANA S.A.', '30-71099825-2'])
  assert.equal(documento.proveedor.cuitImpreso, CUIT_SIN_ASOCIAR)
  assert.equal(consultas.length, 1)
})

test('proveedor por CUIT: sin coincidencia única (ninguna, inactiva o duplicada) no se asocia automáticamente', async () => {
  const fila = await documentoSinProveedor()
  const proveedor = (id, activo) => ({ id, razon_social: `P${id}`, cuit: CUIT_SIN_ASOCIAR, activo })
  for (const proveedores of [[], [proveedor(1, false)], [proveedor(1, true), proveedor(2, true)]]) {
    const { documento } = await servicio.obtenerContexto({ db: baseConProveedores([fila], proveedores), id: ID_PENDIENTE })
    assert.equal(documento.proveedor.id, null)
    assert.equal(documento.proveedor.cuitImpreso, CUIT_SIN_ASOCIAR)
  }
})

test('proveedor por CUIT: un proveedor ya asociado al documento no se reemplaza ni se consulta por CUIT', async () => {
  const filas = await documentosBase()
  const servicioEspia = crearLaboratorioIaService({ buscarProveedorPorCuit: async () => assert.fail('no debe resolver por CUIT') })
  const { documento } = await servicioEspia.obtenerContexto({ db: baseSoloLectura(filas), id: ID_PENDIENTE })
  assert.equal(documento.proveedor.id, 7)
})

test('proveedor por CUIT: el proveedor resuelto es el que usan el matching y la ejecución del Laboratorio 2', async () => {
  const fuente = await readFile(new URL('../src/services/laboratorio2Service.js', import.meta.url), 'utf8')
  assert.match(fuente, /proveedorId: documento\.proveedor\.id/)
  const pagina = await readFile(new URL('../../frontend/src/components/laboratorioIa/LaboratorioIaPage.jsx', import.meta.url), 'utf8')
  assert.match(pagina, /contexto\?\.documento\?\.proveedor\?\.id/)
})
