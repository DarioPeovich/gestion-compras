-- Movimientos de Tesorería (documento 14, sección 19). Migración aditiva: sólo crea tablas nuevas, sin datos.

-- Identidad estable de cada operación: la clave la aporta quien pide la operación; `huella` permite distinguir un reintento de una reutilización.
CREATE TABLE "compras_tesoreria_operaciones" (
    "id" UUID NOT NULL,
    "tipo" VARCHAR(40) NOT NULL,
    "usuario_id" UUID NOT NULL,
    "huella" TEXT NOT NULL,
    "resultado" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_tesoreria_operaciones_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "compras_tesoreria_transferencias" (
    "id" SERIAL NOT NULL,
    "origen_id" INTEGER NOT NULL,
    "destino_id" INTEGER NOT NULL,
    "importe" DECIMAL(18,2) NOT NULL,
    "estado" VARCHAR(10) NOT NULL,
    "concepto" VARCHAR(250) NOT NULL,
    "envio_fecha" DATE NOT NULL,
    "envio_usuario_id" UUID NOT NULL,
    "cierre_fecha" DATE,
    "cierre_usuario_id" UUID,
    "reversion_fecha" DATE,
    "reversion_usuario_id" UUID,
    "reversion_motivo" VARCHAR(250),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_tesoreria_transferencias_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "compras_tesoreria_transferencias_cuentas_check" CHECK ("origen_id" <> "destino_id"),
    -- NaN es mayor que cero para PostgreSQL; el infinito ya lo rechaza DECIMAL(18,2).
    CONSTRAINT "compras_tesoreria_transferencias_importe_check" CHECK ("importe" > 0 AND "importe" <> 'NaN'::numeric),
    CONSTRAINT "compras_tesoreria_transferencias_estado_check" CHECK ("estado" IN ('PENDIENTE', 'RECIBIDA', 'DEVUELTA', 'REVERTIDA')),
    CONSTRAINT "compras_tesoreria_transferencias_cierre_check" CHECK (
        ("estado" = 'PENDIENTE') = ("cierre_fecha" IS NULL)
        AND ("cierre_fecha" IS NULL) = ("cierre_usuario_id" IS NULL)
        AND ("cierre_fecha" IS NULL OR "cierre_fecha" >= "envio_fecha")),
    CONSTRAINT "compras_tesoreria_transferencias_reversion_check" CHECK (
        ("estado" = 'REVERTIDA') = ("reversion_fecha" IS NOT NULL)
        AND ("reversion_fecha" IS NULL) = ("reversion_usuario_id" IS NULL)
        AND ("reversion_fecha" IS NULL) = ("reversion_motivo" IS NULL)),
    CONSTRAINT "compras_tesoreria_transferencias_origen_id_fkey"
        FOREIGN KEY ("origen_id") REFERENCES "compras_cuentas_financieras"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "compras_tesoreria_transferencias_destino_id_fkey"
        FOREIGN KEY ("destino_id") REFERENCES "compras_cuentas_financieras"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

CREATE TABLE "compras_tesoreria_movimientos" (
    "id" SERIAL NOT NULL,
    "operacion_id" UUID NOT NULL,
    "cuenta_id" INTEGER NOT NULL,
    "clase" VARCHAR(15) NOT NULL,
    "sentido" VARCHAR(7) NOT NULL,
    "importe" DECIMAL(18,2) NOT NULL,
    "fecha_efectiva" DATE NOT NULL,
    "usuario_id" UUID NOT NULL,
    "concepto" VARCHAR(250) NOT NULL,
    "transferencia_id" INTEGER,
    "movimiento_original_id" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_tesoreria_movimientos_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "compras_tesoreria_movimientos_clase_check" CHECK ("clase" IN ('SALDO_INICIAL', 'INGRESO', 'EGRESO', 'TRANSFERENCIA', 'REVERSION')),
    CONSTRAINT "compras_tesoreria_movimientos_sentido_check" CHECK ("sentido" IN ('ENTRADA', 'SALIDA')),
    CONSTRAINT "compras_tesoreria_movimientos_importe_check" CHECK (("importe" > 0 OR ("importe" = 0 AND "clase" IN ('SALDO_INICIAL', 'REVERSION'))) AND "importe" <> 'NaN'::numeric),
    CONSTRAINT "compras_tesoreria_movimientos_concepto_check" CHECK (btrim("concepto") <> ''),
    CONSTRAINT "compras_tesoreria_movimientos_transferencia_check" CHECK ("clase" <> 'TRANSFERENCIA' OR "transferencia_id" IS NOT NULL),
    CONSTRAINT "compras_tesoreria_movimientos_reversion_check" CHECK ("clase" <> 'REVERSION' OR "movimiento_original_id" IS NOT NULL),
    CONSTRAINT "compras_tesoreria_movimientos_operacion_id_fkey"
        FOREIGN KEY ("operacion_id") REFERENCES "compras_tesoreria_operaciones"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "compras_tesoreria_movimientos_cuenta_id_fkey"
        FOREIGN KEY ("cuenta_id") REFERENCES "compras_cuentas_financieras"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "compras_tesoreria_movimientos_transferencia_id_fkey"
        FOREIGN KEY ("transferencia_id") REFERENCES "compras_tesoreria_transferencias"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "compras_tesoreria_movimientos_movimiento_original_id_fkey"
        FOREIGN KEY ("movimiento_original_id") REFERENCES "compras_tesoreria_movimientos"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

CREATE INDEX "ix_compras_tesoreria_movimientos_cuenta" ON "compras_tesoreria_movimientos"("cuenta_id", "fecha_efectiva", "id");
CREATE INDEX "ix_compras_tesoreria_transferencias_estado" ON "compras_tesoreria_transferencias"("estado");

-- Una sola apertura original por cuenta; cada apertura se reemplaza a lo sumo una vez y cada hecho se revierte a lo sumo una vez.
CREATE UNIQUE INDEX "uq_compras_tesoreria_apertura_original" ON "compras_tesoreria_movimientos"("cuenta_id")
    WHERE "clase" = 'SALDO_INICIAL' AND "movimiento_original_id" IS NULL;
CREATE UNIQUE INDEX "uq_compras_tesoreria_correccion" ON "compras_tesoreria_movimientos"("clase", "movimiento_original_id")
    WHERE "clase" IN ('SALDO_INICIAL', 'REVERSION');
-- Una transferencia sale una vez y entra una vez: la recepción y la devolución son excluyentes también en la base.
CREATE UNIQUE INDEX "uq_compras_tesoreria_transferencia_sentido" ON "compras_tesoreria_movimientos"("transferencia_id", "sentido")
    WHERE "clase" = 'TRANSFERENCIA';
