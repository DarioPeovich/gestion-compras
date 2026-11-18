import { enriquecerEntradaCompacta2 } from './contratoCompacta2.js'

// Laboratorio 2 — entrada operativa para LABORATORIO_2_PROMPT_7_VOCABULARIO + COMPACTA_2.
//
// Dos principios (Entrega 1 de la integración):
//  1. El PackCompra que SES conoce de cada artículo NO se presenta como una modalidad de facturación confirmada por el operador:
//     confirmadoPorOperador conserva el artículo SES y el PackCompra confirmados, pero modoFacturacion y unidadesPorPackConfirmadas
//     quedan en null (el operador no confirmó la modalidad de ESTE documento). Lo que SES deriva del PackCompra viaja aparte, en
//     sugerenciasSES, con su origen y marcado como no confirmado.
//  2. El contexto comercial habitual del proveedor lo informa el operador para la factura actual y viaja a la IA con su procedencia y su
//     confirmación explícitas. Es contexto para razonar, no una orden: la evidencia documental sigue decidiendo. No se persiste como dato
//     del proveedor ni se reutiliza: vale sólo para la ejecución en que se informó.
//
// La construcción de la entrada es idéntica (mismo orden de claves y mismos textos) a la de las pruebas validadas con Terra Low
// (laboratorio2LibreExperimento.js: construirEntradaVocabulario); un test lo comprueba. Sin proveedores ni fórmulas propias.

export const ORIGEN_SUGERENCIA_PACKCOMPRA = 'DERIVADA_DEL_PACKCOMPRA_POR_SES'
export const ORIGEN_MODALIDAD_HABITUAL_OPERADOR = 'MODALIDAD_HABITUAL_DEL_PROVEEDOR'
export const PROCEDENCIA_CONTEXTO_OPERADOR = 'Informada por el operador en la pantalla de Laboratorio 2 para esta factura; no se guarda como dato del proveedor ni se reutiliza en otro documento.'
export const MAX_OBSERVACION_CONTEXTO = 500

// valor del operador → modalidad sugerida en el vocabulario inequívoco del prompt.
export const MODALIDADES_HABITUALES_OPERADOR = Object.freeze({
  UNIDADES_FISICAS: 'UNIDAD_FISICA',
  PRESENTACIONES: 'PRESENTACION',
})
const OBSERVACION_POR_DEFECTO = Object.freeze({
  UNIDADES_FISICAS: 'El operador informa que este proveedor expresa habitualmente la cantidad impresa de sus renglones en unidades físicas individuales.',
  PRESENTACIONES: 'El operador informa que este proveedor expresa habitualmente la cantidad impresa de sus renglones en presentaciones comerciales.',
})

// Contexto informado en la consulta: null (el operador no informó ninguno) o { modalidadHabitual, observacion }. Devuelve { contexto } o { error }.
export const validarContextoComercial = (valor) => {
  if (valor == null) return { contexto: null }
  if (typeof valor !== 'object' || Array.isArray(valor)) return { error: 'El contexto comercial debe ser un objeto' }
  const claves = Object.keys(valor)
  if (claves.some((clave) => !['modalidadHabitual', 'observacion'].includes(clave))) {
    return { error: 'El contexto comercial sólo admite «modalidadHabitual» y «observacion»' }
  }
  const { modalidadHabitual = null, observacion = null } = valor
  if (modalidadHabitual === null) {
    if (observacion != null) return { error: 'No se puede informar una observación sin modalidad habitual' }
    return { contexto: null }
  }
  if (!Object.hasOwn(MODALIDADES_HABITUALES_OPERADOR, modalidadHabitual)) {
    return { error: `La modalidad habitual debe ser ${Object.keys(MODALIDADES_HABITUALES_OPERADOR).join(' o ')}` }
  }
  if (observacion != null && (typeof observacion !== 'string' || observacion.length > MAX_OBSERVACION_CONTEXTO)) {
    return { error: `La observación debe ser un texto de hasta ${MAX_OBSERVACION_CONTEXTO} caracteres` }
  }
  const texto = typeof observacion === 'string' ? observacion.trim() : ''
  return { contexto: { modalidadHabitual, observacion: texto === '' ? OBSERVACION_POR_DEFECTO[modalidadHabitual] : texto } }
}

const construirSugerencias = ({ confirmados, contexto }) => {
  if (contexto == null) {
    return {
      origen: ORIGEN_SUGERENCIA_PACKCOMPRA,
      confirmadaPorOperador: false,
      descripcion: 'SES sugiere la modalidad a partir del PackCompra confirmado de cada artículo. El operador no confirmó la modalidad de facturación de este documento.',
      renglones: confirmados.map((renglon) => ({
        numeroLinea: renglon.numeroLinea, modalidadSugerida: 'PRESENTACION', unidadesFisicasPorPresentacionSugeridas: renglon.packCompraConfirmadoRevision,
      })),
      modalidadHabitualProveedor: null,
    }
  }
  const modalidadSugerida = MODALIDADES_HABITUALES_OPERADOR[contexto.modalidadHabitual]
  return {
    origen: ORIGEN_MODALIDAD_HABITUAL_OPERADOR,
    confirmadaPorOperador: false,
    modalidadHabitualProveedor: {
      valor: contexto.modalidadHabitual,
      confirmadaPorOperador: true,
      procedencia: PROCEDENCIA_CONTEXTO_OPERADOR,
      observacion: contexto.observacion,
    },
    descripcion: 'El operador no confirmó la modalidad de facturación de este documento. SES aporta como contexto comercial la modalidad habitual del proveedor, que el operador conoce y confirmó.',
    renglones: confirmados.map((renglon) => ({
      numeroLinea: renglon.numeroLinea,
      modalidadSugerida,
      unidadesFisicasPorPresentacionSugeridas: modalidadSugerida === 'PRESENTACION' ? renglon.packCompraConfirmadoRevision : null,
    })),
  }
}

// entrada de preparación (con confirmadoPorOperador derivado del PackCompra) → entrada que recibe la IA. No muta la original.
export const construirEntradaOperativaLaboratorio2 = ({ entrada, datos, contexto = null }) => {
  const enriquecida = enriquecerEntradaCompacta2({ entrada, datos })
  const confirmados = enriquecida.confirmadoPorOperador.renglones
  const confirmadoPorOperador = { ...enriquecida.confirmadoPorOperador }
  delete confirmadoPorOperador.modoFacturacionGeneral
  confirmadoPorOperador.renglones = confirmados.map((renglon) => ({ ...renglon, modoFacturacion: null, unidadesPorPackConfirmadas: null }))
  return { ...enriquecida, confirmadoPorOperador, sugerenciasSES: construirSugerencias({ confirmados, contexto }) }
}
