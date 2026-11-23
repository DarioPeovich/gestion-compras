import {
  cambiarPackCompraRevision,
  correspondenciasArticulosPuedenAvanzar,
  mensajePackCompraPendiente,
  obtenerPackCompraEfectivo,
} from './revisionDocumentoComprasState.js'

// Recorrido EXPERIMENTAL de Review hacia el Laboratorio IA: Correspondencia → Pack Compra → Laboratorio IA. Es una
// navegación aparte del Wizard operativo (no cambia sus pasos ni sus condiciones) y no registra nada: no escribe en
// HFSQL, no confirma la revisión y no crea comprobantes. Lógica pura, sin React ni I/O.
//
// Separación de conceptos:
//  - Pack Compra: unidades físicas por presentación de compra del proveedor (maestro). Se resuelve en el Wizard.
//  - Presentación documental del Laboratorio (UNIDAD / PACK): cómo expresa la factura sus cantidades. La confirma el
//    operador en el Laboratorio; NO se deduce del Pack Compra (6 no implica PACK ni 1 implica UNIDAD): el renglón viaja como
//    borrador (confirmado:false, sin modo) y el modo queda pendiente hasta que el operador lo elige.
//  - Pack Compra confirmado en la Revisión (packCompraConfirmadoRevision): valor autorizado para esta ejecución, distinto del maestro HFSQL.

// Sólo en este recorrido: una relación proveedor-artículo que existe pero tiene Pack Compra vacío o inválido arranca con 1
// editable. Sin relación sigue pendiente (el operador elige UNIDADES o PACK). No toca el recorrido operativo.
export const proponerPackUnoEnRelacionesExistentes = (estado) => {
  let actual = estado
  for (const linea of estado.datosDraft.lineas) {
    if (linea.tipoLinea !== 'ARTICULO') continue
    const estadoLinea = actual.lineas[linea.numeroLinea]
    if (estadoLinea?.maestroArticuloProveedor?.relacionExiste !== true) continue
    if (obtenerPackCompraEfectivo(estadoLinea) != null) continue
    actual = cambiarPackCompraRevision(actual, linea.numeroLinea, '1')
  }
  return actual
}

// Pack Compra confirmado en la Revisión en forma canónica (6 decimales), o null si no es un decimal positivo.
const packCanonico = (valor) => {
  const texto = String(valor ?? '').trim()
  if (!/^\d+(\.\d{1,6})?$/.test(texto) || !(Number(texto) > 0)) return null
  const [entera, fraccion = ''] = texto.split('.')
  return `${entera.replace(/^0+(?=\d)/, '')}.${fraccion.padEnd(6, '0')}`
}

// Un mismo artículo SES no puede tener Pack Compra distintos en renglones distintos: no se elige uno automáticamente.
export const conflictosPackPorArticulo = (estado) => {
  const porArticulo = new Map()
  for (const linea of estado.datosDraft.lineas) {
    if (linea.tipoLinea !== 'ARTICULO') continue
    const estadoLinea = estado.lineas[linea.numeroLinea]
    const articuloId = estadoLinea?.seleccionado?.articuloId
    const pack = packCanonico(obtenerPackCompraEfectivo(estadoLinea))
    if (articuloId == null || pack == null) continue
    const registro = porArticulo.get(articuloId) ?? []
    registro.push({ numeroLinea: linea.numeroLinea, pack })
    porArticulo.set(articuloId, registro)
  }
  return [...porArticulo.entries()]
    .filter(([, renglones]) => new Set(renglones.map(({ pack }) => pack)).size > 1)
    .map(([articuloSesId, renglones]) => ({ articuloSesId, renglones }))
}

// Condiciones y cuerpos a enviar al Laboratorio, o los problemas que lo impiden. Cada decisión conserva número de renglón
// y artículo SES confirmado en la Revisión; nunca se generan correspondencias nuevas. La presentación documental (UNIDAD / PACK)
// NO se deduce del Pack Compra: el cuerpo viaja sin modo y como borrador, y el operador la elige en el Laboratorio.
export const evaluarTraspasoLaboratorio = (estado) => {
  const problemas = []
  if (!correspondenciasArticulosPuedenAvanzar(estado)) {
    problemas.push('Asociá y confirmá un artículo SES para cada renglón antes de pasar al Laboratorio IA.')
  }
  const pendiente = mensajePackCompraPendiente(estado)
  if (pendiente) problemas.push(pendiente)
  if (problemas.length > 0) return { listo: false, problemas, decisiones: [] }

  const conflictos = conflictosPackPorArticulo(estado)
  if (conflictos.length > 0) {
    return {
      listo: false,
      conflictosPack: conflictos,
      problemas: conflictos.map(({ articuloSesId, renglones }) => (
        `El artículo SES ${articuloSesId} tiene Pack Compra distintos en los renglones ${renglones.map(({ numeroLinea, pack }) => `${numeroLinea} (${Number(pack)})`).join(', ')}: unificá el valor antes de pasar al Laboratorio IA.`
      )),
      decisiones: [],
    }
  }

  const decisiones = []
  for (const linea of estado.datosDraft.lineas) {
    if (linea.tipoLinea !== 'ARTICULO') continue
    const estadoLinea = estado.lineas[linea.numeroLinea]
    const articuloSesId = estadoLinea?.seleccionado?.articuloId
    const packCompra = packCanonico(obtenerPackCompraEfectivo(estadoLinea))
    if (!Number.isSafeInteger(articuloSesId) || articuloSesId <= 0 || packCompra == null) {
      return { listo: false, problemas: [`El renglón ${linea.numeroLinea} no tiene artículo SES o Pack Compra válidos.`], decisiones: [] }
    }
    decisiones.push({
      numeroLinea: linea.numeroLinea,
      packCompra,
      cuerpo: {
        articuloSesId,
        origen: 'REVISION',
        // Borrador: la presentación documental la confirma el operador en el Laboratorio.
        confirmado: false,
        // El artículo viene de la correspondencia ya confirmada en Review.
        matchingCorrecto: true,
        modoFacturacion: null,
        unidadesPorPack: null,
        // Pack Compra confirmado en la Revisión: dato propio, distinto del maestro HFSQL.
        packCompraConfirmadoRevision: packCompra,
      },
    })
  }
  if (decisiones.length === 0) return { listo: false, problemas: ['El documento no tiene renglones con artículo para llevar al Laboratorio IA.'], decisiones: [] }
  return { listo: true, problemas: [], decisiones }
}

// Mientras el recorrido experimental está activo en Pack Compra, la navegación normal «Siguiente» no avanza: no se puede
// usar para saltarse Columnas de detalle ni los pasos económicos. La salida es volver al recorrido normal.
export const navegacionNormalPermitida = ({ recorridoExperimental, paso }) => !(recorridoExperimental === true && paso === 'PACK_COMPRA_ARTICULOS')

// Envía los borradores uno por uno con el guardado existente del Laboratorio (valida identidad documental, renglón y
// huella de evidencia en el servidor). Antes de escribir nada consulta lo guardado: si algún renglón ya tiene una
// presentación CONFIRMADA y no hay autorización explícita de reemplazo, no escribe ningún renglón y devuelve el conflicto.
// Con `reemplazar` el servidor conserva la confirmación anterior en el historial. Se detiene en el primer error.
export const trasladarAlLaboratorio = async ({
  documentoId, decisiones, guardarPresentacion, obtenerPresentaciones, reemplazar = false,
}) => {
  const guardadas = await obtenerPresentaciones(documentoId)
  const confirmadas = new Set((guardadas?.renglones ?? []).filter((registro) => registro.estado === 'CONFIRMADO').map((registro) => registro.numeroLinea))
  const conflictos = decisiones.filter(({ numeroLinea }) => confirmadas.has(numeroLinea)).map(({ numeroLinea }) => numeroLinea)
  if (conflictos.length > 0 && reemplazar !== true) return { enviadas: 0, conflictos }
  let enviadas = 0
  for (const { numeroLinea, cuerpo } of decisiones) {
    await guardarPresentacion(documentoId, numeroLinea, reemplazar === true ? { ...cuerpo, reemplazarConfirmada: true } : cuerpo)
    enviadas += 1
  }
  return { enviadas, conflictos: [] }
}

export const rutaLaboratorioIa = (documentoId) => `/documentos-compras/${encodeURIComponent(documentoId)}/laboratorio-ia`
