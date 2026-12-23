# SES Compras — preparar, instalar y ejecutar el paquete de producción

Etapa 1 del documento 10 (`docs/01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md`, sección 18). **Validado en Ubuntu Server 24.04.5 LTS (máquina virtual, Node.js 24.24.0, npm 11.21.3, PostgreSQL 17.12) con bases descartables y acceso por `localhost`/túnel SSH. No está validado el acceso por HTTPS con autenticación completa, ni el circuito OCR con IA, ni la registración definitiva de comprobantes** (ver sección 8). No actualiza instalaciones existentes ni administra el servicio (eso corresponde a etapas posteriores).

## 1. Preparar (equipo de desarrollo)

Requiere Git, Node.js (validado con 24.14.1) y acceso al registro de npm. Desde la raíz del repositorio, con los cambios en commit:

```
node scripts/prepararPaquete.mjs <carpeta destino fuera del repositorio>
```

El paquete contiene `backend/` (código, esquemas y migraciones Prisma, arranque, inicialización de parámetros y los módulos que éstos requieren), `frontend/dist/`, `VERSION.json`, este archivo y `configuracion.ejemplo.env`. `VERSION.json` identifica la versión por la etiqueta Git del commit o, si no la tiene, por su hash. Si el commit tiene **más de una etiqueta** (por ejemplo, una de SES Compras y otra de SES Central), hay que indicar cuál con `--etiqueta <etiqueta>`; sin ese dato la preparación se detiene, muestra las disponibles y no crea nada. `--sin-commit` permite validar cambios todavía sin commit y queda marcado en la versión.

## 2. Preparar el servidor (Ubuntu Server 24.04 LTS)

Procedimiento validado paso a paso (comandos con `sudo`; usuario administrador sin privilegios de superusuario de PostgreSQL). Versiones: **Node.js 24.x** (el Node de los repositorios de Ubuntu 24.04 es el 18 y no sirve) y **PostgreSQL 17** (la de Ubuntu es la 16; se validó la 17).

1. Dependencias de sistema (no se necesita compilador: `sharp`, `argon2` y los motores de Prisma traen binarios para Linux x64):

   ```
   sudo apt-get update && sudo apt-get install -y ca-certificates curl gnupg openssl
   ```

2. Node.js 24.x desde NodeSource:

   ```
   sudo mkdir -p /etc/apt/keyrings && curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | sudo gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg
   echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_24.x nodistro main" | sudo tee /etc/apt/sources.list.d/nodesource.list
   sudo apt-get update && sudo apt-get install -y nodejs
   ```

3. PostgreSQL 17 desde el repositorio PGDG:

   ```
   sudo apt-get install -y postgresql-common
   sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
   sudo apt-get install -y postgresql-17
   ```

4. Comprobación (esperado: Node v24.x, npm 11.x, PostgreSQL 17.x, servicio activo): `node -v && npm -v && psql --version && systemctl is-active postgresql`.

5. Usuario y bases (el usuario de la aplicación **no** es superusuario; es propietario de sus bases):

   ```
   sudo -u postgres createuser --pwprompt ses_app
   sudo -u postgres createdb -O ses_app ses_global
   sudo -u postgres createdb -O ses_app <base de la empresa>
   ```

6. Transferir el paquete desde Windows, por ejemplo: `scp -r -P 2222 "<carpeta del paquete>" <usuario>@127.0.0.1:~/` (reenvío de puerto de la máquina virtual). El paquete trae el frontend compilado: en el servidor no hace falta Git ni compilar.

## 3. Instalar el paquete (equipo de destino)

Requiere la misma versión de Node.js y PostgreSQL. Dentro de `backend/`:

```
npm ci --omit=dev
npm run prisma:generate
```

npm informa que los scripts de instalación de algunas dependencias nativas no están aprobados; en la validación en Ubuntu no impidieron que `sharp`, `argon2` y Prisma funcionaran.

## 4. Configurar

Copiar `configuracion.ejemplo.env` **fuera del paquete** y completarlo. No dejar un archivo `.env` dentro de `backend/`. Las carpetas de documentos y registros también van fuera del paquete, con permisos de escritura para el usuario que ejecuta SES.

- `SES_FRONTEND_ORIGINS` debe coincidir exactamente con la dirección que usan los operadores: si no, el navegador carga la pantalla pero la API rechaza el ingreso.
- La cookie de sesión exige HTTPS salvo en `localhost`. Para probar desde Windows sin HTTPS, un túnel SSH hace que el navegador vea `localhost`: `ssh -p 2222 -L 3001:localhost:3001 <usuario>@127.0.0.1`, con `SES_FRONTEND_ORIGINS=http://localhost:3001`.
- **URL de WinDev de la empresa: es la dirección base, sin `/apicompras`** (por ejemplo `http://<equipo WinDev>`). SES agrega `/apicompras/...` por su cuenta; con `/apicompras` en la URL pide `/apicompras/apicompras/...` y el catálogo de IVA y los demás datos de WinDev no cargan. La dirección debe ser alcanzable desde el servidor Linux (no usar `localhost` si WinDev corre en otro equipo).

## 5. Preparar las bases (manual, sólo cuando corresponda)

Ni la preparación, ni la instalación, ni el arranque aplican migraciones o inicializan parámetros. Para una instalación nueva y vacía, desde `backend/` y con las variables de conexión definidas en la terminal:

| Paso | Comando |
| --- | --- |
| Migrar `ses_global` | `npx prisma migrate deploy --schema prisma/global/schema.prisma` |
| Migrar cada base de empresa (con `DATABASE_URL` apuntando a ella) | `npx prisma migrate deploy --schema prisma/schema.prisma` |
| Inicializar los parámetros de esa base | `node --env-file=<configuración> scripts/inicializarParametros.mjs --database <base> --execute --confirm-database <base>` |

**El usuario Supervisor inicial ya lo crea la migración base de `ses_global`** (`20260821000000_baseline_ses_global`), sin contraseña y activo; la establece en su primer ingreso. **No ejecutar `esquemas_control_global/003_crear_supervisor_inicial.sql`** después de migrar: repite el alta, falla por duplicidad (en la validación en Ubuntu se revirtió por la transacción) y no hace falta. Ese SQL es el procedimiento histórico previo a Prisma y sólo serviría para una base creada sin las migraciones. El alta de empresas se hace desde la aplicación, como Supervisor. **Sobre bases con datos no ejecutar nada de esto sin respaldo y autorización** (el procedimiento de actualización es una etapa posterior).

## 6. Ejecutar

Desde `backend/`:

```
node --env-file=<ruta de la configuración> scripts/iniciarProduccion.mjs
```

Informa la versión, fija `NODE_ENV=production` y sirve la aplicación y la API en `http://<equipo>:<PORT>`. Con `NODE_ENV=production` los laboratorios y las rutas experimentales responden 404 sin autenticación y Laboratorio 2 no aparece en la bandeja.

## 7. Vincular usuarios con WinDev

Cada usuario de la empresa se vincula con un usuario del Groupware de WinDev (documento 12). Si todos los usuarios WinDev aparecen como «ocupados», revisar el valor de `idExternal` que devuelve `GET /apicompras/usuarios`: debe ser texto vacío si no hay vínculo (documento 10, sección 18.5, hallazgo 3: un usuario recién creado en el Groupware nativo de WinDev presentó un `IDExternal` duplicado, corregido el 23/12/2026 con el trigger `TRG_IDExternal`; documento 12, sección 14, y [guía](hfsql/trigger-idexternal/INSTALACION.md). Los valores repetidos anteriores se sanean aparte).

## 8. Alcance de la validación (etapa 1B, Ubuntu)

- **Validado:** instalación de dependencias y clientes Prisma; `sharp` y `argon2` en Linux; migraciones y parámetros sobre bases vacías; arranque en producción; Supervisor, empresa y administrador empresarial; vinculación con WinDev; proveedores y artículos; ingreso de comprobante sin registrarlo; carga de JPEG, conversión a PDF y almacenamiento externo; recarga de rutas y sesión; laboratorios ocultos (404).
- **No probado:** circuito OCR con IA (no se configuró la clave de OpenAI); registración definitiva de comprobantes; ejecución como servicio (`systemd`), señales y reinicios; respaldo y restauración.
- **Parcial, pendiente:** HTTPS con cookie `Secure` y autenticación completa. Un Quick Tunnel de Cloudflare dio HTTP 401 «Unauthorized» en `POST /api/auth/identificar` (causa sin confirmar); se descartó esa modalidad y queda para el túnel definitivo.

## 9. Actualizar una base y restaurar un respaldo (etapa 2; validada en Ubuntu con `b6ce444`)

Procedimientos por script, **manuales y por base**: una empresa por vez y `ses_global` aparte. Requieren `SES_BACKUP_DIR` en la configuración (carpeta absoluta fuera del paquete) `pg_dump`, `pg_restore` y `psql` de la misma versión mayor que el servidor (vienen con `postgresql-17`). **SES debe estar detenido** durante la operación (responsabilidad del Supervisor): como protección, los scripts se niegan si hay otras conexiones a la base. Actualizar una empresa detiene SES para todas las empresas (hay una sola instancia). Desde `backend/`, siempre con `--env-file=<configuración>`:

| Paso | Comando |
| --- | --- |
| Ver el plan de una empresa (no cambia nada) | `node --env-file=<configuración> scripts/actualizarEmpresa.mjs --database <base>` |
| Actualizar una empresa | `... scripts/actualizarEmpresa.mjs --database <base> --execute --confirm-database <base>` |
| Ver el plan / actualizar `ses_global` | `... scripts/actualizarGlobal.mjs` / `... scripts/actualizarGlobal.mjs --execute --confirm-database <ses_global>` |
| Ver los datos de un respaldo | `... scripts/restaurarBase.mjs --database <base> --respaldo <archivo.dump>` |
| **Restaurar** (autorización explícita del Supervisor) | `... scripts/restaurarBase.mjs --database <base> --respaldo <ruta/al/archivo.dump> --execute --confirm-database <base> --confirm-respaldo <archivo.dump>` |

`--respaldo` acepta la ruta al respaldo. **`--confirm-respaldo` requiere sólo el nombre exacto del archivo, incluida la extensión `.dump`, sin la ruta completa.** Retirar `SES_PG_ADMIN_URL` de la configuración al terminar la restauración.

- **Qué hace la actualización.** Si no hay migraciones ni parámetros pendientes termina sin cambios y sin respaldo. Si los hay: respaldo obligatorio (`pg_dump` en formato custom, verificado con `pg_restore --list`, más un manifiesto `.json` con empresa, base, versión, fecha y SHA-256); si el respaldo falla no se toca nada. Luego aplica las migraciones de Prisma y, en las empresas, inicializa los parámetros nuevos **sin modificar los valores existentes**, y verifica. Ante un fallo **no restaura**: informa el respaldo y la base queda como esté.
- **Qué hace la restauración.** Nunca es automática. Verifica el manifiesto, el SHA-256 y que el respaldo sea de la misma base, empresa e instalación de PostgreSQL. **Con SES detenido**, crea una base nueva (con el mismo propietario que la actual), restaura allí el respaldo con `pg_restore` y, si salió bien, la sustituye por renombrado: **la base actual se conserva como `<base>_previa_<fecha>` y no se elimina** (eliminarla requiere autorización expresa, manualmente). Si algo falla, la base original no se toca y se retira la base temporal. Necesita `SES_PG_ADMIN_URL` (permisos administrativos de PostgreSQL, sólo para crear y renombrar bases; el usuario habitual de SES no los recibe) y que sea la misma instancia que la base a restaurar. **Reemplaza toda la base: se pierden las operaciones posteriores al respaldo. Los PDF sólo se agregan si faltan (nunca se sobrescriben ni se eliminan; ante un PDF existente distinto no se restaura la base). No recupera modificaciones de HFSQL (WinDev).**
- **Documentos.** El respaldo de una empresa incluye, en `<respaldo>.dump.documentos/`, los PDF que la base referencia, comprobados por SHA-256; si alguno falta o no coincide, el respaldo falla. Respaldo a pedido: `... scripts/respaldar.mjs --database <base>` (única sintaxis: no admite `--help`, `--execute` ni `--confirm-database`). El respaldo de documentos se validó bajo Docker (13/12/2026), no en la instalación tradicional. SES no comprueba la estructura de la base al arrancar: que una base sea más nueva que el paquete sólo lo detectan estos scripts.
- **Fuera de alcance.** No hay rotación de respaldos, respaldos periódicos, copia fuera del servidor ni aviso a los operadores.
- **Validación en Ubuntu.** El paquete `b6ce444` se instaló en Ubuntu Server 24.04.5 con PostgreSQL 17.12. Se comprobaron los planes empresarial y global, la actualización y restauración empresariales y el arranque posterior. El ensayo no incluyó migraciones estructurales pendientes ni restauración global efectiva. Los PDF permanecieron en almacenamiento externo.
- **Destino único.** `DATABASE_URL` y `SES_GLOBAL_DATABASE_URL` deben tener la forma `postgresql://usuario:clave@host:puerto/base` (se admite `?schema=public`); otros parámetros de conexión o sockets se rechazan. Antes de modificar nada se comprueba que Prisma y las herramientas de PostgreSQL llegan a la misma instancia y base, y el plan muestra la empresa y el destino efectivo.
