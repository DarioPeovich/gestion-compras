-- Perfil portable de interpretación de Factura aprendido al confirmar Review (base de cada empresa).
-- `perfil_json` contiene únicamente el contrato PerfilInterpretacionFactura, validado en la
-- aplicación; el resto de las columnas es metadata local. Un perfil por proveedor/categoría/versión.
-- No se toca compras_interpretacion_economica_proveedor (reglas legacy por destino).
--
-- Reversión (Prisma Migrate es de sólo avance; aplicar manualmente si fuera necesario):
--   DROP TABLE "compras_perfil_interpretacion_factura"; (y la reversión del mapping, al final)
CREATE TABLE "compras_perfil_interpretacion_factura" (
    "id" BIGSERIAL NOT NULL,
    "proveedor_id" INTEGER NOT NULL,
    "categoria" VARCHAR(20) NOT NULL,
    "version_contrato" INTEGER NOT NULL,
    "cuit" VARCHAR(11) NOT NULL,
    "perfil_json" JSONB NOT NULL,
    "hash_canonico" CHAR(64) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "documento_origen_id" UUID,
    "confirmado_por_usuario_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_perfil_interpretacion_factura_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "compras_perfil_interpretacion_factura_categoria_check"
        CHECK ("categoria" IN ('FACTURA')),
    CONSTRAINT "compras_perfil_interpretacion_factura_version_check"
        CHECK ("version_contrato" > 0),
    CONSTRAINT "compras_perfil_interpretacion_factura_cuit_check"
        CHECK ("cuit" ~ '^[0-9]{11}$'),
    CONSTRAINT "compras_perfil_interpretacion_factura_json_check"
        CHECK (jsonb_typeof("perfil_json") = 'object'),
    CONSTRAINT "compras_perfil_interpretacion_factura_hash_check"
        CHECK ("hash_canonico" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "compras_perfil_interpretacion_factura_revision_check"
        CHECK ("revision" > 0)
);

ALTER TABLE "compras_perfil_interpretacion_factura"
    ADD CONSTRAINT "compras_perfil_interpretacion_factura_proveedor_fk"
    FOREIGN KEY ("proveedor_id") REFERENCES "compras_proveedores"("id")
    ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE UNIQUE INDEX "uq_perfil_interpretacion_factura_prov_cat_ver"
    ON "compras_perfil_interpretacion_factura"("proveedor_id", "categoria", "version_contrato");

-- Ampliación mínima del mapping tributario local para resolver la clave portable del perfil
-- (tributo_logico) a los IDs de la empresa (tributos_subtabla_id = tributoSesId, tributos_roles_id).
-- No modifica la migración histórica 20260907000000_tributos_mapeo_proveedor.
-- Reversión manual:
--   DROP INDEX "uq_tributos_mapeo_prov_logico";
--   ALTER TABLE "compras_tributos_mapeo_proveedor" DROP CONSTRAINT "compras_tributos_mapeo_logico_check",
--     DROP CONSTRAINT "compras_tributos_mapeo_roles_check", DROP COLUMN "tributos_roles_id", DROP COLUMN "tributo_logico";
ALTER TABLE "compras_tributos_mapeo_proveedor"
    ADD COLUMN "tributo_logico" VARCHAR(64),
    ADD COLUMN "tributos_roles_id" INTEGER;

ALTER TABLE "compras_tributos_mapeo_proveedor"
    ADD CONSTRAINT "compras_tributos_mapeo_logico_check"
        CHECK ("tributo_logico" IS NULL OR "tributo_logico" ~ '^[A-Z][A-Z0-9_]{0,59}$'),
    ADD CONSTRAINT "compras_tributos_mapeo_roles_check"
        CHECK (("tributo_logico" IS NULL AND "tributos_roles_id" IS NULL)
            OR ("tributo_logico" IS NOT NULL AND "tributos_roles_id" > 0));

CREATE UNIQUE INDEX "uq_tributos_mapeo_prov_logico"
    ON "compras_tributos_mapeo_proveedor"("proveedor_id", "tributo_logico")
    WHERE "tributo_logico" IS NOT NULL;
