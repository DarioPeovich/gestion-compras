-- CreateTable
CREATE TABLE "compras_articulos_cache" (
    "hfsql_articulos_id" INTEGER NOT NULL,
    "descripcion" VARCHAR(150) NOT NULL,
    "precio_costo" DECIMAL(19,6),
    "utilidad_lista_1" DECIMAL(6,2),
    "utilidad_lista_2" DECIMAL(6,2),
    "utilidad_lista_3" DECIMAL(6,2),
    "utilidad_lista_4" DECIMAL(6,2),
    "utilidad_lista_5" DECIMAL(6,2),
    "alicuota_iva" DECIMAL(5,2),
    "imp_interno_tipo" INTEGER,
    "imp_interno_alicuota" DECIMAL(6,2),
    "imp_interno_monto" DECIMAL(19,6),
    "imp_transf_comb" DECIMAL(19,6),
    "imp_dioxido_carbono" DECIMAL(19,6),
    "updated_at_hfsql" TIMESTAMP(6) NOT NULL,
    "extra" JSONB,
    "synced_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cod_barras" VARCHAR(20),

    CONSTRAINT "compras_articulos_cache_pkey" PRIMARY KEY ("hfsql_articulos_id")
);

-- CreateTable
CREATE TABLE "compras_comprobantes_tipo" (
    "id" SERIAL NOT NULL,
    "descripcion" VARCHAR(50) NOT NULL,
    "descrip_abrev" VARCHAR(10) NOT NULL,
    "letra" CHAR(1),
    "produce" CHAR(1),
    "factor" SMALLINT NOT NULL DEFAULT 1,
    "cbte_fiscal" BOOLEAN NOT NULL DEFAULT false,
    "hfsql_comprobante_tipo_id" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_comprobantes_tipo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compras_proveedores" (
    "id" SERIAL NOT NULL,
    "hfsql_proveedores_id" INTEGER,
    "razon_social" VARCHAR(150) NOT NULL,
    "cuit" VARCHAR(20),
    "condicion_pago" VARCHAR(50),
    "dias_pago" INTEGER DEFAULT 0,
    "email" VARCHAR(100),
    "telefono" VARCHAR(30),
    "direccion" VARCHAR(200),
    "contactos" JSONB,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "updated_at_hfsql" TIMESTAMP(6),
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_proveedores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compras_comprobantes" (
    "id" SERIAL NOT NULL,
    "proveedor_id" INTEGER NOT NULL,
    "comprobante_tipo_id" INTEGER NOT NULL,
    "punto_venta" SMALLINT NOT NULL,
    "numero_comprobante" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "fecha_vto" DATE,
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "saldo" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "estado" VARCHAR(20) NOT NULL DEFAULT 'CONFIRMADO',
    "fecha_actualizacion_stock" TIMESTAMPTZ(6),
    "observaciones" TEXT,
    "usuario_id" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "periodo_fiscal" VARCHAR(7),
    "operacion_id" UUID,
    "estado_integracion" VARCHAR(20) NOT NULL DEFAULT 'NO_REQUIERE',

    CONSTRAINT "compras_comprobantes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compras_comprobantes_detalle" (
    "id" SERIAL NOT NULL,
    "comprobante_id" INTEGER NOT NULL,
    "hfsql_articulos_id" INTEGER,
    "articulo_codigo" VARCHAR(50),
    "articulo_descrip" VARCHAR(200) NOT NULL,
    "cantidad" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "precio_costo" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "importe_linea" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "alicuota_iva" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "importe_iva" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "importe_icl" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "importe_idc" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "importe_imp_interno" DECIMAL(14,2) NOT NULL DEFAULT 0,

    CONSTRAINT "compras_comprobantes_detalle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compras_comprobantes_iva_detalle" (
    "id" SERIAL NOT NULL,
    "comprobante_id" INTEGER NOT NULL,
    "iva_tipo_id" INTEGER NOT NULL,
    "base_imponible" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "importe_iva" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "alicuota" DECIMAL(5,2) NOT NULL DEFAULT 0,

    CONSTRAINT "compras_comprobantes_iva_detalle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compras_comprobantes_tributos_detalle" (
    "id" SERIAL NOT NULL,
    "comprobante_id" INTEGER NOT NULL,
    "tributo_id" INTEGER NOT NULL,
    "base_imponible" DECIMAL(14,2),
    "importe" DECIMAL(14,2) NOT NULL DEFAULT 0,

    CONSTRAINT "compras_comprobantes_tributos_detalle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compras_remitos" (
    "id" SERIAL NOT NULL,
    "proveedor_id" INTEGER NOT NULL,
    "orden_compra_id" INTEGER,
    "fecha" DATE NOT NULL DEFAULT CURRENT_DATE,
    "deposito_id" INTEGER NOT NULL,
    "estado" VARCHAR(20) NOT NULL DEFAULT 'CONFIRMADO',
    "stock_actualizado" BOOLEAN NOT NULL DEFAULT false,
    "observaciones" TEXT,
    "usuario_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "punto_venta" INTEGER NOT NULL,
    "numero_remito" INTEGER NOT NULL,
    "operacion_id" UUID,

    CONSTRAINT "compras_remitos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compras_remitos_detalle" (
    "id" SERIAL NOT NULL,
    "remito_id" INTEGER NOT NULL,
    "hfsql_articulos_id" INTEGER NOT NULL,
    "articulo_codigo" VARCHAR(20) NOT NULL,
    "articulo_descrip" VARCHAR(100) NOT NULL,
    "cantidad" DECIMAL(14,3) NOT NULL,
    "precio_costo" DECIMAL(19,6),
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_remitos_detalle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compras_remitos_asociados" (
    "id" SERIAL NOT NULL,
    "comprobante_id" INTEGER NOT NULL,
    "remito_id" INTEGER NOT NULL,

    CONSTRAINT "compras_remitos_asociados_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compras_cc_movimientos" (
    "id" SERIAL NOT NULL,
    "proveedor_id" INTEGER NOT NULL,
    "comprobante_id" INTEGER,
    "pago_id" INTEGER,
    "fecha" DATE NOT NULL,
    "debito" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "credito" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "saldo_acumulado" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "descripcion" VARCHAR(200),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_cc_movimientos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compras_cc_aplicaciones" (
    "id" SERIAL NOT NULL,
    "proveedor_id" INTEGER NOT NULL,
    "pago_id" INTEGER,
    "nota_credito_id" INTEGER,
    "factura_id" INTEGER,
    "nota_debito_id" INTEGER,
    "importe" DECIMAL(19,6) NOT NULL,
    "fecha" DATE NOT NULL DEFAULT CURRENT_DATE,
    "usuario_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_cc_aplicaciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compras_pagos" (
    "id" SERIAL NOT NULL,
    "proveedor_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL DEFAULT CURRENT_DATE,
    "importe_total" DECIMAL(19,6) NOT NULL,
    "saldo" DECIMAL(19,6) NOT NULL DEFAULT 0,
    "observaciones" TEXT,
    "usuario_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_pagos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compras_pagos_medios" (
    "id" SERIAL NOT NULL,
    "pago_id" INTEGER NOT NULL,
    "medio" VARCHAR(20) NOT NULL,
    "importe" DECIMAL(19,6) NOT NULL,
    "referencia" VARCHAR(100),
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_pagos_medios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compras_ordenes_compra" (
    "id" SERIAL NOT NULL,
    "proveedor_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL DEFAULT CURRENT_DATE,
    "fecha_entrega" DATE,
    "estado" VARCHAR(20) NOT NULL DEFAULT 'BORRADOR',
    "observaciones" TEXT,
    "usuario_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_ordenes_compra_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compras_ordenes_compra_detalle" (
    "id" SERIAL NOT NULL,
    "orden_compra_id" INTEGER NOT NULL,
    "hfsql_articulos_id" INTEGER NOT NULL,
    "articulo_codigo" VARCHAR(20) NOT NULL,
    "articulo_descrip" VARCHAR(100) NOT NULL,
    "cantidad" DECIMAL(14,3) NOT NULL,
    "precio_unitario" DECIMAL(19,6),
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_ordenes_compra_detalle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compras_sync_status" (
    "proceso" VARCHAR(50) NOT NULL,
    "estado" VARCHAR(20) NOT NULL DEFAULT 'pendiente',
    "cursor_actual" VARCHAR(50),
    "total_estimado" INTEGER,
    "registros_procesados" INTEGER NOT NULL DEFAULT 0,
    "iniciado_en" TIMESTAMP(6),
    "actualizado_en" TIMESTAMP(6),
    "finalizado_en" TIMESTAMP(6),
    "ultimo_error" TEXT,

    CONSTRAINT "compras_sync_status_pkey" PRIMARY KEY ("proceso")
);

-- CreateTable
CREATE TABLE "compras_formularios" (
    "id" BIGINT GENERATED BY DEFAULT AS IDENTITY,
    "puesto_emision_id" INTEGER NOT NULL,
    "comprobante_tipo_id" INTEGER NOT NULL,
    "prefijo_nro" INTEGER NOT NULL,
    "ultimo_numero" BIGINT NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_formularios_pk" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_compras_articulos_cache_cod_barras" ON "compras_articulos_cache"("cod_barras");

-- CreateIndex
CREATE INDEX "idx_compras_articulos_cache_descrip" ON "compras_articulos_cache"("descripcion");

-- CreateIndex
CREATE INDEX "idx_compras_articulos_cache_updated" ON "compras_articulos_cache"("updated_at_hfsql");

-- Preserve the named UNIQUE constraint used by compras_dev.
ALTER TABLE "compras_proveedores"
    ADD CONSTRAINT "compras_proveedores_hfsql_proveedores_id_key"
    UNIQUE ("hfsql_proveedores_id");

-- CreateIndex
CREATE INDEX "idx_compras_proveedores_activo" ON "compras_proveedores"("activo");

-- CreateIndex
CREATE INDEX "idx_compras_proveedores_cuit" ON "compras_proveedores"("cuit");

-- CreateIndex
CREATE INDEX "idx_compras_proveedores_hfsql" ON "compras_proveedores"("hfsql_proveedores_id");

-- CreateIndex
CREATE UNIQUE INDEX "compras_comprobantes_operacion_id_key" ON "compras_comprobantes"("operacion_id");

-- CreateIndex
CREATE INDEX "ix_comprobantes_proveedor" ON "compras_comprobantes"("proveedor_id");

-- CreateIndex
CREATE INDEX "ix_comprobantes_fecha" ON "compras_comprobantes"("fecha");

-- CreateIndex
CREATE INDEX "ix_comprobantes_estado" ON "compras_comprobantes"("estado");

-- CreateIndex
CREATE UNIQUE INDEX "uix_comprobantes_fiscal" ON "compras_comprobantes"("proveedor_id", "comprobante_tipo_id", "punto_venta", "numero_comprobante");

-- CreateIndex
CREATE INDEX "ix_cbte_detalle_comprobante" ON "compras_comprobantes_detalle"("comprobante_id");

-- CreateIndex
CREATE INDEX "ix_iva_detalle_comprobante" ON "compras_comprobantes_iva_detalle"("comprobante_id");

-- CreateIndex
CREATE INDEX "ix_tributos_detalle_comprobante" ON "compras_comprobantes_tributos_detalle"("comprobante_id");

-- Preserve the named UNIQUE constraint used by compras_dev.
ALTER TABLE "compras_remitos"
    ADD CONSTRAINT "compras_remitos_operacion_id_key"
    UNIQUE ("operacion_id");

-- CreateIndex
CREATE INDEX "idx_compras_remitos_estado" ON "compras_remitos"("estado");

-- CreateIndex
CREATE INDEX "idx_compras_remitos_fecha" ON "compras_remitos"("fecha");

-- CreateIndex
CREATE INDEX "idx_compras_remitos_proveedor" ON "compras_remitos"("proveedor_id");

-- Preserve the named UNIQUE constraint used by compras_dev.
ALTER TABLE "compras_remitos"
    ADD CONSTRAINT "uq_compras_remitos_numeracion"
    UNIQUE ("proveedor_id", "punto_venta", "numero_remito");

-- CreateIndex
CREATE INDEX "idx_compras_remitos_detalle_remito" ON "compras_remitos_detalle"("remito_id");

-- CreateIndex
CREATE INDEX "ix_remitos_asoc_comprobante" ON "compras_remitos_asociados"("comprobante_id");

-- CreateIndex
CREATE INDEX "ix_remitos_asoc_remito" ON "compras_remitos_asociados"("remito_id");

-- CreateIndex
CREATE UNIQUE INDEX "uix_remitos_asoc" ON "compras_remitos_asociados"("comprobante_id", "remito_id");

-- CreateIndex
CREATE INDEX "ix_cc_mov_proveedor" ON "compras_cc_movimientos"("proveedor_id");

-- CreateIndex
CREATE INDEX "ix_cc_mov_fecha" ON "compras_cc_movimientos"("fecha");

-- CreateIndex
CREATE INDEX "idx_compras_cc_aplic_proveedor" ON "compras_cc_aplicaciones"("proveedor_id");

-- CreateIndex
CREATE INDEX "idx_compras_cc_aplic_pago" ON "compras_cc_aplicaciones"("pago_id");

-- CreateIndex
CREATE INDEX "idx_compras_cc_aplic_factura" ON "compras_cc_aplicaciones"("factura_id");

-- CreateIndex
CREATE INDEX "idx_compras_cc_aplic_nota_credito" ON "compras_cc_aplicaciones"("nota_credito_id");

-- CreateIndex
CREATE INDEX "idx_compras_cc_aplic_nota_debito" ON "compras_cc_aplicaciones"("nota_debito_id");

-- CreateIndex
CREATE INDEX "idx_compras_pagos_fecha" ON "compras_pagos"("fecha");

-- CreateIndex
CREATE INDEX "idx_compras_pagos_proveedor" ON "compras_pagos"("proveedor_id");

-- CreateIndex
CREATE INDEX "idx_compras_pagos_saldo" ON "compras_pagos"("saldo");

-- CreateIndex
CREATE INDEX "idx_compras_pagos_medios_pago" ON "compras_pagos_medios"("pago_id");

-- CreateIndex
CREATE INDEX "idx_compras_oc_estado" ON "compras_ordenes_compra"("estado");

-- CreateIndex
CREATE INDEX "idx_compras_oc_proveedor" ON "compras_ordenes_compra"("proveedor_id");

-- CreateIndex
CREATE INDEX "idx_compras_ocd_orden" ON "compras_ordenes_compra_detalle"("orden_compra_id");

-- Preserve the named UNIQUE constraint used by compras_dev.
ALTER TABLE "compras_formularios"
    ADD CONSTRAINT "compras_formularios_puesto_tipo_uk"
    UNIQUE ("puesto_emision_id", "comprobante_tipo_id");

-- AddForeignKey
ALTER TABLE "compras_comprobantes" ADD CONSTRAINT "compras_comprobantes_comprobante_tipo_id_fkey" FOREIGN KEY ("comprobante_tipo_id") REFERENCES "compras_comprobantes_tipo"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_comprobantes" ADD CONSTRAINT "compras_comprobantes_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "compras_proveedores"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_comprobantes_detalle" ADD CONSTRAINT "compras_comprobantes_detalle_comprobante_id_fkey" FOREIGN KEY ("comprobante_id") REFERENCES "compras_comprobantes"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_comprobantes_iva_detalle" ADD CONSTRAINT "compras_comprobantes_iva_detalle_comprobante_id_fkey" FOREIGN KEY ("comprobante_id") REFERENCES "compras_comprobantes"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_comprobantes_tributos_detalle" ADD CONSTRAINT "compras_comprobantes_tributos_detalle_comprobante_id_fkey" FOREIGN KEY ("comprobante_id") REFERENCES "compras_comprobantes"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_remitos" ADD CONSTRAINT "compras_remitos_orden_compra_id_fkey" FOREIGN KEY ("orden_compra_id") REFERENCES "compras_ordenes_compra"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_remitos" ADD CONSTRAINT "compras_remitos_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "compras_proveedores"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_remitos_detalle" ADD CONSTRAINT "compras_remitos_detalle_remito_id_fkey" FOREIGN KEY ("remito_id") REFERENCES "compras_remitos"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_remitos_asociados" ADD CONSTRAINT "compras_remitos_asociados_comprobante_id_fkey" FOREIGN KEY ("comprobante_id") REFERENCES "compras_comprobantes"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_remitos_asociados" ADD CONSTRAINT "compras_remitos_asociados_remito_id_fkey" FOREIGN KEY ("remito_id") REFERENCES "compras_remitos"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_cc_movimientos" ADD CONSTRAINT "compras_cc_movimientos_comprobante_id_fkey" FOREIGN KEY ("comprobante_id") REFERENCES "compras_comprobantes"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_cc_movimientos" ADD CONSTRAINT "compras_cc_movimientos_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "compras_pagos"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_cc_movimientos" ADD CONSTRAINT "compras_cc_movimientos_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "compras_proveedores"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_cc_aplicaciones" ADD CONSTRAINT "compras_cc_aplicaciones_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "compras_pagos"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_cc_aplicaciones" ADD CONSTRAINT "compras_cc_aplicaciones_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "compras_proveedores"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_pagos" ADD CONSTRAINT "compras_pagos_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "compras_proveedores"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_pagos_medios" ADD CONSTRAINT "compras_pagos_medios_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "compras_pagos"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_ordenes_compra" ADD CONSTRAINT "compras_ordenes_compra_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "compras_proveedores"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_ordenes_compra_detalle" ADD CONSTRAINT "compras_ordenes_compra_detalle_orden_compra_id_fkey" FOREIGN KEY ("orden_compra_id") REFERENCES "compras_ordenes_compra"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "compras_formularios" ADD CONSTRAINT "compras_formularios_tipo_fk" FOREIGN KEY ("comprobante_tipo_id") REFERENCES "compras_comprobantes_tipo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- PostgreSQL objects that Prisma Schema 5.22.0 cannot represent.
ALTER TABLE "compras_cc_movimientos"
    ADD CONSTRAINT "chk_cc_mov_origen"
    CHECK ("comprobante_id" IS NOT NULL OR "pago_id" IS NOT NULL);

ALTER TABLE "compras_comprobantes"
    ADD CONSTRAINT "compras_comprobantes_estado_integracion_check"
    CHECK ("estado_integracion" IN ('NO_REQUIERE', 'PENDIENTE', 'APLICADA'));

ALTER TABLE "compras_formularios"
    ADD CONSTRAINT "compras_formularios_puesto_emision_ck"
        CHECK ("puesto_emision_id" > 0),
    ADD CONSTRAINT "compras_formularios_prefijo_ck"
        CHECK ("prefijo_nro" BETWEEN 1 AND 99999),
    ADD CONSTRAINT "compras_formularios_ultimo_numero_ck"
        CHECK ("ultimo_numero" >= 0);

CREATE INDEX "ix_cbte_detalle_articulo"
    ON "compras_comprobantes_detalle"("hfsql_articulos_id")
    WHERE "hfsql_articulos_id" IS NOT NULL AND "hfsql_articulos_id" <> -99;

CREATE INDEX "ix_cc_mov_comprobante"
    ON "compras_cc_movimientos"("comprobante_id")
    WHERE "comprobante_id" IS NOT NULL;

CREATE INDEX "ix_cc_mov_pago"
    ON "compras_cc_movimientos"("pago_id")
    WHERE "pago_id" IS NOT NULL;

CREATE OR REPLACE FUNCTION public.compras_formularios_set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_compras_formularios_updated_at
BEFORE UPDATE ON public.compras_formularios
FOR EACH ROW
EXECUTE FUNCTION public.compras_formularios_set_updated_at();

-- Current technical and functional comments from compras_dev.
COMMENT ON COLUMN "compras_comprobantes"."periodo_fiscal" IS
    'Período fiscal de imputación en formato MM/YYYY. Obligatorio para comprobantes fiscales. Puede diferir de la fecha de emisión en facturas retrasadas.';
COMMENT ON COLUMN "compras_comprobantes"."operacion_id" IS
    'UUID de la operación idempotente utilizada para la integración con la API WinDev.';
COMMENT ON COLUMN "compras_comprobantes"."estado_integracion" IS
    'Estado transaccional de WinDev: NO_REQUIERE, PENDIENTE o APLICADA. ERROR no se persiste porque provoca rollback.';
COMMENT ON COLUMN "compras_comprobantes_tipo"."factor" IS
    '+1 = genera/aumenta deuda (Factura, ND, Remito). -1 = reduce deuda (NC, OrdPago).';
COMMENT ON COLUMN "compras_comprobantes_tipo"."hfsql_comprobante_tipo_id" IS
    'ID del registro equivalente en comprobantesTipo.fic de HFSQL (gestionVentas). Usado por WinDev al grabar StockMov para obtener el Factor correcto.';
COMMENT ON TABLE "compras_formularios" IS
    'Numeradores internos por puesto de emisión y tipo de comprobante.';
COMMENT ON COLUMN "compras_formularios"."puesto_emision_id" IS
    'Identificador lógico del puesto de emisión. La relación física se agregará cuando exista el maestro correspondiente en PostgreSQL.';
COMMENT ON COLUMN "compras_formularios"."comprobante_tipo_id" IS
    'Tipo documental al que pertenece el numerador.';
COMMENT ON COLUMN "compras_formularios"."prefijo_nro" IS
    'Prefijo visible del formulario. No debe inferirse a partir del puesto de emisión.';
COMMENT ON COLUMN "compras_formularios"."ultimo_numero" IS
    'Último número confirmado. El siguiente se asigna transaccionalmente como ultimo_numero + 1.';
COMMENT ON COLUMN "compras_formularios"."activo" IS
    'Permite deshabilitar el formulario sin eliminar su historial de numeración.';
COMMENT ON COLUMN "compras_remitos"."punto_venta" IS
    'Punto de venta informado en el remito del proveedor.';
COMMENT ON COLUMN "compras_remitos"."numero_remito" IS
    'Número del remito dentro del punto de venta.';
COMMENT ON CONSTRAINT "uq_compras_remitos_numeracion" ON "compras_remitos" IS
    'Impide duplicar un remito para el mismo proveedor, punto de venta y número.';

-- Universal document types required by every company database.
INSERT INTO "compras_comprobantes_tipo"
    ("id", "descripcion", "descrip_abrev", "letra", "produce", "factor", "cbte_fiscal", "hfsql_comprobante_tipo_id")
VALUES
    (1,  'Factura Compra A',  'FacCmp_A',  'A', 'D',  1,  true,  41),
    (2,  'Factura Compra B',  'FacCmp_B',  'B', 'D',  1,  true,  42),
    (3,  'Factura Compra C',  'FacCmp_C',  'C', 'D',  1,  true,  43),
    (4,  'NC Compra A',       'NCCmp_A',   'A', 'C', -1,  true,  44),
    (5,  'NC Compra B',       'NCCmp_B',   'B', 'C', -1,  true,  45),
    (6,  'NC Compra C',       'NCCmp_C',   'C', 'C', -1,  true,  46),
    (7,  'ND Compra A',       'NDCmp_A',   'A', 'D',  1,  true,  47),
    (8,  'ND Compra B',       'NDCmp_B',   'B', 'D',  1,  true,  48),
    (9,  'ND Compra C',       'NDCmp_C',   'C', 'D',  1,  true,  49),
    (10, 'Remito Compra',     'RtoCmp',    'X', 'N',  1,  false, 50),
    (11, 'ND Interna Compra', 'NDInt_Cmp', 'X', 'D',  1,  false, 51),
    (12, 'NC Interna Compra', 'NCInt_Cmp', 'X', 'C', -1,  false, 52),
    (13, 'Orden de Pago',     'OrdPago',   'X', 'C', -1,  false, 53);

SELECT setval(
    pg_get_serial_sequence('public.compras_comprobantes_tipo', 'id'),
    13,
    true
);
