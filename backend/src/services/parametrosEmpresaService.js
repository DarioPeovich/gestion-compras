import {
  CATALOGO_PARAMETROS,
  CODIGOS_PARAMETROS as C,
  ParametrosError,
  validarValorParametro,
} from '../domain/parametros/catalogoParametros.js'

// Servicio centralizado de parámetros funcionales de la empresa (base de cada empresa, tabla compras_parametros).
// Cuatro responsabilidades, con la inicialización completamente separada de la consulta:
//   - inicializar(): inserta los parámetros del catálogo que faltan con su valor predeterminado; NUNCA sobrescribe ni borra;
//   - obtener(clave): consulta directa a PostgreSQL, sin caché, sin valores predeterminados y sin altas implícitas;
//   - listar(): definiciones del catálogo con el valor vigente, para administración;
//   - actualizar(clave, valor, versionEsperada): valida contra el catálogo y controla la modificación concurrente con updated_at.
// Además verificar(): informe de sólo lectura (faltantes, inválidos, obsoletos). Sin rutas ni pantallas todavía (Etapa 2).

const esErrorDeTablaAusente = (error) => error?.code === 'P2021' || error?.code === '42P01' || /compras_parametros.*does not exist|does not exist.*compras_parametros/i.test(String(error?.message ?? ''))

const aIso = (fecha) => (fecha instanceof Date ? fecha.toISOString() : null)

const valorAlmacenValido = (definicion, valor) => validarValorParametro(definicion, valor)

export const crearServicioParametros = ({ db, catalogo = CATALOGO_PARAMETROS, resolverOpciones = null, registrar = (evento) => console.error('[parametros]', evento), ahora = () => new Date() }) => {
  if (!db?.compras_parametros) throw new TypeError('El servicio de parámetros requiere la base de la empresa (compras_parametros).')

  // Toda falla de la base se traduce a un error propio; una tabla inexistente (migración no aplicada) nunca se disfraza de "sin parámetros".
  const ejecutar = async (operacion) => {
    try {
      return await operacion()
    } catch (error) {
      if (error instanceof ParametrosError) throw error
      if (esErrorDeTablaAusente(error)) {
        registrar({ evento: 'ALMACEN_NO_DISPONIBLE', detalle: 'La tabla compras_parametros no existe: falta aplicar la migración.' })
        throw new ParametrosError(C.ALMACEN_NO_DISPONIBLE, 'La tabla de parámetros no está disponible en la base de la empresa.')
      }
      throw error
    }
  }

  const leerFilas = () => ejecutar(() => db.compras_parametros.findMany({ orderBy: { clave: 'asc' } }))

  // Clasifica las filas contra el catálogo sin modificar nada.
  const diagnosticar = (filas) => {
    const porClave = new Map(filas.map((fila) => [fila.clave, fila]))
    const faltantes = []
    const invalidos = []
    for (const definicion of catalogo.definiciones) {
      const fila = porClave.get(definicion.clave)
      if (!fila) { faltantes.push(definicion.clave); continue }
      const verificacion = valorAlmacenValido(definicion, fila.valor)
      if (!verificacion.ok) invalidos.push({ clave: definicion.clave, motivo: verificacion.motivo })
    }
    const obsoletos = filas.filter((fila) => !catalogo.porClave.has(fila.clave)).map((fila) => fila.clave)
    return { faltantes, invalidos, obsoletos }
  }

  const informe = (diagnostico, extra = {}) => ({
    ...diagnostico,
    ...extra,
    consistente: diagnostico.faltantes.length === 0 && diagnostico.invalidos.length === 0,
  })

  const verificar = async () => informe(diagnosticar(await leerFilas()))

  const inicializar = async () => {
    const antes = diagnosticar(await leerFilas())
    const instante = ahora()
    if (antes.faltantes.length > 0) {
      // skipDuplicates: si otro proceso insertó la misma clave en el intervalo, no se pisa (PRIMARY KEY + ON CONFLICT DO NOTHING).
      await ejecutar(() => db.compras_parametros.createMany({
        data: antes.faltantes.map((clave) => ({
          clave,
          valor: catalogo.porClave.get(clave).valorPredeterminado,
          created_at: instante,
          updated_at: instante,
        })),
        skipDuplicates: true,
      }))
    }
    const despues = diagnosticar(await leerFilas())
    // Los inválidos y obsoletos se INFORMAN; la inicialización jamás los corrige ni los borra.
    if (despues.invalidos.length > 0 || despues.faltantes.length > 0) registrar({ evento: 'PARAMETROS_INCONSISTENTES', faltantes: despues.faltantes, invalidos: despues.invalidos })
    return informe(despues, { creados: antes.faltantes.filter((clave) => !despues.faltantes.includes(clave)) })
  }

  // `niveles` (opcional) restringe a los niveles de acceso administrativo permitidos al llamador: un parámetro de otro nivel se trata
  // exactamente como una clave inexistente (mismo error), para no revelar su existencia a quien no puede administrarlo.
  const definicionDe = (clave, niveles = null) => {
    const definicion = catalogo.porClave.get(clave)
    if (!definicion || (niveles && !niveles.includes(definicion.nivelAcceso))) throw new ParametrosError(C.DESCONOCIDO, `El parámetro «${clave}» no pertenece al catálogo.`, 404)
    return definicion
  }

  const obtener = async (clave) => {
    const definicion = definicionDe(clave)
    const fila = await ejecutar(() => db.compras_parametros.findUnique({ where: { clave } }))
    if (!fila) {
      registrar({ evento: 'PARAMETRO_AUSENTE', clave })
      throw new ParametrosError(C.AUSENTE, `El parámetro «${clave}» no está inicializado en la base de la empresa.`)
    }
    const verificacion = valorAlmacenValido(definicion, fila.valor)
    if (!verificacion.ok) {
      registrar({ evento: 'PARAMETRO_ALMACENADO_INVALIDO', clave, motivo: verificacion.motivo })
      throw new ParametrosError(C.ALMACENADO_INVALIDO, `El valor almacenado del parámetro «${clave}» es inválido.`)
    }
    return fila.valor
  }

  // Opciones vigentes de un origen externo (una consulta por origen y operación). Sin resolvedor o con el catálogo inaccesible, falla: nunca inventa opciones.
  const opcionesDeOrigen = async (origen) => {
    if (typeof resolverOpciones !== 'function') throw new ParametrosError(C.OPCIONES_NO_DISPONIBLES, 'Las opciones del parámetro no están disponibles.', 503)
    return resolverOpciones(origen)
  }

  const listar = async ({ niveles = null } = {}) => {
    const porClave = new Map((await leerFilas()).map((fila) => [fila.clave, fila]))
    const origenes = new Map()
    for (const definicion of catalogo.definiciones) {
      if (definicion.origenOpciones && (!niveles || niveles.includes(definicion.nivelAcceso)) && !origenes.has(definicion.origenOpciones)) {
        origenes.set(definicion.origenOpciones, await opcionesDeOrigen(definicion.origenOpciones).then((opciones) => ({ opciones }), (error) => ({ error })))
      }
    }
    return catalogo.definiciones.filter((definicion) => !niveles || niveles.includes(definicion.nivelAcceso)).map((definicion) => {
      const fila = porClave.get(definicion.clave)
      const verificacion = fila ? valorAlmacenValido(definicion, fila.valor) : null
      const origen = definicion.origenOpciones ? origenes.get(definicion.origenOpciones) : null
      return {
        clave: definicion.clave,
        nombre: definicion.nombre,
        descripcion: definicion.descripcion,
        seccion: definicion.seccion,
        tipo: definicion.tipo,
        nivelAcceso: definicion.nivelAcceso,
        ...(definicion.opciones ? { opciones: [...definicion.opciones] } : {}),
        // Origen externo: las opciones vigentes del catálogo de la empresa, o null (con el código) si no se pudieron consultar. Un valor guardado que
        // ya no figura en las opciones se informa (fueraDeOpciones) pero NO se reemplaza.
        ...(origen ? {
          opciones: origen.opciones ?? null,
          ...(origen.error ? { opcionesError: C.OPCIONES_NO_DISPONIBLES } : {}),
          ...(origen.opciones && verificacion?.ok && !origen.opciones.includes(fila.valor) ? { fueraDeOpciones: true } : {}),
        } : {}),
        estado: !fila ? 'AUSENTE' : verificacion.ok ? 'VALIDO' : 'INVALIDO',
        valor: fila ? fila.valor : null,
        version: fila ? aIso(fila.updated_at) : null,
        ...(verificacion && !verificacion.ok ? { motivo: verificacion.motivo } : {}),
      }
    })
  }

  const actualizar = async (clave, valor, versionEsperada, { niveles = null } = {}) => {
    const definicion = definicionDe(clave, niveles)
    const verificacion = validarValorParametro(definicion, valor)
    if (!verificacion.ok) throw new ParametrosError(C.VALOR_INVALIDO, `Valor inválido para «${clave}»: ${verificacion.motivo}`, 422)
    if (definicion.origenOpciones) {
      const opciones = await opcionesDeOrigen(definicion.origenOpciones)
      if (!opciones.includes(valor)) throw new ParametrosError(C.VALOR_INVALIDO, `Valor inválido para «${clave}»: la alícuota no existe en el catálogo de IVA de la empresa.`, 422)
    }
    const versionAnterior = typeof versionEsperada === 'string' ? new Date(versionEsperada) : null
    if (!versionAnterior || Number.isNaN(versionAnterior.getTime())) {
      throw new ParametrosError(C.VERSION_REQUERIDA, 'Se requiere la versión (fecha de última modificación) leída del parámetro.', 422)
    }
    // updated_at estrictamente creciente aunque dos escrituras caigan en el mismo milisegundo.
    const instante = ahora()
    const nuevaVersion = instante.getTime() > versionAnterior.getTime() ? instante : new Date(versionAnterior.getTime() + 1)
    const { count } = await ejecutar(() => db.compras_parametros.updateMany({
      where: { clave, updated_at: versionAnterior },
      data: { valor, updated_at: nuevaVersion },
    }))
    if (count === 1) return { clave, valor, version: nuevaVersion.toISOString() }
    const existe = await ejecutar(() => db.compras_parametros.findUnique({ where: { clave }, select: { clave: true } }))
    if (!existe) throw new ParametrosError(C.AUSENTE, `El parámetro «${clave}» no está inicializado en la base de la empresa.`)
    throw new ParametrosError(C.MODIFICADO, `El parámetro «${clave}» fue modificado por otro usuario. Recargue y vuelva a intentar.`, 409)
  }

  // Valores vigentes y VÁLIDOS por clave, para entregar al frontend por el contexto de la empresa (diseño 2.6): sin definiciones, sin opciones
  // y sin consultar catálogos externos. Un parámetro ausente o inválido no figura (el consumidor lo trata como no disponible).
  const valoresVigentes = async () => {
    const valores = {}
    for (const fila of await leerFilas()) {
      const definicion = catalogo.porClave.get(fila.clave)
      if (definicion && valorAlmacenValido(definicion, fila.valor).ok) valores[fila.clave] = fila.valor
    }
    return valores
  }

  return { inicializar, verificar, obtener, listar, actualizar, valoresVigentes }
}
