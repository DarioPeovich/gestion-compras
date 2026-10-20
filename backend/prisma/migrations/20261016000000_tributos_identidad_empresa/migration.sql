-- Identidad tributaria portable de la empresa (base de cada empresa) para los tributos globales del pie v2:
-- (clase, impuesto, jurisdicción) → tributo y rol del catálogo local WinDev, sin FK PostgreSQL (los IDs se
-- validan contra el catálogo al guardar y al usar). Es empresarial, no por proveedor: no reemplaza ni migra
-- compras_tributos_mapeo_proveedor (aprendizaje por proveedor y texto impreso, otra semántica).
-- Aditiva: no inserta filas; cada empresa configura explícitamente sus percepciones.
--
-- v2.0 sólo admite percepciones. ICL, IDC e impuesto interno se resuelven con
-- compras_tributos_destino_empresa (una sola autoridad por tributo). TASA, OTRO e IIBB sin jurisdicción
-- están subespecificadas y nunca son configurables: sólo el operador puede elegir su tributo local en un
-- documento.
--
-- Reversión (Prisma Migrate es de sólo avance; aplicar manualmente si fuera necesario):
--   DROP TABLE "compras_tributos_identidad_empresa";
CREATE TABLE "compras_tributos_identidad_empresa" (
    "id" SERIAL NOT NULL,
    "clase" VARCHAR(20) NOT NULL,
    "impuesto" VARCHAR(20),
    "jurisdiccion" VARCHAR(4),
    "tributo_ses_id" INTEGER NOT NULL,
    "tributos_roles_id" INTEGER NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "actualizado_por_usuario_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_tributos_identidad_empresa_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "compras_tributos_identidad_empresa_clase_check" CHECK ("clase" = 'PERCEPCION'),
    CONSTRAINT "compras_tributos_identidad_empresa_impuesto_check"
        CHECK ("impuesto" IS NOT NULL AND "impuesto" IN ('IVA', 'IIBB', 'GANANCIAS')),
    -- IIBB exige una jurisdicción argentina (ISO 3166-2:AR); IVA y Ganancias son nacionales.
    CONSTRAINT "compras_tributos_identidad_empresa_jurisdiccion_check" CHECK (
        ("impuesto" = 'IIBB' AND "jurisdiccion" IN (
            'AR-A', 'AR-B', 'AR-C', 'AR-D', 'AR-E', 'AR-F', 'AR-G', 'AR-H', 'AR-J', 'AR-K', 'AR-L', 'AR-M',
            'AR-N', 'AR-P', 'AR-Q', 'AR-R', 'AR-S', 'AR-T', 'AR-U', 'AR-V', 'AR-W', 'AR-X', 'AR-Y', 'AR-Z'))
        OR ("impuesto" IN ('IVA', 'GANANCIAS') AND "jurisdiccion" IS NULL)),
    CONSTRAINT "compras_tributos_identidad_empresa_tributo_check" CHECK ("tributo_ses_id" > 0),
    CONSTRAINT "compras_tributos_identidad_empresa_rol_check" CHECK ("tributos_roles_id" > 0)
);

-- Una única configuración ACTIVA por identidad. COALESCE hace que los NULL cuenten como iguales sin
-- depender de NULLS NOT DISTINCT; las filas inactivas quedan como historia.
CREATE UNIQUE INDEX "uq_tributos_identidad_empresa_activa"
    ON "compras_tributos_identidad_empresa" ("clase", COALESCE("impuesto", '-'), COALESCE("jurisdiccion", '-'))
    WHERE "activo";

CREATE INDEX "ix_tributos_identidad_empresa_activo"
    ON "compras_tributos_identidad_empresa" ("activo");

COMMENT ON COLUMN "compras_tributos_identidad_empresa"."tributo_ses_id" IS
    'Identidad externa del catálogo fiscal WinDev/HFSQL; sin FK PostgreSQL.';
COMMENT ON COLUMN "compras_tributos_identidad_empresa"."tributos_roles_id" IS
    'Rol del catálogo local WinDev; sin FK PostgreSQL. Una percepción sólo admite un rol de clase PERCEPCION.';
