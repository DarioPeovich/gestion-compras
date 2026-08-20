const MAX_PUNTO_VENTA = 32767
const MAX_NUMERO_COMPROBANTE = 2147483647

export class NumeracionInternaError extends Error {
  constructor(message, statusCode = 409) {
    super(message)
    this.name = 'NumeracionInternaError'
    this.statusCode = statusCode
  }
}

export class ValidacionNotaInternaError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ValidacionNotaInternaError'
    this.statusCode = 400
  }
}

export const validarDatosNotaInterna = ({ proveedorId, fecha, motivo, total, items }) => {
  if (!Number.isInteger(Number(proveedorId)) || Number(proveedorId) <= 0) {
    throw new ValidacionNotaInternaError('El proveedor es obligatorio')
  }

  const fechaNormalizada = typeof fecha === 'string' ? fecha.trim() : ''
  const partesFecha = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fechaNormalizada)
  const anio = Number(partesFecha?.[1])
  const mes = Number(partesFecha?.[2])
  const dia = Number(partesFecha?.[3])
  const fechaParseada = new Date(Date.UTC(anio, mes - 1, dia))
  const fechaValida = Boolean(partesFecha) &&
    fechaParseada.getUTCFullYear() === anio &&
    fechaParseada.getUTCMonth() === mes - 1 &&
    fechaParseada.getUTCDate() === dia
  if (!fechaValida) {
    throw new ValidacionNotaInternaError('La fecha es obligatoria y debe ser válida')
  }

  if (typeof motivo !== 'string' || motivo.trim() === '') {
    throw new ValidacionNotaInternaError('El motivo es obligatorio')
  }

  const totalNumero = Number(total)
  if (!Number.isFinite(totalNumero)) {
    throw new ValidacionNotaInternaError('El total debe ser numérico')
  }
  if (totalNumero <= 0) {
    throw new ValidacionNotaInternaError('El total debe ser mayor que cero')
  }

  if (!Array.isArray(items) || items.length > 0) {
    throw new ValidacionNotaInternaError('Las notas internas no pueden contener artículos')
  }

  return {
    motivo: motivo.trim(),
    total: totalNumero,
  }
}

export const obtenerSiguienteNumeracionInterna = async (
  tx,
  { puestoEmisionId, comprobanteTipoId }
) => {
  const formularios = puestoEmisionId === null
    ? await tx.$queryRaw`
        SELECT id, puesto_emision_id, comprobante_tipo_id, prefijo_nro, ultimo_numero
        FROM public.compras_formularios
        WHERE puesto_emision_id IS NULL
          AND comprobante_tipo_id = ${comprobanteTipoId}
          AND activo = TRUE
        FOR UPDATE
      `
    : await tx.$queryRaw`
        SELECT id, puesto_emision_id, comprobante_tipo_id, prefijo_nro, ultimo_numero
        FROM public.compras_formularios
        WHERE puesto_emision_id = ${puestoEmisionId}
          AND comprobante_tipo_id = ${comprobanteTipoId}
          AND activo = TRUE
        FOR UPDATE
      `

  if (formularios.length === 0) {
    throw new NumeracionInternaError(
      'No existe un formulario activo para el puesto de emisión y tipo de comprobante'
    )
  }

  const formulario = formularios[0]
  const actualizados = await tx.$queryRaw`
    UPDATE public.compras_formularios
    SET ultimo_numero = ultimo_numero + 1,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ${formulario.id}
    RETURNING id, puesto_emision_id, comprobante_tipo_id, prefijo_nro, ultimo_numero
  `

  const actualizado = actualizados[0]
  const formularioId = Number(actualizado.id)
  const prefijoNro = Number(actualizado.prefijo_nro)
  const numero = Number(actualizado.ultimo_numero)

  if (!Number.isSafeInteger(formularioId) || formularioId <= 0) {
    throw new NumeracionInternaError('El identificador del formulario no es válido', 500)
  }
  if (!Number.isInteger(prefijoNro) || prefijoNro <= 0 || prefijoNro > MAX_PUNTO_VENTA) {
    throw new NumeracionInternaError(
      'El prefijo del formulario no puede almacenarse como punto de venta',
      500
    )
  }
  if (!Number.isSafeInteger(numero) || numero <= 0 || numero > MAX_NUMERO_COMPROBANTE) {
    throw new NumeracionInternaError(
      'El número del formulario excede el rango admitido por el comprobante',
      500
    )
  }

  return {
    formularioId,
    puestoEmisionId: actualizado.puesto_emision_id === null
      ? null
      : Number(actualizado.puesto_emision_id),
    comprobanteTipoId: Number(actualizado.comprobante_tipo_id),
    prefijoNro,
    numero,
  }
}
