-- Anticipos a proveedores (documento 14, sección 21). Sólo agrega columnas y restricciones; los pagos existentes quedan como no anticipos.

-- El pago directo sigue con saldo cero; el anticipo conserva su disponible entre cero y el importe, y queda en cero al anularse.
ALTER TABLE "compras_pagos"
    ADD COLUMN "es_anticipo" BOOLEAN NOT NULL DEFAULT false,
    DROP CONSTRAINT "compras_pagos_orden_check",
    ADD CONSTRAINT "compras_pagos_orden_check" CHECK (("estado" IS NULL AND NOT "es_anticipo") OR (
        "estado" IS NOT NULL AND "estado" IN ('EJECUTADA', 'ANULADA')
        AND num_nonnulls("tesoreria_id", "formulario_id", "punto_venta", "numero", "operador_usuario_id", "operacion_id") = 6
        AND "importe_total" > 0 AND "importe_total" <> 'NaN'::numeric AND "importe_total" = round("importe_total", 2)
        AND CASE WHEN "es_anticipo" AND "estado" = 'EJECUTADA' THEN "saldo" >= 0 AND "saldo" <= "importe_total" ELSE "saldo" = 0 END));

-- Cada aplicación de un anticipo registra quién la hizo y su identidad; revertirla la deja sin efecto (anulada_fecha) sin borrarla.
ALTER TABLE "compras_cc_aplicaciones"
    ADD COLUMN "operador_usuario_id" UUID,
    ADD COLUMN "operacion_id" UUID,
    ADD COLUMN "anulada_usuario_id" UUID,
    ADD COLUMN "anulada_motivo" VARCHAR(250),
    ADD COLUMN "anulacion_operacion_id" UUID,
    ADD CONSTRAINT "compras_cc_aplicaciones_operacion_check" CHECK (num_nonnulls("operador_usuario_id", "operacion_id") IN (0, 2)),
    ADD CONSTRAINT "compras_cc_aplicaciones_reversion_check" CHECK (
        (num_nonnulls("anulada_usuario_id", "anulada_motivo", "anulacion_operacion_id") = 0 AND ("operacion_id" IS NULL OR "anulada_fecha" IS NULL))
        OR (num_nonnulls("anulada_usuario_id", "anulada_motivo", "anulacion_operacion_id", "anulada_fecha") = 4 AND "anulada_fecha" >= "fecha")),
    ADD CONSTRAINT "compras_cc_aplicaciones_operacion_id_fkey"
        FOREIGN KEY ("operacion_id") REFERENCES "compras_tesoreria_operaciones"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    ADD CONSTRAINT "compras_cc_aplicaciones_anulacion_operacion_id_fkey"
        FOREIGN KEY ("anulacion_operacion_id") REFERENCES "compras_tesoreria_operaciones"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE UNIQUE INDEX "uq_compras_cc_aplicaciones_operacion" ON "compras_cc_aplicaciones"("operacion_id");
CREATE UNIQUE INDEX "uq_compras_cc_aplicaciones_anulacion_operacion" ON "compras_cc_aplicaciones"("anulacion_operacion_id");
