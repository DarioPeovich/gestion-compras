# SES Compras — preparar, instalar y ejecutar el paquete de producción

Etapa 1A del documento 10 (`docs/01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md`). **Validado sólo en Windows con datos descartables; Linux está pendiente (etapa 1B).** No actualiza instalaciones existentes ni administra el servicio.

## 1. Preparar (equipo de desarrollo)

Requiere Git, Node.js (validado con 24.14.1) y acceso al registro de npm. Desde la raíz del repositorio, con los cambios en commit:

```
node scripts/prepararPaquete.mjs <carpeta destino fuera del repositorio>
```

El paquete contiene `backend/` (código, esquemas y migraciones Prisma, arranque, inicialización de parámetros y los módulos que éstos requieren), `frontend/dist/`, `VERSION.json`, este archivo y `configuracion.ejemplo.env`. `VERSION.json` identifica la versión por la etiqueta Git del commit o, si no la tiene, por su hash. `--sin-commit` permite validar cambios todavía sin commit y queda marcado en la versión.

## 2. Instalar (equipo de destino)

Requiere la misma versión de Node.js y PostgreSQL. Copiar el paquete (sin `node_modules`) y, dentro de `backend/`:

```
npm ci --omit=dev
npm run prisma:generate
```

## 3. Configurar

Copiar `configuracion.ejemplo.env` **fuera del paquete** y completarlo. No dejar un archivo `.env` dentro de `backend/`. Las carpetas de documentos y registros también van fuera del paquete.

`SES_FRONTEND_ORIGINS` debe coincidir exactamente con la dirección que usan los operadores: si no, el navegador carga la pantalla pero la API rechaza el ingreso.

## 4. Preparar las bases (manual, sólo cuando corresponda)

Ni la preparación, ni la instalación, ni el arranque aplican migraciones o inicializan parámetros. Para una instalación nueva y vacía, desde `backend/` y con las variables de conexión definidas en la terminal:

| Paso | Comando |
| --- | --- |
| Migrar `ses_global` | `npx prisma migrate deploy --schema prisma/global/schema.prisma` |
| Migrar cada base de empresa (con `DATABASE_URL` apuntando a ella) | `npx prisma migrate deploy --schema prisma/schema.prisma` |
| Inicializar los parámetros de esa base | `node --env-file=<configuración> scripts/inicializarParametros.mjs --database <base> --execute --confirm-database <base>` |

El usuario Supervisor inicial de una `ses_global` nueva se crea con `esquemas_control_global/003_crear_supervisor_inicial.sql`. El alta de empresas es una tarea aparte. **Sobre bases con datos no ejecutar nada de esto sin respaldo y autorización** (el procedimiento de actualización es la etapa 2).

## 5. Ejecutar

Desde `backend/`:

```
node --env-file=<ruta de la configuración> scripts/iniciarProduccion.mjs
```

Informa la versión, fija `NODE_ENV=production` y sirve la aplicación y la API en `http://<equipo>:<PORT>`. La cookie de sesión exige HTTPS salvo en `localhost`.
