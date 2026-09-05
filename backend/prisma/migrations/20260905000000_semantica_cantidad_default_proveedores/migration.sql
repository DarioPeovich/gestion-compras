ALTER TABLE "compras_proveedores"
ADD COLUMN "semantica_cantidad_default" VARCHAR(10);

ALTER TABLE "compras_proveedores"
ADD CONSTRAINT "compras_proveedores_semantica_cantidad_default_check"
CHECK (
  "semantica_cantidad_default" IS NULL
  OR "semantica_cantidad_default" IN ('UNIDADES', 'PACK')
);
