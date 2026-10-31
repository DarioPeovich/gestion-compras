import { construirEntradaLaboratorioIa } from '../domain/laboratorioIa/entradaInterpretacionIntegral.js'
import { evaluarPreparacionIntegral5 } from '../domain/laboratorioIa/preparacionEntradaIntegral5.js'
import { jsonCanonico } from '../../scripts/experimentos/catalogoDerivacionesIntegral3.js'
import { construirEntradaIntegral5, VERSION_ENTRADA_INTEGRAL_5 } from '../../scripts/experimentos/contratoIntegral5LaboratorioIa.js'
import { DocumentosComprasError } from './documentosComprasService.js'
import laboratorioIaInterpretacionService from './laboratorioIaInterpretacionService.js'
import laboratorioIaPresentacionesService, { huellaEvidenciaRenglon } from './laboratorioIaPresentacionesService.js'
import laboratorioIaService from './laboratorioIaService.js'

// Laboratorio IA — Paso 2.1: construye la entrada INTEGRAL_5 (LABORATORIO_IA_ENTRADA_2) para que el operador la vea antes de
// autorizar cualquier consulta. NO consulta a la IA, no ejecuta fórmulas ni condiciones, no guarda nada y no usa ejecuciones
// anteriores. Las confirmaciones salen sólo del almacenamiento del laboratorio (presentaciones-matching.json, vía
// laboratorioIaPresentacionesService); el navegador no aporta matching, artículo ni presentación.
//
// Reutiliza lo existente: el servicio de presentaciones (identidad del documento, vigencia de la evidencia OCR), la entrada
// de la Etapa 2 (evidencia OCR + datos maestros SES con lista blanca, sin costos) y construirEntradaIntegral5 (que añade
// confirmadoPorOperador). Si falta una confirmación vigente en un renglón requerido, no se arma entrada: se informan los
// renglones y los motivos.
//
// Autoridad del artículo: la confirmación experimental vigente del operador es la que usa INTEGRAL_5; el matching productivo
// sólo se informa como referencia (`referenciaMatchingProductivo`), fuera de la entrada. Los datos maestros se leen del
// artículo confirmado.
//
// Misma evidencia: la validación (contexto de esta lectura, confirmaciones y sus huellas) y la entrada final (otra lectura del
// documento hecha por el servicio de la Etapa 2) deben corresponder a la MISMA evidencia documental. Antes de devolver una
// entrada preparada se comprueba que (a) la identidad que usó el servicio de presentaciones es la de esta lectura, (b) la huella
// de evidencia de cada confirmación coincide con la de esta lectura y (c) la evidencia observada de la entrada es idéntica a la
// que sale de esta lectura y (d) el documento y el PDF del contexto con el que se armó la entrada son los de esta lectura.
// Si algo difiere, la entrada no se devuelve.

export const CODIGO_EVIDENCIA_CAMBIO = 'EVIDENCIA_DOCUMENTAL_CAMBIO_DURANTE_LA_PREPARACION'

export const crearLaboratorioIaEntradaIntegral5Service = ({
  contextoService = laboratorioIaService,
  presentacionesService = laboratorioIaPresentacionesService,
  interpretacionService = laboratorioIaInterpretacionService,
} = {}) => {
  // `captura.contexto` recibe el contexto documental con el que se hizo la validación y se armó la entrada (lo usa la consulta
  // para comprobar que el PDF que envía es el de ese mismo documento).
  const ejecutar = async ({ db, id, empresaId, windevApiUrl }, captura) => {
    const contexto = await contextoService.obtenerContexto({ db, id })
    captura.contexto = contexto
    if (contexto.evidencia == null || !contexto.ocrV2) {
      throw new DocumentosComprasError('El laboratorio sólo interpreta documentos con OCR V2', 422)
    }
    const base = { version: VERSION_ENTRADA_INTEGRAL_5, documentoId: contexto.documento.id }

    let presentaciones
    try {
      presentaciones = await presentacionesService.obtener({ db, id, empresaId })
    } catch (error) {
      // Identidad documental incompatible (otro documento o PDF) o documento sin hash de PDF: no se prepara.
      if (error instanceof DocumentosComprasError && (error.status === 409 || error.status === 422)) {
        return {
          ...base, preparada: false, entrada: null, requeridos: null, confirmados: 0, advertencias: [], referenciaMatchingProductivo: [],
          problemas: [{ numeroLinea: null, codigo: 'IDENTIDAD_DOCUMENTAL_INCOMPATIBLE', mensaje: error.message }],
        }
      }
      throw error
    }

    const evaluacion = evaluarPreparacionIntegral5({ contexto, presentaciones })
    const { problemas, requeridos, confirmados } = evaluacion
    const referenciaMatchingProductivo = evaluacion.diferenciasConProductivo
    const noPreparada = (lista) => ({ ...base, preparada: false, entrada: null, requeridos, confirmados, problemas: lista, advertencias: [], referenciaMatchingProductivo })
    if (!evaluacion.preparada) return noPreparada(problemas)

    // (a) y (b): las confirmaciones se validaron contra la misma identidad y evidencia que esta lectura del documento.
    const cambioDuranteLaPreparacion = (mensaje, numeroLinea = null) => noPreparada([{ numeroLinea, codigo: CODIGO_EVIDENCIA_CAMBIO, mensaje }])
    if (presentaciones.documento?.documentoId !== contexto.documento.id || presentaciones.documento?.pdfSha256 !== contexto.documento.pdfSha256?.toLowerCase()) {
      return cambioDuranteLaPreparacion('La identidad del documento cambió durante la preparación: volvé a consultar.')
    }
    const registros = new Map(presentaciones.renglones.map((registro) => [registro.numeroLinea, registro]))
    for (const { numeroLinea } of evaluacion.confirmaciones) {
      if (registros.get(numeroLinea)?.evidenciaRenglonSha256 !== huellaEvidenciaRenglon(contexto, numeroLinea)) {
        return cambioDuranteLaPreparacion('La evidencia del renglón cambió durante la preparación: volvé a consultar.', numeroLinea)
      }
    }

    // El artículo de cada renglón es el confirmado en el servidor; los conceptos quedan sin artículo.
    const articulos = new Map(evaluacion.confirmaciones.map(({ numeroLinea, articuloSesId }) => [numeroLinea, articuloSesId]))
    const matching = contexto.matching.map(({ numeroLinea }) => ({ numeroLinea, articuloId: articulos.get(numeroLinea) ?? null }))
    const { entrada: entradaBase, contexto: contextoEntrada } = await interpretacionService.prepararEntradaConContexto({ db, id, cuerpo: { matching }, windevApiUrl })

    // (d): el documento y el PDF del contexto con el que realmente se armó la entrada son los de la identidad validada.
    if (contextoEntrada?.documento?.id !== contexto.documento.id
      || typeof contextoEntrada.documento.pdfSha256 !== 'string'
      || contextoEntrada.documento.pdfSha256.toLowerCase() !== contexto.documento.pdfSha256?.toLowerCase()) {
      return noPreparada([{ numeroLinea: null, codigo: 'IDENTIDAD_DOCUMENTAL_INCOMPATIBLE', mensaje: 'El documento o su PDF cambió durante la preparación: volvé a consultar.' }])
    }

    // (c): la evidencia observada de la entrada final es la de esta lectura (comprobante, columnas, renglones con su código y pie).
    const observadoValidado = construirEntradaLaboratorioIa({ contexto, matching }).observadoEnDocumento
    if (jsonCanonico(entradaBase.observadoEnDocumento) !== jsonCanonico(observadoValidado)) {
      return cambioDuranteLaPreparacion('La evidencia del documento cambió durante la preparación: volvé a consultar.')
    }
    const entrada = construirEntradaIntegral5({ entrada: entradaBase, documentoId: contexto.documento.id, confirmaciones: evaluacion.confirmaciones })

    // Un maestro que no se pudo leer no se inventa: se informa (INTEGRAL_5 lo trata como MAESTRO_NO_DISPONIBLE).
    const advertencias = entrada.conocidoPorSes.articulosPorRenglon
      .filter(({ articuloSesId, maestro }) => articuloSesId != null && maestro?.disponible !== true)
      .map(({ numeroLinea }) => ({ numeroLinea, codigo: 'MAESTRO_NO_DISPONIBLE', mensaje: 'No se pudieron leer los datos maestros del artículo SES.' }))
    return { ...base, preparada: true, entrada, requeridos, confirmados, problemas: [], advertencias, referenciaMatchingProductivo }
  }

  return {
    preparar: (parametros) => ejecutar(parametros, {}),
    // Etapa 2.4: el resultado de preparar y el contexto documental con el que se calculó.
    prepararConContexto: async (parametros) => {
      const captura = {}
      const resultado = await ejecutar(parametros, captura)
      return { resultado, contexto: captura.contexto }
    },
  }
}

const laboratorioIaEntradaIntegral5Service = crearLaboratorioIaEntradaIntegral5Service()
export default laboratorioIaEntradaIntegral5Service
