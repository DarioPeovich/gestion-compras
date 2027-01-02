import { Prisma } from '@prisma/client'

export const LIMITE_BUSQUEDA_PROVEEDORES = 20
export const MINIMO_BUSQUEDA_PROVEEDORES = 2

export const normalizarCuit = (valor) => String(valor ?? '').trim().replace(/\D/g, '')

// `conHistorial` (Cuenta Corriente) admite además los inactivos que tengan comprobantes o pagos, e informa si están activos.
export const buscarProveedoresEnCache = async (db, texto, { conHistorial = false } = {}) => {
  const consulta = String(texto ?? '').trim()
  if (consulta.length < MINIMO_BUSQUEDA_PROVEEDORES) return []

  const cuitNormalizado = normalizarCuit(consulta)
  const razonComienza = `${consulta}%`
  const razonContiene = `%${consulta}%`
  const cuitContiene = `%${cuitNormalizado}%`
  const permiteCuit = cuitNormalizado.length > 0
  const permiteCuitExacto = cuitNormalizado !== '' && cuitNormalizado !== '0'

  return db.$queryRaw(Prisma.sql`
    SELECT
      id,
      hfsql_proveedores_id,
      razon_social,
      cuit,
      condicion_pago,
      dias_pago,
      email,
      telefono,
      direccion,
      semantica_cantidad_default${conHistorial ? Prisma.sql`, activo` : Prisma.empty}
    FROM compras_proveedores
    WHERE ${conHistorial
    ? Prisma.sql`(activo = TRUE
        OR EXISTS (SELECT 1 FROM compras_comprobantes c WHERE c.proveedor_id = compras_proveedores.id)
        OR EXISTS (SELECT 1 FROM compras_pagos p WHERE p.proveedor_id = compras_proveedores.id))`
    : Prisma.sql`activo = TRUE`}
      AND (
        razon_social ILIKE ${razonContiene}
        OR (
          ${permiteCuit}
          AND regexp_replace(COALESCE(cuit, ''), '[^0-9]', '', 'g') LIKE ${cuitContiene}
        )
      )
    ORDER BY
      CASE
        WHEN ${permiteCuitExacto}
          AND regexp_replace(COALESCE(cuit, ''), '[^0-9]', '', 'g') = ${cuitNormalizado}
          THEN 1
        WHEN razon_social ILIKE ${razonComienza} THEN 2
        WHEN razon_social ILIKE ${razonContiene} THEN 3
        ELSE 4
      END,
      razon_social ASC
    LIMIT ${LIMITE_BUSQUEDA_PROVEEDORES}
  `)
}
