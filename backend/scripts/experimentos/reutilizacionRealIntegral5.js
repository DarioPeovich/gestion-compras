import { readFile, writeFile } from 'node:fs/promises'

import { jsonCanonico, sha256 } from './catalogoDerivacionesIntegral3.js'
import { construirEntradaIntegral5 } from './contratoIntegral5LaboratorioIa.js'
import { verificarConfirmaciones } from './preparacionIntegral5.js'
import {
  evaluarReutilizacionReglasIntegral5, VERSION_CONFIRMACION_REGLAS_INTEGRAL_5, verificarRepositorioReglasIntegral5,
} from './reutilizacionReglasIntegral5.js'

// Laboratorio IA — INTEGRAL_5: prueba REAL de reutilización de las reglas candidatas sobre otra factura del mismo proveedor.
// `ejecutarReutilizacionExperimental` es pura (la única E/S es `escribirInformeVerificado`); no llama a la IA ni participa de Review V2. Toda la economía (selección de reglas,
// condiciones JavaScript, fórmulas y conversión SES) la ejecuta `evaluarReutilizacionReglasIntegral5` sin modificarla.
//
// Autorización experimental: el repositorio de reglas queda como está (candidatas, sin confirmar). La autorización es un
// objeto que sólo existe en memoria durante esta ejecución, atado a la huella de UNA ejecución y a una cantidad exacta de
// reglas; se traduce a la estructura de confirmación que ya entiende el evaluador y nunca se devuelve como confirmación.

export const VERSION_INFORME_REUTILIZACION_REAL_INTEGRAL_5 = 'LABORATORIO_IA_INFORME_REUTILIZACION_REAL_INTEGRAL_5_1'
export const ESTADO_REPOSITORIO_ESPERADO = 'CANDIDATAS_VERIFICADAS_NO_CONFIRMADAS'

const falla = (mensaje) => { throw new Error(mensaje) }

const verificarRepositorioSinConfirmar = (repositorio) => {
  const integridad = verificarRepositorioReglasIntegral5(repositorio)
  if (!integridad.integro) falla(`El repositorio de reglas está alterado: ${integridad.errores.join('; ')}`)
  if (repositorio.estado !== ESTADO_REPOSITORIO_ESPERADO) falla(`El repositorio no está en estado ${ESTADO_REPOSITORIO_ESPERADO}`)
  const confirmadas = repositorio.reglas.filter(({ estadoValidacion }) => estadoValidacion.confirmadaPorOperador || estadoValidacion.habilitadaParaReutilizacion || estadoValidacion.validadaEnOtraFacturaReal)
  if (confirmadas.length > 0) falla('El repositorio ya contiene reglas confirmadas o habilitadas: no es el repositorio de candidatas que se autorizó')
}

// Autorización experimental → confirmación en memoria para el evaluador. Sólo vale para la ejecución indicada.
const confirmacionExperimental = ({ repositorio, autorizacion, hashEjecucion }) => {
  if (autorizacion?.ejecucionSha256 !== hashEjecucion) falla('La autorización experimental no corresponde a esta ejecución')
  if (autorizacion.cantidadReglas !== repositorio.reglas.length) falla(`La autorización cubre ${autorizacion.cantidadReglas} reglas y el repositorio tiene ${repositorio.reglas.length}`)
  return {
    version: VERSION_CONFIRMACION_REGLAS_INTEGRAL_5,
    id: `autorizacion-experimental-${hashEjecucion.slice(0, 12)}`,
    tipo: 'OPERADOR',
    huellaRepositorio: repositorio.huella,
    confirmaciones: repositorio.reglas.map(({ id, huella }) => ({ reglaId: id, huellaRegla: huella, estado: 'CONFIRMADA_POR_OPERADOR' })),
  }
}

const ESTADOS_CONDICION_CON_ERROR = new Set(['ERROR'])

// Valores tal como figuran en la entrada, sin interpretarlos ni calcular nada con ellos: sirven sólo como referencia
// independiente de los resultados económicos. Lo que la entrada no trae queda en null.
const referenciaDocumental = (renglon, columnas) => ({
  codigoImpreso: renglon.codigoImpreso ?? null,
  descripcionImpresa: renglon.descripcionImpresa ?? null,
  cantidadImpresa: renglon.cantidadImpresa ?? null,
  unidadImpresa: renglon.unidadImpresa ?? null,
  celdas: (renglon.celdas ?? []).map(({ ordenColumna, valorImpreso, valorNumerico }) => ({
    ordenColumna,
    encabezadoImpreso: columnas.find((columna) => columna.ordenColumna === ordenColumna)?.encabezadoImpreso ?? null,
    valorImpreso: valorImpreso ?? null,
    valorNumerico: valorNumerico ?? null,
  })),
})

// Lo que el evaluador recibió y devolvió sobre la confirmación interna, sin alterarlo y con su significado explícito.
const transparenciaAutorizacion = (evaluacion) => ({
  evaluadorRecibioConfirmacionRealTrue: evaluacion.limites.confirmacionReal === true,
  bloquesOriginalesDelEvaluador: { confirmacion: evaluacion.confirmacion, limites: evaluacion.limites },
  origen: 'AUTORIZACION_EXPERIMENTAL_CREADA_EN_MEMORIA_PARA_ESTA_EJECUCION',
  representaConfirmacionDefinitivaDelAprendizaje: false,
  persistida: false,
  habilitaReglasParaProduccion: false,
})

export function ejecutarReutilizacionExperimental({ bytesEjecucion, ejecucionSha256Declarada, guardadoMatching, repositorio, autorizacion }) {
  const hashEjecucion = sha256(bytesEjecucion)
  if (String(ejecucionSha256Declarada ?? '').trim().toLowerCase() !== hashEjecucion) falla(`La huella de la ejecución (${hashEjecucion}) no coincide con la declarada`)
  const registro = JSON.parse(bytesEjecucion.toString('utf8'))

  const verificacion = verificarConfirmaciones({ registro, guardado: guardadoMatching, sha256Ejecucion: hashEjecucion })
  if (verificacion.errores.length > 0) falla(`Las confirmaciones de matching y presentación no son válidas para esta factura: ${verificacion.errores.join('; ')}`)
  verificarRepositorioSinConfirmar(repositorio)
  const huellaRepositorioAntes = repositorio.huella
  const estadosAntes = jsonCanonico(repositorio.reglas.map(({ id, estadoValidacion }) => [id, estadoValidacion]))

  const confirmacion = confirmacionExperimental({ repositorio, autorizacion, hashEjecucion })
  const entrada = construirEntradaIntegral5({ entrada: registro.entrada, documentoId: verificacion.documento.documentoId, confirmaciones: verificacion.confirmaciones })
  const renglones = entrada.observadoEnDocumento.renglones.map((renglon) => {
    const evaluacion = evaluarReutilizacionReglasIntegral5({ repositorio, confirmacion, entrada, numeroLinea: renglon.numeroLinea })
    const presentacion = verificacion.confirmaciones.find(({ numeroLinea }) => numeroLinea === renglon.numeroLinea)
    const condiciones = evaluacion.destinos.flatMap(({ destino, condiciones: porRegla }) => Object.entries(porRegla ?? {}).map(([reglaId, estado]) => ({ destino, reglaId, estado })))
    return {
      numeroLinea: renglon.numeroLinea,
      articuloSesId: presentacion.articuloSesId,
      presentacionConfirmada: { modoFacturacion: presentacion.modoFacturacion, unidadesPorPack: presentacion.unidadesPorPack },
      referenciaDocumental: referenciaDocumental(renglon, entrada.observadoEnDocumento.columnas ?? []),
      estado: evaluacion.estado,
      compatibilidad: evaluacion.compatibilidad,
      reglasAplicables: evaluacion.reglasSeleccionadas,
      reglasNoAplicables: evaluacion.reglasDescartadas,
      resultadoCondiciones: condiciones,
      cantidadFisica: evaluacion.resultadosEconomicos.cantidadFisica,
      netoEconomico: evaluacion.resultadosEconomicos.netoLinea,
      costoUnitarioFisico: evaluacion.resultadosEconomicos.costoUnitarioFisico,
      conversionSes: evaluacion.conversionSes,
      pendientes: evaluacion.pendientes,
      contradicciones: evaluacion.contradicciones,
      errores: [
        ...condiciones.filter(({ estado }) => ESTADOS_CONDICION_CON_ERROR.has(estado)).map(({ destino, reglaId }) => ({ destino, reglaId, motivo: 'LA_CONDICION_NO_SE_PUDO_EVALUAR' })),
        ...evaluacion.datosNoDisponibles.map((dato) => ({ ...dato, motivo: 'DATO_NO_DISPONIBLE' })),
      ],
      destinos: evaluacion.destinos,
      entradasIntactas: evaluacion.entradasIntactas,
      autorizacionExperimentalDelEvaluador: transparenciaAutorizacion(evaluacion),
    }
  })

  const evaluadas = new Set(renglones.flatMap(({ resultadoCondiciones }) => resultadoCondiciones.map(({ reglaId }) => reglaId)))
  const aplicadas = new Set(renglones.flatMap(({ reglasAplicables }) => reglasAplicables.map(({ reglaId }) => reglaId)))
  const ejercitadas = repositorio.reglas.filter(({ id }) => evaluadas.has(id) || aplicadas.has(id))
  const estadosDespues = jsonCanonico(repositorio.reglas.map(({ id, estadoValidacion }) => [id, estadoValidacion]))
  if (estadosAntes !== estadosDespues || huellaRepositorioAntes !== repositorio.huella) falla('El estado de las reglas cambió durante la ejecución')

  const conteo = (estado) => renglones.filter((renglon) => renglon.estado === estado).length
  return {
    version: VERSION_INFORME_REUTILIZACION_REAL_INTEGRAL_5,
    ejecucion: { ejecucionId: registro.ejecucionId ?? null, sha256: hashEjecucion, documentoId: verificacion.documento.documentoId, descripcion: verificacion.documento.descripcion },
    repositorio: { huella: huellaRepositorioAntes, estado: repositorio.estado, reglas: repositorio.reglas.length },
    autorizacionExperimental: {
      alcance: 'LOCAL_Y_LIMITADA_A_ESTA_EJECUCION',
      ejecucionSha256: hashEjecucion,
      reglasAutorizadas: repositorio.reglas.map(({ id }) => id),
      persistida: false,
      equivaleAConfirmacionDefinitiva: false,
    },
    estadoDeLasReglas: {
      conservado: true,
      estado: repositorio.estado,
      porRegla: repositorio.reglas.map(({ id, magnitud, estadoValidacion }) => ({ id, magnitud, estadoValidacion })),
    },
    resumen: {
      renglones: renglones.length,
      renglonesAplicados: conteo('APLICADO'),
      renglonesPendientes: conteo('PENDIENTE'),
      renglonesConContradiccion: conteo('CONTRADICCION'),
      reglasTotales: repositorio.reglas.length,
      reglasEjercitadas: ejercitadas.length,
      reglasAplicadasAlgunaVez: repositorio.reglas.filter(({ id }) => aplicadas.has(id)).length,
      reglasNoEjercitadas: repositorio.reglas.filter(({ id }) => !evaluadas.has(id) && !aplicadas.has(id)).map(({ id }) => id),
      criterio: 'Ejercitada: su condición se evaluó en algún renglón o fue seleccionada; aplicada: fue seleccionada y produjo el valor del renglón.',
    },
    limites: {
      confirmacionDefinitivaRegistrada: false,
      habilitadaParaUsoProductivo: false,
      iaConsultada: false,
      conciliacionFiscalNueva: false,
      tolerancias: false,
    },
    renglones,
  }
}

// Única E/S del módulo: vuelve a leer los archivos de entrada y sólo si su huella sigue siendo la del inicio escribe el
// informe, con creación exclusiva (nunca sobrescribe uno existente).
export async function escribirInformeVerificado({ informe, salida, entradas }) {
  for (const { ruta, sha256: esperada } of entradas) {
    if (sha256(await readFile(ruta)) !== esperada) falla(`El archivo de entrada ${ruta} cambió durante la ejecución: no se escribió el informe`)
  }
  await writeFile(salida, `${JSON.stringify(informe, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
}
