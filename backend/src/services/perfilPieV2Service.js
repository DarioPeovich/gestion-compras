import { ESTADOS_COMPATIBILIDAD, cuitDelDocumento, evaluarCompatibilidadPerfil } from '../domain/interpretacionFactura/compatibilidad.js'
import { CATEGORIA_FACTURA, VERSION_CONTRATO_INTERPRETACION_FACTURA } from '../domain/interpretacionFactura/normalizacion.js'
import { crearFuentePerfilInterpretacionFacturaLocal } from './perfilInterpretacionFacturaLocalService.js'

// Pie v2 aprendido del perfil LOCAL del proveedor confirmado en la revisión (sólo lectura, base de la
// empresa efectiva). Misma fuente que GET /revision: proveedor local + CUIT del documento + categoría +
// versión, con hash y CUIT verificados; nunca otro proveedor ni otra empresa. La sección se usa sólo si la
// ESTRUCTURA del perfil es compatible con el documento (las columnas que un control podría sumar y las
// demás capacidades de la estructura); la correspondencia de cada regla con las observaciones la decide
// después la proyección, observación por observación.
//   { estado: 'SIN_PERFIL' }                                    sin perfil activo o sin pie v2 aprendido
//   { estado: 'INCOMPATIBLE', referencia }                      estructura no compatible (no se aplica)
//   { estado: 'COMPATIBLE', referencia, seccion }               pie v2 aplicable a este documento
// `referencia` = { perfilId, revision }: la trazabilidad que el operador ve y que la confirmación exige.
export const ESTADOS_PERFIL_PIE_V2 = Object.freeze(['SIN_PERFIL', 'INCOMPATIBLE', 'COMPATIBLE'])

const idPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0

export const leerPerfilPieV2Compatible = async ({ db, datos, proveedorId }) => {
  const cuit = cuitDelDocumento(datos)
  if (cuit === null || !idPositivo(proveedorId)) return { estado: 'SIN_PERFIL' }
  const encontrado = await crearFuentePerfilInterpretacionFacturaLocal({ db }).obtener({
    cuit, categoria: CATEGORIA_FACTURA, version: VERSION_CONTRATO_INTERPRETACION_FACTURA, local: { proveedorId },
  })
  if (encontrado == null || encontrado.perfil.pieV2 == null) return { estado: 'SIN_PERFIL' }
  const referencia = { perfilId: encontrado.metadata.perfilId, revision: encontrado.metadata.revision }
  const estructura = evaluarCompatibilidadPerfil(encontrado.perfil, datos).secciones?.estructura
  if (estructura?.estado !== ESTADOS_COMPATIBILIDAD.COMPATIBLE) return { estado: 'INCOMPATIBLE', referencia }
  return { estado: 'COMPATIBLE', referencia, seccion: structuredClone(encontrado.perfil.pieV2) }
}
