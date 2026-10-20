import { PieV2Error } from '../domain/interpretacionPie/erroresPieV2.js'
import { exigirSinPieV2Vigente, restaurarPieV2Persistido } from '../domain/interpretacionPie/persistenciaPieV2.js'
import { huellasEvidenciaRenglones } from '../utils/clasificacionRenglonesConfirmada.js'
import {
  CorreccionPieNoProyectableError,
  reconciliarProyeccionesPie,
  sincronizarCorreccionPie,
} from './sincronizacionPieDocumentalService.js'

export class VerificacionDocumentalError extends Error {
  constructor(mensaje, status = 400) {
    super(mensaje)
    this.name = 'VerificacionDocumentalError'
    this.status = status
  }
}

const CAMPOS_ENCABEZADO_PERMITIDOS = new Set([
  'fechaEmision', 'fechaVencimiento', 'puntoVenta', 'numero', 'periodoFiscal', 'moneda',
])
const CAMPOS_PROVEEDOR_PERMITIDOS = new Set(['razonSocial', 'cuit', 'cuitObservado'])
const CAMPOS_LINEA_PERMITIDOS = new Set(['codigoProveedor', 'descripcion', 'unidad', 'cantidad'])

// Proyección semántica: mantiene sincronizados valoresEconomicosObservados[i].valorDecimal
// con los campos escalares de linea.extraido que representan la misma evidencia documental.
const ESCALAR_POR_SEMANTICA = {
  PRECIO_UNITARIO_LISTA: 'precioUnitarioLista',
  DESCUENTO_PORCENTAJE: 'descuentoPorcentaje',
  DESCUENTO_IMPORTE: 'descuentoImporte',
  PRECIO_UNITARIO_FINAL: 'precioUnitarioFinal',
  NETO_LINEA: 'netoLinea',
  IMPORTE_TOTAL_LINEA: 'importeTotalLinea',
  IVA_ALICUOTA: 'ivaAlicuota',
  IVA_IMPORTE: 'ivaImporte',
}

const filtrarCampos = (objeto, permitidos) => Object.fromEntries(
  Object.entries(objeto ?? {}).filter(([k]) => permitidos.has(k)),
)

const aplicarCorreccionesEncabezado = (datos, correcciones) => {
  if (correcciones?.encabezado == null) return datos
  return {
    ...datos,
    encabezado: {
      ...datos.encabezado,
      ...filtrarCampos(correcciones.encabezado, CAMPOS_ENCABEZADO_PERMITIDOS),
    },
  }
}

const aplicarCorreccionesProveedor = (datos, correcciones) => {
  if (correcciones?.proveedor == null) return datos
  const parche = filtrarCampos(correcciones.proveedor, CAMPOS_PROVEEDOR_PERMITIDOS)
  const cuitCambio = 'cuit' in parche && parche.cuit !== datos.proveedorExtraido?.cuit
  return {
    ...datos,
    proveedorExtraido: { ...datos.proveedorExtraido, ...parche },
    ...(cuitCambio ? { proveedorResuelto: { estado: 'PENDIENTE', proveedorId: null } } : {}),
  }
}

const resolucionArticuloInvalidada = (resolucionArticulo) => ({
  ...resolucionArticulo,
  estado: 'PENDIENTE',
  articuloId: null,
  codigoSes: null,
  descripcionSes: null,
  origenMatch: null,
})

const aplicarCorreccionLinea = (linea, correccion, semanticaPorOrden) => {
  const parche = filtrarCampos(correccion, CAMPOS_LINEA_PERMITIDOS)
  const extraidoActual = linea.extraido ?? {}
  const valoresPorOrden = new Map(
    (Array.isArray(correccion.valoresEconomicosObservados)
      ? correccion.valoresEconomicosObservados
      : []).map((valor) => [valor.ordenColumna, valor]),
  )
  const actualizacionesEscalares = {}
  const valoresEconomicosObservados = Array.isArray(extraidoActual.valoresEconomicosObservados)
    ? extraidoActual.valoresEconomicosObservados.map((valor) => {
        const correccionValor = valoresPorOrden.get(valor.ordenColumna)
        if (correccionValor == null) return valor
        const nuevoDecimal = correccionValor.valorDecimal ?? null
        const semantica = semanticaPorOrden?.get(valor.ordenColumna)
        const campoEscalar = semantica ? ESCALAR_POR_SEMANTICA[semantica] : null
        if (campoEscalar) actualizacionesEscalares[campoEscalar] = nuevoDecimal
        return {
          ...valor,
          valorObservado: correccionValor.valorObservado ?? null,
          valorDecimal: nuevoDecimal,
        }
      })
    : extraidoActual.valoresEconomicosObservados
  const valoresDetallePorOrden = new Map(
    (Array.isArray(correccion.valoresColumnasDetalleObservados)
      ? correccion.valoresColumnasDetalleObservados
      : []).map((valor) => [valor.ordenColumna, valor]),
  )
  const valoresColumnasDetalleObservados = Array.isArray(
    extraidoActual.valoresColumnasDetalleObservados,
  )
    ? extraidoActual.valoresColumnasDetalleObservados.map((valor) => {
        const correccionValor = valoresDetallePorOrden.get(valor.ordenColumna)
        return correccionValor == null ? valor : {
          ...valor,
          valorObservado: correccionValor.valorObservado ?? null,
          valorDecimal: correccionValor.valorDecimal ?? null,
        }
      })
    : extraidoActual.valoresColumnasDetalleObservados
  const extraidoNuevo = {
    ...extraidoActual,
    ...actualizacionesEscalares,
    ...parche,
    ...(valoresEconomicosObservados === undefined ? {} : { valoresEconomicosObservados }),
    ...(valoresColumnasDetalleObservados === undefined
      ? {} : { valoresColumnasDetalleObservados }),
  }

  const cambioIdentificacion = (
    ('codigoProveedor' in parche && parche.codigoProveedor !== extraidoActual.codigoProveedor)
    || ('descripcion' in parche && parche.descripcion !== extraidoActual.descripcion)
  )
  const debeInvalidarArticulo = cambioIdentificacion
    && linea.resolucionArticulo?.estado === 'RESUELTO'
    && linea.resolucionArticulo?.origenMatch !== 'SELECCION_OPERADOR'

  const cambioCantidad = 'cantidad' in parche && parche.cantidad !== extraidoActual.cantidad
  const debeInvalidarCantidad = cambioCantidad
    && linea.resolucionCantidad != null
    && linea.resolucionCantidad?.origen !== 'OPERADOR'

  return {
    ...linea,
    extraido: extraidoNuevo,
    ...(debeInvalidarArticulo
      ? { resolucionArticulo: resolucionArticuloInvalidada(linea.resolucionArticulo) }
      : {}),
    ...(debeInvalidarCantidad ? { resolucionCantidad: null } : {}),
  }
}

const aplicarCorreccionesLineas = (datos, correcciones) => {
  if (!Array.isArray(correcciones?.lineas) || correcciones.lineas.length === 0) return datos
  const parches = new Map(correcciones.lineas.map((c) => [c.numeroLinea, c]))
  const semanticaPorOrden = new Map(
    (Array.isArray(datos.estructuraColumnasEconomicas) ? datos.estructuraColumnasEconomicas : [])
      .filter((col) => col?.semantica)
      .map((col) => [col.ordenColumna, col.semantica]),
  )
  return {
    ...datos,
    lineas: datos.lineas.map((linea) => {
      const correccion = parches.get(linea.numeroLinea)
      return correccion ? aplicarCorreccionLinea(linea, correccion, semanticaPorOrden) : linea
    }),
  }
}

const aplicarCorrecionesPie = (datos, correcciones) => {
  if (correcciones?.pie == null) return datos
  let resultado = datos

  if (Array.isArray(correcciones.pie.conceptosPieObservados)
    && Array.isArray(resultado.conceptosPieObservados)) {
    const parches = new Map(correcciones.pie.conceptosPieObservados.map((c) => [c.orden, c]))
    try {
      for (const anterior of resultado.conceptosPieObservados) {
        const parche = parches.get(anterior.orden)
        if (parche == null) continue
        resultado = sincronizarCorreccionPie({
          datos: resultado,
          anterior,
          nuevoValor: parche.valorDecimal ?? null,
        })
      }
    } catch (error) {
      if (error instanceof CorreccionPieNoProyectableError) {
        throw new VerificacionDocumentalError(error.message, 422)
      }
      throw error
    }
    resultado = {
      ...resultado,
      conceptosPieObservados: resultado.conceptosPieObservados.map((concepto) => {
        const parche = parches.get(concepto.orden)
        if (parche == null) return concepto
        return {
          ...concepto,
          etiquetaObservada: parche.etiquetaObservada ?? null,
          valorObservado: parche.valorObservado ?? null,
          valorDecimal: parche.valorDecimal ?? null,
        }
      }),
    }
  }

  return resultado
}

const UUID_VALIDO = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

// La Verificación Documental modifica la EVIDENCIA. Con una interpretación del pie v2 vigente (o un
// bloque inválido) no escribe nada, ni siquiera el flag confirmada: el operador debe descartarla antes
// (POST /:id/pie-v2/descartar). Sólo la historia puede seguir y se conserva exactamente. La barrera y la
// escritura operan sobre el mismo estado leído en la transacción, con control optimista.
//
// Control optimista sin cambiar updated_at: Review conserva la versión (updated_at) de la revisión que
// cargó para confirmar, y esta ruta nunca la cambió; cambiarla rompería toda confirmación posterior a una
// verificación. La escritura exige el mismo updated_at Y el mismo json_updated_at leídos (todo escritor de
// datos_json cambia al menos uno de los dos) y actualiza json_updated_at / json_updated_by_usuario_id.
// Por eso TODO escritor transaccional de datos_json condiciona su escritura por ambos valores leídos.
// P7: cuando el frontend vuelva a leer la versión después de verificar, esta ruta podrá cambiar también
// updated_at y el token de versión volverá a ser uno solo.
export const crearVerificacionDocumentalService = ({ ahora = () => new Date() } = {}) => ({
  confirmarVerificacion: async ({ db, id, confirmada, correcciones = null, usuarioId = null }) => {
    if (typeof confirmada !== 'boolean') {
      throw new VerificacionDocumentalError('El campo confirmada debe ser un booleano.')
    }

    if (typeof id !== 'string' || !UUID_VALIDO.test(id)) {
      throw new VerificacionDocumentalError('ID de documento inválido.', 400)
    }
    const documentoId = id.toLowerCase()
    const fecha = ahora()

    return db.$transaction(async (tx) => {
      const documento = await tx.compras_documentos.findFirst({
        where: { id: documentoId, estado: 'PENDIENTE' },
        select: { id: true, datos_json: true, json_schema_version: true, updated_at: true, json_updated_at: true },
      })

      if (!documento) {
        throw new VerificacionDocumentalError('Documento no encontrado o no está pendiente.', 404)
      }

      if (documento.datos_json == null) {
        throw new VerificacionDocumentalError('El documento no tiene datos extraídos.', 422)
      }

      // Antes de cualquier cambio: un vigente v2 nunca sobrevive a una modificación de su evidencia.
      const bloquePieV2 = exigirSinPieV2Vigente(documento.datos_json)

      let datosActualizados = documento.datos_json
      datosActualizados = aplicarCorreccionesEncabezado(datosActualizados, correcciones)
      datosActualizados = aplicarCorreccionesProveedor(datosActualizados, correcciones)
      datosActualizados = aplicarCorreccionesLineas(datosActualizados, correcciones)
      datosActualizados = aplicarCorrecionesPie(datosActualizados, correcciones)
      if (confirmada) {
        datosActualizados = reconciliarProyeccionesPie(datosActualizados)
      }
      datosActualizados = restaurarPieV2Persistido({ ...datosActualizados, verificacionDocumental: { confirmada } }, bloquePieV2)

      const actualizado = await tx.compras_documentos.updateMany({
        where: {
          id: documentoId,
          estado: 'PENDIENTE',
          updated_at: documento.updated_at,
          json_updated_at: documento.json_updated_at,
        },
        data: { datos_json: datosActualizados, json_updated_at: fecha, json_updated_by_usuario_id: usuarioId },
      })
      if (actualizado.count !== 1) throw new PieV2Error('PIE_V2_CONCURRENCIA')

      return { verificacionDocumental: { confirmada }, huellasEvidencia: huellasEvidenciaRenglones(datosActualizados) }
    })
  },
})

const verificacionDocumentalService = crearVerificacionDocumentalService()
export default verificacionDocumentalService
