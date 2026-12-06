// Hook de carga (node:module register) SÓLO PARA PRUEBAS: sustituye, sin tocar el código de producción, los módulos que necesitan sesión, base de datos o PostgreSQL,
// para ejercitar los routers y controladores REALES de Laboratorio 2 con usuarios autenticados y reservas en memoria. Cada módulo conserva todas sus demás
// exportaciones (se reexportan desde el original); sólo se reemplaza la indicada, tomándola de globalThis.__pruebas.
const DEFAULT = ['middleware/autenticarRequest.js', 'middleware/resolverContextoEmpresa.js', 'middleware/resolverPrismaEmpresa.js', 'services/laboratorioIaService.js', 'services/laboratorioIaPresentacionesService.js']
// Además de la exportación por defecto, algunos módulos sustituyen exportaciones nombradas: las del circuito OPERATIVO (PostgreSQL) se reemplazan por su equivalente en memoria.
const NOMBRADAS = {
  'services/almacenReservasDocumentoPg.js': ['crearAlmacenReservasPg', 'tomarReservaEnTransaccionPg'],
  'services/laboratorioIaPresentacionesService.js': ['presentacionesOperativasService'],
  'services/ejecucionesEconomicasOperativasRepositorioPg.js': ['crearEjecucionesEconomicasOperativasRepositorioPg'],
}

export async function load(url, context, siguiente) {
  if (url.includes('?real')) return siguiente(url, context)
  const ruta = [...DEFAULT, ...Object.keys(NOMBRADAS)].find((clave) => url.endsWith(`/src/${clave}`))
  if (ruta == null) return siguiente(url, context)
  const lineas = [`export * from '${url}?real'`]
  if (DEFAULT.includes(ruta)) lineas.push(`export default globalThis.__pruebas['${ruta}']`)
  for (const nombre of NOMBRADAS[ruta] ?? []) lineas.push(`export const ${nombre} = globalThis.__pruebas['${nombre}']`)
  return { format: 'module', shortCircuit: true, source: lineas.join('\n') }
}
