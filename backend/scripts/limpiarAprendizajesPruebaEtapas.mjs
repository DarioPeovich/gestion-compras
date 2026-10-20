import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Limpieza ACOTADA de aprendizajes históricos de UN proveedor para la prueba limpia de la IA por
// etapas de Review V2. Por defecto sólo muestra la vista previa (lectura): no modifica nada.
//
// Qué consulta cada etapa (y por eso se limpia):
//   Cantidad y presentación → compras_proveedores.semantica_cantidad_default (preselección inicial)
//   Columnas del detalle    → compras_interpretacion_economica_proveedor (prellenado de tributos)
//   Economía del detalle    → compras_interpretacion_economica_proveedor (evaluación y REGLA_VIGENTE)
//   Pie (fase posterior)    → compras_tributos_mapeo_proveedor
//   Perfil de factura       → compras_perfil_interpretacion_factura (se escribe; hoy no se consulta)
//   Matching de artículos   → compras_articulos_mapeo_{codigo,descripcion}_proveedor (SÓLO con
//                             --incluir-mapeos-articulos: es la asociación aprendida código/descripción
//                             del proveedor → artículo SES; sin ella el operador vuelve a asociar).
// Las solicitudes a la IA no reciben aprendizajes: sólo evidencia documental, datos maestros y las
// decisiones del operador de la sesión.
//
// NUNCA se modifican: artículos (cache, códigos de barras, presentaciones, precios), proveedores (salvo
// la columna aprendida semantica_cantidad_default del proveedor elegido), documentos, comprobantes ni
// destinos tributarios de la empresa.
//
// Uso (vista previa):
//   node scripts/limpiarAprendizajesPruebaEtapas.mjs --database <base> --proveedor-id <id> [--documento-id <uuid>]
// Ejecución (respaldo JSON previo + transacción + verificación posterior):
//   ... --execute --confirm-database <base> --confirm-proveedor-id <id>

const UUID_VALIDO = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export const APRENDIZAJES_POR_ETAPA = Object.freeze([
  { clave: 'reglasEconomicas', modelo: 'compras_interpretacion_economica_proveedor', etapas: ['COLUMNAS', 'ECONOMIA'] },
  { clave: 'mapeosTributariosPie', modelo: 'compras_tributos_mapeo_proveedor', etapas: ['PIE'] },
  { clave: 'perfilesFactura', modelo: 'compras_perfil_interpretacion_factura', etapas: [] },
  { clave: 'mapeosCodigoArticulo', modelo: 'compras_articulos_mapeo_codigo_proveedor', etapas: ['MATCHING'], opcional: true },
  { clave: 'mapeosDescripcionArticulo', modelo: 'compras_articulos_mapeo_descripcion_proveedor', etapas: ['MATCHING'], opcional: true },
])

// Capas del propio documento que una reapertura reutiliza. El script NO las modifica: si existen,
// la vista previa lo advierte (la prueba limpia requiere un documento sin decisiones previas).
export const CAPAS_REVIEW_DOCUMENTO = Object.freeze([
  'clasificacionRenglonesConfirmada',
  'interpretacionColumnasDetalleConfirmada',
  'resolucionCantidadDocumento',
  'interpretacionDescuentosConfirmada',
  'interpretacionEconomicaConfirmada', // incluye snapshotHistorico
  'interpretacionPieObservadoConfirmada',
  'resolucionesPieFactura',
])
const CAPAS_REVIEW_RENGLON = Object.freeze(['resolucionCantidad', 'resolucionEconomica'])

export const leerArgumentos = (argumentos) => {
  const valor = (nombre) => {
    const indice = argumentos.indexOf(nombre)
    return indice === -1 ? null : argumentos[indice + 1] ?? null
  }
  const opciones = {
    database: valor('--database'),
    proveedorId: Number(valor('--proveedor-id')),
    documentoId: valor('--documento-id'),
    incluirMapeosArticulos: argumentos.includes('--incluir-mapeos-articulos'),
    ejecutar: argumentos.includes('--execute'),
    confirmacionDatabase: valor('--confirm-database'),
    confirmacionProveedorId: Number(valor('--confirm-proveedor-id')),
  }
  if (!opciones.database) throw new Error('Indicá la base con --database')
  if (!Number.isSafeInteger(opciones.proveedorId) || opciones.proveedorId <= 0) {
    throw new Error('Indicá el proveedor con --proveedor-id (entero positivo)')
  }
  if (opciones.documentoId != null && !UUID_VALIDO.test(opciones.documentoId)) {
    throw new Error('--documento-id debe ser un UUID')
  }
  if (opciones.ejecutar && (opciones.confirmacionDatabase !== opciones.database
    || opciones.confirmacionProveedorId !== opciones.proveedorId)) {
    throw new Error('Para ejecutar, --confirm-database y --confirm-proveedor-id deben coincidir exactamente')
  }
  return opciones
}

export const aprendizajesSeleccionados = ({ incluirMapeosArticulos }) => APRENDIZAJES_POR_ETAPA
  .filter((aprendizaje) => !aprendizaje.opcional || incluirMapeosArticulos)

// Capas de Review ya presentes en el documento (sólo diagnóstico).
export const capasReviewPresentes = (datos) => {
  if (datos == null || typeof datos !== 'object') return []
  const documento = CAPAS_REVIEW_DOCUMENTO.filter((capa) => datos[capa] != null)
  const renglones = (Array.isArray(datos.lineas) ? datos.lineas : []).flatMap((linea) => (
    CAPAS_REVIEW_RENGLON.filter((capa) => linea?.[capa] != null).map((capa) => `lineas[${linea.numeroLinea}].${capa}`)
  ))
  const articulosConfirmados = (Array.isArray(datos.lineas) ? datos.lineas : [])
    .filter((linea) => linea?.resolucionArticulo?.estado === 'RESUELTO')
    .map((linea) => `lineas[${linea.numeroLinea}].resolucionArticulo (RESUELTO)`)
  return [...documento, ...renglones, ...articulosConfirmados]
}

const serializar = (valor) => JSON.stringify(
  valor,
  (_clave, contenido) => typeof contenido === 'bigint' ? contenido.toString() : contenido,
  2,
)

const inventarioProtegido = async (db, proveedorId, seleccionados) => {
  const modelosSeleccionados = new Set(seleccionados.map(({ modelo }) => modelo))
  const mapeosConservados = {}
  for (const { clave, modelo } of APRENDIZAJES_POR_ETAPA.filter(({ modelo }) => !modelosSeleccionados.has(modelo))) {
    mapeosConservados[clave] = await db[modelo].count({ where: { proveedor_id: proveedorId } })
  }
  return {
    articulosCache: await db.compras_articulos_cache.count(),
    proveedores: await db.compras_proveedores.count(),
    documentos: await db.compras_documentos.count(),
    comprobantes: await db.compras_comprobantes.count(),
    destinosTributariosEmpresa: await db.compras_tributos_destino_empresa.count(),
    ...mapeosConservados,
  }
}

const leerAprendizajes = async (db, proveedorId, seleccionados) => Object.fromEntries(await Promise.all(
  seleccionados.map(async ({ clave, modelo }) => [clave, await db[modelo].findMany({ where: { proveedor_id: proveedorId } })]),
))

const resumenFilas = (clave, filas) => filas.map((fila) => {
  if (clave === 'reglasEconomicas') return { destino: fila.destino, activo: fila.activo }
  if (clave === 'mapeosTributariosPie') return { concepto: fila.concepto_original_ultimo, activo: fila.activo }
  if (clave === 'perfilesFactura') return { categoria: fila.categoria, revision: fila.revision, activo: fila.activo }
  if (clave === 'mapeosCodigoArticulo') return { codigoProveedor: fila.codigo_proveedor, articuloId: fila.hfsql_articulos_id }
  return { descripcionProveedor: fila.descripcion_proveedor, articuloId: fila.hfsql_articulos_id }
})

const main = async () => {
  const opciones = leerArgumentos(process.argv.slice(2))
  const { desconectarPrismasEmpresa, obtenerPrismaEmpresa } = await import('../src/config/prismaEmpresaManager.js')
  const db = obtenerPrismaEmpresa(opciones.database)
  try {
    const proveedor = await db.compras_proveedores.findUnique({
      where: { id: opciones.proveedorId },
      select: { id: true, razon_social: true, cuit: true, semantica_cantidad_default: true },
    })
    if (proveedor == null) throw new Error(`No existe el proveedor ${opciones.proveedorId} en ${opciones.database}`)
    const documento = opciones.documentoId == null
      ? null
      : await db.compras_documentos.findUnique({
        where: { id: opciones.documentoId },
        select: { id: true, estado: true, proveedor_id: true, datos_json: true },
      })
    if (opciones.documentoId != null && documento == null) throw new Error(`No existe el documento ${opciones.documentoId}`)
    if (documento?.proveedor_id != null && documento.proveedor_id !== opciones.proveedorId) {
      throw new Error(`El documento pertenece al proveedor ${documento.proveedor_id}, no al ${opciones.proveedorId}`)
    }

    const seleccionados = aprendizajesSeleccionados(opciones)
    const [antes, protegidosAntes] = await Promise.all([
      leerAprendizajes(db, opciones.proveedorId, seleccionados),
      inventarioProtegido(db, opciones.proveedorId, seleccionados),
    ])
    const vistaPrevia = {
      database: opciones.database,
      modo: opciones.ejecutar ? 'EXECUTE' : 'VISTA_PREVIA',
      proveedor: { id: proveedor.id, razonSocial: proveedor.razon_social, cuit: proveedor.cuit },
      seEliminaria: Object.fromEntries(seleccionados.map(({ clave, etapas }) => [clave, {
        etapas,
        filas: antes[clave].length,
        detalle: resumenFilas(clave, antes[clave]),
      }])),
      seReiniciaria: { 'compras_proveedores.semantica_cantidad_default': proveedor.semantica_cantidad_default },
      mapeosArticulosIncluidos: opciones.incluirMapeosArticulos,
      documento: documento == null ? null : {
        id: documento.id,
        estado: documento.estado,
        capasReviewPresentes: capasReviewPresentes(documento.datos_json),
        nota: 'El script no modifica el documento. Si tiene capas de Review presentes, no es un documento limpio.',
      },
      preservado: protegidosAntes,
    }
    if (!opciones.ejecutar) {
      console.log(serializar(vistaPrevia))
      return
    }

    const marca = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-')
    const directorio = resolve('.local', 'review-reset')
    const respaldo = resolve(directorio, `${opciones.database}-proveedor-${opciones.proveedorId}-${marca}.json`)
    await mkdir(directorio, { recursive: true })
    await writeFile(respaldo, serializar({
      creadoEn: new Date().toISOString(),
      database: opciones.database,
      proveedor,
      aprendizajes: antes,
      preservado: protegidosAntes,
    }), { encoding: 'utf8', flag: 'wx' })

    await db.$transaction(async (tx) => {
      for (const { clave, modelo } of seleccionados) {
        const { count } = await tx[modelo].deleteMany({ where: { proveedor_id: opciones.proveedorId } })
        if (count !== antes[clave].length) throw new Error(`${modelo}: se esperaban ${antes[clave].length} filas y se eliminaron ${count}`)
      }
      await tx.compras_proveedores.update({
        where: { id: opciones.proveedorId },
        data: { semantica_cantidad_default: null },
      })
    })

    const [despues, protegidosDespues] = await Promise.all([
      leerAprendizajes(db, opciones.proveedorId, seleccionados),
      inventarioProtegido(db, opciones.proveedorId, seleccionados),
    ])
    const restantes = Object.fromEntries(Object.entries(despues).map(([clave, filas]) => [clave, filas.length]))
    if (Object.values(restantes).some((cantidad) => cantidad !== 0)) {
      throw new Error(`Quedó aprendizaje del proveedor: ${serializar(restantes)}`)
    }
    if (serializar(protegidosAntes) !== serializar(protegidosDespues)) {
      throw new Error('Cambió un conteo protegido durante la limpieza')
    }
    console.log(serializar({ ...vistaPrevia, respaldo, restantes, preservadoDespues: protegidosDespues }))
  } finally {
    await desconectarPrismasEmpresa()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main()
}
