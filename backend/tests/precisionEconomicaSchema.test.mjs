import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const schemaUrl = new URL('../prisma/schema.prisma', import.meta.url)
const migrationUrl = new URL(
  '../prisma/migrations/20260827000000_precision_economica_compras_6_decimales/migration.sql',
  import.meta.url,
)
const ajusteMigrationUrl = new URL(
  '../prisma/migrations/20260827001000_ajuste_precision_neto_comprobantes/migration.sql',
  import.meta.url,
)

const obtenerModelo = (schema, nombre) => {
  const coincidencia = schema.match(new RegExp(`model ${nombre} \\{([\\s\\S]*?)\\n\\}`))
  assert.ok(coincidencia, `No se encontró el modelo ${nombre}`)
  return coincidencia[1]
}

const camposEsperados = {
  compras_comprobantes: {
    subtotal: [18, 6],
    total: [18, 6],
    saldo: [18, 6],
  },
  compras_comprobantes_detalle: {
    cantidad: [14, 6],
    precio_costo: [16, 6],
    importe_linea: [18, 6],
    importe_iva: [18, 6],
    importe_icl: [18, 6],
    importe_idc: [18, 6],
    importe_imp_interno: [18, 6],
  },
  compras_comprobantes_iva_detalle: {
    base_imponible: [18, 6],
    importe_iva: [18, 6],
  },
  compras_comprobantes_tributos_detalle: {
    base_imponible: [18, 6],
    importe: [18, 6],
  },
}

test('schema conserva seis decimales y capacidad entera en los 14 campos económicos vigentes', async () => {
  const schema = await readFile(schemaUrl, 'utf8')
  let cantidadCampos = 0

  for (const [nombreModelo, campos] of Object.entries(camposEsperados)) {
    const modelo = obtenerModelo(schema, nombreModelo)
    for (const [campo, [precision, escala]] of Object.entries(campos)) {
      const patron = new RegExp(`^\\s*${campo}\\s+Decimal\\??[^\\n]*@db\\.Decimal\\(${precision}, ${escala}\\)`, 'm')
      assert.match(modelo, patron, `${nombreModelo}.${campo} debe ser Decimal(${precision}, ${escala})`)
      cantidadCampos += 1
    }
  }

  // La migración original amplió 17; los 3 restantes pertenecían a la tabla derivada de Cuenta Corriente, ya retirada.
  assert.equal(cantidadCampos, 14)
  assert.doesNotMatch(schema, /neto_proveedor|neto_documental|diferencia_redondeo/)
})

test('migración amplía exclusivamente los 17 tipos sin operaciones destructivas', async () => {
  const sql = await readFile(migrationUrl, 'utf8')
  const alteraciones = [...sql.matchAll(/ALTER COLUMN "([^"]+)" TYPE DECIMAL\((\d+),(\d+)\)/g)]

  assert.equal(alteraciones.length, 17)
  assert.equal(alteraciones.filter(([, , , escala]) => escala === '6').length, 17)
  assert.doesNotMatch(sql, /\b(?:DROP|DELETE|TRUNCATE|UPDATE|INSERT|CREATE)\b/i)
  assert.doesNotMatch(sql, /ajuste_precision_neto|neto_proveedor|neto_documental|diferencia_redondeo/)
})

test('ajuste de precisión neto es Decimal obligatorio con default cero y migración incremental segura', async () => {
  const [schema, sql] = await Promise.all([
    readFile(schemaUrl, 'utf8'),
    readFile(ajusteMigrationUrl, 'utf8'),
  ])
  const detalle = obtenerModelo(schema, 'compras_comprobantes_detalle')

  assert.match(
    detalle,
    /^\s*ajuste_precision_neto\s+Decimal\s+@default\(0\)\s+@db\.Decimal\(18, 6\)/m,
  )
  assert.equal((sql.match(/ADD COLUMN/g) ?? []).length, 1)
  assert.match(
    sql,
    /ADD COLUMN "ajuste_precision_neto" DECIMAL\(18,6\) NOT NULL DEFAULT 0;/,
  )
  assert.doesNotMatch(sql, /\b(?:DROP|DELETE|TRUNCATE|UPDATE|INSERT|CREATE)\b/i)
  assert.doesNotMatch(sql, /neto_proveedor|neto_documental|diferencia_redondeo/)
})
