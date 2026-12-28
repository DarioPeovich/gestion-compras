-- Orden de Pago con varios débitos y créditos (documento 14, sección 24). No modifica datos.
-- Varias aplicaciones de un mismo acto comparten su identidad de operación: las unicidades pasan a índices comunes. La identidad sigue siendo única
-- en compras_tesoreria_operaciones, y se conservan las claves foráneas y restricciones existentes.
DROP INDEX "uq_compras_cc_aplicaciones_operacion";
DROP INDEX "uq_compras_cc_aplicaciones_anulacion_operacion";
CREATE INDEX "ix_compras_cc_aplicaciones_operacion" ON "compras_cc_aplicaciones"("operacion_id");
CREATE INDEX "ix_compras_cc_aplicaciones_anulacion_operacion" ON "compras_cc_aplicaciones"("anulacion_operacion_id");
