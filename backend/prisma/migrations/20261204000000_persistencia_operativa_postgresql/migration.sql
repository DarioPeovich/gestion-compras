-- Persistencia operativa en PostgreSQL (Etapa 1 de la consolidación; docs/01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md).
-- ADITIVA: sólo crea dos tablas, sus índices y restricciones nuevas. No altera, no borra ni actualiza ninguna tabla ni fila existente y no
-- inserta filas. La versión anterior del software ignora estas tablas.
--
-- Las restricciones garantizan INTEGRIDAD ESTRUCTURAL: tipo del JSON, identidad (UUID y documento), huella del PDF, coincidencia entre las columnas
-- relacionales y su valor en el JSON (IS NOT DISTINCT FROM: una clave ausente en el JSON NO satisface la restricción), textos no vacíos, estados del circuito operativo y orden de fechas. NO fijan valores literales de versiones de
-- contratos ni de familias (la semántica se valida en código). Las fechas son TIMESTAMPTZ(3) (milisegundos, la precisión de JavaScript), sin valor por
-- defecto: el servicio genera una única instancia Date por evento lógico. Eliminar el documento elimina en cascada su matching y sus ejecuciones.
--
-- Reversión (Prisma Migrate es de sólo avance; aplicar manualmente si fuera necesario):
--   DROP TABLE "compras_ejecuciones_economicas_operativas";
--   DROP TABLE "compras_documentos_matching_operativo";

-- CreateTable
CREATE TABLE "compras_documentos_matching_operativo" (
    "documento_id" UUID NOT NULL,
    "version_contrato" VARCHAR(80) NOT NULL,
    "pdf_sha256" CHAR(64) NOT NULL,
    "contenido_json" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "compras_documentos_matching_operativo_pkey" PRIMARY KEY ("documento_id"),
    CONSTRAINT "ck_matching_operativo_json_objeto" CHECK (jsonb_typeof("contenido_json") = 'object'),
    CONSTRAINT "ck_matching_operativo_documento_json" CHECK ("contenido_json" #>> '{documento,documentoId}' IS NOT DISTINCT FROM "documento_id"::text),
    CONSTRAINT "ck_matching_operativo_sha256_formato" CHECK ("pdf_sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "ck_matching_operativo_sha256_json" CHECK ("contenido_json" #>> '{documento,pdfSha256}' IS NOT DISTINCT FROM "pdf_sha256"),
    CONSTRAINT "ck_matching_operativo_version_json" CHECK ("contenido_json" ->> 'version' IS NOT DISTINCT FROM "version_contrato"),
    CONSTRAINT "ck_matching_operativo_version_no_vacia" CHECK (length(btrim("version_contrato")) > 0),
    CONSTRAINT "ck_matching_operativo_fechas" CHECK ("updated_at" >= "created_at")
);

-- CreateTable
CREATE TABLE "compras_ejecuciones_economicas_operativas" (
    "ejecucion_id" UUID NOT NULL,
    "documento_id" UUID NOT NULL,
    "version_registro" VARCHAR(80) NOT NULL,
    "familia" VARCHAR(80) NOT NULL,
    "estado" VARCHAR(20) NOT NULL,
    "pdf_sha256" CHAR(64) NOT NULL,
    "prompt_version" VARCHAR(120) NOT NULL,
    "esquema_version" VARCHAR(120) NOT NULL,
    "contenido_json" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "compras_ejecuciones_economicas_operativas_pkey" PRIMARY KEY ("ejecucion_id"),
    CONSTRAINT "ck_ejecuciones_operativas_json_objeto" CHECK (jsonb_typeof("contenido_json") = 'object'),
    CONSTRAINT "ck_ejecuciones_operativas_ejecucion_json" CHECK ("contenido_json" ->> 'ejecucionId' IS NOT DISTINCT FROM "ejecucion_id"::text),
    CONSTRAINT "ck_ejecuciones_operativas_documento_json" CHECK ("contenido_json" #>> '{documento,id}' IS NOT DISTINCT FROM "documento_id"::text),
    CONSTRAINT "ck_ejecuciones_operativas_sha256_formato" CHECK ("pdf_sha256" ~ '^[0-9a-f]{64}$'),
    -- La huella del PDF figura en el contrato vigente en dos propiedades que deben coincidir entre sí y con la columna:
    -- versiones.pdfSha256 (autoritativa para la selección e hidratación) y documento.pdf.sha256.
    CONSTRAINT "ck_ejecuciones_operativas_sha256_json" CHECK ("contenido_json" #>> '{versiones,pdfSha256}' IS NOT DISTINCT FROM "pdf_sha256"),
    CONSTRAINT "ck_ejecuciones_operativas_sha256_documento_json" CHECK ("contenido_json" #>> '{documento,pdf,sha256}' IS NOT DISTINCT FROM "pdf_sha256"),
    CONSTRAINT "ck_ejecuciones_operativas_version_json" CHECK ("contenido_json" ->> 'version' IS NOT DISTINCT FROM "version_registro"),
    CONSTRAINT "ck_ejecuciones_operativas_estado_json" CHECK ("contenido_json" ->> 'estado' IS NOT DISTINCT FROM "estado"),
    CONSTRAINT "ck_ejecuciones_operativas_prompt_json" CHECK ("contenido_json" #>> '{versiones,instrucciones}' IS NOT DISTINCT FROM "prompt_version"),
    CONSTRAINT "ck_ejecuciones_operativas_esquema_json" CHECK ("contenido_json" #>> '{versiones,esquema}' IS NOT DISTINCT FROM "esquema_version"),
    CONSTRAINT "ck_ejecuciones_operativas_textos_no_vacios" CHECK (
        length(btrim("version_registro")) > 0 AND length(btrim("familia")) > 0
        AND length(btrim("prompt_version")) > 0 AND length(btrim("esquema_version")) > 0
    ),
    CONSTRAINT "ck_ejecuciones_operativas_estado" CHECK ("estado" IN ('INICIADA', 'COMPLETADA', 'FALLIDA')),
    CONSTRAINT "ck_ejecuciones_operativas_fechas" CHECK ("updated_at" >= "created_at")
);

-- CreateIndex
CREATE INDEX "ix_ejecuciones_economicas_operativas_vigente" ON "compras_ejecuciones_economicas_operativas"("documento_id", "familia", "pdf_sha256", "estado", "created_at" DESC);

-- CreateIndex
CREATE INDEX "ix_ejecuciones_economicas_operativas_listado" ON "compras_ejecuciones_economicas_operativas"("documento_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "compras_documentos_matching_operativo" ADD CONSTRAINT "compras_documentos_matching_operativo_documento_fk" FOREIGN KEY ("documento_id") REFERENCES "compras_documentos"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "compras_ejecuciones_economicas_operativas" ADD CONSTRAINT "compras_ejecuciones_economicas_operativas_documento_fk" FOREIGN KEY ("documento_id") REFERENCES "compras_documentos"("id") ON DELETE CASCADE ON UPDATE RESTRICT;
