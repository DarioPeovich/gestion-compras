CREATE TABLE "compras_tributos_mapeo_proveedor" (
    "id" BIGSERIAL NOT NULL,
    "proveedor_id" INTEGER NOT NULL,
    "concepto_normalizado" VARCHAR(500) NOT NULL,
    "concepto_original_ultimo" VARCHAR(500) NOT NULL,
    "tributos_subtabla_id" INTEGER NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_tributos_mapeo_proveedor_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "compras_tributos_mapeo_concepto_normalizado_check"
        CHECK (btrim("concepto_normalizado") <> ''),
    CONSTRAINT "compras_tributos_mapeo_concepto_original_check"
        CHECK (btrim("concepto_original_ultimo") <> ''),
    CONSTRAINT "compras_tributos_mapeo_subtabla_check"
        CHECK ("tributos_subtabla_id" > 0)
);

ALTER TABLE "compras_tributos_mapeo_proveedor"
    ADD CONSTRAINT "compras_tributos_mapeo_proveedor_fk"
    FOREIGN KEY ("proveedor_id") REFERENCES "compras_proveedores"("id")
    ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE UNIQUE INDEX "uq_tributos_mapeo_prov_concepto"
    ON "compras_tributos_mapeo_proveedor"("proveedor_id", "concepto_normalizado");

CREATE INDEX "ix_tributos_mapeo_subtabla"
    ON "compras_tributos_mapeo_proveedor"("tributos_subtabla_id");

COMMENT ON COLUMN "compras_tributos_mapeo_proveedor"."tributos_subtabla_id" IS
    'Identidad externa del catálogo fiscal WinDev/HFSQL; sin FK PostgreSQL.';
