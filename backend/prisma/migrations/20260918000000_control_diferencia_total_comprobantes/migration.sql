ALTER TABLE "compras_comprobantes"
  ADD COLUMN "total_calculado_control" DECIMAL(18,6),
  ADD COLUMN "diferencia_calculo_abs" DECIMAL(18,6),
  ADD COLUMN "diferencia_aceptada_por_usuario_id" UUID,
  ADD COLUMN "diferencia_aceptada_at" TIMESTAMPTZ(6);

ALTER TABLE "compras_comprobantes"
  ADD CONSTRAINT "compras_comprobantes_aceptacion_diferencia_par_check"
  CHECK (
    ("diferencia_aceptada_por_usuario_id" IS NULL AND "diferencia_aceptada_at" IS NULL)
    OR
    ("diferencia_aceptada_por_usuario_id" IS NOT NULL AND "diferencia_aceptada_at" IS NOT NULL)
  );
