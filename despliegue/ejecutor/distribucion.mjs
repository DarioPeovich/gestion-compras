// Circuito de distribución desde SES Central (documento 10, sección 21.5, 6C). Las reglas, protecciones y respaldos son los de
// distribucionVersiones.mjs: acá sólo se elige la imagen, se ejecuta una acción por vez y se informa. No anuncia, confirma ni habilita.
import { argumentosDistribucion, crearCompose, ErrorOperacion, leerVariable } from './operaciones.mjs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
// La versión exacta a aprobar; admite las construidas en el servidor («-sin-commit»).
const VERSION = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/
const MAXIMO_EMPRESAS = 500

// «piloto»: la acción necesita el paquete de la versión PILOTO (migraciones y parámetros); las demás sólo escriben en ses_global.
const ACCIONES = {
  piloto: { piloto: false, paso: 'Eligiendo la empresa piloto', admite: (p) => p.empresas?.length === 1 && !p.todas && !p.version },
  distribuir: { piloto: true, paso: 'Respaldando, migrando y verificando las empresas, de a una', admite: (p) => Boolean(p.empresas?.length) !== Boolean(p.todas) && !p.version },
  aprobar: { piloto: true, paso: 'Verificando la empresa piloto y aprobando la versión', admite: (p) => Boolean(p.version) && !p.empresas && !p.todas },
  suspender: { piloto: false, paso: 'Suspendiendo la distribución', admite: (p) => !p.empresas && !p.todas && !p.version },
  promover: { piloto: true, paso: 'Verificando las empresas y promoviendo la versión', admite: (p) => !p.empresas && !p.todas && !p.version },
}

const validar = (pedido) => {
  const invalido = () => new ErrorOperacion('Pedido no válido.', 400)
  if (!pedido || typeof pedido !== 'object' || Object.keys(pedido).some((c) => !['accion', 'empresas', 'todas', 'version'].includes(c))) throw invalido()
  const { accion, empresas, todas, version } = pedido
  if (!Object.hasOwn(ACCIONES, accion)) throw invalido()
  if (empresas !== undefined && !(Array.isArray(empresas) && empresas.length > 0 && empresas.length <= MAXIMO_EMPRESAS
    && empresas.every((id) => typeof id === 'string' && UUID.test(id)) && new Set(empresas).size === empresas.length)) throw invalido()
  if (todas !== undefined && todas !== true) throw invalido()
  if (version !== undefined && !(typeof version === 'string' && VERSION.test(version))) throw invalido()
  if (!ACCIONES[accion].admite(pedido)) throw invalido()
  return pedido
}

// Docker Compose informa por el mismo canal que los errores del script: se quita su avance.
const mensajeDe = (error) => String(error.errores ?? error.message).split('\n')
  .filter((linea) => linea.trim() && !/^\s*(\[\+\]|(Container|Network|Volume|Image)\s)/.test(linea))
  .join('\n').trim().slice(-1500)

// Cambió algo de lo que la operación podía tocar. Una empresa confirmada que deja de estarlo indica un traslado a medias.
const huboCambios = (antes, despues) => JSON.stringify(antes.instancias) !== JSON.stringify(despues.instancias) || antes.empresas.some((empresa) => {
  const ahora = despues.empresas.find((e) => e.id === empresa.id)
  return !ahora || ahora.instanciaId !== empresa.instanciaId || (empresa.mantenimiento === 'LISTO' && ahora.mantenimiento !== 'LISTO')
})

const lista = (nombres) => (nombres.length > 0 ? nombres.join(', ') : 'ninguna')

const exito = {
  piloto: (i) => `Empresa piloto: ${i.empresaPiloto}. Desde ahora no se puede instalar otra versión en PILOTO hasta promover ésta.`,
  distribuir: (i) => `Actualizadas: ${lista(i.trasladadas.map((t) => t.empresa))}. Falta habilitarlas desde SES Central.`,
  aprobar: (i) => `Versión ${i.versionAprobada} aprobada para distribuir.`,
  suspender: () => 'Distribución suspendida: no entran más empresas a PILOTO hasta volver a aprobar.',
  promover: (i) => `La instancia ${i.estable} quedó ESTABLE con la versión ${i.version}; ${i.piloto} quedó como PILOTO.`,
}

export const crearDistribuidor = ({ control, cli, archivoEnv }) => {
  const compose = crearCompose({ cli, archivoEnv })

  const script = async (imagen, argumentos, opciones) => JSON.parse(await compose(argumentosDistribucion(argumentos), { SES_A_VERSION: imagen }, opciones))

  const ejecutar = (pedido) => async (operacion) => {
    const { accion, empresas, todas, version } = pedido
    let imagenCentral = null
    let antes = null
    try {
      control.paso('Consultando el estado de la distribución')
      imagenCentral = leerVariable(archivoEnv, 'SES_CENTRAL_VERSION')
      if (!imagenCentral) throw new ErrorOperacion('.env debe fijar SES_CENTRAL_VERSION.')
      antes = await script(imagenCentral, ['estado'])
      const piloto = antes.instancias.find((i) => i.rol === 'PILOTO')
      if (!piloto || !['A', 'B'].includes(piloto.id)) throw new ErrorOperacion('No se pudo identificar la instancia PILOTO.')
      const imagen = ACCIONES[accion].piloto ? leerVariable(archivoEnv, `SES_${piloto.id}_VERSION`) : imagenCentral
      if (!imagen) throw new ErrorOperacion(`.env no define SES_${piloto.id}_VERSION.`)
      // Sólo para mostrar: qué empresas abarca el pedido. Cuáles puede actualizar lo decide el script.
      const abarcadas = todas
        ? antes.empresas.filter((e) => e.activa && e.instanciaId !== piloto.id)
        : (empresas ?? []).map((id) => antes.empresas.find((e) => e.id === id) ?? { id, razonSocial: id })
      Object.assign(operacion, { instancia: piloto.id, version: version ?? piloto.version, empresas: abarcadas.map(({ id, razonSocial }) => ({ id, razonSocial })) })

      control.paso(ACCIONES[accion].paso)
      const argumentos = [
        accion,
        ...(empresas ?? []).flatMap((id) => ['--empresa', id]),
        ...(todas ? ['--todas'] : []),
        ...(version ? ['--version', version] : []),
        '--execute',
      ]
      let informe
      try {
        // Sin plazo: cortar un traslado a la mitad es peor que esperarlo. El script tiene los suyos.
        informe = await script(imagen, argumentos, { timeout: 0 })
      } catch (error) {
        // Una distribución interrumpida termina con error y deja su informe.
        try { informe = JSON.parse(error.salida) } catch { throw error }
      }
      operacion.informe = informe
      if (informe.estado === 'INTERRUMPIDA') {
        Object.assign(operacion, {
          estado: 'REQUIERE_INTERVENCION',
          mensaje: `Se interrumpió la distribución en ${informe.fallida.empresa}: ${informe.fallida.error}`
            + `${informe.distribucionSuspendida ? ' La distribución quedó suspendida: requiere una nueva aprobación.' : ''}`
            + ' La empresa que falló sigue bloqueada: confirmarla de nuevo antes de repetir.',
        })
        return
      }
      Object.assign(operacion, { estado: 'COMPLETADA', mensaje: exito[accion](informe) })
    } catch (error) {
      const causa = mensajeDe(error)
      let cambios = false
      try {
        cambios = antes !== null && huboCambios(antes, await script(imagenCentral, ['estado']))
      } catch {
        cambios = null
      }
      Object.assign(operacion, cambios === false
        ? { estado: 'FALLIDA', mensaje: `${causa}\nNo se modificó ninguna empresa ni la distribución.` }
        : { estado: 'REQUIERE_INTERVENCION', mensaje: `${causa}\n${cambios ? 'Hubo cambios antes del error' : 'No se pudo comprobar si hubo cambios'}: revisar el estado de las empresas antes de repetir.` })
    }
  }

  return {
    iniciar(pedido) {
      const valido = validar(pedido)
      return control.iniciar({ tipo: 'distribucion', accion: valido.accion, instancia: null, version: null, empresas: [], informe: null }, ejecutar(valido))
    },
  }
}
