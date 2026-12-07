// Doble mínimo de compras_documentos para la sección transaccional que confirma el Review operativo (anula la confirmación documental anterior).
export const crearDocumentosPendientesMemoria = (filas = new Map()) => ({
  filas,
  cliente: {
    compras_documentos: {
      updateMany: async ({ where, data }) => {
        const fila = filas.get(where.id)
        if (fila == null || (where.estado != null && fila.estado !== where.estado)) return { count: 0 }
        Object.assign(fila, structuredClone(data))
        return { count: 1 }
      },
      findUnique: async ({ where }) => (filas.has(where.id) ? structuredClone(filas.get(where.id)) : null),
    },
  },
})
