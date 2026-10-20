import Ajv2020 from 'ajv/dist/2020.js'

import {
  CLASES_TRIBUTO_PORTABLE,
  CONCEPTOS_PIE_V2,
  DESTINOS_TRIBUTO_LINEA_PIE_V2,
  ESTADOS_SELECCION_TRIBUTARIA,
  ESTADOS_VERIFICACION_PIE_V2,
  FUENTES_RESOLUCION_TRIBUTARIA,
  IMPUESTOS_PERCEPCION_PORTABLE,
  JURISDICCIONES_PORTABLES,
  OPERACIONES_CONTROL_PIE_V2,
  ORIGENES_CONFIGURACION_TRIBUTARIA,
  ORIGENES_DECISION_PIE_V2,
  PATRON_ID_OBSERVACION,
  RESULTADOS_CONTROL_PIE_V2,
  ROLES_PIE_V2,
} from './contratoPieV2.js'

// Esquemas ESTRICTOS de lo que devuelve el dominio del pie v2, para poder persistirlo y volver a
// validarlo exactamente (sin una segunda representación): el resultado completo de verificarPieV2
// (todas las observaciones, también las sin importe o sólo textuales, decisiones, resoluciones
// tributarias con su fuente y configuración, diagnósticos, estado, huella y versión) y la decisión
// de aplicabilidad de decidirAplicacionAutomaticaPieV2.

const nulo = { type: 'null' }
const anulable = (esquema) => ({ anyOf: [esquema, nulo] })
const texto = { type: 'string' }
const enumerado = (valores) => ({ type: 'string', enum: [...valores] })
const objeto = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties })
const arreglo = (items) => ({ type: 'array', items })
const idObservacion = { type: 'string', pattern: PATRON_ID_OBSERVACION }
const decimal6 = { type: 'string', pattern: '^-?\\d+\\.\\d{6}$' }
const entero = { type: 'integer' }
const enteroPositivo = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER }
const alicuota = { type: 'string', pattern: '^\\d{1,3}\\.\\d{6}$' }

const identidadTributaria = objeto({
  clase: enumerado(CLASES_TRIBUTO_PORTABLE),
  impuesto: anulable(enumerado(IMPUESTOS_PERCEPCION_PORTABLE)),
  jurisdiccion: anulable(enumerado(JURISDICCIONES_PORTABLES)),
})
const decision = objeto({
  rol: enumerado(ROLES_PIE_V2),
  concepto: anulable(enumerado(CONCEPTOS_PIE_V2)),
  incluye: arreglo(enumerado(DESTINOS_TRIBUTO_LINEA_PIE_V2)),
  alicuotaIva: anulable(alicuota),
  identidadTributaria: anulable(identidadTributaria),
  operacion: anulable(objeto({
    tipo: enumerado(OPERACIONES_CONTROL_PIE_V2),
    objetivo: anulable(idObservacion),
    sumandos: arreglo(idObservacion),
    columnas: arreglo(enteroPositivo),
  })),
  origen: enumerado(ORIGENES_DECISION_PIE_V2),
})
const verificacionControl = objeto({
  resultado: enumerado(RESULTADOS_CONTROL_PIE_V2),
  valorCalculado: anulable(decimal6),
  diferencia: anulable(decimal6),
  tolerancia: anulable(decimal6),
  motivo: anulable(texto),
})
const observacion = objeto({
  id: idObservacion,
  orden: anulable(entero),
  etiquetaImpresa: anulable(texto),
  valorImpreso: anulable(texto),
  valorNumerico: anulable(decimal6),
  escala: anulable({ type: 'integer', minimum: 0 }),
  material: { type: 'boolean' },
  valorNoNumerico: { type: 'boolean' },
  decision: anulable(decision),
  decisionValida: { type: 'boolean' },
  explicacion: anulable(texto),
  verificacion: anulable(verificacionControl),
})
const origenConfiguracion = objeto({
  fuente: enumerado(ORIGENES_CONFIGURACION_TRIBUTARIA),
  id: enteroPositivo,
  updatedAt: anulable(texto),
})
const tributoGlobal = objeto({
  id: idObservacion,
  importe: decimal6,
  identidadTributaria,
  clave: anulable(texto),
  estado: enumerado(['RESUELTO', 'PENDIENTE']),
  tributoSesId: anulable(enteroPositivo),
  tributosRolesID: anulable(enteroPositivo),
  fuente: anulable(enumerado(FUENTES_RESOLUCION_TRIBUTARIA)),
  configuracion: anulable(origenConfiguracion),
  configuracionAutomatica: anulable(objeto({ tributoSesId: enteroPositivo, tributosRolesID: enteroPositivo, origenConfiguracion })),
  motivo: anulable(texto),
})
const seleccionTributaria = objeto({
  id: texto,
  tributoSesId: entero,
  tributosRolesID: entero,
  estado: enumerado(ESTADOS_SELECCION_TRIBUTARIA),
})
const ecuacion = {
  resultado: enumerado(['EXACTA', 'DENTRO_DE_TOLERANCIA', 'FUERA_DE_TOLERANCIA']),
  calculado: decimal6,
  impreso: decimal6,
  diferencia: decimal6,
  tolerancia: decimal6,
}
const identidad = objeto({
  e1: anulable(objeto({
    anclaId: idObservacion,
    terminos: objeto({
      netoSes: decimal6,
      ivaSes: decimal6,
      tributosLinea: { type: 'object', propertyNames: enumerado(DESTINOS_TRIBUTO_LINEA_PIE_V2), additionalProperties: decimal6 },
      tributosGlobales: decimal6,
    }),
    origenTributosGlobales: arreglo(idObservacion),
    ...ecuacion,
  })),
  e2: arreglo(objeto({ clave: texto, ids: arreglo(idObservacion), incluye: arreglo(enumerado(DESTINOS_TRIBUTO_LINEA_PIE_V2)), ...ecuacion })),
})
const diagnostico = objeto({ codigo: texto, mensaje: texto, ids: arreglo(texto) })
const resolucionV1 = {
  anyOf: [
    objeto({ claveConcepto: texto, conceptoEstructural: texto, tipoResolucion: { const: 'ESTRUCTURAL' }, tributoSesId: nulo }),
    objeto({ claveConcepto: texto, conceptoEstructural: nulo, tipoResolucion: { const: 'INFORMACION_ADICIONAL' }, tributoSesId: nulo, tributosRolesID: nulo }),
    objeto({ claveConcepto: texto, conceptoEstructural: nulo, tipoResolucion: { const: 'TRIBUTO_SES' }, tributoSesId: enteroPositivo, tributosRolesID: enteroPositivo }),
  ],
}

const resultadoApto = objeto({
  version: { const: 'PIE_V2_RESULTADO_1' },
  apto: { const: true },
  motivoNoApto: nulo,
  errores: { type: 'array', maxItems: 0 },
  huellaInsumos: { type: 'string', pattern: '^[0-9a-f]{64}$' },
  observaciones: arreglo(observacion),
  tributosGlobales: arreglo(tributoGlobal),
  seleccionesTributarias: arreglo(seleccionTributaria),
  identidad,
  ambiguedades: arreglo(objeto({ ids: { type: 'array', minItems: 1, items: idObservacion }, descripcion: texto })),
  verificacionV2: objeto({
    estado: enumerado(ESTADOS_VERIFICACION_PIE_V2),
    incoherencias: arreglo(diagnostico),
    pendientes: arreglo(diagnostico),
    contradicciones: arreglo(diagnostico),
    advertencias: arreglo(diagnostico),
  }),
  compatibilidadV1: objeto({
    materializada: { type: 'boolean' },
    resolucionesPieFactura: anulable(arreglo(resolucionV1)),
    motivos: arreglo(objeto({ codigo: texto, claveConcepto: anulable(texto), id: anulable(texto) })),
  }),
})
const resultadoNoApto = objeto({
  version: { const: 'PIE_V2_RESULTADO_1' },
  apto: { const: false },
  motivoNoApto: enumerado(['ENTRADA_INVALIDA', 'DETALLE_DUPLICADO', 'SIN_OBSERVACIONES', 'ID_OBSERVACION_COLISION']),
  errores: arreglo(objeto({ codigo: texto, detalle: texto })),
})

export const ESQUEMA_RESULTADO_PIE_V2 = { anyOf: [resultadoApto, resultadoNoApto] }
// Sólo la variante apta: la única que puede persistirse como interpretación confirmada.
export const ESQUEMA_RESULTADO_APTO_PIE_V2 = resultadoApto
export const ESQUEMA_APLICACION_PIE_V2 = objeto({
  aplicable: { type: 'boolean' },
  motivos: arreglo(texto),
  compatibilidadV1Materializada: anulable({ type: 'boolean' }),
})

const ajv = new Ajv2020({ allErrors: true, strict: true })
const validadorResultado = ajv.compile(ESQUEMA_RESULTADO_PIE_V2)
const validadorAplicacion = ajv.compile(ESQUEMA_APLICACION_PIE_V2)
const errores = (validador) => (validador.errors ?? []).map((error) => `${error.instancePath || '/'} ${error.message}`)

export const validarResultadoPieV2 = (resultado) => (
  validadorResultado(resultado) ? { valido: true, errores: [] } : { valido: false, errores: errores(validadorResultado) }
)
export const validarAplicacionPieV2 = (aplicacion) => (
  validadorAplicacion(aplicacion) ? { valido: true, errores: [] } : { valido: false, errores: errores(validadorAplicacion) }
)
