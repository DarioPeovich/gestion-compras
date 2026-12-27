-- Retiro de la tabla derivada de Cuenta Corriente: el saldo se calcula desde comprobantes y pagos (documento 14, secciones 3.1 y 15).
-- Sin CASCADE: una dependencia externa a la tabla debe detener la migración.
DROP TABLE "compras_cc_movimientos";
