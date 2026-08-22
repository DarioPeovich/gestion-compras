CREATE TABLE "compras_documentos" (
    "id" UUID NOT NULL,
    "clase" VARCHAR(40) NOT NULL,
    "origen" VARCHAR(30) NOT NULL,
    "estado" VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE',
    "pdf_storage_key" VARCHAR(500) NOT NULL,
    "pdf_nombre_original" VARCHAR(255),
    "pdf_mime_type" VARCHAR(100) NOT NULL DEFAULT 'application/pdf',
    "pdf_size_bytes" BIGINT NOT NULL,
    "pdf_sha256" CHAR(64) NOT NULL,
    "pdf_page_count" INTEGER NOT NULL,
    "proveedor_id" INTEGER,
    "datos_json" JSONB,
    "json_schema_version" VARCHAR(50),
    "ocr_fecha" TIMESTAMPTZ(6),
    "ocr_proveedor" VARCHAR(100),
    "ocr_modelo" VARCHAR(150),
    "json_updated_at" TIMESTAMPTZ(6),
    "creado_por_usuario_id" UUID NOT NULL,
    "ocr_por_usuario_id" UUID,
    "json_updated_by_usuario_id" UUID,
    "procesado_por_usuario_id" UUID,
    "comprobante_id" INTEGER,
    "remito_id" INTEGER,
    "procesado_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_documentos_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "compras_documentos_clase_check"
        CHECK ("clase" = 'COMPROBANTE_COMPRAS'),
    CONSTRAINT "compras_documentos_origen_check"
        CHECK ("origen" IN ('CAPTURA_MOVIL', 'PDF_SUBIDO')),
    CONSTRAINT "compras_documentos_estado_check"
        CHECK ("estado" IN ('PENDIENTE', 'PROCESADO')),
    CONSTRAINT "compras_documentos_estado_resultado_check"
        CHECK (
            (
                "estado" = 'PENDIENTE'
                AND "comprobante_id" IS NULL
                AND "remito_id" IS NULL
                AND "procesado_at" IS NULL
                AND "procesado_por_usuario_id" IS NULL
            )
            OR
            (
                "estado" = 'PROCESADO'
                AND num_nonnulls("comprobante_id", "remito_id") = 1
                AND "procesado_at" IS NOT NULL
                AND "procesado_por_usuario_id" IS NOT NULL
                AND "proveedor_id" IS NOT NULL
            )
        ),
    CONSTRAINT "compras_documentos_pdf_mime_check"
        CHECK ("pdf_mime_type" = 'application/pdf'),
    CONSTRAINT "compras_documentos_pdf_size_check"
        CHECK ("pdf_size_bytes" > 0),
    CONSTRAINT "compras_documentos_pdf_pages_check"
        CHECK ("pdf_page_count" > 0),
    CONSTRAINT "compras_documentos_pdf_sha256_check"
        CHECK ("pdf_sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "compras_documentos_storage_key_check"
        CHECK (
            "pdf_storage_key" = btrim("pdf_storage_key")
            AND "pdf_storage_key" <> ''
            AND left("pdf_storage_key", 1) <> '/'
            AND position(chr(92) IN "pdf_storage_key") = 0
            AND "pdf_storage_key" !~ '(^|/)\.\.(/|$)'
            AND "pdf_storage_key" !~ '^[A-Za-z][A-Za-z0-9+.-]*://'
        ),
    CONSTRAINT "compras_documentos_pdf_nombre_origen_check"
        CHECK (
            (
                "origen" = 'PDF_SUBIDO'
                AND "pdf_nombre_original" IS NOT NULL
                AND btrim("pdf_nombre_original") <> ''
            )
            OR
            (
                "origen" = 'CAPTURA_MOVIL'
                AND "pdf_nombre_original" IS NULL
            )
        ),
    CONSTRAINT "compras_documentos_json_check"
        CHECK (
            "datos_json" IS NULL
            OR (
                jsonb_typeof("datos_json") = 'object'
                AND "json_schema_version" IS NOT NULL
                AND btrim("json_schema_version") <> ''
                AND "json_updated_at" IS NOT NULL
                AND "json_updated_by_usuario_id" IS NOT NULL
            )
        ),
    CONSTRAINT "compras_documentos_json_schema_check"
        CHECK (
            "json_schema_version" IS NULL
            OR btrim("json_schema_version") <> ''
        ),
    CONSTRAINT "compras_documentos_ocr_proveedor_check"
        CHECK ("ocr_proveedor" IS NULL OR btrim("ocr_proveedor") <> ''),
    CONSTRAINT "compras_documentos_ocr_modelo_check"
        CHECK ("ocr_modelo" IS NULL OR btrim("ocr_modelo") <> ''),
    CONSTRAINT "uq_compras_documentos_comprobante" UNIQUE ("comprobante_id"),
    CONSTRAINT "uq_compras_documentos_remito" UNIQUE ("remito_id")
);

CREATE TABLE "compras_articulos_mapeo_codigo_proveedor" (
    "id" BIGSERIAL NOT NULL,
    "proveedor_id" INTEGER NOT NULL,
    "codigo_proveedor" VARCHAR(100) NOT NULL,
    "codigo_normalizado" VARCHAR(100) NOT NULL,
    "hfsql_articulos_id" INTEGER NOT NULL,
    "creado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmado_por" UUID NOT NULL,

    CONSTRAINT "compras_articulos_mapeo_codigo_proveedor_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "compras_map_codigo_original_check"
        CHECK (btrim("codigo_proveedor") <> ''),
    CONSTRAINT "compras_map_codigo_normalizado_check"
        CHECK (btrim("codigo_normalizado") <> ''),
    CONSTRAINT "compras_map_codigo_articulo_check"
        CHECK ("hfsql_articulos_id" > 0)
);

CREATE TABLE "compras_articulos_mapeo_descripcion_proveedor" (
    "id" BIGSERIAL NOT NULL,
    "proveedor_id" INTEGER NOT NULL,
    "descripcion_proveedor" VARCHAR(500) NOT NULL,
    "descripcion_normalizada" VARCHAR(500) NOT NULL,
    "hfsql_articulos_id" INTEGER NOT NULL,
    "creado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmado_por" UUID NOT NULL,

    CONSTRAINT "compras_articulos_mapeo_descripcion_proveedor_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "compras_map_descripcion_original_check"
        CHECK (btrim("descripcion_proveedor") <> ''),
    CONSTRAINT "compras_map_descripcion_normalizada_check"
        CHECK (btrim("descripcion_normalizada") <> ''),
    CONSTRAINT "compras_map_descripcion_articulo_check"
        CHECK ("hfsql_articulos_id" > 0)
);

ALTER TABLE "compras_documentos"
    ADD CONSTRAINT "compras_documentos_proveedor_fk"
    FOREIGN KEY ("proveedor_id") REFERENCES "compras_proveedores"("id")
    ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "compras_documentos"
    ADD CONSTRAINT "compras_documentos_comprobante_fk"
    FOREIGN KEY ("comprobante_id") REFERENCES "compras_comprobantes"("id")
    ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "compras_documentos"
    ADD CONSTRAINT "compras_documentos_remito_fk"
    FOREIGN KEY ("remito_id") REFERENCES "compras_remitos"("id")
    ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "compras_articulos_mapeo_codigo_proveedor"
    ADD CONSTRAINT "compras_map_codigo_proveedor_fk"
    FOREIGN KEY ("proveedor_id") REFERENCES "compras_proveedores"("id")
    ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "compras_articulos_mapeo_descripcion_proveedor"
    ADD CONSTRAINT "compras_map_descripcion_proveedor_fk"
    FOREIGN KEY ("proveedor_id") REFERENCES "compras_proveedores"("id")
    ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE INDEX "ix_compras_documentos_estado_created"
    ON "compras_documentos"("estado", "created_at" DESC);

CREATE INDEX "ix_compras_documentos_proveedor"
    ON "compras_documentos"("proveedor_id");

CREATE INDEX "ix_compras_documentos_created"
    ON "compras_documentos"("created_at");

CREATE INDEX "ix_compras_documentos_sha256"
    ON "compras_documentos"("pdf_sha256");

CREATE UNIQUE INDEX "uq_art_map_codigo_prov_clave"
    ON "compras_articulos_mapeo_codigo_proveedor"("proveedor_id", "codigo_normalizado");

CREATE INDEX "ix_art_map_codigo_hfsql"
    ON "compras_articulos_mapeo_codigo_proveedor"("hfsql_articulos_id");

CREATE UNIQUE INDEX "uq_art_map_descrip_prov_clave"
    ON "compras_articulos_mapeo_descripcion_proveedor"("proveedor_id", "descripcion_normalizada");

CREATE INDEX "ix_art_map_descrip_hfsql"
    ON "compras_articulos_mapeo_descripcion_proveedor"("hfsql_articulos_id");

COMMENT ON COLUMN "compras_documentos"."pdf_storage_key" IS
    'Clave lógica relativa administrada por backend; no es path físico ni URL pública.';

COMMENT ON COLUMN "compras_documentos"."creado_por_usuario_id" IS
    'UUID externo de SES_GLOBAL obtenido de req.auth; sin FK cross-database.';

COMMENT ON COLUMN "compras_documentos"."procesado_por_usuario_id" IS
    'UUID externo de SES_GLOBAL que confirmó el resultado operativo.';

COMMENT ON COLUMN "compras_articulos_mapeo_codigo_proveedor"."confirmado_por" IS
    'UUID externo de SES_GLOBAL del usuario que confirmó la asociación.';

COMMENT ON COLUMN "compras_articulos_mapeo_descripcion_proveedor"."confirmado_por" IS
    'UUID externo de SES_GLOBAL del usuario que confirmó la asociación.';
