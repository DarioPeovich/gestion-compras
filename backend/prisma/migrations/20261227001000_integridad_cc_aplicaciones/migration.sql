-- Integridad estructural de las aplicaciones de Cuenta Corriente (documento 14, propuesta A2).
-- Un solo ALTER TABLE: si alguna fila no cumple, no queda ninguna restricción y los datos no se tocan.
ALTER TABLE "compras_cc_aplicaciones"
    ADD CONSTRAINT "compras_cc_aplicaciones_nota_credito_id_fkey"
        FOREIGN KEY ("nota_credito_id") REFERENCES "compras_comprobantes"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    ADD CONSTRAINT "compras_cc_aplicaciones_factura_id_fkey"
        FOREIGN KEY ("factura_id") REFERENCES "compras_comprobantes"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    ADD CONSTRAINT "compras_cc_aplicaciones_nota_debito_id_fkey"
        FOREIGN KEY ("nota_debito_id") REFERENCES "compras_comprobantes"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    ADD CONSTRAINT "compras_cc_aplicaciones_origen_check"
        CHECK (num_nonnulls("pago_id", "nota_credito_id") = 1),
    ADD CONSTRAINT "compras_cc_aplicaciones_destino_check"
        CHECK (num_nonnulls("factura_id", "nota_debito_id") = 1),
    -- NaN es mayor que cero para PostgreSQL; el infinito ya lo rechaza DECIMAL(19,6).
    ADD CONSTRAINT "compras_cc_aplicaciones_importe_check"
        CHECK ("importe" > 0 AND "importe" <> 'NaN'::numeric);
