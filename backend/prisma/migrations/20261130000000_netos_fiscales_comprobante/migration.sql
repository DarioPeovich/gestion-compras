-- Totales fiscales del comprobante en la cabecera. Admiten NULL: los comprobantes ya registrados y los que no tienen pie fiscal con netos
-- (facturas B y C, notas de débito sin artículos, notas internas, remitos) no se modifican ni se completan.
ALTER TABLE "compras_comprobantes"
  ADD COLUMN "neto_gravado" DECIMAL(18,6),
  ADD COLUMN "neto_no_gravado" DECIMAL(18,6),
  ADD COLUMN "neto_exento" DECIMAL(18,6),
  ADD COLUMN "iva_total" DECIMAL(18,6);
