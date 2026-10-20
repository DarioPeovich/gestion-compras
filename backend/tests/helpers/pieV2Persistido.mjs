import { readFile } from 'node:fs/promises'

import { confirmarVigentePieV2 } from '../../src/domain/interpretacionPie/persistenciaPieV2.js'
import { verificarPieV2 } from '../../src/domain/interpretacionPie/verificadorPieV2.js'
import { generarEscenarioPie } from './generadorPieSintetico.mjs'

// Bloques `interpretacionPieV2` SINTÉTICOS para las pruebas de R1, construidos con el resultado REAL de
// verificarPieV2. Al confirmar, toda decisión entra por el canal del operador (la IA no se persiste),
// como lo hará R2.

export const USUARIO = '22222222-2222-4222-8222-222222222222'
export const OTRO_USUARIO = '44444444-4444-4444-8444-444444444444'
export const FECHA_1 = '2026-10-16T12:00:00.000Z'
export const FECHA_2 = '2026-10-16T13:00:00.000Z'
export const FECHA_3 = '2026-10-16T14:00:00.000Z'

export const resultadoConfirmable = (opciones = {}, semilla = 1) => {
  const { entrada } = generarEscenarioPie(opciones, semilla)
  const confirmada = structuredClone(entrada)
  confirmada.decisiones.operador = entrada.decisiones.ia.observaciones.map(({ id, explicacion: _explicacion, ...decision }) => ({ id, decision }))
  confirmada.decisiones.ia = null
  const resultado = verificarPieV2(confirmada)
  if (resultado.verificacionV2?.estado !== 'VERIFICADA' || resultado.compatibilidadV1?.materializada !== true) {
    throw new Error(`el escenario sintético ${semilla} no es confirmable`)
  }
  return resultado
}

export const bloqueVigente = ({ resultado = resultadoConfirmable(), fecha = FECHA_1, usuarioId = USUARIO } = {}) => (
  confirmarVigentePieV2({ bloque: null, resultado, fecha, usuarioId })
)

// Documento v2 válido a partir del fixture de factura (sin tributos, economía inequívoca).
export const documentoV2Base = async () => {
  const datos = JSON.parse(await readFile(new URL('../fixtures/comprasDocumentoV1.factura.json', import.meta.url), 'utf8'))
  datos.schemaVersion = 'compras_documento_v2'
  datos.tributosGlobalesExtraidos = []
  datos.totalesExtraidos = { ...datos.totalesExtraidos, tributosTotalesExtraidos: [], total: '121907.50' }
  const encabezados = ['Código', 'Descripción', 'Cant', 'P.UNIT', 'Importe']
  const semanticas = { Código: 'CODIGO', Descripción: 'DESCRIPCION', Cant: 'CANTIDAD', 'P.UNIT': 'PRECIO_UNITARIO_LISTA', Importe: 'NETO_LINEA' }
  datos.estructuraColumnasDetalle = encabezados.map((encabezadoObservado, indice) => ({
    ordenColumna: indice + 1, encabezadoObservado, semantica: semanticas[encabezadoObservado],
  }))
  datos.estructuraColumnasEconomicas = [{
    ordenColumna: 4, encabezadoGrupoObservado: null, encabezadoObservado: 'P.UNIT',
    semantica: 'PRECIO_UNITARIO_LISTA', clasificacionSemantica: 'DIRECTA', fundamento: null,
  }]
  datos.conceptosPieObservados = [
    { orden: 1, etiquetaObservada: 'SUBTOTAL', valorObservado: '100.750,00', valorDecimal: '100750.00', semantica: 'NETO_GRAVADO' },
    { orden: 2, etiquetaObservada: 'IVA 21%', valorObservado: '21.157,50', valorDecimal: '21157.50', semantica: 'IVA_TOTAL' },
    { orden: 3, etiquetaObservada: 'TOTAL', valorObservado: '121.907,50', valorDecimal: '121907.50', semantica: 'TOTAL_COMPROBANTE' },
  ]
  datos.resolucionesPieFactura = ['NETO_GRAVADO', 'IVA_TOTAL', 'TOTAL_COMPROBANTE'].map((conceptoEstructural) => ({
    claveConcepto: `ESTRUCTURAL:${conceptoEstructural}`, tipoResolucion: 'ESTRUCTURAL', conceptoEstructural, tributoSesId: null, tributosRolesID: null,
  }))
  for (const linea of datos.lineas) {
    linea.extraido.importeTotalLinea = null
    linea.extraido.tributosExtraidos = []
    linea.extraido.valoresEconomicosObservados = [{ ordenColumna: 4, valorObservado: linea.extraido.precioUnitarioLista, valorDecimal: linea.extraido.precioUnitarioLista }]
    linea.extraido.valoresColumnasDetalleObservados = encabezados.map((_, indice) => ({ ordenColumna: indice + 1, valorObservado: 'x', valorDecimal: null }))
  }
  return datos
}

export const NATURALEZA = Object.freeze({ estado: 'CONFIRMADA', naturaleza: 'EXENTO', origen: 'OPERADOR', huellaEvidencia: 'a'.repeat(64) })
