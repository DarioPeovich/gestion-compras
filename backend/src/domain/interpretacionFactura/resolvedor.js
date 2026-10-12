import {
  ESTADOS_COMPATIBILIDAD,
  construirContextoBusquedaPortable,
  evaluarAlcanceDocumento,
  evaluarCompatibilidadPerfil,
} from './compatibilidad.js'
import { proyectarPerfilEnPropuesta } from './proyeccion.js'
import { validarYNormalizarPropuesta } from './propuesta.js'
import { exigirReferenciasExistentes } from './verificacion.js'

// Estados del resolvedor. Ninguno significa "todo resuelto": una propuesta de perfil compatible
// puede conservar `pendientes`, `advertencias` y `bloqueos`. El origen es metadata aparte.
export const ESTADOS_RESOLUCION = Object.freeze({
  DOCUMENTO_CONFIRMADO: 'DOCUMENTO_CONFIRMADO',
  PERFIL_COMPATIBLE: 'PERFIL_COMPATIBLE',
  SIN_PERFIL_COMPATIBLE: 'SIN_PERFIL_COMPATIBLE',
  FUERA_DE_ALCANCE: 'FUERA_DE_ALCANCE',
})

const fuenteValida = (fuente) => fuente != null && typeof fuente.obtener === 'function'

const proveedorIdLocal = (datos) => (datos?.proveedorResuelto?.estado === 'RESUELTO'
  && Number.isSafeInteger(datos.proveedorResuelto.proveedorId)
  ? datos.proveedorResuelto.proveedorId
  : null)

// Resolvedor desacoplado de las fuentes de interpretación. Es puro: no conoce bases, tablas, red
// ni IA; sólo orquesta fuentes y dependencias inyectadas. Prioridad:
//   1. interpretación confirmada del mismo documento;
//   2. perfil LOCAL compatible;
//   3. perfil GLOBAL compatible (futuro);
//   4. ausencia de perfil (estado explícito, sin inventar interpretación).
//
// Fuentes inyectadas:
//   fuenteDocumento.obtener({ datos }) -> PropuestaInterpretacionFactura (origen DOCUMENTO) | null
//     OBLIGATORIA (ver services/fuenteInterpretacionDocumentoConfirmadoService.js).
//   fuenteLocal.obtener({ ...contextoPortable, local: { proveedorId } }) -> { perfil, metadata } | null
//     recupera el perfil activo por identidad local de empresa/proveedor, CUIT, categoría y versión;
//     la firma es sólo un indicio y no debe usarse como clave excluyente.
//   fuenteGlobal.obtener(contextoPortable) -> { perfil, metadata } | null
//     `contextoPortable` = { version, categoria, cuit, firma, estructura: { columnas, pie } }: nunca
//     recibe el documento, sus líneas, importes ni datos comerciales.
//   dependenciasLocales: ver proyeccion.js (maestro por línea y traducción de tributos lógicos).
// La compatibilidad y la proyección contra el documento se ejecutan siempre localmente.
//
// Resultado: { estado, origen, propuesta | null, metadata | null, descartados, motivo }
export const crearResolvedorInterpretacionFactura = ({
  fuenteDocumento,
  fuenteLocal = null,
  fuenteGlobal = null,
  dependenciasLocales = {},
} = {}) => {
  if (!fuenteValida(fuenteDocumento)) {
    throw new TypeError('El resolvedor requiere una fuente de interpretación confirmada del documento')
  }
  for (const fuente of [fuenteLocal, fuenteGlobal]) {
    if (fuente !== null && !fuenteValida(fuente)) throw new TypeError('Fuente de perfiles inválida')
  }

  return {
    resolver: async ({ datos }) => {
      const alcance = evaluarAlcanceDocumento(datos)
      if (!alcance.enAlcance) {
        return {
          estado: ESTADOS_RESOLUCION.FUERA_DE_ALCANCE,
          origen: null,
          propuesta: null,
          metadata: null,
          descartados: [],
          motivo: alcance.motivo,
        }
      }

      const confirmada = await fuenteDocumento.obtener({ datos })
      if (confirmada != null) {
        const propuesta = validarYNormalizarPropuesta(confirmada)
        if (propuesta.origen !== 'DOCUMENTO') {
          throw new TypeError('La fuente del documento debe producir una propuesta con origen DOCUMENTO')
        }
        return {
          estado: ESTADOS_RESOLUCION.DOCUMENTO_CONFIRMADO,
          origen: 'DOCUMENTO',
          propuesta: exigirReferenciasExistentes(propuesta, datos),
          metadata: null,
          descartados: [],
          motivo: null,
        }
      }

      const portable = construirContextoBusquedaPortable(datos)
      const consultas = [
        ['LOCAL', fuenteLocal, () => ({ ...structuredClone(portable), local: { proveedorId: proveedorIdLocal(datos) } })],
        // La fuente global sólo recibe el contexto portable (copia propia).
        ['GLOBAL', fuenteGlobal, () => structuredClone(portable)],
      ]
      const descartados = []
      for (const [origen, fuente, contexto] of consultas) {
        const candidato = fuente === null ? null : await fuente.obtener(contexto())
        if (candidato == null) continue
        const compatibilidad = evaluarCompatibilidadPerfil(candidato.perfil, datos)
        if (compatibilidad.estado !== ESTADOS_COMPATIBILIDAD.COMPATIBLE) {
          descartados.push({ origen, estado: compatibilidad.estado, motivos: compatibilidad.motivos })
          continue
        }
        return {
          estado: ESTADOS_RESOLUCION.PERFIL_COMPATIBLE,
          origen,
          propuesta: await proyectarPerfilEnPropuesta({
            perfil: compatibilidad.perfil,
            columnas: compatibilidad.columnas,
            datos,
            origen,
            dependenciasLocales,
          }),
          metadata: candidato.metadata ?? null,
          descartados,
          motivo: null,
        }
      }

      return {
        estado: ESTADOS_RESOLUCION.SIN_PERFIL_COMPATIBLE,
        origen: null,
        propuesta: null,
        metadata: null,
        descartados,
        motivo: null,
      }
    },
  }
}
