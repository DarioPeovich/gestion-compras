CREATE TABLE "compras_interpretacion_economica_proveedor" (
    "id" BIGSERIAL NOT NULL,
    "proveedor_id" INTEGER NOT NULL,
    "destino" VARCHAR(20) NOT NULL,
    "definicion_json" JSONB NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_interpretacion_economica_proveedor_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "compras_interpretacion_economica_destino_check"
        CHECK ("destino" IN ('PRECIO_COSTO', 'IMP_INTERNO', 'ICL', 'IDC')),
    CONSTRAINT "compras_interpretacion_economica_definicion_check"
        CHECK (jsonb_typeof("definicion_json") = 'object')
);

ALTER TABLE "compras_interpretacion_economica_proveedor"
    ADD CONSTRAINT "compras_interpretacion_economica_proveedor_fk"
    FOREIGN KEY ("proveedor_id") REFERENCES "compras_proveedores"("id")
    ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE UNIQUE INDEX "uq_interpretacion_economica_prov_destino"
    ON "compras_interpretacion_economica_proveedor"("proveedor_id", "destino");
