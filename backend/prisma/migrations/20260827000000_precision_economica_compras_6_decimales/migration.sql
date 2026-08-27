ALTER TABLE "compras_comprobantes"
  ALTER COLUMN "subtotal" TYPE DECIMAL(18,6),
  ALTER COLUMN "total" TYPE DECIMAL(18,6),
  ALTER COLUMN "saldo" TYPE DECIMAL(18,6);

ALTER TABLE "compras_comprobantes_detalle"
  ALTER COLUMN "cantidad" TYPE DECIMAL(14,6),
  ALTER COLUMN "precio_costo" TYPE DECIMAL(16,6),
  ALTER COLUMN "importe_linea" TYPE DECIMAL(18,6),
  ALTER COLUMN "importe_iva" TYPE DECIMAL(18,6),
  ALTER COLUMN "importe_icl" TYPE DECIMAL(18,6),
  ALTER COLUMN "importe_idc" TYPE DECIMAL(18,6),
  ALTER COLUMN "importe_imp_interno" TYPE DECIMAL(18,6);

ALTER TABLE "compras_comprobantes_iva_detalle"
  ALTER COLUMN "base_imponible" TYPE DECIMAL(18,6),
  ALTER COLUMN "importe_iva" TYPE DECIMAL(18,6);

ALTER TABLE "compras_comprobantes_tributos_detalle"
  ALTER COLUMN "base_imponible" TYPE DECIMAL(18,6),
  ALTER COLUMN "importe" TYPE DECIMAL(18,6);

ALTER TABLE "compras_cc_movimientos"
  ALTER COLUMN "debito" TYPE DECIMAL(18,6),
  ALTER COLUMN "credito" TYPE DECIMAL(18,6),
  ALTER COLUMN "saldo_acumulado" TYPE DECIMAL(18,6);
