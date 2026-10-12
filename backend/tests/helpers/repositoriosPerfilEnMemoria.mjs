// Repositorios en memoria con la forma de acceso de Prisma que usan el perfil local y el mapping
// tributario. Cada empresa tiene los suyos; `crearEmpresaTransaccional` sólo compromete las
// escrituras de una transacción si su callback termina bien.

export const crearRepoPerfiles = (filas = []) => {
  const llamadas = []
  let secuencia = filas.length
  const buscar = (where) => {
    const clave = where.proveedor_id_categoria_version_contrato
    return filas.find((fila) => fila.proveedor_id === clave.proveedor_id
      && fila.categoria === clave.categoria && fila.version_contrato === clave.version_contrato)
  }
  return {
    filas,
    llamadas,
    findUnique: async ({ where }) => structuredClone(buscar(where) ?? null),
    upsert: async ({ where, create, update }) => {
      llamadas.push('upsert')
      const fila = buscar(where)
      if (!fila) {
        const nueva = { id: BigInt(++secuencia), ...structuredClone(create) }
        filas.push(nueva)
        return structuredClone(nueva)
      }
      const { revision, ...resto } = structuredClone(update)
      Object.assign(fila, resto)
      fila.revision += revision.increment
      return structuredClone(fila)
    },
  }
}

export const crearRepoMappingTributario = (filas = []) => {
  const llamadas = []
  let secuencia = filas.length
  const porClave = (where) => {
    const clave = where.proveedor_id_concepto_normalizado
    return filas.find((fila) => fila.proveedor_id === clave.proveedor_id && fila.concepto_normalizado === clave.concepto_normalizado)
  }
  return {
    filas,
    llamadas,
    findUnique: async ({ where }) => structuredClone(porClave(where) ?? null),
    findFirst: async ({ where }) => structuredClone(
      filas.find((fila) => Object.entries(where).every(([clave, valor]) => fila[clave] === valor)) ?? null,
    ),
    upsert: async ({ where, create, update }) => {
      llamadas.push('upsert')
      const fila = porClave(where)
      if (!fila) {
        const nueva = { id: BigInt(++secuencia), ...structuredClone(create) }
        filas.push(nueva)
        return structuredClone(nueva)
      }
      Object.assign(fila, structuredClone(update))
      return structuredClone(fila)
    },
  }
}

// Proxy que registra cualquier acceso a la tabla legacy de reglas económicas.
export const espiaLegacy = (accesos) => new Proxy({}, {
  get: (_objetivo, metodo) => async () => { accesos.push(String(metodo)) },
})

export const crearEmpresa = () => {
  const accesosLegacy = []
  return {
    accesosLegacy,
    db: {
      compras_perfil_interpretacion_factura: crearRepoPerfiles(),
      compras_tributos_mapeo_proveedor: crearRepoMappingTributario(),
      compras_interpretacion_economica_proveedor: espiaLegacy(accesosLegacy),
    },
  }
}

// Empresa cuya transacción trabaja sobre copias y sólo las compromete si el callback termina bien.
export const crearEmpresaTransaccional = () => {
  const estado = { perfiles: [], mappings: [], documentos: [] }
  const accesosLegacy = []
  const transaccion = async (callback) => {
    const copia = structuredClone(estado)
    const tx = {
      documentos: copia.documentos,
      compras_perfil_interpretacion_factura: crearRepoPerfiles(copia.perfiles),
      compras_tributos_mapeo_proveedor: crearRepoMappingTributario(copia.mappings),
      compras_interpretacion_economica_proveedor: espiaLegacy(accesosLegacy),
    }
    const resultado = await callback(tx)
    Object.assign(estado, copia)
    return resultado
  }
  return { estado, accesosLegacy, transaccion }
}
