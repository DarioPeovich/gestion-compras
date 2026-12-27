import { CATALOGO_PARAMETROS } from '../domain/parametros/catalogoParametros.js'
import { inicializarTesoreria, verificarTesoreria } from './inicializacionTesoreria.js'
import { crearServicioParametros } from './parametrosEmpresaService.js'

// Lógica de la inicialización integral y la verificación de parámetros por empresa, separada del script de línea de comandos
// (scripts/inicializarParametros.mjs) para poder probarla de punta a punta con catálogos ficticios y bases descartables.
//
// Sin --execute sólo verifica (faltantes, inválidos, obsoletos) y NO escribe. Con --execute inserta únicamente los parámetros
// faltantes con su valor predeterminado: no sobrescribe valores existentes, no corrige inválidos y no borra obsoletos.
// La misma ejecución verifica o crea Tesorería General y Caja General (documento 14, sección 18.2), con la misma regla: sólo lo que falta.
// No crea la tabla (requiere la migración aplicada). Una base inconsistente o con error deja codigoSalida = 1.

export const leerArgumentosInicializacion = (argumentos) => {
  const valor = (nombre) => {
    const indice = argumentos.indexOf(nombre)
    return indice === -1 ? null : argumentos[indice + 1] ?? null
  }
  return {
    database: valor('--database'),
    confirmacionBase: valor('--confirm-database'),
    empresasActivas: argumentos.includes('--empresas-activas'),
    confirmaTodas: argumentos.includes('--confirm-all'),
    ejecutar: argumentos.includes('--execute'),
  }
}

// dependencias: { obtenerDb(nombreBase), listarBasesActivas(), catalogo?, registrar?, tesoreria? } (inyectables; el script real aporta las de producción).
export const ejecutarInicializacionParametros = async (argumentos, { obtenerDb, listarBasesActivas, catalogo = CATALOGO_PARAMETROS, registrar, tesoreria = { verificar: verificarTesoreria, inicializar: inicializarTesoreria } } = {}) => {
  const opciones = leerArgumentosInicializacion(argumentos)
  if (Boolean(opciones.database) === opciones.empresasActivas) {
    throw new Error('Indicá exactamente una opción: --database <base> o --empresas-activas')
  }
  if (opciones.ejecutar && opciones.database && opciones.confirmacionBase !== opciones.database) {
    throw new Error('Para ejecutar, --confirm-database debe coincidir exactamente con --database')
  }
  if (opciones.ejecutar && opciones.empresasActivas && !opciones.confirmaTodas) {
    throw new Error('Para ejecutar sobre todas las empresas activas, agregá --confirm-all')
  }

  const bases = opciones.empresasActivas ? await listarBasesActivas() : [opciones.database]
  const modo = opciones.ejecutar ? 'EXECUTE' : 'VERIFICACION'
  const resultados = []
  for (const database of bases) {
    try {
      const db = obtenerDb(database)
      const servicio = crearServicioParametros({ db, catalogo, ...(registrar ? { registrar } : {}) })
      const resultado = opciones.ejecutar ? await servicio.inicializar() : await servicio.verificar()
      const base = opciones.ejecutar ? await tesoreria.inicializar(db) : await tesoreria.verificar(db)
      resultados.push({ database, modo, ...resultado, tesoreria: base, consistente: resultado.consistente && base.faltantes.length === 0 })
    } catch (error) {
      resultados.push({ database, modo, error: error.code ?? error.message, consistente: false })
    }
  }
  return { resultados, codigoSalida: resultados.every((resultado) => resultado.consistente) ? 0 : 1 }
}
