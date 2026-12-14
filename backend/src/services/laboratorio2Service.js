import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { join } from 'node:path'

import {
  consultaLaboratorioIaHabilitada,
  directorioResultadosLaboratorioIa,
  laboratorioIaHabilitado,
  preciosLaboratorio2,
} from '../config/laboratorioIaConfig.js'
import { obtenerOpenAIIntegralConfig } from '../config/openaiIntegralConfig.js'
import { renglonesRequeridos } from '../domain/laboratorioIa/preparacionEntradaIntegral5.js'
import { motivosDesactualizacion, validarConfirmacionReview } from '../domain/laboratorioIa/confirmacionRevisionLaboratorio2.js'
import { construirEntradaOperativaLaboratorio2, validarContextoComercial } from '../domain/laboratorioIa/contextoComercialLaboratorio2.js'
import {
  ESQUEMA_RESPUESTA_COMPACTA_2, HUELLA_ESQUEMA_COMPACTA_2, NOMBRE_ESQUEMA_COMPACTA_2, VERSION_RESPUESTA_COMPACTA_2, revisarEstructuraCompacta2,
} from '../domain/laboratorioIa/contratoCompacta2.js'
import {
  INSTRUCCIONES_PROMPT_7_VOCABULARIO, VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO,
} from '../domain/laboratorioIa/promptsLaboratorio2Vocabulario.js'
import {
  ESQUEMA_RESPUESTA_FISCAL_EXPERIMENTAL_1, NOMBRE_ESQUEMA_FISCAL_EXPERIMENTAL_1, VERSION_RESPUESTA_FISCAL_EXPERIMENTAL_1, revisarEstructuraFiscalExperimental1,
} from '../domain/laboratorioIa/contratoFiscalCompleto.js'
import {
  INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1, VERSION_INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1,
} from '../domain/laboratorioIa/promptsLaboratorio2FiscalCompleto.js'
import { INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1, VERSION_INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1 } from '../domain/laboratorioIa/promptsLaboratorio2FiscalObjetivos.js'
import {
  ESQUEMA_RESPUESTA_FISCAL_CLASIFICADO_1, NOMBRE_ESQUEMA_FISCAL_CLASIFICADO_1, VERSION_RESPUESTA_FISCAL_CLASIFICADO_1, revisarEstructuraFiscalClasificado1,
} from '../domain/laboratorioIa/contratoFiscalClasificado.js'
import { INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1, VERSION_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1 } from '../domain/laboratorioIa/promptsLaboratorio2FiscalClasificado.js'
import {
  ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1, NOMBRE_ESQUEMA_FISCAL_INCERTIDUMBRE_1, VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, motivoDecisionesCantidadInvalidas, revisarEstructuraFiscalIncertidumbre1,
} from '../domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1, VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1 } from '../domain/laboratorioIa/promptsLaboratorio2FiscalIncertidumbre.js'
import { HUELLA_INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1, INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1, VERSION_INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1 } from '../domain/laboratorioIa/promptsLaboratorio2FiscalModalidad.js'
import { construirEntradaConModalidadLaboratorio2, motivosModalidadDesactualizada } from '../domain/laboratorioIa/entradaModalidadLaboratorio2.js'
import { HUELLA_INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1, INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1, VERSION_INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1 } from '../domain/laboratorioIa/promptsLaboratorio2FiscalOrientativa.js'
import { HUELLA_INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2, INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2, VERSION_INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2 } from '../domain/laboratorioIa/promptsLaboratorio2FiscalOrientativa2.js'
import { HUELLA_INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3, INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3, VERSION_INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3 } from '../domain/laboratorioIa/promptsLaboratorio2FiscalOrientativa3.js'
import { HUELLA_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1, INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1, VERSION_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1 } from '../domain/laboratorioIa/promptsLaboratorio2FiscalAutonoma.js'
import { construirEntradaAutonomaLaboratorio2 } from '../domain/laboratorioIa/entradaAutonomaLaboratorio2.js'
import { auditarEntradaSinPack, construirEntradaSinPack } from '../domain/laboratorioIa/entradaSinPackLaboratorio2.js'
import { HUELLA_INSTRUCCIONES_PROMPT_8_8_SIN_PACK, INSTRUCCIONES_PROMPT_8_8_SIN_PACK, VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK } from '../domain/laboratorioIa/promptsLaboratorio2FiscalAutonomaSinPack.js'
import { construirEntradaOrientativaLaboratorio2, modalidadUsadaOrientativa } from '../domain/laboratorioIa/entradaOrientativaLaboratorio2.js'
import { confirmacionDocumental, modoDesdePackCompra, modoGeneralDerivado, resolverModosPorRenglon, validarModoDocumental } from '../domain/laboratorioIa/modoDocumentalLaboratorio2.js'
import { PROMPTS_LABORATORIO_2 } from '../domain/laboratorioIa/promptsLaboratorio2.js'
import { ESQUEMA_RESPUESTA } from '../../scripts/experimentos/laboratorio2Lincoln254179.mjs'
import { crearClienteOpenAIContextual } from './clienteOpenAIContextual.js'
import { DocumentosComprasError } from './documentosComprasService.js'
import { InterpretacionContextualError } from './errorInterpretacionContextual.js'
import { invalidarConfirmacionDocumental } from './invalidacionConfirmacionDocumentalService.js'
import { consultarIAConGuarda, guardaIAContextualProceso, registradorIAConsola } from './iaContextualOperacion.js'
import { obtenerTextoEstructurado, traducirErrorOpenAI } from './interpretacionEconomicaContextualService.js'
import laboratorioIaInterpretacionService, {
  DETALLE_PDF_LABORATORIO_IA, MECANISMO_PDF_LABORATORIO_IA, MODALIDAD_ENTRADA_LABORATORIO_IA,
  contenidoConsultaLaboratorioIa, estimarCostoUsd,
} from './laboratorioIaInterpretacionService.js'
import { crearEjecucionesLaboratorioIaStore } from './laboratorioIaEjecucionesStore.js'
import { crearEjecucionesEconomicasOperativasRepositorioPg } from './ejecucionesEconomicasOperativasRepositorioPg.js'
import { CODIGO_CASO_NO_ADMITIDO, cargarFuenteDesdeEjecucionesGuardadas, cargarFuenteHidratacionLaboratorio2, esFamiliaPieFiscal, familiaDeEjecucion, restablecerClasificacionRenglones, verificarRespuestaPieFiscal } from './laboratorio2HidratacionService.js'
import { crearModoDocumentalStore } from './laboratorio2ModoDocumentalStore.js'
import laboratorioIaPresentacionesService, { presentacionesOperativasService as presentacionesOperativasPorDefecto } from './laboratorioIaPresentacionesService.js'
import { ReservaDocumentoError, reservaTrabajoDocumentoService } from './reservaTrabajoDocumentoService.js'
import { consultaIaOperativaHabilitada } from '../config/consultaOperativaIaConfig.js'
import laboratorioIaService from './laboratorioIaService.js'
import { aplicarCorrecciones, validarCorrecciones } from '../domain/laboratorioIa/correccionesRevisionLaboratorio2.js'
import { buscarProveedorUnicoPorCuit } from './resolucionDocumentoComprasService.js'
import { ESTADO_IDENTIDAD_CONFIRMADA, ESTADO_IDENTIDAD_INCOMPATIBLE, resolverIdentidadProveedorLaboratorio2 } from '../domain/laboratorioIa/identidadProveedorLaboratorio2.js'

// Laboratorio 2 (experimental): matching de artículos SES + Pack Compra operativo por renglón, y UNA consulta a la IA con la
// versión activa del prompt (LABORATORIO_2_PROMPT_6; ver promptsLaboratorio2.js) y el esquema compacto probado en
// laboratorio2Lincoln254179.mjs (se importan de ahí sin copiarlos y se comprueban sus huellas SHA-256). Versiones: PROMPT_2 (base
// histórica), PROMPT_3 (+ impuesto interno de combustibles), PROMPT_5 (modo de facturación documental confirmado por el operador) y
// PROMPT_6 (PROMPT_5 + interpretación de impuestos internos: importe, 0 sin indicios, null con indicios sin importe o con
// contradicción). Todas se conservan con su huella y pueden reconstruirse; cada ejecución guarda la versión y la huella con que se
// hizo, y las ejecuciones nuevas usan la activa. La respuesta de la IA se conserva íntegra (el backend no completa ni convierte
// valores: ni siquiera null en 0); este servicio NO
// verifica la economía (eso lo hace una auditoría independiente), no ejecuta fórmulas, no escribe en HFSQL, no registra
// comprobantes ni toca stock, costos o precios. Las ejecuciones se guardan en archivos JSON propios, sin sobrescribir.
//
// Matching y Pack Compra se guardan con el almacén experimental de presentaciones que ya existe (presentaciones-matching.json):
// un registro con artículo SES, matchingCorrecto y packCompraConfirmadoRevision. El modo de facturación documental (cómo expresa la
// factura sus cantidades: UNIDADES, PACKS o MIXTO) lo confirma explícitamente el operador antes de consultar; se guarda aparte
// (modo-documental-laboratorio-2.json), se resuelve a UNIDAD / PACK por renglón y llega a la IA en modoFacturacion y
// unidadesPorPackConfirmadas. La decisión queda atada al hash del PDF: si el PDF es otro, no vale y vuelve a quedar pendiente. Sin esa
// confirmación la entrada no se prepara y la consulta no se ejecuta. Nada se infiere de descripciones ni de datos maestros.

// Huellas congeladas por versión: si el texto de un prompt cambia, no se consulta.
export const HUELLA_INSTRUCCIONES_LABORATORIO_2 = '4e29209c33c372577c07c24610e57c89ffa1ddd9c48176195955433ad0dc2d77' // PROMPT_2 (histórico)
export const HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_3 = '33661192d1e1963b11f55e3ffd74c20426a941f93e895f959860675cc8100aa1'
export const HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_5 = '04192674094cfca11a1bd5f9e610de9cc67061fa7596f10792c6481614e5955f'
export const HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_6 = 'eaac26e7c574441682bfe098d311725864450b2805863760c1292ff685fdc480'
// PROMPT_7_VOCABULARIO (validado con Terra Low en López, Lincoln y Rojo) y su contrato COMPACTA_2: se usan tal cual, sin copiarlos.
export const HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO = '3ea01053d4e21b0f76977295a883ab9389537addbe9691a39dfae08ea37c26df'
// FISCAL_EXPERIMENTAL_1 (opción experimental «Fiscal completo», validada con Terra Low en Lincoln, López, Rojo y Trafigura): su prompt y su esquema se
// congelan por huella igual que los demás. No reemplaza a COMPACTA_2, que sigue siendo la opción habitual.
export const HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1 = 'cdc5b965f3c1e2632a8775a632ec2258d25b36dbd94a26c157c380036e0e7d1d'
// FISCAL_OBJETIVOS_1: variante experimental del prompt fiscal expresada como objetivos. Mismo esquema que FISCAL_EXPERIMENTAL_1; conviven y no se reemplazan.
export const HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1 = '1985220f561683e846f8d4d4d925e04136b6a7621dcb9641698703d409ec6abf'
export const HUELLA_ESQUEMA_FISCAL_EXPERIMENTAL_1 = 'd98db5d522431130bd3606f148987c44e2373c8ebf9f266e27a605388eeefe7d'
// FISCAL_CLASIFICADO_1 (PROMPT_8.1): derivado de PROMPT_8 con su propio contrato (tipoRenglon y numeroLineaOrigen). PROMPT_8 y su esquema no se modifican.
export const HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_1_FISCAL_CLASIFICADO_1 = '4722adc3fc0ab3bbde150bd4a67197bc1f98086c7f2da9e4a1048effea1fa339'
export const HUELLA_ESQUEMA_FISCAL_CLASIFICADO_1 = '9ef1ba417a2fd733108afae2d8469531c5d3e3bc0c0f59108db20b6285b8898e'
// FISCAL_INCERTIDUMBRE_1 (PROMPT_8.2): derivado de PROMPT_8.1 con su propio contrato (alternativasCantidad). PROMPT_8.1 y su esquema no se modifican.
export const HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1 = '723107a37670b03b37d0b1747425f0cf9d09263fd44f9cfa8a3eabda951b27d1'
export const HUELLA_ESQUEMA_FISCAL_INCERTIDUMBRE_1 = 'e972371019f122e7c4b0a2a48c3dece4d6e934b1cc467aeb4aecc3ae6af01148'
// FISCAL_MODALIDAD_1 (PROMPT_8.4, EXPERIMENTAL): PROMPT_8.2 + la modalidad documental confirmada por el operador; responde con el MISMO contrato que PROMPT_8.2 (sin cambios).
export const HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_4_FISCAL_MODALIDAD_1 = '98ea6c0f32afc4956cd2ebcf56e2e7269f0baf59b6514532d1312497f77770a4'
// FISCAL_ORIENTATIVA_1 (PROMPT_8.5, EXPERIMENTAL): PROMPT_8.2 + la modalidad del operador como contexto comercial orientativo; MISMO contrato que PROMPT_8.2 (sin cambios).
export const HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_5_FISCAL_ORIENTATIVA_1 = 'c5f7387c9c16e0c4a9dfc02c72a6aacdc6a94c4eb2149ff251c4b15cc09572bf'
// FISCAL_ORIENTATIVA_2 (PROMPT_8.6, EXPERIMENTAL): PROMPT_8.5 con el bloque de alternativasCantidad sustituido; MISMO contrato que PROMPT_8.2 (sin cambios).
export const HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_6_FISCAL_ORIENTATIVA_2 = 'c1730897062ccd8e7818dd99316606482543fee8fcbe29588f6a1372b405f143'
// FISCAL_ORIENTATIVA_3 (PROMPT_8.7, EXPERIMENTAL): PROMPT_8.6 + el precio de costo unitario de referencia de SES; MISMO contrato que PROMPT_8.2 (sin cambios).
export const HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_7_FISCAL_ORIENTATIVA_3 = '0556d3b35349c91766f2e89e4e71a86e90e560d32301415f4f6eeda12b0750a7'
// FISCAL_AUTONOMA_1 (PROMPT_8.8, EXPERIMENTAL): PROMPT_8.7 sin la orientación de modalidad documental; MISMO contrato que PROMPT_8.2 (sin cambios).
export const HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_8_FISCAL_AUTONOMA_1 = '7caaa4aafdc286f82eeec6def7e673bcf54c8560389fba60aceb8ce31ea38932'
const HUELLAS_PROMPT = Object.freeze({
  [VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK]: HUELLA_INSTRUCCIONES_PROMPT_8_8_SIN_PACK,
  [VERSION_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1]: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_8_FISCAL_AUTONOMA_1,
  [VERSION_INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3]: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_7_FISCAL_ORIENTATIVA_3,
  [VERSION_INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2]: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_6_FISCAL_ORIENTATIVA_2,
  [VERSION_INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1]: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_5_FISCAL_ORIENTATIVA_1,
  [VERSION_INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1]: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_4_FISCAL_MODALIDAD_1,
  [VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1]: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1,
  [VERSION_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1]: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_1_FISCAL_CLASIFICADO_1,
  LABORATORIO_2_PROMPT_2: HUELLA_INSTRUCCIONES_LABORATORIO_2,
  LABORATORIO_2_PROMPT_3: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_3,
  LABORATORIO_2_PROMPT_5: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_5,
  LABORATORIO_2_PROMPT_6: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_6,
  [VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO]: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO,
  [VERSION_INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1]: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1,
  [VERSION_INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1]: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1,
})
export const HUELLA_ESQUEMA_LABORATORIO_2 = '6fd1250177e6d3c4b3b4b9c5fa8af2e330060088608acd9a1ea48945eb67b2af'
// Registro de versiones de este servicio: las históricas (promptsLaboratorio2.js, que no se modifica) más PROMPT_7_VOCABULARIO.
const PROMPTS = Object.freeze({
  ...PROMPTS_LABORATORIO_2,
  // PROMPT_8.8_SIN_PACK (27/11/2026): PROMPT_8.8 sin el PackCompra; base del circuito operativo. Texto y huella consolidados en ad87f5f, sin modificar.
  [VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK]: Object.freeze({
    version: VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK,
    instrucciones: INSTRUCCIONES_PROMPT_8_8_SIN_PACK,
    sha256: HUELLA_INSTRUCCIONES_PROMPT_8_8_SIN_PACK,
  }),
  [VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO]: Object.freeze({
    version: VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO,
    instrucciones: INSTRUCCIONES_PROMPT_7_VOCABULARIO,
    sha256: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO,
  }),
  [VERSION_INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1]: Object.freeze({
    version: VERSION_INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1,
    instrucciones: INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1,
    sha256: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1,
  }),
  [VERSION_INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1]: Object.freeze({
    version: VERSION_INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1,
    instrucciones: INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1,
    sha256: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1,
  }),
  [VERSION_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1]: Object.freeze({
    version: VERSION_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1,
    instrucciones: INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1,
    sha256: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_1_FISCAL_CLASIFICADO_1,
  }),
  [VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1]: Object.freeze({
    version: VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1,
    instrucciones: INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1,
    sha256: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1,
  }),
  [VERSION_INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1]: Object.freeze({
    version: VERSION_INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1,
    instrucciones: INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1,
    sha256: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_4_FISCAL_MODALIDAD_1,
  }),
  [VERSION_INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1]: Object.freeze({
    version: VERSION_INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1,
    instrucciones: INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1,
    sha256: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_5_FISCAL_ORIENTATIVA_1,
  }),
  [VERSION_INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2]: Object.freeze({
    version: VERSION_INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2,
    instrucciones: INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2,
    sha256: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_6_FISCAL_ORIENTATIVA_2,
  }),
  [VERSION_INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3]: Object.freeze({
    version: VERSION_INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3,
    instrucciones: INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3,
    sha256: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_7_FISCAL_ORIENTATIVA_3,
  }),
  [VERSION_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1]: Object.freeze({
    version: VERSION_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1,
    instrucciones: INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1,
    sha256: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_8_FISCAL_AUTONOMA_1,
  }),
})
// Versión que usan las ejecuciones nuevas de este servicio. No es PROMPT_ACTIVO_LABORATORIO_2 de promptsLaboratorio2.js, que queda como
// registro histórico congelado (PROMPT_6).
export const PROMPT_ACTIVO_LABORATORIO_2 = VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO
export const VERSION_INSTRUCCIONES_LABORATORIO_2 = PROMPT_ACTIVO_LABORATORIO_2
export const VERSION_RESPUESTA_LABORATORIO_2 = VERSION_RESPUESTA_COMPACTA_2
export const NOMBRE_ESQUEMA_LABORATORIO_2 = NOMBRE_ESQUEMA_COMPACTA_2
// Contrato de respuesta por versión del prompt: PROMPT_7_VOCABULARIO responde con COMPACTA_2; las anteriores, con COMPACTA_1.
const CONTRATOS = Object.freeze({
  // PROMPT_8.8_SIN_PACK: el MISMO contrato que PROMPT_8.8 (y 8.2), sin modificarlo.
  [VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK]: Object.freeze({
    version: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, nombre: NOMBRE_ESQUEMA_FISCAL_INCERTIDUMBRE_1, esquema: ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1, huellaEsquema: HUELLA_ESQUEMA_FISCAL_INCERTIDUMBRE_1,
  }),
  [VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO]: Object.freeze({
    version: VERSION_RESPUESTA_COMPACTA_2, nombre: NOMBRE_ESQUEMA_COMPACTA_2, esquema: ESQUEMA_RESPUESTA_COMPACTA_2, huellaEsquema: HUELLA_ESQUEMA_COMPACTA_2,
  }),
  [VERSION_INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1]: Object.freeze({
    version: VERSION_RESPUESTA_FISCAL_EXPERIMENTAL_1, nombre: NOMBRE_ESQUEMA_FISCAL_EXPERIMENTAL_1, esquema: ESQUEMA_RESPUESTA_FISCAL_EXPERIMENTAL_1, huellaEsquema: HUELLA_ESQUEMA_FISCAL_EXPERIMENTAL_1,
  }),
  // Mismo contrato que FISCAL_EXPERIMENTAL_1: sólo cambia el texto del prompt.
  [VERSION_INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1]: Object.freeze({
    version: VERSION_RESPUESTA_FISCAL_EXPERIMENTAL_1, nombre: NOMBRE_ESQUEMA_FISCAL_EXPERIMENTAL_1, esquema: ESQUEMA_RESPUESTA_FISCAL_EXPERIMENTAL_1, huellaEsquema: HUELLA_ESQUEMA_FISCAL_EXPERIMENTAL_1,
  }),
  // PROMPT_8.1: contrato propio (FISCAL_EXPERIMENTAL_1 + tipoRenglon + numeroLineaOrigen).
  [VERSION_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1]: Object.freeze({
    version: VERSION_RESPUESTA_FISCAL_CLASIFICADO_1, nombre: NOMBRE_ESQUEMA_FISCAL_CLASIFICADO_1, esquema: ESQUEMA_RESPUESTA_FISCAL_CLASIFICADO_1, huellaEsquema: HUELLA_ESQUEMA_FISCAL_CLASIFICADO_1,
  }),
  // PROMPT_8.2: contrato propio (FISCAL_CLASIFICADO_1 + alternativasCantidad).
  [VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1]: Object.freeze({
    version: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, nombre: NOMBRE_ESQUEMA_FISCAL_INCERTIDUMBRE_1, esquema: ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1, huellaEsquema: HUELLA_ESQUEMA_FISCAL_INCERTIDUMBRE_1,
  }),
  // PROMPT_8.4 (experimental): el MISMO contrato que PROMPT_8.2, sin modificarlo.
  [VERSION_INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1]: Object.freeze({
    version: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, nombre: NOMBRE_ESQUEMA_FISCAL_INCERTIDUMBRE_1, esquema: ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1, huellaEsquema: HUELLA_ESQUEMA_FISCAL_INCERTIDUMBRE_1,
  }),
  // PROMPT_8.5 (experimental): el MISMO contrato que PROMPT_8.2, sin modificarlo.
  [VERSION_INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1]: Object.freeze({
    version: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, nombre: NOMBRE_ESQUEMA_FISCAL_INCERTIDUMBRE_1, esquema: ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1, huellaEsquema: HUELLA_ESQUEMA_FISCAL_INCERTIDUMBRE_1,
  }),
  // PROMPT_8.6 (experimental): el MISMO contrato que PROMPT_8.2, sin modificarlo.
  [VERSION_INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2]: Object.freeze({
    version: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, nombre: NOMBRE_ESQUEMA_FISCAL_INCERTIDUMBRE_1, esquema: ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1, huellaEsquema: HUELLA_ESQUEMA_FISCAL_INCERTIDUMBRE_1,
  }),
  // PROMPT_8.7 (experimental): el MISMO contrato que PROMPT_8.2, sin modificarlo.
  [VERSION_INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3]: Object.freeze({
    version: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, nombre: NOMBRE_ESQUEMA_FISCAL_INCERTIDUMBRE_1, esquema: ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1, huellaEsquema: HUELLA_ESQUEMA_FISCAL_INCERTIDUMBRE_1,
  }),
  // PROMPT_8.8 (experimental): el MISMO contrato que PROMPT_8.2, sin modificarlo.
  [VERSION_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1]: Object.freeze({
    version: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, nombre: NOMBRE_ESQUEMA_FISCAL_INCERTIDUMBRE_1, esquema: ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1, huellaEsquema: HUELLA_ESQUEMA_FISCAL_INCERTIDUMBRE_1,
  }),
})
const CONTRATO_COMPACTA_1 = Object.freeze({
  version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', nombre: 'laboratorio_2_respuesta_compacta', esquema: ESQUEMA_RESPUESTA, huellaEsquema: HUELLA_ESQUEMA_LABORATORIO_2,
})
const contratoDe = (version) => CONTRATOS[version] ?? CONTRATO_COMPACTA_1
// Modelo habitual de Laboratorio 2: Terra Low (el único que acepta la hidratación hacia NuevoComprobante). El operador no lo elige.
export const CONFIG_LABORATORIO_2 = Object.freeze({
  model: 'gpt-6.1-terra', reasoningEffort: 'low', maxOutputTokens: 32_000, timeoutMs: 900_000, transporteTimeoutMs: 960_000,
})
// Interpretación a ejecutar. La habitual (24/11/2026) es PROMPT_8.8 (FISCAL_AUTONOMA_1); PROMPT_8.2 y todas las anteriores (PROMPT_8, 8.1, COMPACTA_2, el
// experimental fiscal completo) y las variantes experimentales 8.4 a 8.7 siguen disponibles como alternativas explícitas. Lista cerrada del servidor: sin dato
// se usa la habitual y cualquier otro valor se rechaza. Todas reutilizan la misma entrada base (OCR, matching SES, Pack Compra y contexto).
export const FAMILIA_COMPACTA_2_LABORATORIO_2 = 'COMPACTA_2'
export const FAMILIA_FISCAL_EXPERIMENTAL = 'FISCAL_EXPERIMENTAL_1'
export const FAMILIA_FISCAL_OBJETIVOS = 'FISCAL_OBJETIVOS_1'
// PROMPT_8.1: seleccionable de forma explícita para comparación (no es la habitual).
export const FAMILIA_FISCAL_CLASIFICADO = 'FISCAL_CLASIFICADO_1'
// PROMPT_8.2: la habitual hasta el 24/11/2026 (declara incertidumbre de unidades físicas frente a packs; el operador la resuelve en Review). Ya no es la predeterminada; sigue seleccionable.
export const FAMILIA_FISCAL_INCERTIDUMBRE = 'FISCAL_INCERTIDUMBRE_1'
// PROMPT_8.4 (EXPERIMENTAL): como PROMPT_8.2, pero con la modalidad documental UNIDADES / PACKS / MIXTO que el operador confirma antes de consultar. No es la habitual.
export const FAMILIA_FISCAL_MODALIDAD = 'FISCAL_MODALIDAD_1'
// PROMPT_8.5 (EXPERIMENTAL): como PROMPT_8.2, con la misma selección UNIDADES / PACKS / MIXTO pero como contexto comercial ORIENTATIVO (no como dato dado). No es la habitual.
export const FAMILIA_FISCAL_ORIENTATIVA = 'FISCAL_ORIENTATIVA_1'
// PROMPT_8.6 (EXPERIMENTAL): PROMPT_8.5 con el bloque de alternativasCantidad sustituido. Misma entrada orientativa que 8.5. No es la habitual.
export const FAMILIA_FISCAL_ORIENTATIVA_2 = 'FISCAL_ORIENTATIVA_2'
// PROMPT_8.7 (EXPERIMENTAL): PROMPT_8.6 + el precio de costo unitario de referencia de SES (ficha viva de WinDev/HFSQL) en los datos maestros. Misma entrada orientativa. No es la habitual.
export const FAMILIA_FISCAL_ORIENTATIVA_3 = 'FISCAL_ORIENTATIVA_3'
// PROMPT_8.8: PROMPT_8.7 sin la orientación de modalidad documental: no se pide ni se envía modalidad alguna (tampoco la derivada del Pack Compra) y Terra recibe el costo de
// referencia de SES. Es la interpretación HABITUAL y predeterminada de Laboratorio 2 desde el 24/11/2026 (reemplaza a PROMPT_8.2).
export const FAMILIA_FISCAL_AUTONOMA = 'FISCAL_AUTONOMA_1'
export const FAMILIA_HABITUAL_LABORATORIO_2 = FAMILIA_FISCAL_AUTONOMA
// PROMPT_8.8_SIN_PACK (27/11/2026): PROMPT_8.8 sin PackCompra como entrada ni como requisito; la usa el procesamiento del circuito operativo (nunca elegida por una
// pantalla histórica). Conserva el matching SES y el costo de referencia; no recibe modalidad, contexto comercial ni PackCompra por ningún canal.
export const FAMILIA_FISCAL_AUTONOMA_SIN_PACK = 'FISCAL_AUTONOMA_SIN_PACK_1'
const esFamiliaAutonoma = (familia) => familia === FAMILIA_FISCAL_AUTONOMA || familia === FAMILIA_FISCAL_AUTONOMA_SIN_PACK
// Familias que exigen la modalidad documental que el operador selecciona antes de consultar: CONFIRMADA (dato dado, 8.4) u ORIENTATIVA (contexto, 8.5, 8.6 y 8.7).
const varianteModalidadDe = (familia) => (familia === FAMILIA_FISCAL_MODALIDAD ? 'CONFIRMADA' : ((familia === FAMILIA_FISCAL_ORIENTATIVA || familia === FAMILIA_FISCAL_ORIENTATIVA_2 || familia === FAMILIA_FISCAL_ORIENTATIVA_3) ? 'ORIENTATIVA' : null))
// Familias que reciben el precio de costo unitario de referencia de SES (ficha viva de HFSQL).
const conCostoReferenciaDe = (familia) => familia === FAMILIA_FISCAL_ORIENTATIVA_3 || esFamiliaAutonoma(familia)
const PROMPT_POR_FAMILIA = Object.freeze({
  [FAMILIA_FISCAL_AUTONOMA_SIN_PACK]: VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK,
  [FAMILIA_FISCAL_AUTONOMA]: VERSION_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1,
  [FAMILIA_FISCAL_ORIENTATIVA_3]: VERSION_INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3,
  [FAMILIA_FISCAL_ORIENTATIVA_2]: VERSION_INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2,
  [FAMILIA_FISCAL_ORIENTATIVA]: VERSION_INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1,
  [FAMILIA_FISCAL_MODALIDAD]: VERSION_INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1,
  [FAMILIA_COMPACTA_2_LABORATORIO_2]: PROMPT_ACTIVO_LABORATORIO_2,
  [FAMILIA_FISCAL_EXPERIMENTAL]: VERSION_INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1,
  [FAMILIA_FISCAL_OBJETIVOS]: VERSION_INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1,
  [FAMILIA_FISCAL_CLASIFICADO]: VERSION_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1,
  [FAMILIA_FISCAL_INCERTIDUMBRE]: VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1,
})
export const resolverFamiliaLaboratorio2 = (valor) => {
  if (valor == null || valor === '') return FAMILIA_HABITUAL_LABORATORIO_2
  if (typeof valor !== 'string' || PROMPT_POR_FAMILIA[valor] == null) {
    throw new DocumentosComprasError(`La interpretación «${String(valor)}» no es válida (admitidas: ${Object.keys(PROMPT_POR_FAMILIA).join(', ')})`, 400, 'FAMILIA_NO_ADMITIDA')
  }
  return valor
}
export const EVALUACIONES_OPERADOR = Object.freeze(['EXITO', 'PARCIAL', 'FALLO'])

const sha256 = (datos) => createHash('sha256').update(datos).digest('hex')
export const huellasPromptYEsquema = (version = PROMPT_ACTIVO_LABORATORIO_2) => ({
  instruccionesSha256: sha256(PROMPTS[version].instrucciones),
  esquemaSha256: sha256(JSON.stringify(contratoDe(version).esquema)),
})
// El prompt y el esquema son los probados: si cambian, no se consulta.
export const exigirPromptYEsquemaOriginales = (version = PROMPT_ACTIVO_LABORATORIO_2) => {
  const huellas = huellasPromptYEsquema(version)
  if (huellas.instruccionesSha256 !== HUELLAS_PROMPT[version] || huellas.esquemaSha256 !== contratoDe(version).huellaEsquema) {
    throw new DocumentosComprasError('El prompt o el esquema del Laboratorio 2 no coinciden con los originales: la consulta no se ejecutó', 500, 'LABO2_PROMPT_MODIFICADO')
  }
  return huellas
}

// Selector manual de modelo y razonamiento. El catálogo es una lista cerrada del servidor: no se ofrecen ni se aceptan otras
// combinaciones. «verificados» son los niveles que ya se usaron con éxito en este repositorio (Lab 2 / experimentos); el resto
// está habilitado para investigar pero no verificado: si el proveedor lo rechaza, la ejecución queda FALLIDA y registrada.
// La API no se consulta para descubrir modelos (no hay llamadas reales fuera de «Consultar IA»).
export const CATALOGO_MODELOS_LABORATORIO_2 = Object.freeze({
  'gpt-6-astra': Object.freeze({ niveles: Object.freeze(['low', 'medium', 'high']), verificados: Object.freeze(['low', 'medium']) }),
  'gpt-5.6-sol': Object.freeze({ niveles: Object.freeze(['low', 'medium', 'high']), verificados: Object.freeze(['high']) }),
  // Identificadores confirmados con GET /v1/models. Niveles low/medium/high documentados por OpenAI para Luna; para Terra según
  // fuentes secundarias. Ninguno se usó todavía en este repositorio (sin verificar con nuestra integración).
  'gpt-6-luna': Object.freeze({ niveles: Object.freeze(['low', 'medium', 'high']), verificados: Object.freeze([]) }),
  'gpt-6.1-terra': Object.freeze({ niveles: Object.freeze(['low', 'medium', 'high']), verificados: Object.freeze([]) }),
})
export const SELECCION_PREDETERMINADA_LABORATORIO_2 = Object.freeze({ model: CONFIG_LABORATORIO_2.model, reasoningEffort: CONFIG_LABORATORIO_2.reasoningEffort })

// Selección del operador: {modelo, razonamiento}. Sin datos, la predeterminada; cualquier otra clave o combinación se rechaza.
export const resolverSeleccionLaboratorio2 = (cuerpo) => {
  if (cuerpo == null) return { ...SELECCION_PREDETERMINADA_LABORATORIO_2 }
  if (typeof cuerpo !== 'object' || Array.isArray(cuerpo) || Object.keys(cuerpo).some((clave) => !['modelo', 'razonamiento'].includes(clave))) {
    throw new DocumentosComprasError('La consulta sólo admite «modelo» y «razonamiento» del navegador: la entrada sale de lo guardado en el servidor', 400, 'CAMPOS_NO_ADMITIDOS')
  }
  const model = cuerpo.modelo ?? SELECCION_PREDETERMINADA_LABORATORIO_2.model
  const reasoningEffort = cuerpo.razonamiento ?? SELECCION_PREDETERMINADA_LABORATORIO_2.reasoningEffort
  const catalogo = Object.hasOwn(CATALOGO_MODELOS_LABORATORIO_2, model) ? CATALOGO_MODELOS_LABORATORIO_2[model] : null
  if (catalogo == null) throw new DocumentosComprasError(`El modelo «${String(model)}» no está habilitado en el Laboratorio 2`, 400, 'MODELO_NO_ADMITIDO')
  if (!catalogo.niveles.includes(reasoningEffort)) {
    throw new DocumentosComprasError(`El modelo ${model} no admite el razonamiento «${String(reasoningEffort)}» (admitidos: ${catalogo.niveles.join(', ')})`, 400, 'RAZONAMIENTO_NO_ADMITIDO')
  }
  return { model, reasoningEffort }
}

export const construirSolicitudLaboratorio2 = ({ entrada, pdf, version = PROMPT_ACTIVO_LABORATORIO_2, seleccion = SELECCION_PREDETERMINADA_LABORATORIO_2 }) => ({
  model: seleccion.model,
  reasoning: { effort: seleccion.reasoningEffort },
  instructions: PROMPTS[version].instrucciones,
  input: [{ role: 'user', content: contenidoConsultaLaboratorioIa({ entrada, pdf }) }],
  text: { format: { type: 'json_schema', name: contratoDe(version).nombre, strict: true, schema: contratoDe(version).esquema } },
  max_output_tokens: CONFIG_LABORATORIO_2.maxOutputTokens,
  store: false,
})
const solicitudRevisable = (solicitud, pdf) => {
  const revisable = structuredClone(solicitud)
  for (const parte of revisable.input[0].content) {
    if (parte.type === 'input_file') parte.file_data = `[PDF en base64: ${pdf.tamanoBytes} bytes, sha256 ${pdf.sha256}]`
  }
  return revisable
}

const enteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0
const packValido = (valor) => typeof valor === 'string' && /^\d+(\.\d{1,6})?$/.test(valor) && Number(valor) > 0

const usoTokens = (usage) => (usage == null ? null : {
  entrada: Number.isFinite(usage.input_tokens) ? usage.input_tokens : null,
  salida: Number.isFinite(usage.output_tokens) ? usage.output_tokens : null,
  razonamiento: Number.isFinite(usage.output_tokens_details?.reasoning_tokens) ? usage.output_tokens_details.reasoning_tokens : null,
  total: Number.isFinite(usage.total_tokens) ? usage.total_tokens : null,
})

// Señal interna: la ejecución ya no está INICIADA, así que no se la marca FALLIDA (conserva íntegro lo persistido).
class EjecucionYaResuelta extends Error {}

export const crearLaboratorio2Service = ({
  contextoService = laboratorioIaService,
  presentacionesService = laboratorioIaPresentacionesService,
  // Matching operativo por documento (PostgreSQL): lo usa la familia operativa (FISCAL_AUTONOMA_SIN_PACK). Las demás familias (experimentales) siguen con el
  // almacén de archivos. Si se inyecta sólo `presentacionesService` (pruebas), ese mismo almacén sirve a ambas.
  presentacionesOperativasService = presentacionesService === laboratorioIaPresentacionesService ? presentacionesOperativasPorDefecto : presentacionesService,
  interpretacionService = laboratorioIaInterpretacionService,
  crearCliente = crearClienteOpenAIContextual,
  obtenerConfig = obtenerOpenAIIntegralConfig,
  guardaIA = guardaIAContextualProceso,
  registrarIA = registradorIAConsola,
  consultaHabilitada = consultaLaboratorioIaHabilitada,
  // Habilitación del Laboratorio IA (SES_LABORATORIO_IA_HABILITADO). Deshabilitado, sólo la familia operativa puede leerse y confirmarse (ver fuenteHidratacion y confirmarRevision).
  laboratorioHabilitado = laboratorioIaHabilitado,
  consultaOperativaHabilitada = consultaIaOperativaHabilitada,
  precios = preciosLaboratorio2,
  cargarFuenteHidratacion = cargarFuenteHidratacionLaboratorio2,
  // Evidencia OCR del documento (sólo lectura): de ahí sale la clasificación que el OCR dejó en cada concepto del pie.
  cargarDatosOcr = async ({ db, documentoId }) => (await db.compras_documentos.findUnique({ where: { id: documentoId }, select: { datos_json: true } }))?.datos_json ?? null,
  ejecuciones = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(directorioResultadosLaboratorioIa(), 'laboratorio-2') }),
  // Ejecuciones del circuito OPERATIVO (familia sin PackCompra): PostgreSQL de la empresa (Etapa 3 de la consolidación de persistencia operativa). Las ejecuciones
  // experimentales siguen en `ejecuciones` (archivos). Recibe `db` para leer y `tx` (transacción de la reserva) para escribir.
  ejecucionesOperativas = crearEjecucionesEconomicasOperativasRepositorioPg({
    familiaDeEjecucion,
    esFamiliaOperativa: (familia) => familia === FAMILIA_FISCAL_AUTONOMA_SIN_PACK,
  }),
  modosDocumentales = crearModoDocumentalStore({ obtenerDirectorio: () => join(directorioResultadosLaboratorioIa(), 'laboratorio-2') }),
  ahora = () => Date.now(),
  // Reserva de trabajo por factura: revalida la propiedad antes de persistir el resultado de la consulta a Terra.
  reservas = reservaTrabajoDocumentoService,
} = {}) => {
  // Entrada dinámica para cualquier factura: evidencia OCR + datos maestros del artículo confirmado de cada renglón + Pack
  // Compra confirmado. Sólo se arma con lo que el servidor guardó; el navegador no aporta datos.
  // `contextoComercial`: modalidad habitual del proveedor que el operador informó PARA ESTA consulta (ya validada) o null. No se guarda
  // aparte ni se reutiliza: sólo viaja en la entrada de esta ejecución.
  // `conModalidad` (sólo la familia experimental FISCAL_MODALIDAD_1): exige la modalidad documental confirmada por el operador (UNIDADES / PACKS / MIXTO, atada al PDF),
  // la resuelve a UNIDAD / PACK por renglón y la envía a la IA SIN sugerencias comerciales. Las demás familias no cambian.
  const prepararConContexto = async ({ db, id, empresaId, windevApiUrl, contextoComercial = null, variante = null, conCostoReferencia = false, sinModalidad = false, sinPack = false }) => {
    const conModalidad = variante != null
    const contexto = await contextoService.obtenerContexto({ db, id })
    if (contexto.evidencia == null || !contexto.ocrV2) {
      throw new DocumentosComprasError('El Laboratorio 2 sólo interpreta documentos con OCR V2', 422)
    }
    const base = { documentoId: contexto.documento.id }
    const requeridos = renglonesRequeridos(contexto.matching)
    // Familias habituales: el modo documental no lo elige el operador, se deriva del Pack Compra operativo confirmado de cada renglón.
    // Familia experimental con modalidad (conModalidad): lo elige y confirma el operador antes de consultar.
    let modoGuardado = null
    const modoDocumental = () => (conModalidad && modoGuardado != null ? { general: modoGuardado.general, renglones: modoGuardado.renglones } : null)
    const noPreparada = (problemas, confirmados = 0) => ({ resultado: { ...base, preparada: false, entrada: null, requeridos: requeridos.length, confirmados, problemas, modoDocumental: modoDocumental() }, contexto })

    let guardadas
    try {
      guardadas = await (sinPack ? presentacionesOperativasService : presentacionesService).obtener({ db, id, empresaId })
    } catch (error) {
      if (error instanceof DocumentosComprasError && (error.status === 409 || error.status === 422)) {
        return noPreparada([{ numeroLinea: null, codigo: 'IDENTIDAD_DOCUMENTAL_INCOMPATIBLE', mensaje: error.message }])
      }
      throw error
    }
    const registros = new Map(guardadas.renglones.map((registro) => [registro.numeroLinea, registro]))
    const problemas = []
    const confirmaciones = []
    if (requeridos.length === 0) problemas.push({ numeroLinea: null, codigo: 'SIN_RENGLONES_ECONOMICOS', mensaje: 'El documento no tiene renglones con artículo.' })
    // Modalidad documental confirmada por el operador (UNIDADES / PACKS / MIXTO), resuelta a UNIDAD o PACK por renglón. Sin ella no hay entrada.
    let modosPorRenglon = new Map()
    if (conModalidad) {
      modoGuardado = await modosDocumentales.leer({ empresaId, documentoId: contexto.documento.id, pdfSha256: contexto.documento.pdfSha256 })
      const resuelta = resolverModosPorRenglon(modoGuardado, requeridos.map(({ numeroLinea }) => numeroLinea))
      modosPorRenglon = resuelta.modos
      problemas.push(...resuelta.pendientes)
    }
    for (const { numeroLinea } of requeridos) {
      const registro = registros.get(numeroLinea)
      const problema = (codigo, mensaje) => problemas.push({ numeroLinea, codigo, mensaje })
      if (registro == null) problema('SIN_ASOCIACION', sinPack ? 'El renglón no tiene artículo SES guardado.' : 'El renglón no tiene artículo SES ni Pack Compra guardados.')
      else if (registro.vigencia?.vigente !== true) problema('EVIDENCIA_OCR_MODIFICADA', sinPack ? 'La evidencia del renglón cambió o no se puede verificar: volvé a guardar el artículo.' : 'La evidencia del renglón cambió o no se puede verificar: volvé a guardar el artículo y el Pack Compra.')
      else if (!enteroPositivo(registro.articuloSesId) || registro.matchingCorrecto !== true) problema('MATCHING_PENDIENTE', 'El artículo SES del renglón no está confirmado.')
      // Sin PackCompra (sinPack): no se exige ni se lee el Pack Compra; alcanza el artículo confirmado y la evidencia vigente.
      else if (!sinPack && !packValido(registro.packCompraConfirmadoRevision)) problema('PACK_COMPRA_PENDIENTE', 'El Pack Compra del renglón no está confirmado.')
      else if (conModalidad && !modosPorRenglon.has(numeroLinea)) {
        // Modalidad de este renglón sin confirmar (MIXTO incompleto): ya figura como pendiente.
      } else {
        if (sinPack) confirmaciones.push({ numeroLinea, articuloSesId: registro.articuloSesId })
        else confirmaciones.push({
          numeroLinea,
          articuloSesId: registro.articuloSesId,
          // Habituales: derivados del Pack Compra operativo confirmado (siempre PACK con las unidades reales del pack: 1, 6, 18…).
          // Con modalidad confirmada: UNIDAD (sin unidades por pack) o PACK (con las del Pack Compra confirmado), como en el circuito original.
          ...confirmacionDocumental(conModalidad ? modosPorRenglon.get(numeroLinea) : modoDesdePackCompra(registro.packCompraConfirmadoRevision), registro.packCompraConfirmadoRevision),
          packCompraConfirmadoRevision: registro.packCompraConfirmadoRevision,
        })
      }
    }
    if (problemas.length > 0) return noPreparada(problemas, confirmaciones.length)

    const articulos = new Map(confirmaciones.map(({ numeroLinea, articuloSesId }) => [numeroLinea, articuloSesId]))
    const matching = contexto.matching.map(({ numeroLinea }) => ({ numeroLinea, articuloId: articulos.get(numeroLinea) ?? null }))
    const { entrada: entradaBase, contexto: contextoEntrada } = await interpretacionService.prepararEntradaConContexto({ db, id, cuerpo: { matching }, windevApiUrl, incluirCostoReferencia: conCostoReferencia })
    if (contextoEntrada?.documento?.id !== contexto.documento.id
      || contextoEntrada.documento.pdfSha256?.toLowerCase() !== contexto.documento.pdfSha256?.toLowerCase()) {
      return noPreparada([{ numeroLinea: null, codigo: 'IDENTIDAD_DOCUMENTAL_INCOMPATIBLE', mensaje: 'El documento o su PDF cambió durante la preparación: volvé a consultar.' }])
    }
    const entradaConConfirmaciones = {
      ...entradaBase,
      version: 'LABORATORIO_IA_ENTRADA_2',
      confirmadoPorOperador: { origen: 'PANTALLA_LABORATORIO_2', documentoId: contexto.documento.id, modoFacturacionGeneral: conModalidad ? modoGuardado.general : (sinPack ? null : modoGeneralDerivado(confirmaciones.map(({ modoFacturacion }) => modoFacturacion))), renglones: confirmaciones },
    }
    // Entrada que recibe la IA: artículo SES y PackCompra confirmados; la modalidad derivada del PackCompra NO viaja como confirmada por el
    // operador (modoFacturacion y unidadesPorPackConfirmadas en null) sino como sugerencia de SES, junto con el contexto comercial informado.
    const datos = await cargarDatosOcr({ db, documentoId: contexto.documento.id })
    // CONFIRMADA (8.4): la modalidad viaja como dato dado y sin sugerencias. ORIENTATIVA (8.5): viaja como contexto comercial orientativo y las sugerencias por renglón
    // se derivan de esa misma selección. Las demás familias: sugerencias derivadas del Pack Compra.
    let entrada
    if (variante === 'CONFIRMADA') entrada = construirEntradaConModalidadLaboratorio2({ entrada: entradaConConfirmaciones, datos })
    else if (variante === 'ORIENTATIVA') entrada = construirEntradaOrientativaLaboratorio2({ entrada: entradaConConfirmaciones, datos })
    // PROMPT_8.8 (sinModalidad): ninguna orientación de modalidad, ni la del operador ni la derivada del Pack Compra.
    else if (sinModalidad) entrada = construirEntradaAutonomaLaboratorio2({ entrada: entradaConConfirmaciones, datos })
    else entrada = construirEntradaOperativaLaboratorio2({ entrada: entradaConConfirmaciones, datos, contexto: contextoComercial })
    // PROMPT_8.8_SIN_PACK: el constructor consolidado quita los cuatro canales del PackCompra (confirmado, unidades, modo y el PackCompra del maestro HFSQL) y se
    // audita ANTES de enviar: si algún PackCompra o cualquier otro cambio sobrevive, la consulta no se arma. Conserva el matching, el OCR y el costo de referencia.
    if (sinPack) {
      const sinPackEntrada = construirEntradaSinPack(entrada)
      const auditoria = auditarEntradaSinPack({ original: entrada, sinPack: sinPackEntrada })
      if (!auditoria.ok) throw new DocumentosComprasError(`La entrada sin Pack Compra no superó la auditoría (${auditoria.hallazgos.join('; ')}): la consulta no se ejecutó`, 500, 'LABO2_PACK_EN_ENTRADA')
      entrada = sinPackEntrada
    }
    return { resultado: { ...base, preparada: true, entrada, requeridos: requeridos.length, confirmados: confirmaciones.length, problemas: [], modoDocumental: modoDocumental(), contextoComercial }, contexto }
  }

  const huellasPrompt = (version = PROMPT_ACTIVO_LABORATORIO_2) => {
    const huellas = exigirPromptYEsquemaOriginales(version)
    return {
      instrucciones: version,
      esquema: contratoDe(version).version,
      ...huellas,
    }
  }

  // «solicitado» es lo que eligió el operador; «utilizado» lo que informó el proveedor (null si no lo informó). El costo es
  // ESTIMADO con la tarifa configurada para ese modelo; el costo efectivamente facturado no está disponible desde la API
  // (siempre null): sin tarifa no hay estimación y nunca se asume cero.
  const metricasDe = ({ duracionMs, usage, respuestaProveedor }, seleccion) => {
    const tokens = usoTokens(usage)
    const tarifa = precios(seleccion.model)
    const estimadoUsd = estimarCostoUsd(tokens, tarifa)
    const modeloUtilizado = respuestaProveedor?.modelo ?? null
    const razonamientoUtilizado = respuestaProveedor?.razonamiento ?? null
    return {
      modeloSolicitado: seleccion.model,
      modeloUtilizado,
      razonamientoSolicitado: seleccion.reasoningEffort,
      razonamientoUtilizado,
      modelo: modeloUtilizado ?? seleccion.model,
      razonamiento: razonamientoUtilizado ?? seleccion.reasoningEffort,
      maxOutputTokens: CONFIG_LABORATORIO_2.maxOutputTokens,
      duracionMs: duracionMs ?? null,
      tokens,
      costoEstimadoUsd: estimadoUsd,
      costo: { estimadoUsd, facturadoUsd: null, tarifaUsdPorMillon: tarifa, nota: tarifa == null ? 'Sin tarifa configurada para este modelo: no se estima costo.' : 'Estimado con la tarifa configurada; no es el costo facturado.' },
    }
  }

  const publico = (registro) => ({
    ejecucionId: registro.ejecucionId,
    estado: registro.estado,
    creadaEn: registro.creadaEn,
    actualizadaEn: registro.actualizadaEn,
    documento: registro.documento,
    configuracion: registro.configuracion,
    versiones: registro.versiones,
    pdfEnviado: registro.pdfEnviado,
    matching: registro.matching,
    contextoComercial: registro.contextoComercial ?? null,
    ...(registro.modoDocumental == null ? {} : { modoDocumental: registro.modoDocumental }),
    entrada: registro.entrada,
    respuesta: registro.respuestaOriginal?.json ?? null,
    respuestaTexto: registro.estructura?.valida === false ? registro.respuestaOriginal?.texto ?? null : null,
    respuestaProveedor: registro.respuestaProveedor ?? null,
    metricas: registro.metricas,
    estructura: registro.estructura,
    error: registro.error,
    evaluacionOperador: registro.evaluacionOperador ?? null,
    confirmacionReview: registro.confirmacionReview ?? null,
  })
  const resumen = (registro) => ({
    ejecucionId: registro.ejecucionId,
    estado: registro.estado,
    creadaEn: registro.creadaEn,
    modelo: registro.metricas?.modelo ?? registro.configuracion?.model ?? null,
    razonamiento: registro.metricas?.razonamiento ?? registro.configuracion?.reasoningEffort ?? null,
    modeloSolicitado: registro.configuracion?.model ?? registro.metricas?.modeloSolicitado ?? null,
    razonamientoSolicitado: registro.configuracion?.reasoningEffort ?? registro.metricas?.razonamientoSolicitado ?? null,
    prompt: registro.versiones?.instrucciones ?? null,
    duracionMs: registro.metricas?.duracionMs ?? null,
    tokens: registro.metricas?.tokens ?? null,
    costoEstimadoUsd: registro.metricas?.costoEstimadoUsd ?? null,
    estructuraValida: registro.estructura?.valida ?? null,
    coberturaCompleta: registro.estructura?.cobertura?.completa ?? null,
    evaluacionOperador: registro.evaluacionOperador?.resultado ?? null,
    error: registro.error?.codigo ?? null,
  })

  // La interpretación COMPACTA_2 sólo es utilizable mientras el matching y el Pack Compra confirmados HOY sean los que recibió la IA. Sólo
  // lee (no consulta a la IA ni escribe). Una identidad documental que ya no cierra también la desactualiza.
  const exigirInterpretacionVigente = async ({ db, id, empresaId, fuente, contexto }) => {
    let actuales = null
    const motivos = []
    try {
      const operativa = fuente.contrato?.familia === FAMILIA_FISCAL_AUTONOMA_SIN_PACK
      actuales = (await (operativa ? presentacionesOperativasService : presentacionesService).obtener({ db, id, empresaId })).renglones
    } catch (error) {
      if (!(error instanceof DocumentosComprasError && (error.status === 409 || error.status === 422))) throw error
      motivos.push({ numeroLinea: null, codigo: 'IDENTIDAD_DOCUMENTAL_INCOMPATIBLE' })
    }
    if (actuales != null) {
      motivos.push(...motivosDesactualizacion({
        usados: fuente.entrada?.confirmadoPorOperador?.renglones,
        actuales,
        sinPack: fuente.contrato?.familia === FAMILIA_FISCAL_AUTONOMA_SIN_PACK,
        requeridos: renglonesRequeridos(contexto.matching).map(({ numeroLinea }) => numeroLinea),
      }))
    }
    // Familia experimental con modalidad: la interpretación se hizo con la modalidad documental que el operador confirmó entonces. Si hoy es otra (o ya no hay una
    // confirmada para este PDF), deja de corresponder y hay que volver a consultar. Sólo lee.
    const varianteGuardada = varianteModalidadDe(fuente.contrato?.familia)
    const conModalidad = varianteGuardada != null
    if (conModalidad) {
      // 8.4 guarda la modalidad en confirmadoPorOperador; 8.5 la guarda como orientación (sugerenciasSES) y confirmadoPorOperador queda en null.
      const usados = varianteGuardada === 'ORIENTATIVA' ? modalidadUsadaOrientativa(fuente.entrada) : (fuente.entrada?.confirmadoPorOperador?.renglones ?? [])
      const modo = await modosDocumentales.leer({ empresaId, documentoId: contexto.documento.id, pdfSha256: contexto.documento.pdfSha256 })
      const { modos } = resolverModosPorRenglon(modo, usados.map(({ numeroLinea }) => numeroLinea))
      const actualesModo = new Map([...modos].map(([numeroLinea, modoRenglon]) => [
        numeroLinea, confirmacionDocumental(modoRenglon, (fuente.entrada?.confirmadoPorOperador?.renglones ?? []).find((renglon) => renglon.numeroLinea === numeroLinea)?.packCompraConfirmadoRevision ?? null),
      ]))
      motivos.push(...motivosModalidadDesactualizada({ usados, actuales: actualesModo }))
    }
    if (motivos.length > 0) {
      const detalle = motivos.map(({ numeroLinea, codigo }) => `${numeroLinea == null ? 'documento' : `renglón ${numeroLinea}`}: ${codigo}`).join('; ')
      throw new DocumentosComprasError(
        `La interpretación guardada (${fuente.ejecucionId}) quedó desactualizada: cambió el matching, el Pack Compra${conModalidad ? ', la modalidad documental' : ''} o la evidencia (${detalle}). Volvé a consultar en Laboratorio 2.`,
        409,
        'LABO2_EJECUCION_DESACTUALIZADA',
      )
    }
  }

  // Proveedor SES que tenía el documento cuando se hizo la ejecución guardada (null si la fuente no es una ejecución o es una anterior que no lo guardó).
  const proveedorDeLaEjecucion = async ({ db, empresaId, id, ejecucionId, operativa = false }) => {
    if (ejecucionId == null) return null
    const registros = operativa
      ? await ejecucionesOperativas.listar({ db, empresaId, documentoId: id })
      : await ejecuciones.listar({ empresaId, documentoId: id })
    return registros.find((registro) => registro.ejecucionId === ejecucionId)?.documento?.proveedorId ?? null
  }

  // Proveedor con el que se hidrata: la identidad SES establecida (documento y ejecución, validando que sean coherentes y que el proveedor exista y esté vigente) o, sólo
  // si no hay ninguna, la coincidencia única por CUIT. Una incompatibilidad se informa y no se hidrata con otro proveedor. Sólo lee.
  const resolverProveedorHidratacion = async ({ db, empresaId, id, fuente, contexto, cuit, operativa = false }) => {
    const ejecucionProveedorId = await proveedorDeLaEjecucion({ db, empresaId, id, ejecucionId: fuente.ejecucionId, operativa })
    // Sólo cuenta la identidad PERSISTIDA del documento: la que el contexto infiere temporalmente por CUIT no es una identidad establecida ni puede entrar en conflicto con la de la ejecución.
    const documentoProveedorId = contexto?.documento?.proveedorOrigen === 'PERSISTIDO' ? (contexto.documento.proveedor?.id ?? null) : null
    const identidad = resolverIdentidadProveedorLaboratorio2({ documentoProveedorId, ejecucionProveedorId })
    if (identidad.estado === ESTADO_IDENTIDAD_INCOMPATIBLE) {
      throw new DocumentosComprasError(
        `El proveedor asociado al documento (${identidad.documentoProveedorId}) no es el que se usó en la interpretación guardada (${fuente.ejecucionId}: proveedor ${identidad.ejecucionProveedorId}): no se hidrata con otro proveedor. Revisá el proveedor del documento o volvé a consultar en Laboratorio 2.`,
        409,
        'LABO2_PROVEEDOR_INCOMPATIBLE',
      )
    }
    if (identidad.estado === ESTADO_IDENTIDAD_CONFIRMADA) {
      const proveedor = await db.compras_proveedores.findUnique({ where: { id: identidad.proveedorId }, select: { id: true, activo: true } })
      if (proveedor == null) {
        throw new DocumentosComprasError(`El proveedor SES ${identidad.proveedorId} de este documento ya no existe: no se hidrata con otro proveedor.`, 409, 'LABO2_PROVEEDOR_INEXISTENTE')
      }
      if (proveedor.activo === false) {
        throw new DocumentosComprasError(`El proveedor SES ${identidad.proveedorId} de este documento no está vigente (inactivo): no se hidrata con otro proveedor.`, 409, 'LABO2_PROVEEDOR_NO_VIGENTE')
      }
      return identidad.proveedorId
    }
    return buscarProveedorUnicoPorCuit(db, cuit)
  }

  // La fuente guardada vigente, con la respuesta ORIGINAL de la IA (sin las correcciones del operador).
  // `familia`: la fuente vigente de ESA familia (circuito operativo), sin casos fijos ni ejecuciones de otras familias.
  // `lectorEjecuciones`: cliente con el que se leen las ejecuciones operativas (`db`, o el `tx` de la reserva cuando la selección y la escritura deben ser una sola sección).
  const cargarFuenteVigente = async ({ db, id, empresaId, familia = null, lectorEjecuciones = db }) => {
    const contexto = await contextoService.obtenerContexto({ db, id })
    const pdfSha256 = contexto?.documento?.pdfSha256 ?? contexto?.documento?.pdf?.sha256 ?? null
    // Los casos de prueba originales conservan su fuente; cualquier otro documento usa su última ejecución guardada de Laboratorio 2.
    // Una interpretación COMPACTA_2 guardada por la pantalla es la vigente y tiene prioridad: ni siquiera a los casos de prueba
    // originales se les sustituye en silencio por su ejecución histórica.
    // La familia operativa se lee de PostgreSQL (misma selección: la COMPLETADA más reciente de la familia y el PDF, sin retroceder a otra).
    let fuente = familia != null
      ? await cargarFuenteDesdeEjecucionesGuardadas({ ejecuciones: { listar: (parametros) => ejecucionesOperativas.listar({ db: lectorEjecuciones, ...parametros }) }, empresaId, documentoId: id, pdfSha256, familia })
      : pdfSha256 == null ? null : await cargarFuenteDesdeEjecucionesGuardadas({ ejecuciones, empresaId, documentoId: id, pdfSha256, soloCompacta2: true })
    if (fuente == null) {
      try {
        fuente = await cargarFuenteHidratacion({ documentoId: id, pdfSha256 })
      } catch (error) {
        if (error?.code !== CODIGO_CASO_NO_ADMITIDO) throw error
        fuente = await cargarFuenteDesdeEjecucionesGuardadas({ ejecuciones, empresaId, documentoId: id, pdfSha256 })
      }
    }
    if (esFamiliaPieFiscal(fuente.contrato?.familia)) await exigirInterpretacionVigente({ db, id, empresaId, fuente, contexto })
    // La evidencia enviada a la IA no lleva la clasificación ARTICULO/CONCEPTO de cada renglón: se restablece desde la que SES ya tiene.
    fuente = restablecerClasificacionRenglones({ fuente, contexto })
    const cuit = fuente.entrada?.observadoEnDocumento?.comprobante?.proveedorImpreso?.cuit ?? null
    // La identidad SES del proveedor (la del documento y la de la ejecución) tiene prioridad sobre el CUIT extraído por el OCR; el CUIT sólo es el fallback.
    const proveedorId = await resolverProveedorHidratacion({ db, empresaId, id, fuente, contexto, cuit, operativa: familia != null })
    return { ...fuente, proveedor: { cuit, proveedorId, requiereOperador: proveedorId == null } }
  }

  // Copia de la fuente con las correcciones del operador aplicadas y verificada de nuevo con los verificadores existentes. No escribe.
  const conCorrecciones = (fuente, correcciones) => {
    if (correcciones == null || Object.keys(correcciones).length === 0) return fuente
    const aplicadas = aplicarCorrecciones({ json: fuente.respuesta, correcciones })
    if (aplicadas.error) throw new DocumentosComprasError(aplicadas.error, 422, 'CORRECCION_INVALIDA')
    return {
      ...fuente,
      respuesta: aplicadas.json,
      verificacionSes: verificarRespuestaPieFiscal({ familia: fuente.contrato.familia, json: aplicadas.json, estructura: fuente.verificacionSes?.estructura ?? null }),
    }
  }

  const servicio = {
    CONFIG: CONFIG_LABORATORIO_2,

    // Prueba local y de sólo lectura: reutiliza la entrada Luna mínima y la respuesta COMPACTA_1
    // ya guardadas. No prepara ni ejecuta una consulta nueva.
    fuenteHidratacion: async ({ db, id, empresaId, familia = null }) => {
      if (familia != null && familia !== FAMILIA_FISCAL_AUTONOMA_SIN_PACK) {
        throw new DocumentosComprasError('Sólo se puede pedir la interpretación de la familia del circuito operativo', 400, 'FAMILIA_NO_ADMITIDA')
      }
      // Sin familia rige la selección de los circuitos históricos y experimentales (archivos). Con el Laboratorio IA deshabilitado no hay nada experimental que leer:
      // se informa que no existe una interpretación en ese almacén, SIN reemplazarla por la ejecución operativa (PostgreSQL). El circuito operativo la pide siempre con su familia.
      if (familia == null && !laboratorioHabilitado()) {
        throw new DocumentosComprasError('No existe una interpretación guardada en el Laboratorio para este documento', 404, 'LABO2_HIDRATACION_SIN_EJECUCION')
      }
      const fuente = await cargarFuenteVigente({ db, id, empresaId, familia })
      // Lo confirmado en la revisión operativa es lo que se hidrata, en cualquier pantalla que continúe desde esta ejecución.
      return fuente.contrato?.familia === FAMILIA_FISCAL_AUTONOMA_SIN_PACK ? conCorrecciones(fuente, fuente.confirmacionReview?.correcciones) : fuente
    },

    // Revisión operativa: SÓLO la última ejecución del circuito sin PackCompra (las de otras familias no cuentan), con las correcciones pedidas
    // (o, si no se piden, las ya confirmadas). Sólo lee: no consulta a la IA ni escribe.
    revisionOperativa: async ({ db, id, empresaId, cuerpo }) => {
      let fuente
      try {
        fuente = await cargarFuenteVigente({ db, id, empresaId, familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK })
      } catch (error) {
        if (error?.code !== 'LABO2_HIDRATACION_SIN_EJECUCION') throw error
        throw new DocumentosComprasError('La factura no tiene una interpretación vigente de este circuito: procesala desde Preparación', 409, 'REVISION_SIN_EJECUCION')
      }
      let correcciones = fuente.confirmacionReview?.correcciones ?? {}
      if (cuerpo?.correcciones !== undefined) {
        const validadas = validarCorrecciones(cuerpo.correcciones)
        if (validadas.error) throw new DocumentosComprasError(validadas.error, 400, 'CORRECCION_INVALIDA')
        correcciones = validadas.correcciones
      }
      return { ...conCorrecciones(fuente, correcciones), correcciones, respuestaOriginal: fuente.respuesta }
    },

    // Sólo lectura: la entrada exacta que recibiría la IA, o los renglones que faltan. No consulta a la IA ni escribe.
    preparar: async ({ familia, ...parametros }) => {
      const familiaResuelta = resolverFamiliaLaboratorio2(familia)
      const version = PROMPT_POR_FAMILIA[familiaResuelta]
      const { resultado } = await prepararConContexto({ ...parametros, variante: varianteModalidadDe(familiaResuelta), conCostoReferencia: conCostoReferenciaDe(familiaResuelta), sinModalidad: esFamiliaAutonoma(familiaResuelta), sinPack: familiaResuelta === FAMILIA_FISCAL_AUTONOMA_SIN_PACK })
      return {
        ...resultado,
        configuracion: { ...CONFIG_LABORATORIO_2, ...SELECCION_PREDETERMINADA_LABORATORIO_2 },
        modelosDisponibles: Object.entries(CATALOGO_MODELOS_LABORATORIO_2).map(([modelo, { niveles, verificados }]) => ({ modelo, niveles: [...niveles], verificados: [...verificados] })),
        seleccionPredeterminada: { modelo: SELECCION_PREDETERMINADA_LABORATORIO_2.model, razonamiento: SELECCION_PREDETERMINADA_LABORATORIO_2.reasoningEffort },
        huellas: huellasPrompt(version),
      }
    },

    // Confirmación del operador: cómo expresa la factura sus cantidades (UNIDADES, PACKS o MIXTO con UNIDAD/PACK por renglón). Sólo
    // guarda esa decisión en el archivo del laboratorio: no consulta a la IA, no toca el matching, el Pack Compra ni la base.
    guardarModoDocumental: async ({ db, id, empresaId, cuerpo }) => {
      const contexto = await contextoService.obtenerContexto({ db, id })
      if (typeof contexto.documento?.pdfSha256 !== 'string' || contexto.documento.pdfSha256 === '') {
        throw new DocumentosComprasError('El documento no tiene registrado el hash de su PDF: no se puede vincular la confirmación a la factura exacta', 422, 'DOCUMENTO_SIN_HASH')
      }
      const validado = validarModoDocumental(cuerpo, renglonesRequeridos(contexto.matching).map(({ numeroLinea }) => numeroLinea))
      if (validado.error) throw new DocumentosComprasError(validado.error, 400, 'MODO_DOCUMENTAL_INVALIDO')
      const guardado = await modosDocumentales.guardar({ empresaId, documentoId: contexto.documento.id, pdfSha256: contexto.documento.pdfSha256, modo: validado.modo })
      return { documentoId: contexto.documento.id, modoDocumental: guardado }
    },

    // UNA consulta, sin reintentos. La ejecución se crea antes de llamar (INICIADA) y se completa con la respuesta íntegra.
    //
    // Reserva de trabajo: `reserva` la deja el middleware cuando la petición trae un token vigente. La reserva NO se mantiene viva mientras Terra
    // responde: si venció, se acepta perder el resultado y su costo. Antes de persistir o publicar se revalida la propiedad DENTRO de la sección
    // serializada por documento (`conReservaVigente`), de modo que una respuesta tardía de un operador que perdió la reserva se descarta y nunca
    // pisa el trabajo del nuevo operador. Sin reserva (pantallas originales, exigencia desactivada) el comportamiento es el de siempre.
    //
    // `operativa` la fija SÓLO el controlador del circuito operativo (nunca sale del cuerpo ni de la petición): se rige por su propia bandera, exige
    // la reserva y admite únicamente su familia. El resto de las consultas se sigue rigiendo por la bandera del laboratorio.
    consultar: async ({ db, id, cuerpo, windevApiUrl, empresaId, usuarioId, reserva = null, operativa = false }) => {
      if (operativa === true) {
        if (consultaOperativaHabilitada() !== true) {
          throw new DocumentosComprasError('La consulta a la IA del circuito operativo no está habilitada en el servidor', 403, 'CONSULTA_OPERATIVA_NO_HABILITADA')
        }
        if (reserva == null) throw new ReservaDocumentoError('La operación requiere la reserva de la factura', 'RESERVA_REQUERIDA')
        if (cuerpo?.familia !== FAMILIA_FISCAL_AUTONOMA_SIN_PACK) {
          throw new DocumentosComprasError('El circuito operativo sólo consulta con su propia interpretación', 400, 'FAMILIA_NO_ADMITIDA')
        }
      } else if (consultaHabilitada() !== true) {
        throw new DocumentosComprasError('La consulta a la IA del laboratorio no está habilitada en el servidor', 403)
      }
      // El contexto comercial es lo único, además del modelo, que aporta el navegador: aplica sólo a esta consulta de este documento.
      const esObjeto = cuerpo != null && typeof cuerpo === 'object' && !Array.isArray(cuerpo)
      const { contextoComercial: contextoInformado, familia: familiaInformada, ...cuerpoSeleccion } = esObjeto ? cuerpo : {}
      const familia = resolverFamiliaLaboratorio2(familiaInformada)
      const version = PROMPT_POR_FAMILIA[familia]
      const seleccion = resolverSeleccionLaboratorio2(esObjeto ? cuerpoSeleccion : cuerpo)
      const validadoContexto = validarContextoComercial(contextoInformado)
      if (validadoContexto.error) throw new DocumentosComprasError(validadoContexto.error, 400, 'CONTEXTO_COMERCIAL_INVALIDO')
      const contextoComercial = validadoContexto.contexto
      const variante = varianteModalidadDe(familia)
      const conModalidad = variante != null
      // Con la modalidad documental seleccionada el contexto comercial anterior queda fuera del recorrido: sería una segunda señal de modalidad.
      if (conModalidad && contextoComercial != null) {
        throw new DocumentosComprasError('Esta interpretación usa la modalidad documental seleccionada: no admite el contexto comercial del proveedor', 400, 'CONTEXTO_COMERCIAL_NO_ADMITIDO')
      }
      // PROMPT_8.8 no recibe orientación de modalidad alguna: el contexto comercial del proveedor tampoco se admite.
      if (esFamiliaAutonoma(familia) && contextoComercial != null) {
        throw new DocumentosComprasError('Esta interpretación no recibe orientación de modalidad: no admite el contexto comercial del proveedor', 400, 'CONTEXTO_COMERCIAL_NO_ADMITIDO')
      }
      const huellas = huellasPrompt(version)
      const { resultado: preparacion, contexto } = await prepararConContexto({ db, id, empresaId, windevApiUrl, contextoComercial, variante, conCostoReferencia: conCostoReferenciaDe(familia), sinModalidad: esFamiliaAutonoma(familia), sinPack: familia === FAMILIA_FISCAL_AUTONOMA_SIN_PACK })
      if (preparacion.preparada !== true) {
        const detalle = preparacion.problemas.map(({ numeroLinea, codigo }) => `${numeroLinea == null ? 'documento' : `renglón ${numeroLinea}`}: ${codigo}`).join('; ')
        throw new DocumentosComprasError(`La entrada del Laboratorio 2 no está preparada (${detalle}); la consulta no se ejecutó`, 422, 'LABO2_ENTRADA_NO_PREPARADA')
      }
      const { entrada } = preparacion
      const { documento } = contexto
      const pdf = await contextoService.leerPdfOriginal({ db, empresaId, id: documento.id })
      if (pdf.documentoId !== documento.id || pdf.sha256 !== documento.pdfSha256?.toLowerCase()) {
        throw new DocumentosComprasError('El PDF leído no corresponde al documento; la consulta PDF + JSON no se ejecutó', 422, 'PDF_NO_DISPONIBLE')
      }
      const solicitud = construirSolicitudLaboratorio2({ entrada, pdf, version, seleccion })
      const revisable = solicitudRevisable(solicitud, pdf)
      const textoEntrada = solicitud.input[0].content.find(({ type }) => type === 'input_text').text
      const huellasSolicitud = { ...huellas, entradaSha256: sha256(textoEntrada), pdfSha256: pdf.sha256, solicitudSha256: sha256(JSON.stringify(revisable)) }

      const credencialesReserva = reserva == null ? null : { db, empresaId, documentoId: id, token: reserva.token, instanciaId: reserva.instanciaId }
      // Circuito operativo (PostgreSQL): la ejecución INICIADA se persiste dentro de la sección de la reserva y SE CONFIRMA (commit) antes de llamar a Terra; mientras
      // Terra responde no queda ninguna transacción abierta. Si no se puede persistir, no se consulta a Terra. Se verifica releyendo ya confirmada la transacción
      // (una reversión silenciosa del commit no se informa como error).
      const crearIniciada = async (datos) => {
        const creada = await reservas.conReservaVigente(credencialesReserva, ({ tx }) => ejecucionesOperativas.crear({ tx, ...datos }))
        const confirmada = await ejecucionesOperativas.obtener({ db, empresaId, documentoId: datos.documento.id, ejecucionId: creada.ejecucionId }).catch(() => null)
        if (confirmada?.ejecucionId !== creada.ejecucionId || confirmada.estado !== 'INICIADA') {
          throw new DocumentosComprasError('No se pudo confirmar el registro de la ejecución: la consulta a la IA no se realizó', 500, 'LABO2_EJECUCION_NO_PERSISTIDA')
        }
        return confirmada
      }
      const iniciada = await (operativa === true ? crearIniciada : (datos) => ejecuciones.crear(datos))({
        empresaId,
        usuarioId,
        documento: {
          id: documento.id,
          estado: documento.estado,
          versionOcr: documento.versionOcr,
          comprobante: documento.comprobante,
          proveedorId: documento.proveedor.id,
          proveedorImpreso: { razonSocial: documento.proveedor.razonSocialImpresa, cuit: documento.proveedor.cuitImpreso },
          pdf: { nombre: documento.pdfNombreOriginal ?? null, sha256: documento.pdfSha256 ?? null, paginas: documento.pdfPaginas ?? null },
        },
        contenido: {
          tipo: 'LABORATORIO_2',
          configuracion: { ...CONFIG_LABORATORIO_2, model: seleccion.model, reasoningEffort: seleccion.reasoningEffort, store: false },
          versiones: huellasSolicitud,
          // Solicitud reproducible: sin credenciales y con el PDF identificado por su huella, no copiado.
          solicitud: revisable,
          modalidadEntrada: MODALIDAD_ENTRADA_LABORATORIO_IA,
          pdfEnviado: {
            nombre: pdf.nombre, sha256: pdf.sha256, paginas: pdf.paginas, tamanoBytes: pdf.tamanoBytes,
            mecanismo: MECANISMO_PDF_LABORATORIO_IA, detalle: DETALLE_PDF_LABORATORIO_IA,
          },
          matching: entrada.confirmadoPorOperador.renglones.map(({ numeroLinea, articuloSesId, packCompraConfirmadoRevision, modoFacturacion, unidadesPorPackConfirmadas }) => ({ numeroLinea, articuloSesId, packCompraConfirmadoRevision, modoFacturacion, unidadesPorPackConfirmadas })),
          // Contexto comercial que el operador informó para esta ejecución (null si no informó ninguno); no se reutiliza en otras.
          contextoComercial,
          // Familia experimental con modalidad: la modalidad documental confirmada (general y por renglón) con la que se consultó. Las demás familias no lo guardan.
          ...(conModalidad ? { modoDocumental: preparacion.modoDocumental } : {}),
          entrada,
          estructura: null,
          evaluacionOperador: null,
        },
      })
      const ubicacion = { empresaId, documentoId: documento.id, ejecucionId: iniciada.ejecucionId }
      // Escribe sólo si la reserva sigue siendo de este operador (validación y escritura en la misma sección serializada). Sin reserva, escribe directo.
      let titularVerificado = false
      const comoTitular = (escritura) => (reserva == null
        ? escritura()
        : reservas.conReservaVigente({ db, empresaId, documentoId: id, token: reserva.token, instanciaId: reserva.instanciaId }, () => { titularVerificado = true; return escritura() }))
      // Circuito operativo: escribe con la transacción protegida por la reserva (`tx`) y, ya confirmada, relee la ejecución para verificar que el estado quedó
      // persistido (Prisma 5.22 no informa un commit revertido por un trigger diferido). Devuelve el registro confirmado en la base.
      const actualizarOperativa = async (cambios) => {
        // FALLIDA sólo puede modificar una ejecución que SIGA INICIADA: se comprueba dentro de la misma transacción (con la fila bloqueada) y, si ya no lo está
        // (p. ej. quedó COMPLETADA y sólo falló la verificación posterior), se aborta sin modificar nada.
        const cambiosProtegidos = cambios.estado === 'FALLIDA'
          ? (actual) => { if (actual.estado !== 'INICIADA') throw new EjecucionYaResuelta(); return cambios }
          : () => cambios
        await reservas.conReservaVigente(credencialesReserva, ({ tx }) => { titularVerificado = true; return ejecucionesOperativas.actualizar({ tx, ...ubicacion, cambios: cambiosProtegidos }) })
        const confirmada = await ejecucionesOperativas.obtener({ db, ...ubicacion })
        if (confirmada.estado !== cambios.estado) {
          throw new DocumentosComprasError('El resultado de la consulta no quedó registrado', 500, 'LABO2_RESULTADO_NO_PERSISTIDO')
        }
        return confirmada
      }
      const escribir = operativa === true ? actualizarOperativa : (cambios) => comoTitular(() => ejecuciones.actualizar({ ...ubicacion, cambios: () => cambios }))

      const captura = {}
      let resultado
      try {
        resultado = await consultarIAConGuarda({
          interpretacionContextual: {
            consultarIA: async () => {
              let cliente = null
              try {
                const config = obtenerConfig()
                if (!config.apiKey) throw new InterpretacionContextualError('OPENAI_NOT_CONFIGURED', 'La IA no está configurada', 503)
                cliente = crearCliente({ apiKey: config.apiKey, timeoutMs: CONFIG_LABORATORIO_2.timeoutMs, transporteTimeoutMs: CONFIG_LABORATORIO_2.transporteTimeoutMs })
                const inicio = ahora()
                const response = await cliente.responses.create(solicitud)
                Object.assign(captura, {
                  estadoProveedor: response.status ?? null,
                  usage: response.usage ?? null,
                  duracionMs: ahora() - inicio,
                  respuestaProveedor: {
                    id: typeof response.id === 'string' ? response.id : null,
                    estado: response.status ?? null,
                    modelo: response.model ?? null,
                    razonamiento: typeof response.reasoning?.effort === 'string' ? response.reasoning.effort : null,
                    requestId: typeof response._request_id === 'string' ? response._request_id : null,
                    incompleteDetails: response.status === 'incomplete' ? (response.incomplete_details ?? null) : null,
                  },
                })
                const texto = obtenerTextoEstructurado(response)
                captura.texto = texto
                let json = null
                try { json = JSON.parse(texto) } catch { /* se conserva el texto; la revisión estructural lo informa */ }
                return { respuesta: { texto, json } }
              } catch (error) {
                captura.codigoInterno = typeof error?.code === 'string' ? error.code : null
                throw traducirErrorOpenAI(error)
              } finally {
                await cliente?.cerrar?.()?.catch?.(() => {})
              }
            },
          },
          guardaIA,
          // Circuito operativo: el registro informa el modelo realmente utilizado y, cuando el proveedor los devolvió, tokens e identificador de la petición.
          // Sin esto rige el modelo de la IA contextual, que acá no interviene.
          registrarIA: operativa !== true ? registrarIA : (evento) => registrarIA({
            ...evento,
            modelo: captura.respuestaProveedor?.modelo ?? solicitud.model,
            usage: captura.usage,
            requestId: captura.respuestaProveedor?.requestId ?? evento.requestId,
          }),
          datos: entrada,
          empresaId,
          usuarioId,
          documentoId: documento.id,
        })
      } catch (error) {
        await escribir({
          estado: 'FALLIDA',
          error: { codigo: typeof error?.code === 'string' ? error.code : 'ERROR_DESCONOCIDO', mensaje: String(error?.message ?? 'La consulta no se completó'), estadoProveedor: captura.estadoProveedor ?? null },
          respuestaOriginal: captura.texto == null ? null : { texto: captura.texto, json: null },
          respuestaProveedor: captura.respuestaProveedor ?? null,
          metricas: captura.usage == null && captura.duracionMs == null ? null : metricasDe(captura, seleccion),
        }).catch(() => {})
        throw error
      }
      const { respuesta } = resultado
      const versionContrato = contratoDe(version).version
      const estructura = versionContrato === VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1
        ? revisarEstructuraFiscalIncertidumbre1({ json: respuesta.json, entrada })
        : versionContrato === VERSION_RESPUESTA_FISCAL_CLASIFICADO_1
        ? revisarEstructuraFiscalClasificado1({ json: respuesta.json, entrada })
        : versionContrato === VERSION_RESPUESTA_FISCAL_EXPERIMENTAL_1
          ? revisarEstructuraFiscalExperimental1({ json: respuesta.json, entrada })
          : revisarEstructuraCompacta2({ json: respuesta.json, entrada })
      const cambios = {
        // «COMPLETADA» sólo indica que la IA respondió: no es un juicio económico (lo da la evaluación del operador / la auditoría).
        estado: 'COMPLETADA',
        respuestaOriginal: respuesta,
        respuestaProveedor: captura.respuestaProveedor ?? null,
        metricas: metricasDe(captura, seleccion),
        estructura,
      }
      try {
        return { ...publico(await escribir(cambios)), guardada: true }
      } catch (error) {
        // Si no se pudo verificar que la reserva sigue siendo de este operador (venció, fue reemplazada o la verificación falló), el resultado se descarta
        // sin persistirlo ni publicarlo (falla cerrado). Un fallo de la propia escritura conserva el comportamiento original.
        if (reserva != null && !titularVerificado) {
          throw new DocumentosComprasError('Tu reserva de la factura venció o fue reemplazada: el resultado de la consulta se descartó. Volvé a la bandeja', 409, 'LABO2_RESERVA_PERDIDA')
        }
        // Circuito operativo: un resultado que no quedó persistido NO se entrega (no hay interpretación revisable sin registro): el procesamiento falla. Se intenta
        // dejar la ejecución FALLIDA (si es persistible); no hay copia alternativa en archivos ni recuperación especial de la consulta.
        if (operativa === true) {
          await escribir({
            estado: 'FALLIDA',
            error: { codigo: 'LABO2_RESULTADO_NO_PERSISTIDO', mensaje: 'La respuesta de la IA no pudo registrarse', estadoProveedor: captura.estadoProveedor ?? null },
            respuestaOriginal: null,
            respuestaProveedor: captura.respuestaProveedor ?? null,
            metricas: metricasDe(captura, seleccion),
          }).catch(() => {})
          throw new DocumentosComprasError('La consulta respondió pero su registro no pudo completarse o comprobarse: el procesamiento falló. Volvé a procesar la factura', 500, 'LABO2_RESULTADO_NO_PERSISTIDO')
        }
        return { ...publico({ ...iniciada, ...cambios }), guardada: false }
      }
    },

    listar: async ({ empresaId, id }) => (await ejecuciones.listar({ empresaId, documentoId: id })).map(resumen),

    obtener: async ({ empresaId, id, ejecucionId }) => publico(await ejecuciones.obtener({ empresaId, documentoId: id, ejecucionId })),

    // Evaluación manual del operador sobre la ejecución (éxito, parcial o fallo). Nunca se declara automáticamente.
    evaluar: async ({ empresaId, id, ejecucionId, usuarioId, cuerpo }) => {
      if (cuerpo == null || typeof cuerpo !== 'object' || Array.isArray(cuerpo) || !EVALUACIONES_OPERADOR.includes(cuerpo.resultado)) {
        throw new DocumentosComprasError('«resultado» debe ser EXITO, PARCIAL o FALLO', 400, 'EVALUACION_INVALIDA')
      }
      const nota = cuerpo.nota == null ? null : String(cuerpo.nota).slice(0, 2000)
      const actualizada = await ejecuciones.actualizar({
        empresaId,
        documentoId: id,
        ejecucionId,
        cambios: () => ({ evaluacionOperador: { resultado: cuerpo.resultado, nota, usuarioId: typeof usuarioId === 'string' ? usuarioId : null, evaluadaEn: new Date(ahora()).toISOString() } }),
      })
      return publico(actualizada)
    },

    // Confirmación del Review: liga las decisiones del operador (tributo/rol del pie, importes como IVA, total calculado) a ESTA ejecución.
    // Sólo se acepta sobre la interpretación COMPACTA_2 vigente (la más reciente y no desactualizada): una anterior o diferente se rechaza.
    // Guarda la confirmación junto a la ejecución; no consulta a la IA ni cambia la respuesta original. En el circuito operativo anula además, en la misma
    // transacción, la confirmación documental anterior; el experimental no toca la base.
    //
    // `reserva` la deja el middleware cuando la petición trae un token vigente. Confirmar una ejecución OPERATIVA exige siempre la reserva de la factura (como
    // la consulta operativa y el matching operativo), esté o no activada la exigencia global. Con el Laboratorio IA deshabilitado sólo se confirman ejecuciones
    // operativas: cualquier otra se responde como inexistente (404, igual que el resto de lo experimental).
    confirmarRevision: async ({ db, id, empresaId, usuarioId, ejecucionId, cuerpo, reserva = null, operativa = false }) => {
      const validado = validarConfirmacionReview(cuerpo)
      if (validado.error) throw new DocumentosComprasError(validado.error, 400, 'CONFIRMACION_REVIEW_INVALIDA')
      // El ORIGEN lo fija el backend (`operativa` sólo lo establece el controlador del circuito operativo; nunca sale del cuerpo ni de la petición): el circuito operativo
      // consulta y escribe EXCLUSIVAMENTE PostgreSQL y el experimental EXCLUSIVAMENTE archivos. Ni el UUID ni la familia ni la existencia de archivos deciden el circuito.
      if (operativa === true) {
        if (reserva == null) throw new ReservaDocumentoError('La operación requiere la reserva de la factura', 'RESERVA_REQUERIDA')
      } else if (!laboratorioHabilitado()) {
        throw new DocumentosComprasError('No encontrado', 404)
      }
      // Valida la fuente vigente y arma la confirmación (sin escribir). Idéntica para ambos almacenes.
      const armarConfirmacion = (fuente, confirmadaEn) => {
        if (!esFamiliaPieFiscal(fuente.contrato?.familia)) {
          throw new DocumentosComprasError('Sólo se confirma una interpretación COMPACTA_2 con Terra Low', 422, 'LABO2_CONFIRMACION_NO_COMPACTA_2')
        }
        if (fuente.ejecucionId !== ejecucionId) {
          throw new DocumentosComprasError(
            `La ejecución ${ejecucionId} ya no es la interpretación vigente de este documento (la vigente es ${fuente.ejecucionId}): volvé a abrir Review`,
            409,
            'LABO2_EJECUCION_DESACTUALIZADA',
          )
        }
        const { confirmacion } = validado
        const esSinPack = fuente.contrato?.familia === FAMILIA_FISCAL_AUTONOMA_SIN_PACK
        if (!esSinPack && confirmacion.correcciones != null && Object.keys(confirmacion.correcciones).length > 0) {
          throw new DocumentosComprasError('Esta interpretación no admite correcciones económicas', 400, 'CONFIRMACION_REVIEW_INVALIDA')
        }
        // Sin «correcciones» en el cuerpo se conservan las ya confirmadas para esta ejecución: no se pierden en silencio.
        const correcciones = esSinPack ? confirmacion.correcciones ?? fuente.confirmacionReview?.correcciones ?? {} : {}
        // La cantidad se valida sobre la respuesta ya corregida: un renglón corregido a mano deja de estar pendiente.
        const respuestaEfectiva = conCorrecciones(fuente, correcciones).respuesta
        // PROMPT_8.2: una cantidad que Terra declaró incierta no se confirma sin una elección explícita que corresponda a una de sus alternativas.
        if (fuente.contrato?.familia === FAMILIA_FISCAL_INCERTIDUMBRE || esFamiliaAutonoma(fuente.contrato?.familia) || varianteModalidadDe(fuente.contrato?.familia) != null) {
          const motivo = motivoDecisionesCantidadInvalidas({ json: respuestaEfectiva, cantidades: confirmacion.decisiones.cantidades })
          if (motivo != null) throw new DocumentosComprasError(motivo, 422, 'LABO2_CANTIDAD_SIN_ELEGIR')
        } else if (confirmacion.decisiones.cantidades != null) {
          throw new DocumentosComprasError('Esta interpretación no admite elegir cantidades', 400, 'CONFIRMACION_REVIEW_INVALIDA')
        }
        return {
          confirmadaEn,
          usuarioId: typeof usuarioId === 'string' ? usuarioId : null,
          proveedorId: confirmacion.proveedorId,
          decisiones: confirmacion.decisiones,
          ...(Object.keys(correcciones).length === 0 ? {} : { correcciones }),
          // Identifica la interpretación confirmada: el PDF, la solicitud y la entrada exactas y el matching / Pack Compra recibidos.
          vinculo: {
            pdfSha256: fuente.pdfSha256,
            entradaSha256: fuente.versiones?.entradaSha256 ?? null,
            solicitudSha256: fuente.versiones?.solicitudSha256 ?? null,
            matching: (fuente.entrada?.confirmadoPorOperador?.renglones ?? []).map(({ numeroLinea, articuloSesId, packCompraConfirmadoRevision }) => ({ numeroLinea, articuloSesId, packCompraConfirmadoRevision })),
          },
        }
      }
      const confirmadaEn = new Date(ahora()).toISOString()
      if (operativa === true) {
        // La selección de la ejecución vigente y la escritura de «confirmacionReview» son UNA sola sección: bajo la reserva vigente, con el `tx` que posee el advisory
        // lock (leer la vigente con el mismo `tx` evita comprobar una ejecución y confirmar otra). La ejecución sigue COMPLETADA: sólo se agrega «confirmacionReview».
        let confirmacionReview = null
        await reservas.conReservaVigente({ db, empresaId, documentoId: id, token: reserva.token, instanciaId: reserva.instanciaId }, async ({ tx }) => {
          const fuente = await cargarFuenteVigente({ db, id, empresaId, familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK, lectorEjecuciones: tx })
          confirmacionReview = armarConfirmacion(fuente, confirmadaEn)
          await ejecucionesOperativas.actualizar({
            tx,
            empresaId,
            documentoId: id,
            ejecucionId,
            cambios: (actual) => {
              if (actual.estado !== 'COMPLETADA') throw new DocumentosComprasError('La ejecución no está completada: no se confirma', 409, 'LABO2_EJECUCION_DESACTUALIZADA')
              return { confirmacionReview }
            },
          })
          // La confirmación documental anterior no corresponde a estas decisiones: se anula con el mismo `tx`.
          await invalidarConfirmacionDocumental({ tx, documentoId: id, usuarioId, fecha: new Date(confirmadaEn) })
        })
        // Prisma 5.22 no informa un commit revertido por un disparador diferido: sólo se informa éxito si la confirmación quedó persistida (y la ejecución sigue COMPLETADA).
        const persistida = await ejecucionesOperativas.obtener({ db, empresaId, documentoId: id, ejecucionId })
        // Se compara la confirmación COMPLETA (normalizada como JSON): una confirmación anterior con la misma marca temporal pero otro contenido no es la solicitada.
        if (persistida.estado !== 'COMPLETADA' || !isDeepStrictEqual(JSON.parse(JSON.stringify(persistida.confirmacionReview ?? null)), JSON.parse(JSON.stringify(confirmacionReview)))) {
          throw new DocumentosComprasError('La confirmación del Review no quedó registrada', 500, 'LABO2_CONFIRMACION_NO_PERSISTIDA')
        }
        return { ejecucionId: persistida.ejecucionId, confirmacionReview: persistida.confirmacionReview }
      }
      const fuente = await cargarFuenteVigente({ db, id, empresaId, familia: null })
      const confirmacionExperimental = armarConfirmacion(fuente, confirmadaEn)
      const actualizada = await ejecuciones.actualizar({
        empresaId,
        documentoId: id,
        ejecucionId,
        cambios: () => ({ confirmacionReview: confirmacionExperimental }),
      })
      return { ejecucionId: actualizada.ejecucionId, confirmacionReview: actualizada.confirmacionReview }
    },
  }
  return servicio
}

const laboratorio2Service = crearLaboratorio2Service()
export default laboratorio2Service
