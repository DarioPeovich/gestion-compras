-- Reserva exclusiva de trabajo por factura de las interfaces operativas de Laboratorio 2 (base de cada empresa).
-- Aditiva: sólo crea una tabla; no inserta filas ni modifica las existentes.
--
-- compras_reservas_documento: una fila por factura mientras esté reservada. El token es el secreto de la reserva; la identidad
-- de la instancia de pestaña impide que un token copiado habilite una segunda pestaña. Todos los tiempos son del servidor.
-- La reserva vence tras 30 minutos de inactividad (vence_en); cada actividad real del operador la renueva.
--
-- Reversión (Prisma Migrate es de sólo avance; aplicar manualmente si fuera necesario):
--   DROP TABLE "compras_reservas_documento";
CREATE TABLE "compras_reservas_documento" (
    "documento_id" UUID NOT NULL,
    "token" VARCHAR(64) NOT NULL,
    "instancia_id" VARCHAR(64) NOT NULL,
    "usuario_id" UUID NOT NULL,
    "login" VARCHAR(255) NOT NULL,
    "adquirida_en" TIMESTAMPTZ(6) NOT NULL,
    "renovada_en" TIMESTAMPTZ(6) NOT NULL,
    "vence_en" TIMESTAMPTZ(6) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "compras_reservas_documento_pkey" PRIMARY KEY ("documento_id")
);

CREATE INDEX "ix_reservas_documento_vence" ON "compras_reservas_documento"("vence_en");
