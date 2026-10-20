import { ESTADOS_RESOLUCION, crearResolvedorInterpretacionFactura } from '../domain/interpretacionFactura/resolvedor.js'
import { crearFuenteInterpretacionDocumentoConfirmado } from './fuenteInterpretacionDocumentoConfirmadoService.js'
import { crearFuentePerfilInterpretacionFacturaLocal } from './perfilInterpretacionFacturaLocalService.js'
import { leerReglasEconomicasActivas } from './resolucionEconomicaRevisionDocumentoComprasService.js'
import {
  ENCABEZADO_DESCUENTO_ASOCIADO,
  evaluarInterpretacionDescuentos,
  interpretacionDescuentosEstructuraValida,
} from '../utils/descuentosComercialesAbsorbidos.js'
import { validarReglasEconomicasTransitorias } from '../utils/reglasEconomicasGramatica.js'

// Interpretación aprendida para GET /revision: conecta el resolvedor de interpretación de Factura al
// camino productivo de Review. Sólo LEE (base de la empresa efectiva): nunca escribe, nunca consulta a
// la IA y nunca reutiliza decisiones entre proveedores o empresas (la fuente local busca por proveedor
// local, CUIT, categoría y versión, y exige hash y CUIT del perfil persistido).
//
// Prioridad del resolvedor: interpretación confirmada del mismo documento → perfil LOCAL compatible →
// ausencia explícita. El pie siempre se resuelve aparte (pie v2 o decisión del operador): el perfil sólo
// aporta su ESTRUCTURA (columnas, con el tributo de cada columna tributaria, y cantidad) y sus DECISIONES
// ECONÓMICAS (la regla de precio de costo y la agrupación de descuentos derivada del documento actual);
// la sección del pie nunca se aplica desde el perfil (`seccionesNoAplicadas: ['PIE']`). Nunca viajan
// resultados calculados (costos, Cantidad SES por línea): los recalcula SES con la factura actual.
//
// Proyección PÚBLICA (cerrada) que recibe el frontend; nunca expone el perfil portable ni la propuesta:
// {
//   estado: 'PERFIL_COMPATIBLE' | 'SIN_PERFIL_COMPATIBLE' | 'DOCUMENTO_CONFIRMADO' | 'FUERA_DE_ALCANCE' | 'NO_DISPONIBLE',
//   origen: 'LOCAL' | 'DOCUMENTO' | null,
//   perfil: { perfilId, revision } | null,                        // trazabilidad del perfil aplicado
//   columnas: [{ ordenColumna, encabezado, semantica, tributo: { destino, magnitud } | null }],
//   cantidad: { semanticaCantidad, ordenColumnaUnidadesPorPresentacion } | null,
//   economia: {
//     precioCosto: { version: 1, tipo: 'EXPRESION', tokens } | null,   // regla compilada y validada
//     agrupaciones: { version: 1, grupos: [... origen 'PERFIL'] } | null, // verificada en este documento
//     motivos: [codigo],                                               // por qué algo no viaja
//   },
//   seccionesNoAplicadas: ['PIE'] | [],
//   descartados: [{ origen, estado, motivos: [codigo] }],
// }
// Sólo PERFIL_COMPATIBLE trae columnas; con DOCUMENTO_CONFIRMADO rigen las decisiones ya persistidas del
// documento. El tributo de una columna tributaria sale de la regla del perfil que la referencia como
// COLUMNA; si ninguna o más de una la referencia, queda null (el operador lo decide).

const DESTINOS_TRIBUTO_LINEA = Object.freeze(['IMP_INTERNO', 'ICL', 'IDC'])
const MAGNITUDES_TRIBUTO_LINEA = Object.freeze(['UNITARIO_DOCUMENTAL', 'UNITARIO_SES', 'TOTAL_LINEA'])

const economiaVacia = () => ({ precioCosto: null, agrupaciones: null, motivos: [] })
const sinAplicar = (estado, { origen = null, descartados = [] } = {}) => ({
  estado, origen, perfil: null, columnas: [], cantidad: null, economia: economiaVacia(), seccionesNoAplicadas: [], descartados,
})

// Decisiones económicas del perfil para ESTE documento:
//   agrupaciones  la que la propuesta derivó de la estructura del documento (estrategia aprendida),
//                 sólo si es estructuralmente válida, de origen PERFIL y supera la verificación de
//                 descuentos sobre este documento;
//   precioCosto   la regla compilada (encabezados reales), sólo si cumple la gramática económica y cada
//                 columna que referencia existe una sola vez en el documento. Si usa el descuento
//                 asociado, sólo con una agrupación demostrable; si no, queda pendiente.
const economiaPublica = ({ propuesta, datos }) => {
  const motivos = []
  const candidata = propuesta.agrupaciones
  const agrupaciones = candidata != null
    && interpretacionDescuentosEstructuraValida(candidata)
    && candidata.grupos.every(({ origen }) => origen === 'PERFIL')
    && evaluarInterpretacionDescuentos(datos, candidata).invalidos.length === 0
    ? structuredClone(candidata)
    : null
  let precioCosto = null
  const regla = propuesta.reglasEconomicas?.PRECIO_COSTO
  if (regla != null) {
    let gramatical = true
    try { validarReglasEconomicasTransitorias({ PRECIO_COSTO: regla }) } catch { gramatical = false }
    const apariciones = new Map()
    for (const { encabezadoObservado } of datos.estructuraColumnasDetalle ?? []) {
      apariciones.set(encabezadoObservado, (apariciones.get(encabezadoObservado) ?? 0) + 1)
    }
    const referencias = gramatical
      ? regla.tokens.filter(({ tipo }) => tipo === 'COLUMNA' || tipo === 'COLUMNA_ESCALAR').map(({ encabezado }) => encabezado)
      : []
    const usaDescuento = referencias.includes(ENCABEZADO_DESCUENTO_ASOCIADO)
    if (!gramatical || !referencias.every((encabezado) => encabezado === ENCABEZADO_DESCUENTO_ASOCIADO || apariciones.get(encabezado) === 1)) {
      motivos.push('PRECIO_COSTO_INVALIDO')
    } else if (usaDescuento && agrupaciones === null) {
      motivos.push('PRECIO_COSTO_REQUIERE_AGRUPACION')
    } else {
      precioCosto = structuredClone(regla)
    }
  }
  return { precioCosto, agrupaciones, motivos }
}
const descartadosPublicos = (descartados = []) => descartados.map(({ origen, estado, motivos }) => ({
  origen, estado, motivos: [...new Set((motivos ?? []).map(({ codigo }) => codigo))],
}))

const tributoDeColumna = (reglas, encabezado) => {
  const destinos = DESTINOS_TRIBUTO_LINEA.filter((destino) => reglas?.[destino]?.tipo === 'COLUMNA'
    && reglas[destino].encabezado === encabezado && MAGNITUDES_TRIBUTO_LINEA.includes(reglas[destino].magnitud))
  return destinos.length === 1 ? { destino: destinos[0], magnitud: reglas[destinos[0]].magnitud } : null
}

export const proyectarInterpretacionPerfilPublica = ({ resultado, datos }) => {
  const descartados = descartadosPublicos(resultado.descartados)
  if (resultado.estado !== ESTADOS_RESOLUCION.PERFIL_COMPATIBLE) {
    return sinAplicar(resultado.estado, { origen: resultado.origen ?? null, descartados })
  }
  const { propuesta, metadata } = resultado
  const encabezados = new Map((datos.estructuraColumnasDetalle ?? []).map((columna) => [columna.ordenColumna, columna.encabezadoObservado]))
  return {
    estado: resultado.estado,
    origen: resultado.origen,
    perfil: metadata == null ? null : { perfilId: String(metadata.perfilId), revision: metadata.revision },
    columnas: propuesta.columnasDetalle.map(({ ordenColumna, semantica }) => ({
      ordenColumna,
      encabezado: encabezados.get(ordenColumna),
      semantica,
      tributo: semantica === 'TRIBUTO_LINEA' ? tributoDeColumna(propuesta.reglasEconomicas, encabezados.get(ordenColumna)) : null,
    })),
    cantidad: propuesta.resolucionCantidadDocumento == null ? null : {
      semanticaCantidad: propuesta.resolucionCantidadDocumento.semanticaCantidad,
      ordenColumnaUnidadesPorPresentacion: propuesta.resolucionCantidadDocumento.ordenColumnaUnidadesPorPresentacion ?? null,
    },
    economia: economiaPublica({ propuesta, datos }),
    seccionesNoAplicadas: [...resultado.seccionesNoAplicadas],
    descartados,
  }
}

// `proveedorId`: proveedor local ya identificado por CUIT exacto (o el persistido). Un error de lectura
// nunca rompe la revisión ni aplica nada: se informa NO_DISPONIBLE.
export const resolverInterpretacionPerfilRevision = async ({
  db,
  datos,
  proveedorId = null,
  leerReglasProveedor = ({ proveedorId: id }) => leerReglasEconomicasActivas({ db, proveedorId: id }),
  registrar = (evento) => console.warn(`[perfil-factura] ${JSON.stringify(evento)}`),
}) => {
  if (datos?.schemaVersion !== 'compras_documento_v2') return sinAplicar(ESTADOS_RESOLUCION.FUERA_DE_ALCANCE)
  if (typeof db?.compras_perfil_interpretacion_factura?.findUnique !== 'function') return sinAplicar('NO_DISPONIBLE')
  try {
    const resolvedor = crearResolvedorInterpretacionFactura({
      fuenteDocumento: crearFuenteInterpretacionDocumentoConfirmado({ leerReglasProveedor }),
      fuenteLocal: crearFuentePerfilInterpretacionFacturaLocal({ db }),
    })
    const resultado = await resolvedor.resolver({
      datos, pieIndependiente: true, proveedorIdLocal: Number.isSafeInteger(proveedorId) ? proveedorId : null,
    })
    return proyectarInterpretacionPerfilPublica({ resultado, datos })
  } catch (error) {
    registrar({ evento: 'INTERPRETACION_PERFIL_NO_DISPONIBLE', mensaje: error?.message ?? String(error) })
    return sinAplicar('NO_DISPONIBLE')
  }
}
