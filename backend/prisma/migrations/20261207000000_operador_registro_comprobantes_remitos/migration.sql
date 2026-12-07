-- Identidad del operador de SES Compras en comprobantes y remitos (docs/01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md, 27.9).
-- ADITIVA: agrega una columna opcional en cada tabla. No altera ni completa filas existentes: los registros anteriores quedan en NULL. La columna
-- guarda el UUID de ses_usuarios (SES_GLOBAL), sin FK física por estar en otra base; no guarda usuarios de WinDev. La obligatoriedad en las altas
-- nuevas se valida en el backend, de modo que la versión anterior del software sigue operando e ignora la columna.
--
-- Reversión (Prisma Migrate es de sólo avance; aplicar manualmente si fuera necesario):
--   ALTER TABLE "compras_comprobantes" DROP COLUMN "creado_por_usuario_id";
--   ALTER TABLE "compras_remitos" DROP COLUMN "creado_por_usuario_id";

-- AlterTable
ALTER TABLE "compras_comprobantes" ADD COLUMN "creado_por_usuario_id" UUID;

-- AlterTable
ALTER TABLE "compras_remitos" ADD COLUMN "creado_por_usuario_id" UUID;
