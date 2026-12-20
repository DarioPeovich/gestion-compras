// Administración de respaldos desde SES Central (documento 10, sección 21.7, 6D.1). Las reglas y la copia son las de respaldar.mjs (vía
// respaldarDesdeCentral.mjs); acá sólo se ejecuta una operación por vez y se informa.
// Respaldo en caliente (20/12/2026): la empresa sigue operando; no se anuncia ni cambia su mantenimiento. No restaura ni borra.
import { argumentosDistribucion, crearCompose, ErrorOperacion, leerVariable } from './operaciones.mjs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const MEDIA_HORA = 30 * 60_000

// Los scripts corren en el servicio «mantenimiento», el único que monta los respaldos.
const argumentosScript = (script, argumentos) => ['run', '--rm', '--no-deps', '-T', 'mantenimiento', 'node', `scripts/${script}`, ...argumentos]

const validar = (pedido) => {
  const invalido = () => new ErrorOperacion('Pedido no válido.', 400)
  if (!pedido || typeof pedido !== 'object' || Object.keys(pedido).some((c) => !['accion', 'empresa', 'global'].includes(c))) throw invalido()
  const { accion, empresa, global } = pedido
  if (accion !== 'respaldar') throw invalido()
  if (empresa !== undefined && !(typeof empresa === 'string' && UUID.test(empresa))) throw invalido()
  if (global !== undefined && global !== true) throw invalido()
  if ((empresa === undefined) === (global === undefined)) throw invalido()
  return pedido
}

// Docker Compose informa por el mismo canal que los errores del script: se quita su avance.
const mensajeDe = (error) => String(error.errores ?? error.message).split('\n')
  .filter((linea) => linea.trim() && !/^\s*(\[\+\]|(Container|Network|Volume|Image)\s)/.test(linea))
  .join('\n').trim().slice(-1500)

export const crearRespaldos = ({ control, cli, archivoEnv }) => {
  const compose = crearCompose({ cli, archivoEnv })
  const imagenCentral = () => {
    const imagen = leerVariable(archivoEnv, 'SES_CENTRAL_VERSION')
    if (!imagen) throw new ErrorOperacion('.env debe fijar SES_CENTRAL_VERSION.')
    return imagen
  }
  const correr = async (imagen, script, argumentos, opciones) => JSON.parse(await compose(argumentosScript(script, argumentos), { SES_A_VERSION: imagen }, opciones))

  const ejecutar = (pedido) => async (operacion) => {
    try {
      const imagen = imagenCentral()
      let argumentos = ['--global']
      if (pedido.empresa) {
        control.paso('Consultando la empresa')
        const estado = JSON.parse(await compose(argumentosDistribucion(['estado']), { SES_A_VERSION: imagen }))
        const empresa = estado.empresas.find((e) => e.id === pedido.empresa)
        if (!empresa) throw new ErrorOperacion('La empresa no existe.')
        // Siempre con la imagen de Central (decisión del 20/12/2026): el script nuevo sólo existe en ella, y el respaldo sólo lee la base de la empresa
        // (pg_dump, _prisma_migrations y los PDF), sin migrar, así que sirve con las bases de cualquier versión comercial. La instancia sólo se informa.
        Object.assign(operacion, { instancia: empresa.instanciaId, empresa: { id: empresa.id, razonSocial: empresa.razonSocial } })
        argumentos = ['--empresa', pedido.empresa]
      }
      control.paso(pedido.global ? 'Respaldando ses_global' : `Respaldando ${operacion.empresa.razonSocial}`)
      const informe = await correr(imagen, 'respaldarDesdeCentral.mjs', argumentos, { timeout: MEDIA_HORA })
      operacion.informe = informe
      Object.assign(operacion, {
        estado: 'COMPLETADA',
        mensaje: pedido.global
          ? `Respaldo de ses_global completado: ${informe.archivo}.`
          : `Respaldo de ${informe.empresa} completado: ${informe.archivo}.`,
      })
    } catch (error) {
      // Un respaldo que falla no deja archivos ni cambia nada (la empresa sigue operando): se puede pedir de nuevo.
      Object.assign(operacion, {
        estado: 'FALLIDA',
        mensaje: `${mensajeDe(error)}\nNo se generó ningún respaldo y no se dejaron archivos de este intento. Se puede intentar de nuevo.`,
      })
    }
  }

  return {
    // La última operación de respaldo, aparte de la de instalación y distribución.
    consultar: () => control.consultar(),
    listar: async () => correr(imagenCentral(), 'listarRespaldos.mjs', [], { timeout: 60_000 }),
    iniciar(pedido) {
      const valido = validar(pedido)
      return control.iniciar({ tipo: 'respaldo', accion: 'respaldar', instancia: null, empresa: null, global: valido.global === true, informe: null }, ejecutar(valido))
    },
  }
}
