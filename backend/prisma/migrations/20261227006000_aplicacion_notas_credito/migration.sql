-- Aplicación de notas de crédito a facturas. No modifica datos.
-- La aplicación de una nota no tiene pago asociado: su autor se identifica por UUID. La identidad, el historial y la reversión usan las columnas
-- y restricciones de la migración anterior (operador y operación juntos; una reversión con operación propia exige todos sus datos).
ALTER TABLE "compras_cc_aplicaciones"
    DROP CONSTRAINT "compras_cc_aplicaciones_usuario_check",
    ADD CONSTRAINT "compras_cc_aplicaciones_usuario_check" CHECK ("usuario_id" IS NOT NULL OR "pago_id" IS NOT NULL OR "operador_usuario_id" IS NOT NULL);
