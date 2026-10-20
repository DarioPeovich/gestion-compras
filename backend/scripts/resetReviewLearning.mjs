import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import {
  desconectarPrismasEmpresa,
  obtenerPrismaEmpresa,
} from '../src/config/prismaEmpresaManager.js'
import { crearDocumentStorage } from '../src/services/documentStorage.js'

const TABLAS_APRENDIZAJE = Object.freeze([
  ['perfiles', 'compras_perfil_interpretacion_factura'],
  ['reglasEconomicas', 'compras_interpretacion_economica_proveedor'],
  ['mapeosCodigoArticulo', 'compras_articulos_mapeo_codigo_proveedor'],
  ['mapeosDescripcionArticulo', 'compras_articulos_mapeo_descripcion_proveedor'],
  ['mapeosTributarios', 'compras_tributos_mapeo_proveedor'],
])

const BASE_ENSAYO_VALIDA = /(?:^|_)(?:e2e|test)$/i
const UUID_VALIDO = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const serializar = (valor) => JSON.stringify(
  valor,
  (_clave, contenido) => typeof contenido === 'bigint' ? contenido.toString() : contenido,
  2,
)

const leerArgumentos = (argumentos) => {
  const valor = (nombre) => {
    const indice = argumentos.indexOf(nombre)
    return indice === -1 ? null : argumentos[indice + 1] ?? null
  }
  return {
    database: valor('--database'),
    confirmacion: valor('--confirm-database'),
    empresaId: valor('--empresa-id'),
    ejecutar: argumentos.includes('--execute'),
    incluirDocumentosPendientes: argumentos.includes('--include-pending-documents'),
  }
}

const inventarioProtegido = async (db) => ({
  documentos: await db.compras_documentos.count(),
  comprobantes: await db.compras_comprobantes.count(),
  proveedores: await db.compras_proveedores.count(),
  articulosCache: await db.compras_articulos_cache.count(),
  destinosTributariosEmpresa: await db.compras_tributos_destino_empresa.count(),
})

const leerAprendizaje = async (db) => Object.fromEntries(await Promise.all(
  TABLAS_APRENDIZAJE.map(async ([nombre, modelo]) => [nombre, await db[modelo].findMany()]),
))

const conteos = (filas) => Object.fromEntries(
  Object.entries(filas).map(([nombre, registros]) => [nombre, registros.length]),
)

const iguales = (izquierda, derecha) => serializar(izquierda) === serializar(derecha)

const main = async () => {
  const opciones = leerArgumentos(process.argv.slice(2))
  if (!opciones.database || !BASE_ENSAYO_VALIDA.test(opciones.database)) {
    throw new Error('Indicá con --database una base cuyo nombre termine en _e2e o _test')
  }
  if (opciones.ejecutar && opciones.confirmacion !== opciones.database) {
    throw new Error('Para ejecutar, --confirm-database debe coincidir exactamente con --database')
  }
  if (opciones.incluirDocumentosPendientes && !UUID_VALIDO.test(opciones.empresaId ?? '')) {
    throw new Error('Para limpiar documentos pendientes, indicá --empresa-id con un UUID válido')
  }

  const db = obtenerPrismaEmpresa(opciones.database)
  const [aprendizajeAntes, protegidosAntes, documentosPendientes] = await Promise.all([
    leerAprendizaje(db),
    inventarioProtegido(db),
    opciones.incluirDocumentosPendientes
      ? db.compras_documentos.findMany({
        where: { estado: 'PENDIENTE' },
        orderBy: { created_at: 'asc' },
      })
      : Promise.resolve([]),
  ])
  const resumen = {
    database: opciones.database,
    modo: opciones.ejecutar ? 'EXECUTE' : 'DRY_RUN',
    aprendizaje: conteos(aprendizajeAntes),
    documentosPendientes: documentosPendientes.length,
    preservado: protegidosAntes,
  }

  if (!opciones.ejecutar) {
    console.log(serializar(resumen))
    return
  }

  const marca = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-')
  const directorio = resolve('.local', 'review-reset')
  const respaldo = resolve(directorio, `${opciones.database}-${marca}.json`)
  await mkdir(directorio, { recursive: true })
  await writeFile(respaldo, serializar({
    creadoEn: new Date().toISOString(),
    database: opciones.database,
    aprendizaje: aprendizajeAntes,
    documentosPendientes,
    preservado: protegidosAntes,
  }), { encoding: 'utf8', flag: 'wx' })

  const archivosEnCuarentena = []
  const archivosFaltantes = []
  const storage = opciones.incluirDocumentosPendientes ? crearDocumentStorage() : null
  try {
    for (const documento of documentosPendientes) {
      const existe = await storage.exists({
        empresaId: opciones.empresaId,
        storageKey: documento.pdf_storage_key,
      })
      if (!existe) {
        archivosFaltantes.push({
          documentoId: documento.id,
          storageKey: documento.pdf_storage_key,
        })
        continue
      }
      const { trashKey } = await storage.moveToTrash({
        empresaId: opciones.empresaId,
        storageKey: documento.pdf_storage_key,
      })
      archivosEnCuarentena.push({
        documentoId: documento.id,
        storageKey: documento.pdf_storage_key,
        trashKey,
      })
    }

    await db.$transaction(async (tx) => {
      for (const [, modelo] of TABLAS_APRENDIZAJE) await tx[modelo].deleteMany()
      if (opciones.incluirDocumentosPendientes) {
        const eliminados = await tx.compras_documentos.deleteMany({ where: { estado: 'PENDIENTE' } })
        if (eliminados.count !== documentosPendientes.length) {
          throw new Error(`Se esperaban ${documentosPendientes.length} documentos pendientes y se eliminaron ${eliminados.count}`)
        }
      }
    })
  } catch (error) {
    for (const archivo of archivosEnCuarentena.reverse()) {
      await storage.restoreFromTrash({
        empresaId: opciones.empresaId,
        storageKey: archivo.storageKey,
        trashKey: archivo.trashKey,
      }).catch(() => {})
    }
    throw error
  }

  const [aprendizajeDespues, protegidosDespues] = await Promise.all([
    leerAprendizaje(db),
    inventarioProtegido(db),
  ])
  const restantes = conteos(aprendizajeDespues)
  if (Object.values(restantes).some((cantidad) => cantidad !== 0)) {
    throw new Error(`La verificación posterior encontró aprendizaje restante: ${serializar(restantes)}`)
  }
  if (!iguales(protegidosAntes, protegidosDespues)) {
    const esperados = opciones.incluirDocumentosPendientes
      ? { ...protegidosAntes, documentos: protegidosAntes.documentos - documentosPendientes.length }
      : protegidosAntes
    if (!iguales(esperados, protegidosDespues)) {
      throw new Error('Cambió un conteo protegido durante el reinicio')
    }
  }

  console.log(serializar({
    ...resumen,
    respaldo,
    archivosEnCuarentena,
    archivosFaltantes,
    aprendizajeDespues: restantes,
    preservadoDespues: protegidosDespues,
  }))
}

try {
  await main()
} finally {
  await desconectarPrismasEmpresa()
}
