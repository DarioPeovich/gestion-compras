// WebDev SIMULADO con el contrato de `POST /apicompras/articulos-proveedores/actualizar` y de las lecturas `por-id` / `por-proveedor`.
// Es un doble: modela el contrato descrito por el propietario (docs/01-Backend/05-Integracion-Node-WinDev.md), NO el procedimiento real.
// La concurrencia simultánea real del endpoint no está cubierta por ningún doble.

const respuesta = (cuerpo, status = 200) => ({ status, ok: status >= 200 && status < 300, json: async () => cuerpo })

export const crearWebDevSimulado = ({ relaciones = [], proveedorHfsqlId = 83 } = {}) => {
  // relaciones: [{ proveedorId, articuloId, codigo ('0' = sin código), pack }]
  const filas = relaciones.map((relacion) => ({ ...relacion }))
  const llamadas = []
  const simulador = {
    filas,
    llamadas,
    // Fallas controladas del POST: 'PERDIDA_TRAS_APLICAR' (se aplica y la respuesta se pierde), 'PERDIDA_SIN_APLICAR', 'HTTP500_TRAS_APLICAR', 'JSON_INVALIDO'.
    fallaPost: null,
    fallaLectura: false,
    posts: () => llamadas.filter(({ tipo }) => tipo === 'POST'),
    relacion: (articuloId, proveedorId = proveedorHfsqlId) => filas.find((fila) => fila.proveedorId === proveedorId && fila.articuloId === articuloId) ?? null,
  }

  const aplicar = (item) => {
    if (item.actualizarPackCompra === true && !(typeof item.packCompra === 'number' && item.packCompra > 0)) {
      return { ok: false, error: `Pack de compra inválido para el artículo ${item.articulosID}` }
    }
    if (item.actualizarCodigoProveedor === true) {
      const titulares = filas.filter((fila) => fila.proveedorId === item.proveedoresID && fila.codigo === item.codigoProveedor && fila.articuloId !== item.articulosID)
      if (titulares.length > 1) return { ok: false, conflictoCodigoProveedor: true, duplicadosHistoricos: true, codigoProveedor: item.codigoProveedor, cantidadConflictos: titulares.length, error: 'El código está asignado a varios artículos' }
      if (titulares.length === 1) {
        const [titular] = titulares
        const autorizado = item.autorizarReasignacionCodigo === true && item.articuloAnteriorID === titular.articuloId
        if (!autorizado) {
          return { conflictoCodigoProveedor: true, codigoProveedor: item.codigoProveedor, articuloActualID: titular.articuloId, articuloSolicitadoID: item.articulosID, ok: false, error: 'Código de proveedor asignado a otro artículo' }
        }
        titular.codigo = '0'
        simulador.ultimoReasignado = true
      }
    }
    let fila = simulador.relacion(item.articulosID, item.proveedoresID)
    if (fila == null) {
      fila = { proveedorId: item.proveedoresID, articuloId: item.articulosID, codigo: '0', pack: 0 }
      filas.push(fila)
    }
    if (item.actualizarCodigoProveedor === true) fila.codigo = item.codigoProveedor
    if (item.actualizarPackCompra === true) fila.pack = item.packCompra
    const reasignado = simulador.ultimoReasignado === true
    simulador.ultimoReasignado = false
    return { ok: true, procesados: 1, codigoReasignado: reasignado }
  }

  const ficha = (articuloId, proveedorId) => {
    const fila = simulador.relacion(articuloId, proveedorId)
    return { articulos_id: articuloId, descripcion: `Artículo ${articuloId}`, relacion_existe: fila != null, pack_compra: fila?.pack ?? 0, artic_proveed_id: fila?.codigo ?? '' }
  }

  simulador.fetchImpl = async (url, opciones = {}) => {
    const { pathname } = new URL(url)
    if ((opciones.method ?? 'GET') === 'POST') {
      const cuerpo = JSON.parse(opciones.body)
      llamadas.push({ tipo: 'POST', pathname, cuerpo })
      if (pathname !== '/apicompras/articulos-proveedores/actualizar') return respuesta({ ok: false, error: 'ruta' }, 404)
      if (cuerpo.items.length !== 1) return respuesta({ ok: false, error: 'Se admite un único elemento por solicitud' })
      if (simulador.fallaPost === 'PERDIDA_SIN_APLICAR') throw new Error('socket hang up')
      const resultado = aplicar(cuerpo.items[0])
      if (simulador.fallaPost === 'PERDIDA_TRAS_APLICAR') throw new Error('socket hang up')
      if (simulador.fallaPost === 'HTTP500_TRAS_APLICAR') return respuesta({ ok: false }, 500)
      if (simulador.fallaPost === 'JSON_INVALIDO') return { status: 200, ok: true, json: async () => { throw new SyntaxError('JSON') } }
      return respuesta(resultado)
    }
    llamadas.push({ tipo: 'GET', pathname })
    if (simulador.fallaLectura) throw new Error('timeout')
    const porId = /\/apicompras\/articulos\/por-id\/(\d+)\/(\d+)$/.exec(pathname)
    if (porId) return respuesta([ficha(Number(porId[2]), Number(porId[1]))])
    const porProveedor = /\/apicompras\/articulos\/por-proveedor\/(\d+)\/([^/]+)$/.exec(pathname)
    if (porProveedor) {
      const codigo = decodeURIComponent(porProveedor[2])
      return respuesta(filas.filter((fila) => fila.proveedorId === Number(porProveedor[1]) && fila.codigo === codigo).map((fila) => ficha(fila.articuloId, fila.proveedorId)))
    }
    return respuesta({}, 404)
  }
  return simulador
}
