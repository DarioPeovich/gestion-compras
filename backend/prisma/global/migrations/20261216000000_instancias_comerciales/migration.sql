-- Instancias comerciales A y B (documento 10, sección 20.8). Cambio compatible con el código anterior: la columna nueva tiene valor por defecto.
-- Los registros son permanentes: sus roles son intercambiables y no dependen del servicio Docker. version y version_aprobada quedan para la etapa de distribución.
CREATE TABLE "ses_instancias" (
    "id" VARCHAR(1) NOT NULL,
    "rol" VARCHAR(10) NOT NULL,
    "version" VARCHAR(100),
    "version_aprobada" VARCHAR(100),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ses_instancias_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ck_ses_instancias_id" CHECK ("id" IN ('A', 'B')),
    CONSTRAINT "ck_ses_instancias_rol" CHECK ("rol" IN ('ESTABLE', 'PILOTO'))
);

INSERT INTO "ses_instancias" ("id", "rol") VALUES ('A', 'ESTABLE'), ('B', 'PILOTO');

-- Todas las empresas existentes quedan asignadas a A.
ALTER TABLE "ses_empresas" ADD COLUMN "instancia_id" VARCHAR(1) NOT NULL DEFAULT 'A';
ALTER TABLE "ses_empresas" ADD CONSTRAINT "fk_ses_empresas_instancia" FOREIGN KEY ("instancia_id") REFERENCES "ses_instancias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE INDEX "ix_ses_empresas_instancia" ON "ses_empresas"("instancia_id");
