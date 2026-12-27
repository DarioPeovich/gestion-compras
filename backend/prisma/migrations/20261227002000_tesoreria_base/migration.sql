-- Modelo base de Tesorería (documento 14, sección 18). Migración aditiva: sólo crea tablas nuevas.
CREATE TABLE "compras_tesorerias" (
    "id" SERIAL NOT NULL,
    "nombre" VARCHAR(100) NOT NULL,
    "sucursal_id" INTEGER,
    "responsable_usuario_id" UUID,
    "clave_sistema" VARCHAR(50),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_tesorerias_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "compras_tesorerias_nombre_check" CHECK (btrim("nombre") <> '')
);

CREATE TABLE "compras_cuentas_financieras" (
    "id" SERIAL NOT NULL,
    "tesoreria_id" INTEGER NOT NULL,
    "nombre" VARCHAR(100) NOT NULL,
    "tipo" VARCHAR(10) NOT NULL,
    "moneda" VARCHAR(3) NOT NULL DEFAULT 'ARS',
    "clave_sistema" VARCHAR(50),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_cuentas_financieras_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "compras_cuentas_financieras_nombre_check" CHECK (btrim("nombre") <> ''),
    CONSTRAINT "compras_cuentas_financieras_tipo_check" CHECK ("tipo" IN ('CAJA', 'BANCO')),
    CONSTRAINT "compras_cuentas_financieras_moneda_check" CHECK ("moneda" = 'ARS'),
    CONSTRAINT "compras_cuentas_financieras_tesoreria_id_fkey"
        FOREIGN KEY ("tesoreria_id") REFERENCES "compras_tesorerias"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

-- El usuario vive en ses_global: se guarda su UUID sin clave foránea entre bases.
CREATE TABLE "compras_tesorerias_operadores" (
    "tesoreria_id" INTEGER NOT NULL,
    "usuario_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_tesorerias_operadores_pkey" PRIMARY KEY ("tesoreria_id", "usuario_id"),
    CONSTRAINT "compras_tesorerias_operadores_tesoreria_id_fkey"
        FOREIGN KEY ("tesoreria_id") REFERENCES "compras_tesorerias"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

CREATE UNIQUE INDEX "uq_compras_tesorerias_clave_sistema" ON "compras_tesorerias"("clave_sistema");
CREATE UNIQUE INDEX "uq_compras_cuentas_financieras_clave_sistema" ON "compras_cuentas_financieras"("clave_sistema");
CREATE INDEX "ix_compras_cuentas_financieras_tesoreria" ON "compras_cuentas_financieras"("tesoreria_id");
