-- Orden de Pago directa (documento 14, sección 20). Sólo agrega: una tabla de permisos, columnas opcionales y restricciones; no modifica datos.

CREATE TABLE "compras_ordenes_pago_permisos" (
    "usuario_id" UUID NOT NULL,
    "confeccionar" BOOLEAN NOT NULL DEFAULT false,
    "ejecutar" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_ordenes_pago_permisos_pkey" PRIMARY KEY ("usuario_id")
);

-- Las órdenes se identifican por `estado`; un pago sin estado es un registro anterior y conserva su usuario entero.
ALTER TABLE "compras_pagos"
    ALTER COLUMN "usuario_id" DROP NOT NULL,
    ADD COLUMN "estado" VARCHAR(10),
    ADD COLUMN "tesoreria_id" INTEGER,
    ADD COLUMN "formulario_id" BIGINT,
    ADD COLUMN "punto_venta" INTEGER,
    ADD COLUMN "numero" INTEGER,
    ADD COLUMN "operador_usuario_id" UUID,
    ADD COLUMN "operacion_id" UUID,
    ADD COLUMN "anulacion_operacion_id" UUID,
    ADD COLUMN "anulacion_tipo" VARCHAR(20),
    ADD COLUMN "anulacion_fecha" DATE,
    ADD COLUMN "anulacion_usuario_id" UUID,
    ADD COLUMN "anulacion_motivo" VARCHAR(250),
    ADD COLUMN "anulado_at" TIMESTAMPTZ(6),
    ADD CONSTRAINT "compras_pagos_operador_check" CHECK ("usuario_id" IS NOT NULL OR "operador_usuario_id" IS NOT NULL),
    ADD CONSTRAINT "compras_pagos_orden_check" CHECK ("estado" IS NULL OR (
        "estado" IN ('EJECUTADA', 'ANULADA')
        AND num_nonnulls("tesoreria_id", "formulario_id", "punto_venta", "numero", "operador_usuario_id", "operacion_id") = 6
        AND "importe_total" > 0 AND "importe_total" <> 'NaN'::numeric AND "importe_total" = round("importe_total", 2)
        AND "saldo" = 0)),
    ADD CONSTRAINT "compras_pagos_anulacion_check" CHECK (
        num_nonnulls("anulacion_operacion_id", "anulacion_tipo", "anulacion_fecha", "anulacion_usuario_id", "anulacion_motivo", "anulado_at")
            = CASE WHEN "estado" = 'ANULADA' THEN 6 ELSE 0 END
        AND ("anulacion_tipo" IS NULL OR "anulacion_tipo" IN ('DEVOLUCION_RECIBIDA', 'REGISTRO_ERRONEO'))
        AND ("anulacion_fecha" IS NULL OR "anulacion_fecha" >= "fecha")),
    ADD CONSTRAINT "compras_pagos_tesoreria_id_fkey"
        FOREIGN KEY ("tesoreria_id") REFERENCES "compras_tesorerias"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    ADD CONSTRAINT "compras_pagos_formulario_id_fkey"
        FOREIGN KEY ("formulario_id") REFERENCES "compras_formularios"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    ADD CONSTRAINT "compras_pagos_operacion_id_fkey"
        FOREIGN KEY ("operacion_id") REFERENCES "compras_tesoreria_operaciones"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    ADD CONSTRAINT "compras_pagos_anulacion_operacion_id_fkey"
        FOREIGN KEY ("anulacion_operacion_id") REFERENCES "compras_tesoreria_operaciones"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE UNIQUE INDEX "uq_compras_pagos_numero" ON "compras_pagos"("formulario_id", "numero");
CREATE UNIQUE INDEX "uq_compras_pagos_operacion" ON "compras_pagos"("operacion_id");
CREATE UNIQUE INDEX "uq_compras_pagos_anulacion_operacion" ON "compras_pagos"("anulacion_operacion_id");

ALTER TABLE "compras_pagos_medios"
    ADD COLUMN "cuenta_id" INTEGER,
    ADD CONSTRAINT "compras_pagos_medios_cuenta_id_fkey"
        FOREIGN KEY ("cuenta_id") REFERENCES "compras_cuentas_financieras"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Una aplicación anulada se conserva con su fecha; la de un pago toma el operador de la orden.
ALTER TABLE "compras_cc_aplicaciones"
    ALTER COLUMN "usuario_id" DROP NOT NULL,
    ADD COLUMN "anulada_fecha" DATE,
    ADD CONSTRAINT "compras_cc_aplicaciones_usuario_check" CHECK ("usuario_id" IS NOT NULL OR "pago_id" IS NOT NULL);

-- El egreso de una orden y su inverso quedan vinculados al pago.
ALTER TABLE "compras_tesoreria_movimientos"
    ADD COLUMN "pago_id" INTEGER,
    ADD CONSTRAINT "compras_tesoreria_movimientos_pago_id_fkey"
        FOREIGN KEY ("pago_id") REFERENCES "compras_pagos"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE UNIQUE INDEX "uq_compras_tesoreria_movimientos_pago" ON "compras_tesoreria_movimientos"("pago_id", "clase");
