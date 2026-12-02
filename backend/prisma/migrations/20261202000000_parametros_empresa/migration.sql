-- Parámetros funcionales de Compras por empresa (base de cada empresa). Aditiva: sólo crea una tabla; no inserta filas.
--
-- compras_parametros: una fila por parámetro con SÓLO el valor vigente (JSONB). El catálogo de definiciones vive en el código
-- del backend; incorporar un parámetro nuevo NO requiere otra migración (lo inserta la inicialización integral).
-- La clave nunca se borra. updated_at se usa como control de modificación concurrente: ambas fechas son TIMESTAMPTZ(3) (milisegundos,
-- la precisión de JavaScript) para que la versión leída se compare sin pérdida aunque la fila use el valor por defecto de la base.
--
-- Reversión (Prisma Migrate es de sólo avance; aplicar manualmente si fuera necesario):
--   DROP TABLE "compras_parametros";
CREATE TABLE "compras_parametros" (
    "clave" VARCHAR(120) NOT NULL,
    "valor" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_parametros_pkey" PRIMARY KEY ("clave"),
    CONSTRAINT "ck_compras_parametros_clave" CHECK (length(btrim("clave")) > 0 AND "clave" = btrim("clave")),
    CONSTRAINT "ck_compras_parametros_valor_no_nulo" CHECK (jsonb_typeof("valor") <> 'null')
);
