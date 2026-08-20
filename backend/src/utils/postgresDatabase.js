const NOMBRE_BASE_VALIDO = /^[A-Za-z0-9_]+$/
const LONGITUD_MAXIMA_NOMBRE_BASE = 63

export const validarPostgresDatabase = (postgresDatabase) => {
  if (
    typeof postgresDatabase !== 'string' ||
    postgresDatabase.length === 0 ||
    postgresDatabase.length > LONGITUD_MAXIMA_NOMBRE_BASE ||
    !NOMBRE_BASE_VALIDO.test(postgresDatabase)
  ) {
    throw new TypeError(
      'postgresDatabase debe contener únicamente letras, números o underscore y tener entre 1 y 63 caracteres',
    )
  }
}
