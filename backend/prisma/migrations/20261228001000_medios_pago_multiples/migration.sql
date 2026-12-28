-- Múltiples medios de pago en una Orden de Pago (documento 14, sección 25). Agrega la habilitación de medios por cuenta y el vínculo de cada
-- movimiento con su línea de medio. No modifica registros anteriores ni reconstruye vínculos históricos.

CREATE TABLE "compras_cuentas_medios_pago" (
    "cuenta_id" INTEGER NOT NULL,
    "medio" VARCHAR(20) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_cuentas_medios_pago_pkey" PRIMARY KEY ("cuenta_id", "medio"),
    CONSTRAINT "compras_cuentas_medios_pago_cuenta_id_fkey"
        FOREIGN KEY ("cuenta_id") REFERENCES "compras_cuentas_financieras"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

-- Transición única: las cuentas existentes quedan con su medio compatible, para conservar la operatoria. La inicialización no lo repone.
INSERT INTO "compras_cuentas_medios_pago" ("cuenta_id", "medio")
SELECT "id", CASE "tipo" WHEN 'CAJA' THEN 'EFECTIVO' ELSE 'TRANSFERENCIA' END FROM "compras_cuentas_financieras";

ALTER TABLE "compras_tesoreria_movimientos"
    ADD COLUMN "pago_medio_id" INTEGER,
    ADD CONSTRAINT "compras_tesoreria_movimientos_pago_medio_check" CHECK ("pago_medio_id" IS NULL OR "pago_id" IS NOT NULL),
    ADD CONSTRAINT "compras_tesoreria_movimientos_pago_medio_id_fkey"
        FOREIGN KEY ("pago_medio_id") REFERENCES "compras_pagos_medios"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Un egreso y una reversión por línea de medio. Los movimientos sin línea (anteriores) conservan la regla por pago.
-- La doble reversión de un mismo egreso sigue impedida por uq_compras_tesoreria_correccion.
DROP INDEX "uq_compras_tesoreria_movimientos_pago";
CREATE UNIQUE INDEX "uq_compras_tesoreria_movimientos_pago_sin_medio" ON "compras_tesoreria_movimientos"("pago_id", "clase")
    WHERE "pago_medio_id" IS NULL;
CREATE UNIQUE INDEX "uq_compras_tesoreria_movimientos_medio" ON "compras_tesoreria_movimientos"("pago_medio_id", "clase");
CREATE INDEX "ix_compras_tesoreria_movimientos_pago" ON "compras_tesoreria_movimientos"("pago_id");
