-- Destinos tributarios de la empresa (base de cada empresa): vincula cada destino económico de SES
-- (ICL, IDC, IMP_INTERNO) con el tributo y el rol de su catálogo local. Aditiva: no inserta filas; cada
-- empresa configura explícitamente sus destinos contra su propio catálogo antes de registrar importes
-- no nulos de esos destinos.
--
-- Reversión (Prisma Migrate es de sólo avance; aplicar manualmente si fuera necesario):
--   DROP TABLE "compras_tributos_destino_empresa";
CREATE TABLE "compras_tributos_destino_empresa" (
    "id" SERIAL NOT NULL,
    "destino" VARCHAR(20) NOT NULL,
    "tributo_ses_id" INTEGER NOT NULL,
    "tributos_roles_id" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_tributos_destino_empresa_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "compras_tributos_destino_empresa_destino_check"
        CHECK ("destino" IN ('ICL', 'IDC', 'IMP_INTERNO')),
    CONSTRAINT "compras_tributos_destino_empresa_tributo_check"
        CHECK ("tributo_ses_id" > 0),
    CONSTRAINT "compras_tributos_destino_empresa_rol_check"
        CHECK ("tributos_roles_id" > 0)
);

CREATE UNIQUE INDEX "uq_tributos_destino_empresa_destino"
    ON "compras_tributos_destino_empresa"("destino");
