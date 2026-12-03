/* global structuredClone */
// Simulador de la administración de parámetros por empresa (Etapa 2). DATOS FICTICIOS en memoria: no abre bases ni usa el catálogo operativo (el parámetro de IVA se reproduce aquí con su definición real).
// Usa el CÓDIGO REAL del backend: servicio de parámetros, controladores, middleware de empresa seleccionada y errorHandler (vía servidor.mjs);
// sólo la base de cada empresa y la lista de empresas son dobles en memoria. El rol lo fija la ruta (la autorización por rol está probada en el backend).
import { CODIGOS_PARAMETROS, ParametrosError, crearCatalogoParametros } from '../../backend/src/domain/parametros/catalogoParametros.js'
import { crearControladoresParametros, NIVELES_ADMIN_EMPRESA, NIVELES_ADMIN_SES } from '../../backend/src/controllers/parametros.controller.js'
import { crearResolverEmpresaSeleccionada } from '../../backend/src/middleware/resolverEmpresaSeleccionada.js'
import { crearServicioParametros } from '../../backend/src/services/parametrosEmpresaService.js'

export const EMPRESA_PARAMETROS_A = 'aaaaaaaa-1111-4111-8111-111111111111'
export const EMPRESA_PARAMETROS_B = 'bbbbbbbb-2222-4222-8222-222222222222'
export const EMPRESA_PARAMETROS_INACTIVA = 'cccccccc-3333-4333-8333-333333333333'

const base = { descripcion: 'Parámetro ficticio sólo para evaluar la pantalla; no existe en el catálogo operativo.' }
const CATALOGO = crearCatalogoParametros([
  { ...base, clave: 'demo.control_activo', nombre: 'Control de ejemplo activado', descripcion: 'Booleano: habilita o inhabilita una función ficticia.', seccion: 'Funciones', tipo: 'booleano', nivelAcceso: 'EMPRESA', valorPredeterminado: true },
  { ...base, clave: 'demo.dias_aviso', nombre: 'Días de aviso', descripcion: 'Entero entre 1 y 30.', seccion: 'Funciones', tipo: 'entero', minimo: 1, maximo: 30, nivelAcceso: 'EMPRESA', valorPredeterminado: 7 },
  { ...base, clave: 'demo.tasa_porcentaje', nombre: 'Tasa de ejemplo (%)', descripcion: 'Decimal entre 0 y 100, hasta 2 decimales.', seccion: 'Valores predeterminados', tipo: 'decimal', decimales: 2, minimo: 0, maximo: 100, nivelAcceso: 'EMPRESA', valorPredeterminado: 21 },
  { ...base, clave: 'demo.leyenda', nombre: 'Leyenda de ejemplo', descripcion: 'Texto de hasta 30 caracteres.', seccion: 'Valores predeterminados', tipo: 'texto', longitudMaxima: 30, nivelAcceso: 'EMPRESA', valorPredeterminado: 'Texto de ejemplo' },
  { ...base, clave: 'demo.modo_calculo', nombre: 'Modo de cálculo', descripcion: 'Selección entre opciones fijas.', seccion: 'Funciones', tipo: 'seleccion', opciones: ['Estricto', 'Tolerante', 'Manual'], nivelAcceso: 'EMPRESA', valorPredeterminado: 'Estricto' },
  { ...base, clave: 'comprobantes.iva_alicuota_predeterminada', nombre: 'Alícuota de IVA predeterminada', descripcion: 'Alícuota que se preselecciona en las filas y conceptos nuevos del ingreso de comprobantes. Las opciones son las alícuotas del catálogo de IVA de la empresa.', seccion: 'Ingreso de comprobantes', tipo: 'seleccion', origenOpciones: 'IVA_ALICUOTAS', nivelAcceso: 'EMPRESA', valorPredeterminado: '21' },
  { ...base, clave: 'ocr.habilitado', nombre: 'Habilitar OCR', descripcion: 'Habilita el circuito operativo de OCR de Documentos de Compras (carga y captura de documentos, Preparación, Revisión y ejecuciones de IA). Deshabilitado, se bloquea su uso; el ingreso manual y la consulta de comprobantes no se modifican y no se elimina ningún documento ni resultado.', seccion: 'OCR', tipo: 'booleano', nivelAcceso: 'SUPERVISOR', valorPredeterminado: true },
  { ...base, clave: 'demo.tope_supervisor', nombre: 'Tope exclusivo del Supervisor', descripcion: 'Sólo lo ve y lo modifica el Supervisor (no aparece para el administrador de la empresa).', seccion: 'Controles del Supervisor', tipo: 'entero', minimo: 0, maximo: 1000, nivelAcceso: 'SUPERVISOR', valorPredeterminado: 100 },
  { ...base, clave: 'demo.habilitacion_supervisor', nombre: 'Habilitación contratada', descripcion: 'Booleano exclusivo del Supervisor.', seccion: 'Controles del Supervisor', tipo: 'booleano', nivelAcceso: 'SUPERVISOR', valorPredeterminado: false },
])

const crearDbMemoria = () => {
  const filas = new Map()
  const copia = (fila) => ({ ...fila, valor: structuredClone(fila.valor) })
  return {
    filas,
    compras_parametros: {
      findMany: async () => [...filas.values()].sort((a, b) => a.clave.localeCompare(b.clave)).map(copia),
      findUnique: async ({ where }) => (filas.has(where.clave) ? copia(filas.get(where.clave)) : null),
      createMany: async ({ data }) => { for (const fila of data) if (!filas.has(fila.clave)) filas.set(fila.clave, structuredClone(fila)); return { count: data.length } },
      updateMany: async ({ where, data }) => {
        const fila = filas.get(where.clave)
        if (!fila || fila.updated_at.getTime() !== where.updated_at.getTime()) return { count: 0 }
        Object.assign(fila, data)
        return { count: 1 }
      },
    },
  }
}

const EMPRESAS = [
  { id: EMPRESA_PARAMETROS_A, razonSocial: 'EMPRESA FICTICIA A S.A.', cuit: '30700000001', postgresDatabase: 'ficticia_a', windevApiUrl: 'http://a.invalid', activa: true },
  { id: EMPRESA_PARAMETROS_B, razonSocial: 'EMPRESA FICTICIA B S.R.L.', cuit: '30700000002', postgresDatabase: 'ficticia_b', windevApiUrl: 'http://b.invalid', activa: true },
  { id: EMPRESA_PARAMETROS_INACTIVA, razonSocial: 'EMPRESA FICTICIA C (baja)', cuit: '30700000003', postgresDatabase: 'ficticia_c', windevApiUrl: 'http://c.invalid', activa: false },
]

// Catálogo de IVA simulado de la empresa (WinDev): se puede dejar inaccesible para ver cómo responde la administración.
let catalogoIva = { disponible: true, porcentajes: ['0', '10.5', '21', '27'] }
let dbs
export const reiniciarParametros = async () => {
  catalogoIva = { disponible: true, porcentajes: ['0', '10.5', '21', '27'] }
  dbs = { ficticia_a: crearDbMemoria(), ficticia_b: crearDbMemoria() }
  for (const db of Object.values(dbs)) await crearServicioParametros({ db, catalogo: CATALOGO, registrar: () => {} }).inicializar()
}
await reiniciarParametros()

const resolverOpciones = async () => {
  if (!catalogoIva.disponible) throw new ParametrosError(CODIGOS_PARAMETROS.OPCIONES_NO_DISPONIBLES, 'No se pudo consultar el catálogo de IVA de la empresa para validar el parámetro.', 503)
  return catalogoIva.porcentajes
}
const crearServicio = (db) => crearServicioParametros({ db, catalogo: CATALOGO, resolverOpciones, registrar: () => {} })
const controlesEmpresa = crearControladoresParametros({ niveles: NIVELES_ADMIN_EMPRESA, crearServicio })
const controlesSes = crearControladoresParametros({ niveles: NIVELES_ADMIN_SES, crearServicio })
const resolverEmpresa = crearResolverEmpresaSeleccionada({
  db: { sesEmpresa: { findUnique: async ({ where }) => EMPRESAS.find((empresa) => empresa.id === where.id) ?? null } },
  obtenerPrisma: (nombre) => dbs[nombre],
})

const invocar = (controlador, req) => new Promise((resolver, rechazar) => { controlador(req, { json: resolver }, rechazar) })
const SUPERVISOR = { rol: 'ADMIN_SES', empresaId: null }

// La empresa del administrador de empresa simulado es siempre la A.
export const crearRutasParametros = () => [
  ['GET', /^\/parametros$/, () => invocar(controlesEmpresa.listar, { prismaEmpresa: dbs.ficticia_a })],
  ['PUT', /^\/parametros\/([^/]+)$/, ({ m, cuerpo }) => invocar(controlesEmpresa.actualizar, { prismaEmpresa: dbs.ficticia_a, params: { clave: decodeURIComponent(m[1]) }, body: cuerpo })],
  ['GET', /^\/admin\/empresas$/, () => ({ ok: true, empresas: EMPRESAS })],
  ['GET', /^\/admin\/empresas\/([^/]+)\/parametros$/, async ({ m }) => {
    const req = { auth: SUPERVISOR, params: { empresaId: decodeURIComponent(m[1]) } }
    await new Promise((resolver, rechazar) => resolverEmpresa(req, {}, (error) => (error ? rechazar(error) : resolver())))
    return invocar(controlesSes.listar, req)
  }],
  ['PUT', /^\/admin\/empresas\/([^/]+)\/parametros\/([^/]+)$/, async ({ m, cuerpo }) => {
    const req = { auth: SUPERVISOR, params: { empresaId: decodeURIComponent(m[1]), clave: decodeURIComponent(m[2]) }, body: cuerpo }
    await new Promise((resolver, rechazar) => resolverEmpresa(req, {}, (error) => (error ? rechazar(error) : resolver())))
    return invocar(controlesSes.actualizar, req)
  }],
  ['POST', /^\/simulador\/parametros\/catalogo-iva$/, ({ cuerpo }) => { catalogoIva = { ...catalogoIva, ...cuerpo }; return { ok: true } }],
  // Herramienta del simulador: otro usuario cambia un valor mientras se edita (para ver el aviso de conflicto) o se deja un valor inválido.
  ['POST', /^\/simulador\/parametros\/modificar-externo$/, ({ cuerpo }) => {
    const fila = dbs.ficticia_a.filas.get(cuerpo.clave)
    fila.valor = cuerpo.valor
    fila.updated_at = new Date(fila.updated_at.getTime() + 5000)
    return { ok: true }
  }],
  ['POST', /^\/simulador\/parametros\/quitar$/, ({ cuerpo }) => { dbs.ficticia_a.filas.delete(cuerpo.clave); return { ok: true } }],
]
