-- Empresa piloto de la distribución en curso (documento 10, sección 20.9, 4B). Cambio compatible con el código anterior: columnas nuevas sin valor.
-- Se guardan en la instancia PILOTO. piloto_iniciado_en: desde que empieza su actualización, la piloto no se sustituye. La promoción las borra.
ALTER TABLE "ses_instancias" ADD COLUMN "empresa_piloto_id" UUID;
ALTER TABLE "ses_instancias" ADD COLUMN "piloto_iniciado_en" TIMESTAMPTZ(6);
ALTER TABLE "ses_instancias" ADD CONSTRAINT "fk_ses_instancias_empresa_piloto" FOREIGN KEY ("empresa_piloto_id") REFERENCES "ses_empresas"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
