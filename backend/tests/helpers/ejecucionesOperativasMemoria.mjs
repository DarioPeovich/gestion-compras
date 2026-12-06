import { familiaDeEjecucion } from '../../src/services/laboratorio2HidratacionService.js'
import { crearEjecucionesEconomicasOperativasRepositorioPg } from '../../src/services/ejecucionesEconomicasOperativasRepositorioPg.js'

const FAMILIA_OPERATIVA = 'FISCAL_AUTONOMA_SIN_PACK_1'

// Cliente tipo Prisma en memoria sólo para la tabla de ejecuciones económicas operativas: permite probar el servicio con el REPOSITORIO REAL sin PostgreSQL.
// `fallar` permite inyectar fallos de escritura por operación ('create' | 'update') y `descartarCommit` simula la reversión silenciosa de un commit.
export const crearClienteEjecucionesMemoria = () => {
  const filas = new Map()
  const control = { fallar: null, descartar: null }
  const copia = (valor) => structuredClone(valor)
  const tabla = {
    create: async ({ data }) => {
      if (control.fallar === 'create') throw new Error('fallo simulado al crear')
      if (control.descartar === 'create') return copia(data)
      filas.set(data.ejecucion_id, copia(data))
      return copia(data)
    },
    update: async ({ where, data }) => {
      if (control.fallar === 'update') throw new Error('fallo simulado al actualizar')
      if (control.descartar === 'update') return copia(data)
      filas.set(where.ejecucion_id, { ...filas.get(where.ejecucion_id), ...copia(data) })
      return copia(filas.get(where.ejecucion_id))
    },
    findUnique: async ({ where }) => (filas.has(where.ejecucion_id) ? copia(filas.get(where.ejecucion_id)) : null),
    findMany: async ({ where }) => [...filas.values()].filter((fila) => fila.documento_id === where.documento_id).sort((a, b) => b.created_at - a.created_at).map(copia),
    findFirst: async ({ where }) => [...filas.values()].filter((fila) => fila.documento_id === where.documento_id && fila.familia === where.familia && fila.pdf_sha256 === where.pdf_sha256 && fila.estado === where.estado).sort((a, b) => b.created_at - a.created_at).map(copia)[0] ?? null,
  }
  return {
    filas,
    control,
    cliente: { compras_ejecuciones_economicas_operativas: tabla, $queryRaw: async () => [] },
  }
}

// Repositorio real con un cliente en memoria: ignora `db` y `tx` recibidos y usa el propio. `ahora` avanza un milisegundo por evento para ordenar por created_at.
export const crearEjecucionesOperativasEnMemoria = ({ nuevoId } = {}) => {
  const memoria = crearClienteEjecucionesMemoria()
  let reloj = Date.parse('2026-12-04T10:00:00.000Z')
  const repo = crearEjecucionesEconomicasOperativasRepositorioPg({
    familiaDeEjecucion,
    esFamiliaOperativa: (familia) => familia === FAMILIA_OPERATIVA,
    ahora: () => new Date((reloj += 1000)),
    ...(nuevoId == null ? {} : { nuevoId }),
  })
  const sustituir = (operacion) => (parametros) => operacion({ ...parametros, db: memoria.cliente, tx: memoria.cliente })
  return {
    memoria,
    repo: {
      crear: sustituir(repo.crear),
      actualizar: sustituir(repo.actualizar),
      obtener: sustituir(repo.obtener),
      listar: sustituir(repo.listar),
      obtenerVigente: sustituir(repo.obtenerVigente),
    },
  }
}
