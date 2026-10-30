import { invalidadasPorLinea, registrosPorLinea } from './laboratorioIaPresentaciones.js'

// Laboratorio IA (experimental): sincroniza con el servidor las operaciones de presentación (PUT) y de cambio de artículo
// SES (POST cambio-articulo) de cada renglón. Lógica sin React, para poder probarla por comportamiento.
//
//  - Las operaciones de un mismo renglón se ejecutan de a una y en el orden en que se piden; mientras hay una pendiente el
//    renglón está ocupado (la pantalla deshabilita sus controles).
//  - El matching local sólo se aplica cuando el servidor confirmó el cambio de artículo.
//  - Después de cada operación, exitosa o no, se vuelve a leer el estado real con GET (las lecturas también van de a una).
//    Un error HTTP o una respuesta perdida no se interpretan: se reconcilia con el servidor.
//  - Si no se puede reconciliar, el estado del renglón es DESCONOCIDO: queda bloqueado, no se muestra ninguna confirmación
//    como vigente y sólo se desbloquea al reintentar la lectura con éxito.
//  - Las operaciones pendientes de un documento se registran a nivel de módulo: si la pantalla se cierra y se reabre, la carga
//    inicial espera a que terminen antes de leer, para no ver un estado anterior a ellas.

const pendientesPorDocumento = new Map()

const registrarPendiente = (documentoId, promesa) => {
  const conjunto = pendientesPorDocumento.get(documentoId) ?? new Set()
  pendientesPorDocumento.set(documentoId, conjunto)
  conjunto.add(promesa)
  const liberar = () => {
    conjunto.delete(promesa)
    if (conjunto.size === 0 && pendientesPorDocumento.get(documentoId) === conjunto) pendientesPorDocumento.delete(documentoId)
  }
  promesa.then(liberar, liberar)
}

export const esperarOperacionesPendientes = async (documentoId) => {
  while ((pendientesPorDocumento.get(documentoId)?.size ?? 0) > 0) {
    await Promise.allSettled([...pendientesPorDocumento.get(documentoId)])
  }
}

const MENSAJE_DESCONOCIDO = 'No se pudo verificar el estado real de este renglón con el servidor. Se mantiene bloqueado hasta reintentar la lectura.'

export const estadoInicialPresentaciones = Object.freeze({
  cargado: false,
  cargaFallida: false,
  errorCarga: '',
  registros: {},
  invalidadas: {},
  lineas: {},
})

// Estado de un renglón para la pantalla: bloqueado = hay una mutación pendiente o el estado real es desconocido.
export const estadoDeLinea = (estado, numeroLinea) => {
  const linea = estado.lineas[numeroLinea] ?? {}
  const desconocido = linea.desconocido === true || estado.cargaFallida
  return {
    ocupado: linea.ocupado === true,
    desconocido,
    bloqueado: linea.ocupado === true || desconocido || !estado.cargado,
    error: linea.error ?? (estado.cargaFallida ? estado.errorCarga : ''),
  }
}

export function crearSincronizadorPresentaciones({ documentoId, api, alCambiar = () => {} }) {
  let estado = estadoInicialPresentaciones
  let liberado = false

  const publicar = (cambios) => {
    estado = { ...estado, ...cambios }
    if (!liberado) alCambiar(estado)
  }
  const cambiarLinea = (numeroLinea, cambios) => publicar({ lineas: { ...estado.lineas, [numeroLinea]: { ...estado.lineas[numeroLinea], ...cambios } } })

  const publicarCargaFallida = () => publicar({
    cargado: false,
    cargaFallida: true,
    errorCarga: 'No se pudieron cargar las presentaciones confirmadas. Los renglones quedan bloqueados hasta reintentar.',
  })

  // Lecturas serializadas: cada GET se aplica en el orden en que se pidió. Devuelve true si el estado quedó reconciliado.
  let cadenaLecturas = Promise.resolve()
  const reconciliar = () => {
    const lectura = cadenaLecturas.then(async () => {
      try {
        const guardadas = await api.obtener(documentoId)
        // Una lectura exitosa es el estado real: los renglones desconocidos que no tienen una operación en curso quedan resueltos.
        const lineas = Object.fromEntries(Object.entries(estado.lineas).map(([numero, linea]) => [numero, linea.desconocido && !linea.ocupado ? { ...linea, desconocido: false, error: '' } : linea]))
        publicar({
          lineas,
          cargado: true,
          cargaFallida: false,
          errorCarga: '',
          registros: registrosPorLinea(guardadas.renglones),
          invalidadas: invalidadasPorLinea(guardadas.invalidadas),
        })
        return true
      } catch {
        return false
      }
    })
    cadenaLecturas = lectura
    return lectura
  }

  // Operaciones de un mismo renglón, de a una y en orden.
  const cadenasPorLinea = new Map()
  const encolar = (numeroLinea, operacion) => {
    const previa = cadenasPorLinea.get(numeroLinea) ?? Promise.resolve()
    const actual = previa.then(async () => {
      cambiarLinea(numeroLinea, { ocupado: true })
      try {
        return await operacion()
      } finally {
        cambiarLinea(numeroLinea, { ocupado: false })
      }
    })
    const sinError = actual.catch(() => {})
    cadenasPorLinea.set(numeroLinea, sinError)
    registrarPendiente(documentoId, sinError)
    return actual
  }

  // Cierra una operación: reconcilia con el servidor y deja el renglón libre (con el error de la operación, si lo hubo) o
  // bloqueado como desconocido si no se pudo leer el estado real.
  const cerrar = async (numeroLinea, errorOperacion) => {
    const reconciliado = await reconciliar()
    if (!reconciliado) {
      cambiarLinea(numeroLinea, { desconocido: true, error: errorOperacion ? `${errorOperacion.message} ${MENSAJE_DESCONOCIDO}` : MENSAJE_DESCONOCIDO })
      return { ok: false, desconocido: true }
    }
    cambiarLinea(numeroLinea, { desconocido: false, error: errorOperacion ? (errorOperacion.message || 'La operación no se pudo completar.') : '' })
    return { ok: errorOperacion == null, desconocido: false }
  }

  return {
    obtenerEstado: () => estado,

    // Carga inicial: espera las operaciones pendientes del documento (reapertura) y lee el estado real.
    cargar: async () => {
      await esperarOperacionesPendientes(documentoId)
      if (liberado) return false
      const reconciliado = await reconciliar()
      if (!reconciliado) publicarCargaFallida()
      return reconciliado
    },

    // Guarda la presentación (PUT). Ante cualquier resultado, reconcilia con GET.
    guardar: (numeroLinea, decision) => encolar(numeroLinea, async () => {
      let errorOperacion = null
      try {
        await api.guardar(documentoId, numeroLinea, decision)
      } catch (error) {
        errorOperacion = error ?? new Error('No se pudo guardar la presentación.')
      }
      return cerrar(numeroLinea, errorOperacion)
    }),

    // Informa el cambio de artículo (POST). El matching local (`aplicarLocal`) sólo se aplica si el servidor lo confirmó; con
    // un error o una respuesta perdida no se aplica y se reconcilia con GET.
    cambiarArticulo: (numeroLinea, articuloSesId, aplicarLocal = () => {}) => encolar(numeroLinea, async () => {
      let errorOperacion = null
      try {
        await api.cambiarArticulo(documentoId, numeroLinea, articuloSesId)
        if (!liberado) aplicarLocal()
      } catch (error) {
        const mensaje = error?.message || 'No se pudo registrar el cambio de artículo.'
        errorOperacion = new Error(`${mensaje} El artículo no se cambió en pantalla.`)
      }
      return cerrar(numeroLinea, errorOperacion)
    }),

    // Reintenta la lectura de un renglón desconocido (o de la carga inicial fallida).
    reintentar: (numeroLinea) => encolar(numeroLinea, async () => {
      const reconciliado = await reconciliar()
      if (reconciliado) cambiarLinea(numeroLinea, { desconocido: false, error: '' })
      else cambiarLinea(numeroLinea, { desconocido: true, error: MENSAJE_DESCONOCIDO })
      return { ok: reconciliado, desconocido: !reconciliado }
    }),

    reintentarCarga: () => reconciliar().then((reconciliado) => {
      if (!reconciliado) publicarCargaFallida()
      return reconciliado
    }),

    // La pantalla se cerró: no se vuelve a publicar estado. Las operaciones en curso terminan en el servidor y quedan
    // registradas para que una reapertura espere antes de leer.
    liberar: () => { liberado = true },
  }
}
