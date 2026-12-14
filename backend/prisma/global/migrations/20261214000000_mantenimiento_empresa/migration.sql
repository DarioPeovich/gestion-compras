-- Mantenimiento por empresa (documento 10, sección 19). Columnas opcionales: compatibles con el código anterior.
-- bloqueo_desde: NULL sin mantenimiento; futuro = aviso; pasado = bloqueo. listo_en: el backend comprobó que no queda nada en curso.
ALTER TABLE "ses_empresas" ADD COLUMN "mantenimiento_bloqueo_desde" TIMESTAMPTZ(6);
ALTER TABLE "ses_empresas" ADD COLUMN "mantenimiento_listo_en" TIMESTAMPTZ(6);
