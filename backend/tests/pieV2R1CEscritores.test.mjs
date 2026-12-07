import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'

import { crearDocumentosComprasController } from '../src/controllers/documentosCompras.controller.js'
import { ERRORES_PIE_V2, PieV2Error } from '../src/domain/interpretacionPie/erroresPieV2.js'
import { superarVigentePieV2 } from '../src/domain/interpretacionPie/persistenciaPieV2.js'
import { invalidarConfirmacionDocumental } from '../src/services/invalidacionConfirmacionDocumentalService.js'
import { crearResolucionDocumentoComprasService } from '../src/services/resolucionDocumentoComprasService.js'
import { crearVerificacionDocumentalService } from '../src/services/verificacionDocumentalService.js'
import { FECHA_2, USUARIO, bloqueVigente, documentoV2Base } from './helpers/pieV2Persistido.mjs'

// R1C — ningún escritor puede dejar VIGENTE una interpretación del pie v2 calculada sobre evidencia que
// cambió. Los escritores de evidencia (Verificación Documental, resolución automática, confirmación v1)
// rechazan con un vigente; sólo la historia puede seguir y se conserva exactamente.

const DOCUMENTO_ID = '66666666-6666-4666-8666-666666666666'
const UPDATED_AT = new Date('2026-10-16T09:00:00.000Z')
const JSON_UPDATED_AT = new Date('2026-10-16T09:30:00.000Z')
const AHORA = new Date('2026-10-17T10:00:00.000Z')

const historial = () => superarVigentePieV2({ bloque: bloqueVigente(), fecha: FECHA_2, usuarioId: USUARIO, motivo: 'DESCARTE_EXPLICITO' })
const conBloque = async (bloque) => ({ ...(await documentoV2Base()), verificacionDocumental: { confirmada: true }, ...(bloque === undefined ? {} : { interpretacionPieV2: bloque }) })

// Prisma de prueba: una sola fila y registro de las escrituras. La escritura evalúa su `where` contra la
// fila guardada; `cambioConcurrente` la modifica DESPUÉS de la lectura (otro escritor en el medio).
const crearDb = ({ datos, count = 1, cambioConcurrente = null }) => {
  const escrituras = []
  const guardada = { id: DOCUMENTO_ID, estado: 'PENDIENTE', updated_at: UPDATED_AT, json_updated_at: JSON_UPDATED_AT }
  const leer = () => {
    const fila = { ...guardada, datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2', proveedor_id: null }
    if (cambioConcurrente) Object.assign(guardada, cambioConcurrente)
    return fila
  }
  const coincide = (where) => Object.entries(where).every(([clave, valor]) => (
    valor instanceof Date ? guardada[clave]?.getTime() === valor.getTime() : guardada[clave] === valor
  ))
  const db = {
    escrituras,
    compras_documentos: {
      findFirst: async ({ where }) => (where.id === DOCUMENTO_ID && where.estado === 'PENDIENTE' ? leer() : null),
      findUnique: async ({ where }) => (where.id === DOCUMENTO_ID ? leer() : null),
      updateMany: async (args) => {
        if (count === 0 || !coincide(args.where)) return { count: 0 }
        escrituras.push(structuredClone(args))
        return { count: 1 }
      },
    },
    $transaction: async (callback) => callback(db),
  }
  return db
}
const rechazo = async (promesa) => {
  try { await promesa } catch (error) { return error }
  assert.fail('se esperaba un rechazo')
}

// ── Verificación Documental ──
const verificar = (db, extra = {}) => crearVerificacionDocumentalService({ ahora: () => AHORA })
  .confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: true, usuarioId: USUARIO, ...extra })

test('Verificación Documental con vigente, sin correcciones: 409 PIE_V2_VIGENTE y cero escrituras', async () => {
  const db = crearDb({ datos: await conBloque(bloqueVigente()) })
  const error = await rechazo(verificar(db))
  assert.ok(error instanceof PieV2Error)
  assert.deepEqual([error.code, error.status, error.message], ['PIE_V2_VIGENTE', 409, ERRORES_PIE_V2.PIE_V2_VIGENTE.mensaje])
  assert.match(error.message, /modificar la evidencia o continuar por un camino v1/)
  assert.equal(db.escrituras.length, 0)
  const desconfirmar = await rechazo(verificar(db, { confirmada: false }))
  assert.equal(desconfirmar.code, 'PIE_V2_VIGENTE', 'ni siquiera cambia el flag confirmada')
  assert.equal(db.escrituras.length, 0)
})

test('Verificación Documental con vigente y correcciones: el mismo rechazo, sin escribir', async () => {
  // `numero` es un campo de encabezado admitido: la misma corrección sobre un documento con sólo
  // historia modifica efectivamente la evidencia, así que el rechazo no es por un parche filtrado.
  const correcciones = { encabezado: { numero: '99999999' } }
  const conHistoria = crearDb({ datos: await conBloque(historial()) })
  await verificar(conHistoria, { correcciones })
  assert.equal(conHistoria.escrituras[0].data.datos_json.encabezado.numero, '99999999')
  const db = crearDb({ datos: await conBloque(bloqueVigente()) })
  assert.equal((await rechazo(verificar(db, { correcciones }))).code, 'PIE_V2_VIGENTE')
  assert.equal(db.escrituras.length, 0)
})

test('Verificación Documental con bloque persistido inválido: PIE_V2_PERSISTIDO_INVALIDO', async () => {
  const bloque = historial()
  bloque.superados[0].extra = true
  const db = crearDb({ datos: await conBloque(bloque) })
  assert.equal((await rechazo(verificar(db))).code, 'PIE_V2_PERSISTIDO_INVALIDO')
  assert.equal(db.escrituras.length, 0)
})

test('Verificación Documental con sólo historia: modifica y conserva íntegro el bloque, con control optimista y metadata', async () => {
  const bloque = historial()
  const db = crearDb({ datos: await conBloque(bloque) })
  await verificar(db, { confirmada: false })
  assert.equal(db.escrituras.length, 1)
  const [{ where, data }] = db.escrituras
  assert.deepEqual(where, { id: DOCUMENTO_ID, estado: 'PENDIENTE', updated_at: UPDATED_AT, json_updated_at: JSON_UPDATED_AT })
  assert.deepEqual(data.datos_json.interpretacionPieV2, bloque)
  assert.deepEqual(data.datos_json.verificacionDocumental, { confirmada: false })
  assert.deepEqual([data.json_updated_at, data.json_updated_by_usuario_id], [AHORA, USUARIO])
  assert.equal(Object.hasOwn(data, 'updated_at'), false, 'la versión que conserva Review no cambia')
})

test('Verificación Documental: carrera en la escritura → PIE_V2_CONCURRENCIA', async () => {
  const db = crearDb({ datos: await conBloque(undefined), count: 0 })
  const error = await rechazo(verificar(db))
  assert.deepEqual([error.code, error.status], ['PIE_V2_CONCURRENCIA', 409])
})

test('Verificación Documental sin pie v2: el comportamiento anterior no cambia', async () => {
  const db = crearDb({ datos: await conBloque(undefined) })
  const resultado = await verificar(db)
  assert.deepEqual(resultado.verificacionDocumental, { confirmada: true })
  assert.equal(db.escrituras.length, 1)
  assert.equal(Object.hasOwn(db.escrituras[0].data.datos_json, 'interpretacionPieV2'), false)
})

const respuesta = () => {
  const res = { statusCode: 200, cuerpo: null }
  res.status = (codigo) => { res.statusCode = codigo; return res }
  res.json = (cuerpo) => { res.cuerpo = cuerpo; return res }
  return res
}

test('el controlador de Verificación expone el código cerrado y pasa el usuario autenticado', async () => {
  const llamadas = []
  const controller = crearDocumentosComprasController({
    verificacionService: { confirmarVerificacion: async (args) => { llamadas.push(args); throw new PieV2Error('PIE_V2_VIGENTE') } },
  })
  const res = respuesta()
  await controller.verificarDocumentacion(
    { prismaEmpresa: {}, params: { id: DOCUMENTO_ID }, body: { confirmada: true }, auth: { usuarioId: USUARIO } },
    res, (error) => assert.fail(`no debe llegar al middleware genérico: ${error}`),
  )
  assert.deepEqual([res.statusCode, res.cuerpo], [409, { ok: false, error: ERRORES_PIE_V2.PIE_V2_VIGENTE.mensaje, code: 'PIE_V2_VIGENTE' }])
  assert.equal(llamadas[0].usuarioId, USUARIO)
})

// ── Resolución automática ──
const crearResolucion = (llamadas, transformar = (datos) => datos) => crearResolucionDocumentoComprasService({
  ahora: () => AHORA,
  resolverDatos: async ({ datos }) => {
    llamadas.push('resolverDatos')
    return { datos: transformar({ ...datos, proveedorResuelto: { estado: 'RESUELTO', proveedorId: 7 } }), proveedorId: 7 }
  },
})

test('resolución automática con vigente: rechaza antes de ejecutar resolverDatos y no escribe', async () => {
  const llamadas = []
  const db = crearDb({ datos: await conBloque(bloqueVigente()) })
  const error = await rechazo(crearResolucion(llamadas).resolverDocumento({ db, documentoId: DOCUMENTO_ID, usuarioId: USUARIO }))
  assert.deepEqual([error.code, error.status], ['PIE_V2_VIGENTE', 409])
  assert.deepEqual(llamadas, [])
  assert.equal(db.escrituras.length, 0)
})

test('resolución automática con bloque inválido: rechazo cerrado PIE_V2_PERSISTIDO_INVALIDO', async () => {
  const llamadas = []
  const db = crearDb({ datos: await conBloque({ version: 1, vigente: null, superados: [] }) })
  assert.equal((await rechazo(crearResolucion(llamadas).resolverDocumento({ db, documentoId: DOCUMENTO_ID, usuarioId: USUARIO }))).code, 'PIE_V2_PERSISTIDO_INVALIDO')
  assert.deepEqual(llamadas, [])
  assert.equal(db.escrituras.length, 0)
})

test('resolución automática con sólo historia: funciona y conserva exactamente la historia aunque resolverDatos la pierda', async () => {
  const bloque = historial()
  const llamadas = []
  const db = crearDb({ datos: await conBloque(bloque) })
  const sinBloque = ({ interpretacionPieV2: _perdido, ...resto }) => resto
  await crearResolucion(llamadas, sinBloque).resolverDocumento({ db, documentoId: DOCUMENTO_ID, usuarioId: USUARIO })
  assert.deepEqual(llamadas, ['resolverDatos'])
  assert.equal(db.escrituras.length, 1)
  assert.deepEqual(db.escrituras[0].data.datos_json.interpretacionPieV2, bloque)
})

test('resolución automática sin pie v2: comportamiento anterior y nunca fabrica un bloque', async () => {
  const llamadas = []
  const db = crearDb({ datos: await conBloque(undefined) })
  const fabricar = (datos) => ({ ...datos, interpretacionPieV2: historial() })
  await crearResolucion(llamadas, fabricar).resolverDocumento({ db, documentoId: DOCUMENTO_ID, usuarioId: USUARIO })
  assert.equal(db.escrituras.length, 1)
  assert.equal(Object.hasOwn(db.escrituras[0].data.datos_json, 'interpretacionPieV2'), false)
})

// ── Inventario de escritores de compras_documentos ──
// Toda escritura sobre compras_documentos en src/ está clasificada. Un escritor nuevo hace fallar esta
// prueba hasta que se clasifique (y, si modifica evidencia, se proteja con exigirSinPieV2Vigente).
const INVENTARIO = Object.freeze({
  'controllers/comprobantes.controller.js': { escrituras: 2, clase: 'NO_MODIFICA_EVIDENCIA' },
  'services/confirmacionRevisionDocumentoComprasService.js': { escrituras: 2, clase: 'PROTEGIDO_CONTRA_VIGENTE' },
  'services/documentosComprasService.js': { escrituras: 3, clase: 'JSON_INICIAL_O_ELIMINACION' },
  // Escribe datos_json aun con un vigente, y por eso no usa la barrera: sólo puede retirar la marca de
  // confirmación documental (resultadoRevision), que no es evidencia del pie.
  'services/invalidacionConfirmacionDocumentalService.js': { escrituras: 2, clase: 'SOLO_RETIRA_CONFIRMACION' },
  'services/pieV2DocumentoService.js': { escrituras: 1, clase: 'DESCARTE_EXPLICITO' },
  'services/resolucionDocumentoComprasService.js': { escrituras: 1, clase: 'PROTEGIDO_CONTRA_VIGENTE' },
  'services/verificacionDocumentalService.js': { escrituras: 1, clase: 'PROTEGIDO_CONTRA_VIGENTE' },
})

const fuentesSrc = async () => {
  const raiz = new URL('../src/', import.meta.url)
  const archivos = (await readdir(raiz, { recursive: true })).filter((nombre) => nombre.endsWith('.js')).map((nombre) => nombre.replaceAll('\\', '/'))
  return Promise.all(archivos.map(async (nombre) => [nombre, await readFile(new URL(nombre, raiz), 'utf8')]))
}

test('inventario: toda escritura sobre compras_documentos está clasificada', async () => {
  const encontrados = {}
  for (const [nombre, fuente] of await fuentesSrc()) {
    const cantidad = [...fuente.matchAll(/compras_documentos\.(?:update|updateMany|create|createMany|upsert|delete|deleteMany)\(/g)].length
    if (cantidad > 0) encontrados[nombre] = cantidad
  }
  assert.deepEqual(encontrados, Object.fromEntries(Object.entries(INVENTARIO).map(([nombre, { escrituras }]) => [nombre, escrituras])))
})

test('inventario: los protegidos aplican la barrera antes de escribir; los demás no tocan evidencia', async () => {
  const fuentes = Object.fromEntries(await fuentesSrc())
  for (const [nombre, { clase }] of Object.entries(INVENTARIO)) {
    const fuente = fuentes[nombre]
    if (clase === 'PROTEGIDO_CONTRA_VIGENTE') {
      const barrera = Math.max(fuente.indexOf('exigirSinPieV2Vigente('), fuente.indexOf('protegerPieV2EnConfirmacionCliente('))
      // La confirmación define la escritura de contingencia en una función auxiliar ANTERIOR, pero sólo
      // la invoca después de la barrera: se comparan los puntos de ejecución (llamada y escritura final).
      const puntos = nombre.endsWith('confirmacionRevisionDocumentoComprasService.js')
        ? [fuente.indexOf('return confirmarContingencia({'), fuente.lastIndexOf('compras_documentos.updateMany(')]
        : [fuente.indexOf('compras_documentos.updateMany(')]
      for (const punto of puntos) assert.ok(barrera > 0 && punto > barrera, `${nombre}: la barrera va antes de escribir`)
    }
    if (clase === 'SOLO_RETIRA_CONFIRMACION') {
      assert.deepEqual(fuente.match(/delete datos\b[.[\w'"\]]*/g), ['delete datos.resultadoRevision'], `${nombre}: sólo retira la confirmación`)
      assert.doesNotMatch(fuente, /\bdatos(?:\.\w+|\[[^\]]*\])+\s*=(?!=)/, `${nombre}: nunca asigna sobre datos_json`)
    }
    if (clase === 'NO_MODIFICA_EVIDENCIA') {
      for (const [, bloque] of fuente.matchAll(/compras_documentos\.updateMany\(\{([\s\S]*?)\n\s*\}\)/g)) {
        assert.doesNotMatch(bloque, /datos_json/, `${nombre}: sólo cambia estado y vínculos, nunca datos_json`)
      }
    }
  }
  const documentos = fuentes['services/documentosComprasService.js']
  assert.match(documentos, /datos_json: \{ equals: Prisma\.DbNull \}/, 'la extracción sólo escribe sobre un JSON inexistente')
  assert.match(documentos, /compras_documentos\.create\(\{\s*data: \{(?![^}]*datos_json)/, 'el alta crea el documento sin datos_json')
})

// ── Invalidación de la confirmación documental ──
// Registra las operaciones en orden sobre una sola fila.
const invalidar = async ({ datos, estado = 'PENDIENTE' }) => {
  const operaciones = []
  await invalidarConfirmacionDocumental({
    documentoId: DOCUMENTO_ID, usuarioId: USUARIO, fecha: AHORA,
    tx: {
      compras_documentos: {
        updateMany: async (args) => {
          operaciones.push(['escribir', structuredClone(args)])
          return { count: estado === args.where.estado ? 1 : 0 }
        },
        findUnique: async () => {
          operaciones.push(['leer'])
          return { datos_json: structuredClone(datos) }
        },
      },
    },
  })
  return operaciones
}
const DOCUMENTO_PENDIENTE = Object.freeze({ id: DOCUMENTO_ID, estado: 'PENDIENTE' })
const BLOQUEO = Object.freeze(['escribir', { where: DOCUMENTO_PENDIENTE, data: { updated_at: AHORA } }])

test('invalidación con vigente: sólo retira resultadoRevision; la evidencia y el pie v2 quedan exactos', async () => {
  const evidencia = await conBloque(bloqueVigente())
  const operaciones = await invalidar({ datos: { ...evidencia, resultadoRevision: { version: 1 } } })
  assert.deepEqual(operaciones, [
    BLOQUEO,
    ['leer'],
    ['escribir', { where: DOCUMENTO_PENDIENTE, data: { datos_json: evidencia, json_updated_at: AHORA, json_updated_by_usuario_id: USUARIO } }],
  ])
})

// No condiciona por los tokens leídos: escribe la fila ANTES de leerla. Ese bloqueo impide pisar a otro
// escritor, y el nuevo updated_at hace fallar a quien haya leído la versión anterior.
test('invalidación: bloquea la fila antes de leer; sin confirmación o fuera de PENDIENTE no toca datos_json', async () => {
  assert.deepEqual(await invalidar({ datos: await conBloque(bloqueVigente()) }), [BLOQUEO, ['leer']])
  assert.deepEqual(await invalidar({ datos: null }), [BLOQUEO, ['leer']])
  assert.deepEqual(await invalidar({ datos: await conBloque(undefined), estado: 'PROCESADO' }), [BLOQUEO])
})

// ── Concurrencia con dos tokens: updated_at y json_updated_at leídos en la transacción ──
// Verificación cambia json_updated_at sin tocar updated_at: un escritor condicionado sólo por updated_at
// pisaría una verificación concurrente. Otro escritor cambia aquí json_updated_at y deja igual updated_at.
const CONCURRENTE = Object.freeze({ json_updated_at: new Date('2026-10-16T09:45:00.000Z') })
const AMBOS_TOKENS = Object.freeze({ id: DOCUMENTO_ID, estado: 'PENDIENTE', updated_at: UPDATED_AT, json_updated_at: JSON_UPDATED_AT })

test('resolución automática condiciona por ambos tokens; json_updated_at concurrente → conflicto sin escribir', async () => {
  const db = crearDb({ datos: await conBloque(undefined) })
  await crearResolucion([]).resolverDocumento({ db, documentoId: DOCUMENTO_ID, usuarioId: USUARIO })
  assert.deepEqual(db.escrituras[0].where, AMBOS_TOKENS)
  const enCarrera = crearDb({ datos: await conBloque(undefined), cambioConcurrente: CONCURRENTE })
  const error = await rechazo(crearResolucion([]).resolverDocumento({ db: enCarrera, documentoId: DOCUMENTO_ID, usuarioId: USUARIO }))
  assert.equal(error.status, 409)
  assert.match(error.message, /cambió/)
  assert.equal(enCarrera.escrituras.length, 0)
})

const descartar = async (db, payload = { updatedAt: UPDATED_AT.toISOString() }) => {
  const { crearPieV2DocumentoService } = await import('../src/services/pieV2DocumentoService.js')
  return crearPieV2DocumentoService({ ahora: () => AHORA }).descartarInterpretacionPieV2({ db, id: DOCUMENTO_ID, payload, usuarioId: USUARIO })
}

test('descarte condiciona por ambos tokens; json_updated_at concurrente con updated_at igual → PIE_V2_CONCURRENCIA', async () => {
  const db = crearDb({ datos: await conBloque(bloqueVigente()) })
  await descartar(db)
  assert.deepEqual(db.escrituras[0].where, AMBOS_TOKENS)
  const enCarrera = crearDb({ datos: await conBloque(bloqueVigente()), cambioConcurrente: CONCURRENTE })
  const error = await rechazo(descartar(enCarrera))
  assert.deepEqual([error.code, error.status], ['PIE_V2_CONCURRENCIA', 409])
  assert.equal(enCarrera.escrituras.length, 0)
})

test('Verificación: json_updated_at concurrente → PIE_V2_CONCURRENCIA sin escribir; nunca modifica updated_at', async () => {
  const enCarrera = crearDb({ datos: await conBloque(undefined), cambioConcurrente: CONCURRENTE })
  assert.equal((await rechazo(verificar(enCarrera))).code, 'PIE_V2_CONCURRENCIA')
  assert.equal(enCarrera.escrituras.length, 0)
  const db = crearDb({ datos: await conBloque(undefined) })
  await verificar(db)
  assert.deepEqual(db.escrituras[0].where, AMBOS_TOKENS)
  assert.equal(Object.hasOwn(db.escrituras[0].data, 'updated_at'), false)
})

test('contrato del frontend sin cambios: ningún payload ni respuesta pública incorpora json_updated_at', async () => {
  const { SolicitudPieV2Error } = await import('../src/services/pieV2DocumentoService.js')
  const conToken = { updatedAt: UPDATED_AT.toISOString(), jsonUpdatedAt: JSON_UPDATED_AT.toISOString() }
  const db = crearDb({ datos: await conBloque(bloqueVigente()) })
  assert.ok((await rechazo(descartar(db, conToken))) instanceof SolicitudPieV2Error, 'el descarte acepta exactamente { updatedAt }')
  assert.equal(db.escrituras.length, 0)
  const resultado = await verificar(crearDb({ datos: await conBloque(undefined) }))
  assert.deepEqual(Object.keys(resultado).sort(), ['huellasEvidencia', 'verificacionDocumental'])
  const servicioFrontend = await readFile(new URL('../../frontend/src/services/documentosComprasService.js', import.meta.url), 'utf8')
  assert.doesNotMatch(servicioFrontend, /json_updated_at|jsonUpdatedAt/)
})

test('todo escritor transaccional de datos_json condiciona su escritura por ambos tokens leídos', async () => {
  const fuentes = Object.fromEntries(await fuentesSrc())
  const escritores = { 'services/confirmacionRevisionDocumentoComprasService.js': 2, 'services/resolucionDocumentoComprasService.js': 1,
    'services/pieV2DocumentoService.js': 1, 'services/verificacionDocumentalService.js': 1 }
  for (const [nombre, cantidad] of Object.entries(escritores)) {
    const condiciones = fuentes[nombre].split('compras_documentos.updateMany({').slice(1).map((resto) => resto.slice(0, resto.indexOf('data:')))
    assert.equal(condiciones.length, cantidad, nombre)
    for (const where of condiciones) {
      assert.match(where, /updated_at: documento\.updated_at/, nombre)
      assert.match(where, /json_updated_at: documento\.json_updated_at/, nombre)
    }
  }
})
