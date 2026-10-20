import { NOMBRE_ESQUEMA_PIE_V2, obtenerOpenAIPieV2Config } from '../config/openaiPieV2Config.js'
import { ESQUEMA_RESPUESTA_IA_PIE_V2 } from '../domain/interpretacionPie/contratoPieV2.js'
import { crearClienteOpenAIContextual } from './clienteOpenAIContextual.js'
import { InterpretacionContextualError } from './errorInterpretacionContextual.js'
import { obtenerTextoEstructurado, traducirErrorOpenAI } from './interpretacionEconomicaContextualService.js'
import { consumirStreamRespuestaOpenAI, crearPlazoTotal, errorTiempoAgotado } from './streamRespuestaOpenAI.js'

// IA del pie v2 (P7B-3). Recibe EXCLUSIVAMENTE la evidencia de construirEvidenciaIAPieV2 y hace una
// única inferencia (sin reintentos) con Structured Outputs estricto sobre ESQUEMA_RESPUESTA_IA_PIE_V2.
// No valida ni interpreta la respuesta: eso lo hace SES (evaluarPropuestaIAPieV2 → P1). La respuesta
// vuelve al orquestador; nunca se persiste ni se expone cruda. Expone `consultarIA({ datos })` para
// encajar en la guarda compartida (consultarIAConGuarda), donde `datos` es la evidencia.

export const INSTRUCCIONES_PIE_V2 = `Interpretación del pie de una factura de compra (contrato v2 de SES).
Recibís la evidencia impresa del pie (observaciones con id), el detalle calculado por SES (neto sin impuestos, IVA por alícuota y tributos por renglón, con sus tolerancias), las proyecciones de la extracción (contrasteDocumental: sólo para contrastar, nunca autoridad), las decisiones del operador y las decisiones ya aprendidas para este formato.

Tarea: decidí el significado de cada observación cuyo id figura en "residuo", y sólo de ésas.
- Devolvé EXACTAMENTE una decisión por cada id del residuo: ni ids repetidos, ni ids ausentes, ni ids que no estén en el residuo.
- "decisionesOperador" y "decisionesPerfil" son FIJAS: no las repitas, no las reemplaces ni las contradigas. Si la evidencia no es coherente con ellas, decilo en ambiguedades.
- No inventes observaciones, columnas ni renglones. Usá sólo los ids presentes.
- No uses conocimiento previo de ningún proveedor ni supongas el significado de una etiqueta: justificá con las etiquetas, los importes y las relaciones aritméticas presentes (sumas, igualdades, alícuotas).
- SES verifica todos los cálculos con aritmética decimal exacta: no informes importes calculados.

Formas válidas de una decisión (todos los campos siempre presentes; cualquier otra combinación es incoherente y SES la descarta):
- COMPONENTE de neto: rol "COMPONENTE"; concepto "NETO_GRAVADO", "NETO_NO_GRAVADO" o "EXENTO"; incluye: sólo los tributos por renglón (IMP_INTERNO, ICL, IDC) que el importe impreso ya contiene, sin repetir, o []; alicuotaIva null; identidadTributaria null; operacion null.
- COMPONENTE de IVA: rol "COMPONENTE"; concepto "IVA"; incluye []; alicuotaIva: la alícuota (por ejemplo "21.000000") o null si el documento sólo informa un IVA total; identidadTributaria null; operacion null.
- COMPONENTE tributario: rol "COMPONENTE"; concepto "TRIBUTO"; incluye []; alicuotaIva null; identidadTributaria OBLIGATORIA (identidad portable: clase, impuesto y jurisdicción); operacion null.
- TOTAL: rol "TOTAL"; concepto "TOTAL_COMPROBANTE"; incluye []; alicuotaIva null; identidadTributaria null; operacion null. Hay un único total del comprobante.
- CONTROL: rol "CONTROL"; concepto: el de lo que controla (por ejemplo "TOTAL_COMPROBANTE" si repite el total, "IVA" si suma los IVA, "TRIBUTO" si resume tributos por renglón); operacion OBLIGATORIA (IGUAL_A_OBSERVACION con objetivo, SUMA_OBSERVACIONES con sumandos o SUMA_COLUMNAS con columnas; los demás campos de la operación en null o []); incluye []; alicuotaIva null; identidadTributaria null. Un control no se suma al total.
- INFORMATIVO: rol "INFORMATIVO"; concepto null; incluye []; alicuotaIva null; identidadTributaria null; operacion null.
- PENDIENTE: rol "PENDIENTE"; concepto null; incluye []; alicuotaIva null; identidadTributaria null; operacion null.
Nunca pongas alicuotaIva fuera de un IVA componente, identidadTributaria fuera de un tributo componente ni operacion fuera de un control.

Dudas y estado:
- Si algo no puede inferirse con seguridad, localizalo: usá el rol PENDIENTE para esa observación y/o declaralo en ambiguedades con los ids afectados. Decidí igualmente las demás observaciones que sean inequívocas.
- estado RESUELTO y requiereOperador false sólo si TODO el residuo tiene una decisión inequívoca. Si hay alguna duda, PARCIAL (o NO_SE_PUEDE_INFERIR) y requiereOperador true: eso sólo resume que existe una duda y no invalida las decisiones inequívocas de los otros ids.
- Si una observación coincide con el total calculado por la relación económica completa del pie, podés decidirla como TOTAL aunque otra observación tributaria siga pendiente.

Tributos:
- Para un tributo, informá sólo su identidad portable (clase, impuesto, jurisdicción). Nunca IDs locales, tributoSesId, tributosRolesID ni correspondencias con tablas de la empresa.
- Elegir después el tributo local de SES es tarea del operador o de la configuración de la empresa: no es una duda sobre la identidad portable. Si la clase y el impuesto son claros pero falta un dato (por ejemplo la jurisdicción), decidí el tributo con ese dato en null en lugar de dejarlo PENDIENTE.

Salida:
- Las explicaciones deben ser breves, en español y pensadas para el operador (qué relación de la evidencia sostiene la decisión).
- La salida debe cumplir estrictamente el JSON Schema solicitado.`

export const crearServicioInterpretacionPieV2IA = ({
  obtenerConfig = obtenerOpenAIPieV2Config,
  crearCliente = crearClienteOpenAIContextual,
  ahora = () => Date.now(),
  crearPlazo = crearPlazoTotal,
} = {}) => ({
  consultarIA: async ({ datos: evidencia }) => {
    let cliente = null
    let plazo = null
    let stream = null
    let requestId = null
    try {
      const config = obtenerConfig()
      if (!config.apiKey) {
        throw new InterpretacionContextualError('OPENAI_NOT_CONFIGURED', 'La interpretación con IA no está configurada', 503)
      }
      cliente = crearCliente({
        apiKey: config.apiKey, timeoutMs: config.timeoutMs, transporteTimeoutMs: config.transporteTimeoutMs,
      })
      const inicio = ahora()
      plazo = crearPlazo(config.timeoutMs)
      const solicitud = cliente.responses.create({
        model: config.model,
        reasoning: { effort: config.reasoningEffort },
        instructions: INSTRUCCIONES_PIE_V2,
        input: [{ role: 'user', content: [{ type: 'input_text', text: `Evidencia del pie:\n${JSON.stringify(evidencia)}` }] }],
        text: { format: { type: 'json_schema', name: NOMBRE_ESQUEMA_PIE_V2, strict: true, schema: ESQUEMA_RESPUESTA_IA_PIE_V2 } },
        max_output_tokens: config.maxOutputTokens,
        store: false,
        stream: true,
      }, { signal: plazo.signal })
      const conRespuesta = await solicitud.withResponse()
      stream = conRespuesta.data
      requestId = typeof conRespuesta.request_id === 'string' ? conRespuesta.request_id : null
      const response = await consumirStreamRespuestaOpenAI({ stream, requestId, plazoVencido: plazo.vencido })
      let respuesta
      try {
        respuesta = JSON.parse(obtenerTextoEstructurado(response))
      } catch (error) {
        if (error instanceof InterpretacionContextualError) throw error
        throw new InterpretacionContextualError('OPENAI_INVALID_JSON', 'La interpretación no es un JSON válido')
      }
      return {
        respuesta,
        metadatos: {
          modelo: response.model ?? config.model,
          razonamiento: config.reasoningEffort,
          duracionMs: ahora() - inicio,
          usage: response.usage ?? null,
        },
        requestIdProveedor: requestId,
      }
    } catch (error) {
      if (plazo?.vencido() && !(error instanceof InterpretacionContextualError)) throw errorTiempoAgotado(requestId)
      throw traducirErrorOpenAI(error)
    } finally {
      plazo?.cancelar()
      stream?.controller?.abort?.()
      await cliente?.cerrar?.()?.catch?.(() => {})
    }
  },
})
