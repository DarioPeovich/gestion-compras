import { enriquecerEntradaCompacta2 } from './contratoCompacta2.js'
import { MODOS_RENGLON } from './modoDocumentalLaboratorio2.js'

// Laboratorio 2 — entrada de la variante EXPERIMENTAL con modalidad ORIENTATIVA (PROMPT_8.5, familia FISCAL_ORIENTATIVA_1). Lógica pura (sin I/O, sin IA, sin economía).
//  1. La selección del operador (UNIDADES / PACKS / MIXTO, atada al PDF) viaja por el canal histórico de PROMPT_8: sugerenciasSES.modalidadHabitualProveedor, como contexto
//     comercial orientativo con su procedencia. NO viaja como modoFacturacion confirmado: confirmadoPorOperador conserva el artículo SES y el Pack Compra, y
//     modoFacturacion / unidadesPorPackConfirmadas quedan en null (igual que en la entrada habitual). La IA conserva su libertad de interpretación económica.
//  2. El Pack Compra sigue siendo un dato independiente (packCompraConfirmadoRevision).
//  3. Coherencia: las sugerencias por renglón se derivan de la MISMA selección y no se contradicen con ella. UNIDAD → UNIDAD_FISICA (sin unidades por presentación);
//     PACK → PRESENTACION con el Pack Compra confirmado del artículo. La entrada habitual, en cambio, sugiere PRESENTACION × Pack Compra en todos los renglones.

export const ORIGEN_MODALIDAD_ORIENTATIVA_OPERADOR = 'MODALIDAD_ORIENTATIVA_DEL_OPERADOR'
export const PROCEDENCIA_MODALIDAD_ORIENTATIVA = 'Seleccionada por el operador en la pantalla de Laboratorio 2 para este documento (atada al PDF exacto); es una orientación comercial y no una verificación del documento.'

const VALOR_POR_GENERAL = Object.freeze({ UNIDADES: 'UNIDADES_FISICAS', PACKS: 'PRESENTACIONES', MIXTO: 'MIXTO' })
const OBSERVACION_POR_GENERAL = Object.freeze({
  UNIDADES: 'El operador indica que en este documento la cantidad impresa de los renglones se expresa en unidades físicas individuales.',
  PACKS: 'El operador indica que en este documento la cantidad impresa de los renglones se expresa en presentaciones comerciales.',
  MIXTO: 'El operador indica que este documento mezcla renglones expresados en unidades físicas individuales y renglones expresados en presentaciones comerciales; la orientación de cada renglón está en sugerenciasSES.renglones.',
})

// Entrada de preparación (con la modalidad por renglón ya resuelta en confirmadoPorOperador) → entrada que recibe la IA. No muta la original.
export const construirEntradaOrientativaLaboratorio2 = ({ entrada, datos }) => {
  const enriquecida = enriquecerEntradaCompacta2({ entrada, datos })
  const general = enriquecida.confirmadoPorOperador?.modoFacturacionGeneral
  if (!Object.hasOwn(VALOR_POR_GENERAL, general)) throw new Error('La entrada orientativa exige la modalidad general confirmada (UNIDADES, PACKS o MIXTO)')
  const confirmados = enriquecida.confirmadoPorOperador.renglones
  if (!Array.isArray(confirmados) || confirmados.length === 0) throw new Error('La entrada orientativa exige renglones confirmados')
  for (const renglon of confirmados) {
    if (!MODOS_RENGLON.includes(renglon.modoFacturacion)) throw new Error(`El renglón ${renglon.numeroLinea} no tiene una modalidad confirmada (UNIDAD o PACK)`)
    const incoherente = renglon.modoFacturacion === 'UNIDAD' ? renglon.unidadesPorPackConfirmadas != null : renglon.unidadesPorPackConfirmadas == null
    if (incoherente) throw new Error(`El renglón ${renglon.numeroLinea} tiene una modalidad y unas unidades por pack contradictorias`)
  }
  const confirmadoPorOperador = { ...enriquecida.confirmadoPorOperador }
  delete confirmadoPorOperador.modoFacturacionGeneral
  confirmadoPorOperador.renglones = confirmados.map((renglon) => ({ ...renglon, modoFacturacion: null, unidadesPorPackConfirmadas: null }))
  return {
    ...enriquecida,
    confirmadoPorOperador,
    sugerenciasSES: {
      origen: ORIGEN_MODALIDAD_ORIENTATIVA_OPERADOR,
      confirmadaPorOperador: false,
      modalidadHabitualProveedor: {
        valor: VALOR_POR_GENERAL[general],
        confirmadaPorOperador: true,
        procedencia: PROCEDENCIA_MODALIDAD_ORIENTATIVA,
        observacion: OBSERVACION_POR_GENERAL[general],
      },
      descripcion: 'El operador no confirmó la modalidad de facturación de este documento como dato dado. SES aporta como contexto comercial orientativo la modalidad que el operador anticipa para este documento.',
      renglones: confirmados.map((renglon) => ({
        numeroLinea: renglon.numeroLinea,
        modalidadSugerida: renglon.modoFacturacion === 'PACK' ? 'PRESENTACION' : 'UNIDAD_FISICA',
        unidadesFisicasPorPresentacionSugeridas: renglon.modoFacturacion === 'PACK' ? renglon.packCompraConfirmadoRevision : null,
      })),
    },
  }
}

// Modalidad por renglón con la que se hizo una interpretación orientativa guardada, leída de su entrada (para comprobar su vigencia). Misma forma que
// confirmadoPorOperador.renglones de la variante confirmada: { numeroLinea, modoFacturacion, unidadesPorPackConfirmadas }.
export const modalidadUsadaOrientativa = (entrada) => (entrada?.sugerenciasSES?.renglones ?? []).map((renglon) => ({
  numeroLinea: renglon.numeroLinea,
  modoFacturacion: renglon.modalidadSugerida === 'PRESENTACION' ? 'PACK' : 'UNIDAD',
  unidadesPorPackConfirmadas: renglon.modalidadSugerida === 'PRESENTACION' ? renglon.unidadesFisicasPorPresentacionSugeridas : null,
}))
