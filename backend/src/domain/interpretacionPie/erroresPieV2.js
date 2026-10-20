// Errores CERRADOS de la persistencia del pie v2. El estado HTTP es metadata del contrato público: el
// dominio no conoce Express. El mensaje es fijo por código (nunca se arma con datos del documento).

export const ERRORES_PIE_V2 = Object.freeze({
  PIE_V2_VIGENTE: Object.freeze({
    status: 409,
    mensaje: 'El documento tiene una interpretación del pie v2 vigente. Descartala explícitamente antes de modificar la evidencia o continuar por un camino v1.',
  }),
  PIE_V2_SIN_VIGENTE: Object.freeze({ status: 409, mensaje: 'El documento no tiene una interpretación del pie v2 vigente.' }),
  PIE_V2_PERSISTIDO_INVALIDO: Object.freeze({ status: 409, mensaje: 'La interpretación del pie v2 persistida no es válida.' }),
  PIE_V2_CONCURRENCIA: Object.freeze({ status: 409, mensaje: 'El documento fue modificado. Volvé a cargar la revisión.' }),
  PIE_V2_BLOQUE_CLIENTE_NO_PERMITIDO: Object.freeze({
    status: 400,
    mensaje: 'La interpretación del pie v2 sólo la construye el servidor: no puede enviarse, modificarse ni eliminarse desde la confirmación.',
  }),
  // Confirmación v2 (R2).
  PIE_V2_NO_HABILITADO: Object.freeze({ status: 403, mensaje: 'La confirmación del pie v2 no está habilitada para esta empresa.' }),
  PIE_V2_SOLICITUD_INVALIDA: Object.freeze({ status: 400, mensaje: 'La solicitud de confirmación del pie v2 no es válida.' }),
  PIE_V2_CONTINGENCIA_NO_PERMITIDA: Object.freeze({
    status: 400,
    mensaje: 'Una revisión en contingencia no puede confirmar una interpretación del pie v2.',
  }),
  PIE_V2_EVIDENCIA_CLIENTE_NO_PERMITIDA: Object.freeze({
    status: 400,
    mensaje: 'La evidencia documental sólo la modifica la Verificación Documental: no puede cambiarse al confirmar el pie v2.',
  }),
  PIE_V2_HUELLA_CAMBIO: Object.freeze({
    status: 409,
    mensaje: 'Los datos del documento cambiaron desde que se preparó la interpretación del pie. Volvé a revisarla.',
  }),
  PIE_V2_PERFIL_CAMBIO: Object.freeze({
    status: 409,
    mensaje: 'La interpretación aprendida del proveedor cambió desde que se preparó el pie. Volvé a revisarla.',
  }),
  PIE_V2_NO_CONFIRMABLE: Object.freeze({
    status: 422,
    mensaje: 'La interpretación del pie v2 no está completamente verificada: no puede confirmarse.',
  }),
  // Preparación (P7B-1): rechazos del armado compartido con mensaje fijo (sin evidencia ni proveedor).
  PIE_V2_DOCUMENTO_NO_ENCONTRADO: Object.freeze({ status: 404, mensaje: 'Documento no encontrado.' }),
  PIE_V2_DOCUMENTO_NO_REVISABLE: Object.freeze({
    status: 409,
    mensaje: 'El documento no está en un estado que permita preparar el pie (procesado, sin extracción o con un esquema incompatible).',
  }),
  PIE_V2_REVISION_NO_PREPARABLE: Object.freeze({
    status: 409,
    mensaje: 'La revisión no puede prepararse con los datos actuales. Volvé a cargar la revisión.',
  }),
  PIE_V2_CONFIGURACION_CAMBIO: Object.freeze({
    status: 409,
    mensaje: 'La configuración tributaria de la empresa cambió durante la confirmación. Volvé a revisar el pie.',
  }),
})

export class PieV2Error extends Error {
  constructor(codigo) {
    const definicion = ERRORES_PIE_V2[codigo]
    if (definicion == null) throw new TypeError(`Código de error del pie v2 desconocido: ${codigo}`)
    super(definicion.mensaje)
    this.name = 'PieV2Error'
    this.code = codigo
    this.status = definicion.status
  }
}
