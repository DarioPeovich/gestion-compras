# SES Compras con Docker Compose — imagen, PostgreSQL 17, SES ESTABLE, mantenimiento y HTTPS

Documento 10, secciones 18.9 (paso 1), 18.10 (paso 2) y 18.11 (paso 3). **Estado: validado funcionalmente en Ubuntu VirtualBox (12/12/2026)**, con los pendientes de la sección 8. No reemplaza a [INSTALACION.md](INSTALACION.md) (instalación tradicional, que se conserva). El mantenimiento con respaldo de documentos (paso 2) está en las secciones 11 y 12, validado el 13/12/2026. La publicación por Cloudflare Tunnel (paso 3) está en las secciones 13 y 14, **validada en VirtualBox el 14/12/2026 con pendientes** (sección 14). La coexistencia de las instancias A y B y el enrutamiento por empresa están en la sección 15, validados en VirtualBox el 16/12/2026. Quedan fuera la distribución, aprobación y promoción de versiones.

**Modelo.** La imagen `ses-compras:<versión>` contiene sólo el código del paquete (backend, frontend compilado, `VERSION.json`, dependencias y clientes Prisma, más `psql`, `pg_dump` y `pg_restore` 17). **No contiene configuración, claves, datos ni documentos.** Todo eso vive en `/srv/ses` del anfitrión.

```
/srv/ses/
  compose.yaml               (copia de despliegue/compose.yaml del paquete)
  .env                       (variables de Compose, permisos 600; plantilla compose.ejemplo.env)
  config/ses-estable.env     (configuración de SES, permisos 600; plantilla configuracion.docker.ejemplo.env)
  config/cloudflared.env     (token del túnel, permisos 600; plantilla cloudflared.ejemplo.env)
  datos/postgres/            (datos de PostgreSQL)
  datos/documentos/          (SES_DOCUMENT_STORAGE_ROOT)
  datos/logs/                (SES_LOG_DIR)
  datos/respaldos/           (respaldos; sólo los monta el servicio de mantenimiento)
```

## 1. Instalar Docker en Ubuntu 24.04 (una vez)

```
sudo apt-get update && sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update && sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

Docker se administra **con `sudo`**; no se agrega el usuario al grupo `docker` (pertenecer a ese grupo equivale a ser root). Comprobar: `sudo docker --version && sudo docker compose version && sudo docker run --rm hello-world`. Validado con Docker Engine 29.10.2 y Docker Compose 5.8.1.

**Conviven con la instalación tradicional.** No se elimina ni se modifica. Sólo hay que **detener** el SES tradicional si está usando el puerto 3001 (o poner otro `SES_PUERTO_LOCAL`); PostgreSQL de Docker no publica puertos, no choca con el del anfitrión.

## 2. Preparar el paquete (Windows) y llevarlo a la VM

Con los archivos Docker aún sin commit, se prepara con `--sin-commit` (la versión queda marcada `-sin-commit`; es sólo para validar):

```
node scripts/prepararPaquete.mjs <carpeta fuera del repositorio> --sin-commit
scp -r -P 2222 "<carpeta del paquete>" <usuario>@127.0.0.1:~/
```

## 3. Construir la imagen (en la VM)

```
cd ~/<carpeta del paquete>
VERSION=$(grep -oP '"version": "\K[^"]+' VERSION.json)
echo $VERSION
sudo docker build -t ses-compras:$VERSION .
```

Necesita Internet (npm, motores de Prisma, repositorio PGDG). Verificar: `sudo docker run --rm ses-compras:$VERSION node -v` (v24.24.0) y `sudo docker run --rm ses-compras:$VERSION psql --version` (17.12 en la validación). Referencia: la imagen validada ocupa 685 MB en disco (166 MB de contenido).

## 4. Preparar `/srv/ses`

```
sudo mkdir -p /srv/ses/config /srv/ses/datos/postgres /srv/ses/datos/documentos /srv/ses/datos/logs /srv/ses/datos/respaldos
sudo chown -R 1000:1000 /srv/ses/datos/documentos /srv/ses/datos/logs /srv/ses/datos/respaldos
sudo cp ~/<carpeta del paquete>/compose.yaml /srv/ses/compose.yaml
sudo cp ~/<carpeta del paquete>/compose.ejemplo.env /srv/ses/.env
sudo cp ~/<carpeta del paquete>/configuracion.docker.ejemplo.env /srv/ses/config/ses-estable.env
sudo chmod 600 /srv/ses/.env /srv/ses/config/ses-estable.env
sudo nano /srv/ses/.env /srv/ses/config/ses-estable.env
```

Completar `SES_ESTABLE_VERSION` (la de `echo $VERSION`), la clave del superusuario de PostgreSQL y, en `ses-estable.env`, la clave de `ses_app` en ambas URL (la elegís ahora; se crea en el paso 5) y `OPENAI_API_KEY` si se va a probar OCR. Los directorios `documentos` y `logs` pertenecen al usuario 1000 porque la imagen corre como usuario `node` (no root). El de `postgres` lo ajusta la propia imagen de PostgreSQL.

Desde acá, los comandos se ejecutan en `/srv/ses` (`cd /srv/ses`), con `sudo`.

**Revisar `DATABASE_URL` y `SES_GLOBAL_DATABASE_URL` antes de seguir** (en la validación hubo un error de escritura que se corrigió a mano): `postgresql://ses_app:<clave>@postgres:5432/<base>`, con `postgres` como host, la misma clave del paso 5 y el nombre exacto de la base. Si se edita `ses-estable.env` con el servicio ya creado, aplicar con `sudo docker compose up -d ses-estable` (recrea el contenedor; `restart` no relee la configuración).

## 5. PostgreSQL y bases

```
sudo docker compose up -d postgres
sudo docker compose ps
sudo docker compose exec -T postgres psql -U ses_admin -d postgres -c "CREATE ROLE ses_app LOGIN PASSWORD '<clave de ses_app>'"
sudo docker compose exec postgres createdb -U ses_admin -O ses_app ses_global
sudo docker compose exec postgres createdb -U ses_admin -O ses_app <base de la empresa>
```

`ses_app` no es superusuario y es propietario de sus bases (igual que en la instalación tradicional). Como la clave se escribe en la URL, evitar caracteres especiales o codificarlos.

## 6. Migrar e inicializar (contenedores de un solo uso, con la imagen de la versión)

```
sudo docker compose run --rm ses-estable node node_modules/prisma/build/index.js migrate deploy --schema prisma/global/schema.prisma
sudo docker compose run --rm -e DATABASE_URL=postgresql://ses_app:<clave>@postgres:5432/<base> ses-estable node node_modules/prisma/build/index.js migrate deploy --schema prisma/schema.prisma
sudo docker compose run --rm -e DATABASE_URL=postgresql://ses_app:<clave>@postgres:5432/<base> ses-estable node scripts/inicializarParametros.mjs --database <base> --execute --confirm-database <base>
```

Resultado esperado con esta versión: 3 migraciones globales, 18 empresariales y los dos parámetros inicializados. Son los mismos pasos de [INSTALACION.md](INSTALACION.md), sección 5. El Supervisor inicial lo crea la migración base de `ses_global`; no ejecutar `003_crear_supervisor_inicial.sql`.

## 7. Arrancar SES ESTABLE

```
sudo docker compose up -d ses-estable
sudo docker compose ps
sudo docker compose logs ses-estable
```

`ses-estable` debe figurar `healthy` (usa `GET /api/status`). El registro informa la versión. Para entrar desde Windows, igual que en la validación anterior:

```
ssh -p 2222 -L 3001:localhost:3001 <usuario>@127.0.0.1
```

y abrir `http://localhost:3001` (con `SES_FRONTEND_ORIGINS=http://localhost:3001`).

## 8. Validación funcional

### Comprobado (12/12/2026, imagen `5337848-sin-commit`)

1. `sudo docker compose ps`: ambos servicios `healthy`; `sudo docker compose exec ses-estable id` → `uid=1000(node)`.
2. Activación del Supervisor, alta de la empresa (con la base creada en el paso 5) y del administrador, vinculación con un usuario WinDev y consultas de proveedores, artículos y costos. WinDev debe ser alcanzable **desde el contenedor** (la IP de Windows por la red de la VM; no `localhost`). Conviene que esa IP sea **fija**: si cambia, hay que actualizar la URL de WebDev de cada empresa desde el Supervisor (en la VM de pruebas pasó a `192.168.100.159`, fija, el 14/12/2026). **Actualización (22/12/2026):** tras un corte de energía, Windows informó un conflicto con esa dirección; las dos URL de WebDev de la VM (red NAT) pasaron a `http://10.0.2.2`, la dirección del anfitrión por NAT, y se comprobaron los ingresos. Vale para este entorno de prueba; no es una solución de comunicaciones para producción.
3. Carga de un JPEG (convertido a PDF) y de un PDF original desde el navegador; ambos quedan en `/srv/ses/datos/documentos` y se visualizan.
4. `sudo docker compose down` y luego `sudo docker compose up -d`: persisten la sesión, la empresa, los documentos y el parámetro de IVA 21 % (**nunca** usar `down -v` ni borrar `/srv/ses/datos`).

### Pendiente de validar

- Archivos cercanos a los límites de tamaño.
- Captura móvil.
- OCR real (requiere `OPENAI_API_KEY`; llamada con costo, sólo si se decide).
- Comprobación directa del bloqueo de las rutas de laboratorio (404 sin sesión).
- Persistencia del parámetro de OCR modificado desde Supervisor.

### Incidencias de la validación

- Error de escritura en `DATABASE_URL`, corregido a mano (ver sección 4).
- Problema ya conocido de GroupWare: el usuario WinDev recién creado (`PruebaDocker`) quedó con `IDExternal` duplicado; se corrigió sólo para ese usuario (Roadmap, pendiente 12). Es ajeno a Docker y a SES.

## 9. Identidad de la imagen (para trasladar la misma imagen a Hostinger)

Se usará después de validar. En la VM:

```
sudo docker image inspect ses-compras:$VERSION --format '{{.Id}} {{.Os}}/{{.Architecture}}'
sudo docker save ses-compras:$VERSION -o ses-compras-$VERSION.tar
sudo sha256sum ses-compras-$VERSION.tar
```

En el destino: `sha256sum` del `.tar`, `sudo docker load -i ses-compras-$VERSION.tar`, y comprobar que `sudo docker image inspect` informe **el mismo `Id`** y la misma arquitectura (`uname -m`). No se reconstruye en producción. La imagen que viaje debe construirse desde un paquete **con commit** (sin `-sin-commit`).

## 10. Decisiones de este paso

- PostgreSQL 17 en contenedor, con datos en `/srv/ses/datos/postgres`; el superusuario `ses_admin` sólo para administración (y, más adelante, `SES_PG_ADMIN_URL` en restauraciones); SES usa `ses_app`.
- Sin `tmpfs` para las subidas: `multer` escribe en `/tmp` del contenedor (capa de escritura; se descartan al recrear el contenedor). Se incorporaría sólo si se justifica por necesidad y consumo de memoria.
- Puerto ligado a `127.0.0.1`: Docker publica saltándose el cortafuegos del anfitrión.

## 11. Mantenimiento: actualizar, respaldar, restaurar y cambiar de versión (paso 2)

**Estado: validado en VirtualBox (13/12/2026, sección 12).** Todo se ejecuta en `/srv/ses` con el servicio `mantenimiento` (misma imagen que SES; no arranca con `up`). Es el único que monta los respaldos.

**Regla: detener SES antes** (`sudo docker compose stop ses-estable`) y volver a arrancarlo al terminar (`sudo docker compose up -d ses-estable`), salvo que la empresa esté confirmada en mantenimiento (abajo). Los scripts se niegan si hay otras conexiones a la base.

**Mantenimiento de una empresa con SES en ejecución** (documento 10, sección 19). Sirve para respaldar, restaurar o actualizar **la base de esa empresa** sin cambiar la versión de SES. **Validado en la VM (14/12/2026, `bd5586b`):** anuncio, confirmación, respaldo con SES en ejecución, habilitación y cancelación. **No ejercitado en la VM:** restaurar ni aplicar una actualización con SES en ejecución (sección 19.12). Requiere `bd5586b` o posterior: en `d5e059c` el control de estado ocupaba la base configurada en `DATABASE_URL` (19.11).

1. Ingresar como Supervisor, abrir **Mantenimiento** y **Anunciar** (5 o 10 minutos).
2. Vencido el plazo, esperar a que no queden peticiones en ejecución y **Confirmar** (estado «Lista para mantenimiento»).
3. Ejecutar los comandos de la tabla sobre la base de esa empresa.
4. Comprobar el resultado y **Habilitar**. Los operadores vuelven a ingresar.

**Cancelar** sólo antes de confirmar. Entre el anuncio y la confirmación, los scripts rechazan modificar esa base. Para `ses_global` y para **cambiar de versión** hay que detener SES igual: anunciar **a todas**, confirmar cada empresa, detener, seguir «Cambiar de versión», arrancar y habilitar cada una. La primera versión con mantenimiento se instala con el procedimiento habitual (SES detenido), migrando `ses_global` antes de arrancarla.

| Operación | Comando (anteponer `sudo docker compose run --rm mantenimiento`) |
| --- | --- |
| Respaldo a pedido (empresa o `ses_global`) | `node scripts/respaldar.mjs --database <base>` (única sintaxis) |
| Plan de actualización (no cambia nada) | `node scripts/actualizarEmpresa.mjs --database <base>` · `node scripts/actualizarGlobal.mjs` |
| Actualizar (respalda antes) | agregar `--execute --confirm-database <base>` |
| Datos de un respaldo | `node scripts/restaurarBase.mjs --database <base> --respaldo /datos/respaldos/<archivo>.dump` |

**Sintaxis de `respaldar.mjs`.** Sólo admite `--database <base>`. No tiene `--help` (responde «Argumento no válido o sin valor: --help») ni usa `--execute` o `--confirm-database`: respalda directamente.

**Confirmación de la restauración.** `--respaldo` recibe la ruta dentro del contenedor (`/datos/respaldos/<archivo>.dump`); `--confirm-respaldo` recibe **sólo el nombre del archivo** (`<archivo>.dump`), sin ruta.

**Restaurar** necesita permisos administrativos sólo para esa ejecución; no se guardan en la configuración:

```
read -rsp "Clave de ses_admin: " CLAVE; echo
export SES_PG_ADMIN_URL="postgresql://ses_admin:$(printf %s "$CLAVE" | python3 -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.stdin.read(), safe=""))')@postgres:5432/postgres"
unset CLAVE
sudo --preserve-env=SES_PG_ADMIN_URL docker compose run --rm -e SES_PG_ADMIN_URL mantenimiento node scripts/restaurarBase.mjs --database <base> --respaldo /datos/respaldos/<archivo>.dump --execute --confirm-database <base> --confirm-respaldo <archivo>.dump
unset SES_PG_ADMIN_URL
```

La clave se escribe sin eco y no queda en el historial ni en los argumentos de ningún comando; el procedimiento la codifica para la URL (los caracteres como `@`, `:`, `/`, `#` o `%` la romperían sin codificar). Mientras dura la ejecución, un administrador del servidor puede verla en el entorno del contenedor, que `--rm` elimina al terminar. No escribirla en archivos de configuración, documentos ni mensajes. *Esta variante del procedimiento se documentó después de la validación y todavía no se ejecutó en la VM.*

**Qué contiene un respaldo.** `<base>_<fecha>.dump`, su manifiesto `.dump.json` y, en las empresas, la carpeta `.dump.documentos/` con los PDF que la base referencia, comprobados por SHA-256. Los tres van juntos: no separarlos ni renombrarlos. Si un PDF falta o no coincide, el respaldo falla y no se actualiza.

**Qué hace la restauración con los PDF.** Sólo **agrega los que faltan**; no sobrescribe ni elimina. Si un PDF existente no coincide con el del respaldo, informa el conflicto y **no restaura la base**. La base anterior queda como `<base>_previa_<fecha>`; eliminarla es una decisión manual.

**Cambiar de versión.** Cargar la imagen (`docker load` o `docker build`) no cambia nada. Con SES detenido: ejecutar el plan y la actualización con la versión nueva, sin editar todavía `.env`:

```
sudo SES_ESTABLE_VERSION=<versión nueva> docker compose run --rm mantenimiento node scripts/actualizarGlobal.mjs
sudo SES_ESTABLE_VERSION=<versión nueva> docker compose run --rm mantenimiento node scripts/actualizarEmpresa.mjs --database <base>
```

(y con `--execute --confirm-database <base>` cada una que tenga pendientes). Después, poner la versión nueva en `SES_ESTABLE_VERSION` de `.env` y `sudo docker compose up -d ses-estable`.

**Volver a la imagen anterior** no toca datos ni restaura nada automáticamente. **SES no comprueba la estructura de la base al arrancar**: la incompatibilidad sólo la detecta el procedimiento de mantenimiento. Antes, con SES detenido, ejecutar **los planes con la imagen anterior** (`SES_ESTABLE_VERSION=<versión anterior>`, sin `--execute`). Si responden «la base tiene migraciones que este paquete no incluye», no volver atrás sin decidirlo: la regla es corregir hacia adelante (documento 10, sección 10). Si no, cambiar `.env` y `up -d`. No borrar las imágenes anteriores.

**Límites.** Restaurar PostgreSQL **no restaura HFSQL** (WinDev). No se incluyen `/srv/ses/.env` ni `/srv/ses/config` (configuración y claves: guardarlas aparte). **Pendiente antes de producción:** recuperación completa en otro VPS, respaldos externos, automatización y rotación. No eliminar bases `_previa_`, respaldos ni imágenes sin autorización.

## 12. Validación del paso 2 en VirtualBox

Usar sólo las bases de prueba. `BASE` es la base de la empresa.

**A. Preparar.** En Windows, generar el paquete (`--sin-commit`) y copiarlo con `scp` (sección 2). En la VM:

```
cd ~/<paquete nuevo>
VERSION=$(grep -oP '"version": "\K[^"]+' VERSION.json); echo $VERSION
sudo docker build -t ses-compras:$VERSION .
sudo cp compose.yaml /srv/ses/compose.yaml
sudo mkdir -p /srv/ses/datos/respaldos && sudo chown 1000:1000 /srv/ses/datos/respaldos
sudo nano /srv/ses/.env      # SES_ESTABLE_VERSION=<la nueva>
cd /srv/ses
sudo docker compose up -d
BASE=<base de la empresa>
```

**B. Respaldo a pedido.** Detener SES y respaldar `$BASE` y `ses_global`. Esperado: `RESPALDADA`, `documentos: 2` en la empresa; `sudo ls -R /srv/ses/datos/respaldos` muestra ambos PDF. Comprobar que SES no ve los respaldos: `sudo docker compose up -d ses-estable` y `sudo docker compose exec ses-estable ls /datos` (sin `respaldos`).

**C. PDF ausente.** Detener SES. Elegir un PDF (`sudo find /srv/ses/datos/documentos -name '*.pdf'`), moverlo aparte (`sudo mv <ruta> ~/pdf-aparte`) y respaldar: debe fallar con «falta documentos/...» y no dejar archivos nuevos. Devolverlo (`sudo mv ~/pdf-aparte <ruta>`).

**D. Restauración con documentos.** Arrancar SES, cargar un PDF nuevo (queda pendiente), detener, respaldar `$BASE`. Arrancar, eliminar ese documento desde SES, detener y **restaurar** ese respaldo. Arrancar: deben volver el documento y su PDF.

**E. Conflicto.** Detener SES, guardar una copia de un PDF (`sudo cp -p <ruta> ~/pdf-original`), alterarlo (`echo x | sudo tee -a <ruta> >/dev/null`) y restaurar el respaldo de D: debe informar «Conflicto de documentos» y no restaurar. Reponerlo (`sudo cp ~/pdf-original <ruta>`).

**F. Actualización con migración y vuelta atrás** (con SES detenido). Imagen de prueba a partir de una **copia** del paquete, con una migración descartable:

```
cp -r ~/<paquete nuevo> ~/prueba-migracion
mkdir ~/prueba-migracion/backend/prisma/migrations/20990101000000_prueba_descartable
echo 'CREATE TABLE prueba_descartable (id INTEGER);' > ~/prueba-migracion/backend/prisma/migrations/20990101000000_prueba_descartable/migration.sql
sudo docker build -t ses-compras:prueba-migracion ~/prueba-migracion
cd /srv/ses
sudo SES_ESTABLE_VERSION=prueba-migracion docker compose run --rm mantenimiento node scripts/actualizarEmpresa.mjs --database $BASE
sudo SES_ESTABLE_VERSION=prueba-migracion docker compose run --rm mantenimiento node scripts/actualizarEmpresa.mjs --database $BASE --execute --confirm-database $BASE
```

Esperado: `ACTUALIZADA` y ruta del respaldo previo. Luego ejecutar el plan con la versión normal (sin la variable): debe responder que la base es más nueva que el paquete. Restaurar el respaldo previo: el plan normal vuelve a `SIN_CAMBIOS`. Al final, `sudo docker image rm ses-compras:prueba-migracion` y `rm -r ~/prueba-migracion`.

**G. `ses_global`.** Con SES detenido, restaurar el respaldo de `ses_global` de B. Arrancar e ingresar (puede pedir iniciar sesión de nuevo).

**Al terminar:** `sudo docker compose up -d`, comprobar `healthy` y que se ven los documentos. Informar el resultado de cada punto.

### Resultado (13/12/2026)

Las pruebas A-G fueron satisfactorias (ejecutadas manualmente por el propietario), sin cambios de código:

- **A.** Imagen `ba44f98-sin-commit` construida; reemplazó a la anterior sin reiniciar PostgreSQL.
- **B.** Respaldo a pedido de `compras_prueba` y `ses_global`, con los PDF referenciados; SES operativo no ve los respaldos.
- **C.** Con un PDF ausente el respaldo se rechazó, sin dejar archivos incompletos.
- **D.** Se eliminó la factura de Nanni y se recuperaron el registro y el PDF, visualizado desde el navegador.
- **E.** El PDF alterado se detectó en el plan y en la ejecución, y la restauración se rechazó; repuesto el original, SHA-256 idénticos.
- **F.** Imagen experimental `prueba-migracion`: migración pendiente detectada, respaldo previo automático y actualización estructural correcta; el plan con la imagen anterior rechazó la base «más nueva que el paquete»; restaurado el respaldo previo, `SIN_CAMBIOS`.
- **G.** Restauración de `ses_global` correcta. Arranque final con continuidad de la sesión `AdminPrueba` y listado con las tres facturas.

## 13. Publicación por Cloudflare Tunnel y HTTPS (paso 3)

**Estado: validado en VirtualBox (14/12/2026), con las pruebas pendientes de la sección 14.** `cloudflared` es un contenedor aparte, con versión fija, que sale hacia Cloudflare y entrega el tráfico a `ses-estable:3001`. No se abre ningún puerto de entrada. El acceso local (`127.0.0.1:3001` por túnel SSH) se conserva para administración y contingencias.

**Entorno de pruebas actual:** `https://pruebas.ses-erp.com`, túnel permanente `ses-pruebas`; dominio `ses-erp.com` adquirido en Hostinger y administrado en Cloudflare (plan Free). El nombre comercial definitivo no está decidido.

**Requisitos (los crea el responsable):** cuenta de Cloudflare y un dominio administrado en ella. El nombre público es **único y neutro**, por ejemplo `ses.<dominio>` (no «estable» ni «piloto»): cuando exista SES Central se cambia sólo el destino del túnel y los usuarios conservan el enlace. Los nombres de los menús del panel pueden variar.

Respetar este orden:

**1. Supervisor activado.** La activación inicial no pide autenticación: sin este paso, el primero que abra la dirección podría definir la clave.

```
sudo docker compose exec -T postgres psql -U ses_admin -d ses_global -c "SELECT login, activo, password_hash IS NOT NULL AS activado FROM ses_usuarios WHERE rol = 'ADMIN_SES'"
```

Todas las filas deben mostrar `activado = t`. Revisar además que las claves no sean de prueba fáciles de adivinar.

**2. Crear el túnel** (Zero Trust → Networks → Tunnels → tipo Cloudflared) y copiar el token. **Todavía no agregar el nombre público.**

**3. Restringir el acceso de pruebas con Cloudflare Access, antes de publicar el nombre:** Access → Applications → Self-hosted, dominio `ses.<dominio>` (todo el sitio, sin ruta), política *Allow* sólo con los correos autorizados e ingreso por código enviado al correo (One-time PIN), duración de sesión 24 horas.

**4. Nombre público** del túnel: `ses.<dominio>` → tipo **HTTP**, destino `ses-estable:3001`. En la configuración de ese nombre público, exigir además el token de Access (**Protect with Access**, con el *team name* y el *AUD tag* de la aplicación de Access), para que `cloudflared` rechace solicitudes que no pasaron por Access; comprobar en `docker compose logs cloudflared` que la configuración aplicada muestra `required=true`, `teamName` y `audTag`. En SSL/TLS → Edge Certificates, activar **Always Use HTTPS** (redirige con 301).

**5. Configurar el servidor.**

```
sudo cp ~/<paquete>/compose.yaml /srv/ses/compose.yaml
sudo cp ~/<paquete>/cloudflared.ejemplo.env /srv/ses/config/cloudflared.env
sudo chmod 600 /srv/ses/config/cloudflared.env
sudo nano /srv/ses/config/cloudflared.env     # TUNNEL_TOKEN=...
sudo nano /srv/ses/config/ses-estable.env     # SES_FRONTEND_ORIGINS=http://localhost:3001,https://ses.<dominio>
sudo nano /srv/ses/.env                       # COMPOSE_PROFILES=publicacion
cd /srv/ses
sudo docker compose up -d
sudo docker compose ps
sudo docker compose logs cloudflared          # «Registered tunnel connection»
```

El primer `up -d` recrea los contenedores para aplicar las redes separadas; los datos están en directorios del anfitrión y no se pierden. No agregar `SES_AUTH_COOKIE_SECURE=false`. No escribir el token en documentos ni mensajes.

**OCR.** `OPENAI_API_KEY` se escribe sólo en `/srv/ses/config/ses-estable.env` (permisos 600), nunca en documentos, comandos ni mensajes, y se aplica con `sudo docker compose up -d ses-estable`.

**Operación.** Sin publicar: dejar `COMPOSE_PROFILES=` vacío, `sudo docker compose stop cloudflared`. Durante un mantenimiento (SES detenido) la dirección pública responde un error 502; con `cloudflared` detenido responde el error 1033. No crear reglas de caché para `/api`.

### Límite de intentos de autenticación (Cloudflare Free)

Según la [documentación de Cloudflare](https://developers.cloudflare.com/waf/rate-limiting-rules/) consultada el 13/12/2026, el plan gratuito permite **una** regla, que filtra por ruta, cuenta **por dirección IP** en períodos de **10 segundos** y bloquea durante **10 segundos**. Regla propuesta (Security → WAF → Rate limiting rules):

- Expresión: `(starts_with(lower(http.request.uri.path), "/api/auth/login")) or (starts_with(lower(http.request.uri.path), "/api/auth/activar-supervisor"))`
- Umbral: **10 solicitudes en 10 segundos** por IP; acción: bloquear 10 segundos.

No incluir `/api/auth/` completo: la aplicación consulta `/api/auth/me` y el contexto de empresa durante el uso normal. Varios operadores del mismo comercio comparten IP; el umbral deja margen para eso. SES acepta la ruta con mayúsculas o barra final, por eso la expresión normaliza y compara el comienzo; la igualdad literal deja variantes fuera del límite de intentos. Para publicar mediante SES Central, aplicar la cobertura de ambos prefijos descrita en la sección 15.

**Alcance real:** frena ráfagas, pero sigue permitiendo del orden de 40.000 intentos diarios por IP. No reemplaza claves fuertes. Un bloqueo por usuario en SES requeriría cambiar código (no autorizado).

## 14. Validación del paso 3 en VirtualBox

Sólo con datos de prueba. Registrar el resultado de cada punto.

1. **Arranque.** `sudo docker compose ps`: tres servicios activos; el registro de `cloudflared` muestra la conexión.
2. **Acceso restringido.** Desde una ventana privada, la dirección pide Cloudflare Access; un correo no autorizado no recibe acceso. `http://ses.<dominio>` redirige a HTTPS.
3. **Autenticación.** Ingreso, recarga, navegación interna, cierre de sesión e ingreso de nuevo. En las herramientas del navegador, la cookie de sesión figura `Secure`, `HttpOnly` y `SameSite=Lax`. Tras `sudo docker compose restart ses-estable` la sesión continúa. Si aparece un 401 en `/api/auth/identificar` (como en el Quick Tunnel), anotar el cuerpo de la respuesta.
4. **CORS** (en la VM): `curl -si -X POST -H 'Origin: https://ajeno.example' -H 'Content-Type: application/json' -d '{"login":"x"}' http://localhost:3001/api/auth/identificar | head -1` → responde **HTTP 500** sin conceder permiso CORS (no es 200).
5. **Documentos** por la dirección pública: un JPEG, un PDF cercano a 25 MiB y una captura móvil de varias fotos desde un teléfono real; se visualizan después.
6. **Tiempos de IA** (llamadas con costo: sólo con autorización expresa). Medir en la pestaña Red la duración de cada extracción e interpretación y anotar si aparece un error 524 (Cloudflare corta alrededor de los 120 segundos). No se modifica el circuito: se decide con las mediciones.
7. **Puertos**, desde otra máquina: `Test-NetConnection <IP de la VM> -Port 3001` y `-Port 5432` (PowerShell) deben fallar. En la VM, comprobar la separación de redes con `sudo docker network inspect ses_borde --format '{{range .Containers}}{{.Name}} {{end}}'` → sólo `cloudflared` y `ses-estable`.
8. **Límite de intentos.** Desde un navegador o `curl` repetido sobre `/api/auth/login` (también con mayúsculas), comprobar el bloqueo y que el uso normal no se ve afectado. Con Access activo, hacerlo desde el navegador ya autorizado.
9. **Recuperación.** Reiniciar la VM: los servicios y el túnel vuelven solos. Detener `cloudflared`: el acceso local sigue funcionando. Cambiar `SES_ESTABLE_VERSION` entre dos imágenes: el enlace no cambia.
10. **Acceso local** de contingencia: `ssh -p 2222 -L 3001:localhost:3001` e ingreso por `http://localhost:3001`.

### Resultado (14/12/2026)

Validación ejecutada por el propietario en VirtualBox, sin cambios de código.

**Comprobado:**

- Publicación de `https://pruebas.ses-erp.com` con `cloudflared` 2026.12.0 en Docker; HTTPS válido y redirección 301 desde HTTP.
- Cloudflare Access con código por correo autorizado; el acceso público sin autenticación se rechaza. Los registros de `cloudflared` muestran la validación del token exigida (`required=true`, `teamName`, `audTag`).
- Ingreso de SES, persistencia de sesión, recarga y cierre; cookie `ses_session` con `Secure`, `HttpOnly` y `SameSite=Lax`.
- CORS para `localhost:3001` y `pruebas.ses-erp.com`.
- Regla de limitación aplicada tal como está en la sección 13; el plan gratuito aceptó `lower` y `starts_with`. HTTP 429 en el intento 11, en `/api/auth/login` y en `/api/auth/LOGIN`, y recuperación posterior del acceso legítimo.
- Redes `ses_borde` y `ses_datos` separadas; PostgreSQL sin puertos publicados y SES sólo en `127.0.0.1:3001`. Las pruebas externas de 3001 y 5432 fueron negativas; como la VM usa NAT, se complementaron con la inspección de Docker.
- `COMPOSE_PROFILES=publicacion` persistente; tras reiniciar Ubuntu volvieron solos los tres contenedores.
- Con `cloudflared` detenido: error 1033 en la dirección pública, acceso local por SSH operativo y recuperación posterior.
- Cambio de etiqueta de imagen y recreación de SES sin tocar Cloudflare ni perder datos; se volvió a `ba44f98-sin-commit`, con SES y PostgreSQL `healthy`.
- Carga y visualización remota de documentos; captura móvil real simple y multipágina (una de tres páginas, 2,5 MB). Los seis documentos existentes se conservaron.
- `OPENAI_API_KEY` configurada en el servidor y OCR ejecutado correctamente a través de Internet.

**Medición de IA** (WineRod A 0014-00094172): modelo `gpt-6.1-terra`, motor `LIVIANO_TERRA`, razonamiento `low`; 26.521 ms en el backend y 26,64 s en el navegador; 6.124 tokens de entrada, 2.074 de salida, 8.198 en total; HTTP 200, sin error 524. Los registros no informan el costo. No se llegó a la interpretación económica de Terra ni se registró el comprobante.

**Medición posterior (14/12/2026, imagen `460c6cf`).** WineRod completó la interpretación económica y el Review a través de `https://pruebas.ses-erp.com`: modelo `gpt-6.1-terra` con razonamiento `low` (verificado en PostgreSQL; el log de esa imagen informa por error `gpt-6-astra`), 49.934 ms, sin error 524. No se registró el comprobante.

**Pendiente, no aprobado:**

- Carga de un PDF cercano a 25 MiB.
- Vuelta a la imagen anterior entre versiones de distinto contenido (el cambio hacia adelante, `ba44f98-sin-commit` → `460c6cf`, se probó el 14/12/2026).
- Rechazo de un token de Access inválido por `cloudflared`: se comprobó la configuración aplicada y el acceso restringido, sin desactivar protecciones.
- CORS responde HTTP 500 ante un origen no autorizado (no concede permiso, pero no es una respuesta prolija).
- Del paso 2: el procedimiento seguro de la clave administrativa de PostgreSQL (sección 11) sigue sin ejecutarse.

## 15. SES Central (opcional; validado en la VM el 15/12/2026)

SES Central atiende la administración del Supervisor en un proceso propio (documento 10, sección 20.6). Empresas y usuarios funcionan con SES detenido; parámetros y mantenimiento necesitan `ses-estable` en ejecución.

1. Con una imagen que ya incluya Central, agregar `central` a `COMPOSE_PROFILES` en `/srv/ses/.env` (copiar antes el `compose.yaml` del paquete).
2. `sudo docker compose up -d ses-central`
3. Desde Windows, `ssh -p 2222 -L 3002:localhost:3002` e ingresar por `http://localhost:3002`.

`SES_CENTRAL_VERSION` permite usar una imagen distinta de la de SES; `SES_CENTRAL_ORIGINS` debe coincidir con la dirección de ingreso. Actualizar Central y `ses_global` sigue las reglas de la sección 20.1, puntos 24 a 28.

### Acceso único (documento 10, sección 20.7; validado en la VM y con Cloudflare el 16/12/2026)

SES Central pasa a ser la única dirección: ingreso de todos los usuarios, administración del Supervisor y SES Compras en `/compras/`. Requiere una imagen que lo incluya, tanto en `ses-estable` como en `ses-central`.

1. En `/srv/ses/.env`: perfil `central` en `COMPOSE_PROFILES` y `SES_CENTRAL_ORIGINS=http://localhost:3002,https://ses.<dominio>`.
2. `sudo docker compose up -d` y comprobar por túnel SSH en `http://localhost:3002`.
3. Antes de cambiar el destino público, conservar Cloudflare Access para todo el host y verificar que `cloudflared` sigue exigiendo su token. Ampliar la regla de límite de intentos existente para cubrir ambos prefijos con esta expresión:

   ```text
   (starts_with(lower(http.request.uri.path), "/api/auth/login")) or
   (starts_with(lower(http.request.uri.path), "/api/auth/activar-supervisor")) or
   (starts_with(lower(http.request.uri.path), "/compras/api/auth/login")) or
   (starts_with(lower(http.request.uri.path), "/compras/api/auth/activar-supervisor"))
   ```

   Comprobar la cobertura de ambas operaciones con mayúsculas y con barra final. La igualdad literal sobre las cuatro rutas es insuficiente. El límite se aplica a los intentos de ingreso y activación, mientras que Access sigue protegiendo todo el host.

4. Con la protección verificada y la validación local satisfactoria, cambiar el destino HTTP del nombre público de `ses-estable:3001` a `ses-central:3002`, sin cambiar el nombre ni el túnel. Para volver atrás, restaurar el destino anterior.

**Resultado (16/12/2026).** Con la imagen `dd62097-sin-commit` y sin migraciones funcionaron el ingreso único (`localhost:3002` y `pruebas.ses-erp.com`), el OCR de un JPEG y de un PDF, la captura móvil, y la indisponibilidad y recuperación de Compras sin reiniciar Central. La regla de límite de intentos quedó ampliada a ambos prefijos con los mismos límites y Access protege todo el host. No se probaron peticiones que excedan el límite de lectura de Cloudflare.

**Pendiente de infraestructura: DNS de la VM.** Si la VM no resuelve nombres (por ejemplo, fallan `cloudflared` o las llamadas a OpenAI), la corrección temporal es:

```
sudo resolvectl dns enp0s3 8.8.8.8 1.1.1.1
```

No es permanente: se pierde al reiniciar. Su configuración definitiva está pendiente.

### Instancias comerciales A y B (documento 10, sección 20.8; validado en VirtualBox el 16/12/2026)

**Nombres:** las secciones anteriores de esta guía llaman `ses-estable` a lo que ahora es `ses-a`.

Dos versiones de SES pueden convivir. Los servicios son `ses-a` y `ses-b` (nombres permanentes; ESTABLE y PILOTO son roles que se registran aparte). Comparten PostgreSQL, bases, documentos y la configuración (`ses-estable.env`, nombre que se conserva). Central dirige a cada empresa a su instancia.

**Usar sólo A** (lo habitual): dejar `SES_B_VERSION` vacía y no agregar `instancia-b` a `COMPOSE_PROFILES`. `ses-b` no arranca y `ses-central` tolera que no exista. Antes de aplicar, `sudo docker compose config --quiet` no debe dar error.

**Actualizar la VM** (con el paquete que incluya este cambio). El orden importa: el `compose.yaml` **anterior** nombra el servicio `ses-estable` y el nuevo lo llama `ses-a`, así que se detiene y se respalda con el anterior, y sólo después se lo reemplaza. La migración de `ses_global` viaja en la imagen nueva y la ejecuta el servicio `mantenimiento` **con la configuración nueva**.

1. **Preparar sin afectar el servicio.** Construir la imagen (`docker build -t ses-compras:<versión> <carpeta>`) y guardar copias de la configuración vigente: `cd /srv/ses && sudo cp -p compose.yaml compose.yaml.antes-ab && sudo cp -p .env .env.antes-ab`. Todavía no cambiar nada más.
2. **Detener y respaldar con el `compose.yaml` anterior** (sigue en su lugar): `sudo docker compose stop ses-estable ses-central` (`ses-central` sólo si ya estaba en ejecución) y respaldar `ses_global` y cada base de empresa con `respaldar.mjs` (servicio `mantenimiento` con la imagen anterior). Los respaldos previos no se tocan: cada uno lleva su fecha. Comprobar que cada uno figure como respaldado.
3. **Poner la configuración nueva.** Copiar el `compose.yaml` del paquete y poner en `/srv/ses/.env` `SES_A_VERSION=<versión>` (puede dejarse `SES_ESTABLE_VERSION` con la anterior, que ya no se usa mientras `SES_A_VERSION` esté definida). `sudo docker compose config --quiet` no debe dar error.
4. **Migrar `ses_global` con la imagen nueva:** `sudo docker compose run --rm mantenimiento node scripts/actualizarGlobal.mjs --execute --confirm-database ses_global`. El servicio `mantenimiento` usa ahora `SES_A_VERSION`; el script hace además su propio respaldo previo. La migración agrega `ses_instancias` e `instancia_id` y deja todas las empresas en A. No requiere migrar las bases de las empresas.
5. **Iniciar:** `sudo docker compose up -d --remove-orphans`. `ses-estable` queda reemplazado por `ses-a` (el aviso de contenedor huérfano es esperable). Desde acá los comandos nombran `ses-a` (por ejemplo `stop ses-a`).
6. Con una sola instancia no hay que hacer nada más: `ses-central` ya conoce `ses-a` y `ses-b`, y las empresas están en A.

**Volver atrás** (la migración es compatible con el código anterior: no hace falta restaurar bases): `sudo docker compose down --remove-orphans`, restaurar `compose.yaml.antes-ab` y `.env.antes-ab` y `sudo docker compose up -d`. Si hiciera falta una base, los respaldos de los pasos 2 y 4 se restauran con `restaurarBase.mjs`.

#### Validar dos versiones distintas (VirtualBox)

La coexistencia sólo se prueba si el identificador de cada versión (el campo `version` de `VERSION.json`) es realmente distinto. Dos paquetes del mismo commit, o dos `--sin-commit`, dan **el mismo** identificador: no sirven. Con el árbol limpio y ya confirmado (en Windows, desde la raíz del repositorio):

```
node scripts/prepararPaquete.mjs C:\Users\Dario\paquetes-ses\a
git tag ses-prueba-b
node scripts/prepararPaquete.mjs C:\Users\Dario\paquetes-ses\b --etiqueta ses-prueba-b
git tag -d ses-prueba-b
```

A se prepara **antes** de crear la etiqueta (su versión es el hash del commit, o su etiqueta si ya tiene una; con varias, agregar `--etiqueta` también en A) y B después, con `--etiqueta` porque el commit puede quedar con más de una (su versión es la etiqueta temporal, que se elimina enseguida para no afectar otros paquetes). Si existe un commit posterior, sirve también prepararlo desde él. Comprobar que difieren (debe imprimir dos valores y terminar sin error):

```
node -e "const a=require('C:/Users/Dario/paquetes-ses/a/VERSION.json').version,b=require('C:/Users/Dario/paquetes-ses/b/VERSION.json').version;console.log(a,b);process.exit(a===b?1:0)"
```

En la VM, con ambos paquetes copiados:

1. Construir las dos imágenes (`docker build -t ses-compras:<versión> <carpeta>`) y confirmar que cada una trae lo suyo, con dos valores distintos: `sudo docker run --rm ses-compras:<versión> cat /app/VERSION.json`, y que su frontend la lleva: `sudo docker run --rm ses-compras:<versión> sh -c "grep -l <versión> /app/frontend/dist/assets/*.js"`.
2. En `/srv/ses/.env`: `SES_A_VERSION=<versión de a>`, `SES_B_VERSION=<versión de b>` y `COMPOSE_PROFILES=publicacion,central,instancia-b`. Es la única comprobación de que no coinciden: Compose no la hace. Aplicar la migración de `ses_global` como arriba y `sudo docker compose up -d`.
3. `sudo docker compose logs ses-a ses-b | grep Versión`: cada instancia informa su versión.
4. Asignar una empresa de prueba **inactiva** a B (con `--execute`, ver abajo) y reactivarla desde SES Central. Ingresar con un usuario de cada empresa por la dirección única. En las herramientas del navegador (Red), las peticiones a `/compras/api` llevan `x-ses-version` con la versión de **su** instancia, distinta en cada empresa.
5. Detener una instancia (`sudo docker compose stop ses-b`): sus empresas ven «SES Compras no está disponible»; las de A y SES Central siguen. Repetir con la otra y volver a arrancar sin reiniciar Central.
6. Comprobar el rechazo de una instancia incorrecta desde la VM, con las cookies de un navegador (no pegarlas en chats): `curl -s -H 'x-ses-version: <versión de b>' -b 'ses_session=<cookie de una empresa de A>' http://127.0.0.1:3003/api/comprobantes/tipos` → 403 `INSTANCIA_INCORRECTA`; el mismo pedido a `127.0.0.1:3001` con una versión que no es la de A → 409 `FRONTEND_INCOMPATIBLE`.
7. Con la empresa en B, en SES Central: Parámetros y Mantenimiento (anunciar, cancelar) actúan sobre B. Con B detenida, su fila figura «Instancia no disponible» y las acciones de A siguen.

**Asignar una empresa a B** (pruebas; **sólo empresas inactivas**):

```
sudo docker compose run --rm mantenimiento node scripts/asignarInstancia.mjs --empresa <id> --instancia B --execute
```

Sin `--execute` sólo informa. Después, reactivar la empresa desde SES Central. La base de esa empresa debe corresponder a la versión de B: el script no migra ni revisa. Si B está detenida, sus empresas figuran como no disponibles; A y Central no se afectan. Cada backend atiende sólo a las empresas de su instancia, también en sus operaciones de Supervisor sobre parámetros y mantenimiento.

#### Actualizar una empresa activa y trasladarla (documento 10, sección 20.9; validado en VirtualBox el 17/12/2026)

Requisitos: las dos instancias en ejecución (`COMPOSE_PROFILES` con `instancia-b`), **ambas** construidas con un paquete que incluya este procedimiento (sus versiones pueden ser distintas), y el `compose.yaml` del paquete nuevo. Las imágenes anteriores, incluidas `9b33a4a-sin-commit` y `ses-prueba-b-sin-commit`, no sirven. Ejemplo de A a B:

1. En SES Central, Mantenimiento: **anunciar** para la empresa, esperar el bloqueo y **confirmar**.
2. Plan (no modifica nada; comprueba también que las dos instancias sirvan). `SES_A_VERSION=<versión destino>` hace que `mantenimiento` use la imagen de destino, sin tocar `.env`:
   ```
   sudo SES_A_VERSION=<versión de B> docker compose run --rm mantenimiento node scripts/trasladarEmpresa.mjs --database <base> --instancia B
   ```
3. Ejecutar:
   ```
   sudo SES_A_VERSION=<versión de B> docker compose run --rm mantenimiento node scripts/trasladarEmpresa.mjs --database <base> --instancia B --execute --confirm-database <base>
   ```
   Debe terminar con `"estado": "TRASLADADA"`. Anotar la ruta del respaldo. No pulsar «Habilitar» mientras corre.
4. En SES Central, **habilitar** la empresa. Sus usuarios vuelven a ingresar.

Validado por el propietario con `dcd7a06-sin-commit` (A) y `ses-4a-b-sin-commit` (B), trasladando de B a A sin migraciones ni parámetros que aplicar, incluido un fallo con el destino detenido; el alcance de lo comprobado está en el documento 10, sección 20.9.

**Si falla**, la empresa sigue bloqueada, en el origen y, si se usó `--execute`, **sin confirmar**: en SES Central figura como bloqueada y **ya no se puede cancelar** ese mantenimiento. Para seguir, **confirmarla de nuevo** y entonces corregir y repetir, o restaurar el respaldo informado con `restaurarBase.mjs` (más arriba) y habilitar. Habilitar se rechaza si la base no corresponde a la versión del origen. Para volver atrás **antes de habilitar** un traslado ya hecho: restaurar ese respaldo, trasladar de nuevo a la instancia anterior con su versión y habilitar.

#### Resultado (16/12/2026)

Validación del propietario en VirtualBox, con las imágenes `9b33a4a-sin-commit` (A) y `ses-prueba-b-sin-commit` (B): mismo código y distinto identificador, verificado también en los frontends compilados. Como los cambios no tenían commit, ambos paquetes se prepararon con `--sin-commit` y B con la etiqueta temporal `ses-prueba-b`, lo que da identificadores distintos.

- **Actualización:** respaldo de `ses_global`, `compras_prueba` (6 documentos) y `compras_prueba_b` (3); servicios anteriores detenidos antes de reemplazar Compose; `docker compose config` correcto con ambas instancias; migración de `ses_global` correcta, con las dos empresas en A; los cinco servicios arrancaron.
- **Dos versiones:** Empresa de Prueba B se desactivó, se asignó a B y se reactivó; AdminPrueba y AdminPruebaB operaron a la vez por Cloudflare, cada uno con su versión en las respuestas de mantenimiento; documentos conservados (6 y 3).
- **Independencia:** cada instancia se detuvo y recuperó por separado, con las sesiones conservadas; el anuncio de mantenimiento de B desde Central no afectó a A; la consulta de parámetros de B funcionó.
- **Rechazo:** con una sesión válida de B y `x-ses-version` de A, `FRONTEND_INCOMPATIBLE`.

**No ejercitado:** ciclo completo de mantenimiento, recarga automática de una pestaña antigua, traslado operativo de empresas activas y el rechazo `INSTANCIA_INCORRECTA` (paso 6, primera parte; cubierto sólo por pruebas automatizadas).

### Distribuir una versión (documento 10, sección 20.9, 4B; ciclo validado en VirtualBox el 17/12/2026)

**Requisitos.** SES Central y las dos instancias con imágenes que incluyan 4B, `ses_global` migrada con esa imagen (`actualizarGlobal.mjs --execute --confirm-database ses_global`, con respaldo previo) y `COMPOSE_PROFILES` con `central` e `instancia-b`. Fijar `SES_CENTRAL_VERSION` en `.env`: vacía, SES Central sigue a `SES_A_VERSION`, y después de una promoción A recibe la versión PILOTO.

Los comandos se ejecutan con la imagen de la versión PILOTO. Sin `--execute` sólo informan:

```
sudo SES_A_VERSION=<versión PILOTO> docker compose run --rm mantenimiento node scripts/distribucionVersiones.mjs <acción> [opciones] [--execute]
```

1. Instalar la versión nueva en la instancia PILOTO (`SES_B_VERSION` o `SES_A_VERSION` según cuál sea; `estado` lo informa) y `sudo docker compose up -d`.
2. `registrar --execute`. Con `estado` se ven los identificadores de las empresas.
3. `piloto --empresa <id> --execute`.
4. En SES Central, anunciar y confirmar la piloto. `distribuir --empresa <id> --execute`. **Habilitar** y validar.
5. `aprobar --version <versión PILOTO> --execute`.
6. En SES Central, anunciar y confirmar las empresas a actualizar. `distribuir --empresa <id> --empresa <id> --execute` o `distribuir --todas --execute`. **Habilitar** las trasladadas.
7. Con todas las activas en PILOTO y habilitadas: `promover --execute`.

**Ante un fallo** la distribución se interrumpe y queda suspendida; lo ya actualizado sigue así. La empresa fallida queda como en «Si falla», más arriba. Las pendientes quedan confirmadas: cancelarlas o habilitarlas. Para seguir: corregir, `aprobar` de nuevo, confirmar y repetir. Ante un error funcional detectado después: `suspender --execute`.

**Empresa inactiva** (antes de reactivarla): con la imagen de la versión ESTABLE, `trasladarEmpresa.mjs --database <base> --instancia <ESTABLE> --execute --confirm-database <base>` (no requiere mantenimiento); después, reactivarla desde SES Central.

#### Validación de 4B en la VM (ejecutada el 17/12/2026)

El propietario completó el ciclo con este procedimiento; lo comprobado y lo que no está en el documento 10, sección 20.9. Después de la promoción, el `mantenimiento` por defecto (imagen de A) es el de la versión PILOTO.

Paquetes `4b-a` (`ses-4b-a-sin-commit`, para A) y `4b-b` (`ses-4b-b-sin-commit`, para B), con el mismo código. Parte del estado que dejó la validación de 4A: ambas empresas en A. `compose.yaml` no cambia; hay una migración de `ses_global` y ninguna de empresas.

**Instalar.**

1. Copiar las carpetas a la VM y construir `ses-compras:ses-4b-a-sin-commit` y `ses-compras:ses-4b-b-sin-commit`.
2. Con las empresas operativas: `cd /srv/ses && sudo cp -p .env .env.antes-4b` y `sudo docker compose stop ses-a ses-b ses-central`.
3. En `.env`: `SES_A_VERSION=ses-4b-a-sin-commit`, `SES_B_VERSION=ses-4b-b-sin-commit`, `SES_CENTRAL_VERSION=ses-4b-a-sin-commit` (explícita: SES Central no sigue a A) y `COMPOSE_PROFILES=publicacion,central,instancia-b`.
4. `sudo docker compose run --rm mantenimiento node scripts/actualizarGlobal.mjs --execute --confirm-database ses_global`. **Respalda `ses_global` antes de migrarla**: anotar la ruta. Debe aplicar sólo `20261217000000_distribucion_versiones` y terminar en `ACTUALIZADA`.
5. `sudo docker compose up -d`.

**Validar el ciclo.** Definir en la sesión, dentro de `/srv/ses`:

```
dist4b() { sudo SES_A_VERSION=ses-4b-b-sin-commit docker compose run --rm mantenimiento node scripts/distribucionVersiones.mjs "$@"; }
```

1. `dist4b estado` (A ESTABLE, B PILOTO; anotar los identificadores) y `dist4b registrar --execute`.
2. `dist4b piloto --empresa <id de la piloto> --execute`.
3. SES Central: anunciar y confirmar la piloto. `dist4b distribuir --empresa <id> --execute`. Habilitar e ingresar.
4. SES Central: anunciar y confirmar la otra. `dist4b distribuir --empresa <id> --execute` debe rechazarse por falta de aprobación.
5. `dist4b aprobar --version ses-4b-b-sin-commit --execute`.
6. `dist4b distribuir --todas --execute`. Habilitar e ingresar.
7. `dist4b promover`, luego `dist4b promover --execute` y `dist4b estado`: B ESTABLE, A PILOTO.

**Volver a las imágenes anteriores** (sin empresas en mantenimiento): `sudo docker compose down --remove-orphans`, restaurar `.env.antes-4b` y `sudo docker compose up -d`. La migración es compatible con el código anterior: no hace falta restaurar `ses_global`.

## 16. Publicar y descargar imágenes desde GHCR (documento 10, sección 20.10; validado en GitHub y VirtualBox el 17/12/2026, con dos publicaciones)

Es el circuito habitual. El manual (secciones 2, 3 y 9: paquete, `docker build`, `docker save` y `docker load`) queda como **contingencia**.

### Publicar (sólo con autorización expresa)

Requisito: el workflow `.github/workflows/publicar-imagen.yml` en `main`.

Nombres admitidos (documento 10, sección 21.9): SES Compras `v1.2.3` (oficial) o `v1.2.3-prueba.1`; SES Central `central-v1.2.3` o `central-v1.2.3-prueba.1`. Un mismo commit puede llevar una etiqueta de cada componente; al preparar el paquete a mano hay que indicar entonces `--etiqueta` (el workflow ya lo hace).

1. Etiquetar el commit ya probado y subir la etiqueta (una etiqueta no se mueve ni se reutiliza):
   ```
   git tag -a <versión> -m "<descripción>"
   git push origin <versión>
   ```
2. GitHub → repositorio → **Actions** → **Publicar imagen** → **Run workflow**: rama `main`, etiqueta `<versión>`.
3. Del resumen de la ejecución, anotar **versión, commit y la imagen por digest** (`ghcr.io/dariopeovich/ses-compras@sha256:…`).
4. Comprobar que el paquete `ses-compras` sea **Private**. En la primera publicación **apareció público**: en la configuración del paquete se desactivó la herencia de acceso del repositorio y se cambió la visibilidad, conservando el acceso de GitHub Actions. La segunda publicación, ya con el paquete privado, fue exitosa.

Un push no publica ni instala nada. Repetir una versión ya publicada se rechaza.

### Credencial de los servidores

Un token **clásico** de GitHub (Settings → Developer settings → Personal access tokens → Tokens (classic)) con **sólo** `read:packages` y con vencimiento (el usado vence a los 30 días: hay que renovarlo). Se escribe cuando Docker pide la contraseña: no va en comandos, archivos del repositorio ni conversaciones.

### Descargar e identificar

```bash
sudo docker login ghcr.io -u DarioPeovich
```

```bash
REF=ghcr.io/dariopeovich/ses-compras@sha256:<digest>
VERSION=<versión>
sudo docker pull $REF && sudo docker tag $REF ses-compras:$VERSION && sudo docker logout ghcr.io
sudo docker run --rm ses-compras:$VERSION cat /app/VERSION.json
sudo docker image inspect ses-compras:$VERSION --format '{{join .RepoDigests " "}}'
```

`VERSION.json` debe informar la versión y el commit anotados, y `RepoDigests`, el mismo digest. En producción se descarga **ese mismo digest**: no se reconstruye.

### Instalar en la PILOTO sin empresas (validado en A el 17/12/2026)

**Desde la promoción del 17/12/2026, A es ESTABLE y la PILOTO es B:** en los pasos siguientes usar `SES_B_VERSION`, `ses-b`, el puerto 3003 y `--instancia B`. El servicio `mantenimiento` sigue usando la imagen de `SES_A_VERSION`: para trasladar o distribuir hacia B, anteponer `SES_A_VERSION=<versión destino>` al comando.

No toca a B ni a SES Central (`SES_B_VERSION` y `SES_CENTRAL_VERSION` no cambian), ni migra bases.

1. `cd /srv/ses && sudo cp -p .env .env.antes-ghcr`
2. En `.env`: `SES_A_VERSION=<versión>`.
3. `sudo docker compose up -d --no-deps ses-a`
4. `sudo docker compose ps`: `ses-a` con la imagen nueva; `ses-b` y `ses-central` con las anteriores.
5. `curl -s http://127.0.0.1:3001/api/status`: la versión descargada. Las empresas de B siguen operando.
6. **Antes de iniciar una distribución**, sincronizar el registro de versiones: `sudo docker compose run --rm mantenimiento node scripts/distribucionVersiones.mjs registrar --instancia A --execute`.

**Volver atrás:** restaurar `.env.antes-ghcr` y repetir el paso 3.

El servicio `mantenimiento` usa la imagen de `SES_A_VERSION`: para operar las bases de las empresas de B, indicar su versión en el comando.

## 17. Ejecutor de infraestructura y consulta de versiones (documento 10, sección 21.3, 6A; validado en VirtualBox el 17/12/2026)

> **Nota (19/12/2026).** Este procedimiento es el registro de la validación de la etapa y usa los nombres de pantalla de ese momento («Mantenimiento y versiones», «Instalar en PILOTO», «Distribución de la versión PILOTO»). La interfaz vigente es **Actualización de versiones** y **Mantenimiento por empresa**: ver la sección 20.

SES Central muestra versiones, roles y empresas; el estado de los contenedores lo consulta a un servicio del anfitrión por un socket Unix. **No modifica nada.** Sólo cambia SES Central: A y B no se reinician.

### Preparar e instalar

En Windows (sin commit, sólo para validar; la versión queda `<commit>-sin-commit`):

```powershell
node scripts/prepararPaquete.mjs C:\Users\Dario\paquetes-ses\6a --sin-commit
```

```powershell
scp -r -P 2222 C:\Users\Dario\paquetes-ses\6a usuario@127.0.0.1:paquete-6a
```

En la VM. El ejecutor necesita **Node.js 24** en el anfitrión (`/usr/bin/node -v`); si falta, instalarlo como en `INSTALACION.md`, sección 1, punto 2.

```bash
sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin ses-ejecutor
sudo install -D -m 644 ~/paquete-6a/ejecutor/ejecutor.mjs /opt/ses-ejecutor/ejecutor.mjs
sudo install -m 644 ~/paquete-6a/ejecutor/ses-ejecutor.service /etc/systemd/system/ses-ejecutor.service
sudo systemctl daemon-reload && sudo systemctl enable --now ses-ejecutor
systemctl status ses-ejecutor --no-pager
sudo curl -s --unix-socket /var/lib/ses-ejecutor/ejecutor.sock http://localhost/v1/estado
```

La respuesta lista los cuatro servicios. Luego la imagen y SES Central (`<versión>` es la de `VERSION.json`):

```bash
sudo docker build -t ses-compras:<versión> ~/paquete-6a
cd /srv/ses && sudo cp -p compose.yaml compose.yaml.antes-6a && sudo cp -p .env .env.antes-6a
sudo cp ~/paquete-6a/compose.yaml compose.yaml
getent group ses-ejecutor | cut -d: -f3
```

En `.env` (si la variable ya existe, **modificar su línea**; no agregar otra), `SES_CENTRAL_VERSION=<versión>` y `SES_EJECUTOR_GID=<número del comando anterior>`. Después:

```bash
sudo docker compose config --quiet && sudo docker compose up -d --no-deps ses-central
sudo docker compose ps
```

### Validar

| Criterio | Cómo | Esperado |
| --- | --- | --- |
| Comunicación y estados | Supervisor → **Mantenimiento y versiones** | A ESTABLE y B PILOTO con sus versiones y empresas; servicios «En ejecución»; SES Central con la versión nueva |
| Diferencia de versiones | `sudo docker compose stop ses-b` y luego `start ses-b` | B «No responde» y «Detenido»; vuelve sola |
| Sólo el Supervisor | Abrir `/api/admin/infraestructura` sin sesión y con un usuario de empresa | 401 o 403 |
| Operaciones rechazadas | `sudo curl -s -X POST --unix-socket /var/lib/ses-ejecutor/ejecutor.sock http://localhost/v1/estado` y con `/v1/otra` | «Operación no autorizada» |
| Socket privado | `sudo -u nobody curl --unix-socket /var/lib/ses-ejecutor/ejecutor.sock http://localhost/v1/estado` | Permiso denegado |
| Central sin Docker | `sudo docker compose exec ses-central ls /var/run/docker.sock` | No existe |
| Ejecutor caído | `sudo systemctl stop ses-ejecutor`; anunciar y cancelar un mantenimiento; ingresar con un usuario de empresa | Aviso en la pantalla; lo demás funciona |
| Recuperación | `sudo systemctl start ses-ejecutor` | Los servicios reaparecen en unos 15 segundos, sin reiniciar nada más |

La diferencia entre versión registrada y en ejecución no se provoca en esta validación: está cubierta por las pruebas de desarrollo.

**Volver atrás:** restaurar `compose.yaml.antes-6a` y `.env.antes-6a`, `sudo docker compose up -d --no-deps ses-central` y `sudo systemctl disable --now ses-ejecutor`.

## 18. Buscar e instalar una versión en PILOTO (documento 10, sección 21.4, 6B; validado en VirtualBox el 17/12/2026, salvo la recuperación del criterio 6)

> **Nota (19/12/2026).** Este procedimiento es el registro de la validación de la etapa y usa los nombres de pantalla de ese momento («Mantenimiento y versiones», «Instalar en PILOTO», «Distribución de la versión PILOTO»). La interfaz vigente es **Actualización de versiones** y **Mantenimiento por empresa**: ver la sección 20.

Requiere la sección 17 ya aplicada. No hace falta cambiar `compose.yaml` ni publicar una versión nueva: se usa una ya publicada.

### Preparar

En Windows, desde la raíz del repositorio (reemplazar `usuario`):

```powershell
node scripts/prepararPaquete.mjs C:\Users\Dario\paquetes-ses\6b --sin-commit
```

```powershell
scp -r -P 2222 C:\Users\Dario\paquetes-ses\6b usuario@127.0.0.1:paquete-6b
```

```powershell
ssh -p 2222 -L 3002:127.0.0.1:3002 usuario@127.0.0.1
```

En la VM, antes de empezar: `SES_A_VERSION`, `SES_B_VERSION` y `SES_CENTRAL_VERSION` deben aparecer una sola vez cada una.

```bash
sudo grep -n "^SES_.*_VERSION" /srv/ses/.env
```

1. **Ejecutor.**

```bash
sudo install -m 644 ~/paquete-6b/ejecutor/*.mjs /opt/ses-ejecutor/
sudo install -m 644 ~/paquete-6b/ejecutor/ses-ejecutor.service /etc/systemd/system/ses-ejecutor.service
```

2. **Permisos.**

```bash
sudo chgrp ses-ejecutor /srv/ses/.env /srv/ses/config
sudo sh -c 'chgrp ses-ejecutor /srv/ses/config/*.env && chmod 640 /srv/ses/config/*.env'
sudo chmod 660 /srv/ses/.env
sudo chmod 750 /srv/ses/config
cd /srv/ses && sudo -u ses-ejecutor env HOME=/tmp docker compose --project-directory /srv/ses -f /srv/ses/compose.yaml config --quiet
```

El último comando no debe mostrar errores.

3. **Credencial** (token clásico de GitHub sólo con `read:packages`; se escribe en la VM, no se copia en comandos ni mensajes).

```bash
sudo install -d -m 750 -o root -g ses-ejecutor /etc/ses-ejecutor
sudo install -m 640 -o root -g ses-ejecutor /dev/null /etc/ses-ejecutor/ghcr.token
sudo nano /etc/ses-ejecutor/ghcr.token
```

Una sola línea: `<usuario de GitHub>:<token>`.

4. **Reiniciar el ejecutor.**

```bash
sudo systemctl daemon-reload && sudo systemctl restart ses-ejecutor
systemctl status ses-ejecutor --no-pager
```

5. **SES Central** (sólo este servicio).

```bash
sudo docker build -t ses-compras:5f58f9e-sin-commit ~/paquete-6b
cd /srv/ses && sudo cp -p .env .env.antes-6b
sudo nano .env      # SES_CENTRAL_VERSION=5f58f9e-sin-commit (modificar la línea existente)
sudo docker compose up -d --no-deps ses-central
```

### Validar

En `http://localhost:3002`, como Supervisor, **Mantenimiento y versiones**:

| Criterio | Acción | Esperado |
| --- | --- | --- |
| 1 | **Buscar nueva versión** | `v1.1.0-prueba.2` y `v1.1.0-prueba.1` |
| 2 y 3 | Instalar `v1.1.0-prueba.1` en PILOTO y cerrar el navegador; volver a entrar | Se ve el paso en curso y luego **Completada** |
| 4 | Revisar la tabla | B: PILOTO, `v1.1.0-prueba.1` en ejecución y registrada |
| 5 | Revisar la tabla y operar con una empresa | A y SES Central sin cambios; la empresa opera |
| 6 | Instalar `v1.1.0-prueba.2` y, cuando diga «Esperando que la instancia responda», ejecutar `cd /srv/ses && sudo docker compose stop ses-b` | **No se instaló**, «Se recuperó la versión anterior»; B vuelve a `v1.1.0-prueba.1` |
| 7 | Con un usuario de empresa, `/api/admin/versiones`; en la VM, el comando de abajo | 403; «Pedido no válido» |

```bash
sudo curl -s --unix-socket /var/lib/ses-ejecutor/ejecutor.sock -X POST -d '{"version":"x","digest":"y","imagen":"otra"}' http://localhost/v1/instalar
```

En la validación del 17/12/2026 la instalación terminó en unos 13 segundos y **no se logró provocar la falla del criterio 6**: la recuperación quedó probada sólo en forma automatizada.

Si algo falla: `sudo journalctl -u ses-ejecutor -n 50 --no-pager`.

### Volver atrás

Restaurar la línea `SES_CENTRAL_VERSION` de `.env.antes-6b` y `sudo docker compose up -d --no-deps ses-central`. Si B quedó con otra versión, restaurar `SES_B_VERSION`, `sudo docker compose up -d --no-deps ses-b` y, cuando responda, registrarla: `sudo docker compose run --rm mantenimiento node scripts/distribucionVersiones.mjs registrar --instancia B --execute`. Para el ejecutor anterior, reinstalar los archivos de la sección 17 y `sudo systemctl daemon-reload && sudo systemctl restart ses-ejecutor`.

## 19. Distribuir una versión desde SES Central (documento 10, sección 21.5, 6C; **validado en VirtualBox el 17 y 18/12/2026**)

Resultado y lo no ejecutado en la VM: documento 10, sección 21.5.

> **Nota (19/12/2026).** Este procedimiento es el registro de la validación de la etapa y usa los nombres de pantalla de ese momento («Mantenimiento y versiones», «Instalar en PILOTO», «Distribución de la versión PILOTO»). La interfaz vigente es **Actualización de versiones** y **Mantenimiento por empresa**: ver la sección 20.

Requiere la sección 18 ya aplicada. No cambia `compose.yaml`, ni las bases, ni el archivo del servicio del ejecutor. Se usan las versiones ya publicadas: `v1.1.0-prueba.1` y `v1.1.0-prueba.2` tienen el mismo código y las mismas migraciones, así que el ciclo cambia la etiqueta de versión sin cambiar el comportamiento.

**Antes de empezar:** tomar una instantánea de la VM. El ciclo mueve las dos empresas de prueba a la instancia B e intercambia los roles. Partida esperada: A ESTABLE y B PILOTO con `v1.1.0-prueba.2`, dos empresas en A y ninguna en B.

### Preparar

En Windows, desde la raíz del repositorio (reemplazar `usuario`):

```powershell
node scripts/prepararPaquete.mjs C:\Users\Dario\paquetes-ses\6c --sin-commit
```

```powershell
scp -r -P 2222 C:\Users\Dario\paquetes-ses\6c usuario@127.0.0.1:paquete-6c
```

```powershell
ssh -p 2222 -L 3002:127.0.0.1:3002 usuario@127.0.0.1
```

En la VM. La versión es la de `VERSION.json` (`cat ~/paquete-6c/VERSION.json`):

1. **Ejecutor** (suma dos archivos).

```bash
sudo install -m 644 ~/paquete-6c/ejecutor/*.mjs /opt/ses-ejecutor/
sudo systemctl restart ses-ejecutor
systemctl status ses-ejecutor --no-pager
```

2. **SES Central** (sólo este servicio).

```bash
sudo docker build -t ses-compras:<versión> ~/paquete-6c
cd /srv/ses && sudo cp -p .env .env.antes-6c
sudo nano .env      # SES_CENTRAL_VERSION=<versión> (modificar la línea existente)
sudo docker compose up -d --no-deps ses-central
sudo docker compose ps
```

### Validar

En `http://localhost:3002`, como Supervisor, **Mantenimiento y versiones**. «Siguiente paso» tiene que acompañar cada fila. En «Aviso», elegir 5 minutos.

| Paso | Acción | Esperado |
| --- | --- | --- |
| 0 | Instalar `v1.1.0-prueba.1` en PILOTO (sección 18) | B con `prueba.1`; en «Distribución»: PILOTO B, «Sin aprobar», «Elegir la empresa piloto» |
| 1 | Elegir «Empresa de Prueba» como piloto | **Operación completada**; marca «Piloto»; «Instalar en PILOTO» queda deshabilitado |
| 2 | **Anunciar**, esperar el aviso y **Confirmar** | «Lista para mantenimiento»; antes de confirmar, «Actualizar piloto» está deshabilitado |
| 3 | **Actualizar piloto**; cerrar el navegador y volver a entrar; después **Habilitar** | Paso en curso y luego **Completada**; la empresa en «B · PILOTO» y «Actualizada» en el detalle |
| 4 | Ingresar con un usuario de la piloto y comprobar la operación. **Aprobar versión** | Antes de aprobar, la otra empresa no ofrece «Actualizar»; después, «Aprobada» |
| 5 | **Suspender distribución** y volver a **Aprobar versión** | «Sin aprobar» y luego «Aprobada» |
| 6 | Anunciar y confirmar «Empresa de Prueba B»; **Distribuir todas las restantes**; **Habilitar** | La empresa en «B · PILOTO»; opera con su usuario |
| 7 | **Promover a ESTABLE** | B ESTABLE con `prueba.1`, A PILOTO con `prueba.2`; las empresas operan |
| 8 | En la VM, el comando de abajo | «Pedido no válido» |

```bash
sudo curl -s --unix-socket /var/lib/ses-ejecutor/ejecutor.sock -X POST -d '{"accion":"registrar"}' http://localhost/v1/distribucion
```

Las rutas de los respaldos previos quedan en el volumen de respaldos, como en el procedimiento de consola. **La ventana de resultado no muestra la ruta de las empresas actualizadas** (sólo la de la que falla). Para comprobar el respaldo antes de habilitar, en la VM:

```bash
sudo grep -o '"respaldo":"[^"]*"' /var/lib/ses-ejecutor-estado/operacion.json
```

```bash
cd /srv/ses && sudo ls -lh "$(sudo sed -n 's/^SES_DATOS_DIR=//p' .env)/respaldos"
```

Tienen que verse el `.dump` con tamaño mayor que cero, su manifiesto `.dump.json` y la carpeta `.dump.documentos`. Si falta, no habilitar la empresa: restaurar el respaldo después de habilitarla pierde lo registrado. **La interrupción de una distribución por un fallo no se provoca en esta validación** (con las imágenes publicadas no hay una migración que pueda fallar): está cubierta por las pruebas de desarrollo.

Si algo falla: `sudo journalctl -u ses-ejecutor -n 50 --no-pager`. Antes de repetir una operación interrumpida, comprobar con `sudo docker ps` que no quede un contenedor `mantenimiento` trabajando.

### Volver atrás

Restaurar la instantánea de la VM. Sólo para el código: restaurar la línea `SES_CENTRAL_VERSION` de `.env.antes-6c`, `sudo docker compose up -d --no-deps ses-central`, reinstalar el ejecutor de la sección 18 y reiniciarlo.

## 20. Actualización de versiones desde SES Central: operación vigente (documento 10, sección 21.6; recorrido validado en VirtualBox el 19/12/2026)

Reemplaza, como guía de uso, los nombres de pantalla de las secciones 17 a 19. **Los mecanismos son los mismos** (ejecutor, instancias A y B, respaldos, migraciones, verificación y promoción); sólo cambió la interfaz. En SES Central, como Supervisor, hay dos opciones independientes:

- **Actualización de versiones:** la pantalla general (cómo funciona, instancias, versión oficial, empresas, «Detalles de infraestructura») y el **asistente de cuatro etapas**. Se puede cerrar y volver: la etapa se reconstruye del estado real del servidor.
- **Mantenimiento por empresa:** detener y rehabilitar temporalmente a una empresa por otros motivos (soporte, intervención en su base). **No actualiza versiones.** Sus acciones son «Anunciar mantenimiento», «Anunciar mantenimiento a todas», «Confirmar», «Habilitar» y «Cancelar».

### Las cuatro etapas

| Etapa | Qué se hace | Notas |
| --- | --- | --- |
| 1. Instalar la nueva versión | **Buscar nueva versión** y **Instalar en la instancia disponible** (la que no tiene empresas), o **Utilizar esta versión** / **Utilizar versión ya instalada** si la instancia ya conserva la versión a evaluar | Instalar no actualiza ninguna empresa. La versión oficial se identifica pero no se ofrece instalarla. Una versión distinta de la oficial **no se presume nueva**: se pide confirmación expresa |
| 2. Evaluar la nueva versión | Elegir la empresa piloto (una empresa real, no de pruebas); **Anunciar actualización**, esperar el aviso, **Confirmar para actualizar**, **Actualizar**, **Habilitar empresa**; operar con ella el tiempo que haga falta y **Aprobar versión** | Pueden pasar minutos, horas o días. **Cancelar actualización** (en aviso, bloqueada o lista) anula el aviso o rehabilita la empresa en su versión actual: no restaura respaldos ni cancela el ciclo |
| 3. Distribuir la nueva versión | Para las demás empresas, las mismas acciones; **Distribuir seleccionadas** o **Distribuir todas las restantes**; **Habilitar empresa** | **Suspender distribución** sólo aparece mientras queden empresas pendientes. Las actualizadas y operativas no tienen botones. La ventana de resultado muestra la ruta del respaldo previo de cada empresa actualizada |
| 4. Finalizar la actualización | **Automática**: cuando todas las empresas activas están actualizadas y habilitadas, SES Central pide sola la promoción | Se informa «Finalizando la actualización», luego «Actualización finalizada». Si falla, «La finalización no se completó» con el motivo y **Reintentar la finalización**; si no se inició, **Finalizar ahora** |

La finalización automática no depende de que el navegador esté abierto, pero **no se reintenta sola**: si el ejecutor estaba ocupado o la promoción fue rechazada, se usa el botón manual. Tras finalizar, la otra instancia queda disponible para la próxima actualización; **Empezar una nueva actualización** (o **Buscar nueva versión**) vuelve a la etapa 1.

El registro «Registro de la última operación» describe cómo terminó esa operación (por ejemplo, «Falta habilitarlas desde SES Central»); la línea **Estado actual** que lo acompaña indica la situación de hoy.

### Instalar en la VM una versión de SES Central

Sin cambios respecto de la sección 19 (paquete con `scripts/prepararPaquete.mjs`, imagen con una etiqueta local distinta, sólo `SES_CENTRAL_VERSION` en `.env` y `docker compose up -d --no-deps ses-central`). El backend de Central incluye la finalización automática, así que **actualizar la imagen de Central es suficiente**: no cambia el ejecutor ni `compose.yaml`.

### Estado de la validación

- **Validado en la VM (19/12/2026)** con `c63f83f-ux2-sin-commit`: recorrido del asistente, continuidad, evaluación de la piloto, aprobación, distribución, ruta del respaldo y promoción manual.
- **Validado en la VM (19/12/2026)** con `c63f83f-ux3-sin-commit`: nombres de acciones, instalación/«Utilizar esta versión» sobre las versiones ya disponibles, «Estado actual» y la **finalización automática** (sin accionar el botón de promoción). Estado final: B ESTABLE `v1.1.0-prueba.1` con las dos empresas, A PILOTO `v1.1.0-prueba.2` sin empresas.
- **Ajustes visuales posteriores** (rótulos «Lista para actualizar», «Actualización OK» + «Pendiente de habilitar», botones verde y rojo): verificados en desarrollo; se verán al instalar la siguiente versión de Central.
- **No comprobado:** un fallo real de la promoción automática y la instalación de una versión publicada distinta. Detalle en el documento 10, sección 21.6.
- **Actualización posterior (22/12/2026, 6E):** se validaron la instalación de una versión publicada distinta (`v1.1.0-prueba.3`) y el ciclo completo hasta la finalización automática (sección 23). Un fallo real de la promoción automática sigue sin comprobarse.

---

## 21. Respaldos desde SES Central (documento 10, sección 21.7, 6D.1; **validado en VirtualBox el 20/12/2026 con `6848aec-resp3-sin-commit`; 6D.1 cerrada funcionalmente**)

La pestaña **Respaldos y restauración** lista los respaldos y genera respaldos de una empresa o de `ses_global`. Cambió el **ejecutor del host** (protocolo 4), así que hay que reinstalarlo además de actualizar Central. No se reinician A, B ni PostgreSQL.

Antes de empezar, el `.env` debe tener una sola línea por variable (`sudo grep -nE "^(SES_.*_VERSION|COMPOSE_PROFILES)=" /srv/ses/.env`). No hace falta cambiar `compose.yaml` ni publicar una versión. Etiqueta local de ejemplo: `6848aec-resp1-sin-commit` (paquete `respaldos1`).

1. **Preparar y copiar** (Windows, raíz del repositorio; reemplazar `usuario`):

```powershell
node scripts/prepararPaquete.mjs C:\Users\Dario\paquetes-ses\respaldos1 --sin-commit
```

```powershell
scp -r -P 2222 C:\Users\Dario\paquetes-ses\respaldos1 usuario@127.0.0.1:paquete-respaldos1
```

```powershell
ssh -p 2222 -L 3002:127.0.0.1:3002 usuario@127.0.0.1
```

2. **Ejecutor** (VM; suma `respaldos.mjs` y cambia `ejecutor.mjs` y `operaciones.mjs`):

```bash
sudo install -m 644 ~/paquete-respaldos1/ejecutor/*.mjs /opt/ses-ejecutor/
sudo systemctl restart ses-ejecutor
systemctl status ses-ejecutor --no-pager
sudo curl -s --unix-socket /var/lib/ses-ejecutor/ejecutor.sock http://localhost/v1/respaldos/operacion
```

La última tiene que responder `"protocolo":4` y `"operacion":null`.

3. **Imagen de Central** (no pisa la actual):

```bash
sudo docker build -t ses-compras:6848aec-resp1-sin-commit ~/paquete-respaldos1
```

Si falla por nombres, `sudo resolvectl dns enp0s3 8.8.8.8 1.1.1.1` y repetir.

4. **`.env`:** copia y cambio de la única variable de Central.

```bash
cd /srv/ses && sudo cp -p .env .env.antes-resp1
sudo nano .env
```

En la línea existente: `SES_CENTRAL_VERSION=6848aec-resp1-sin-commit`. Nada más. Revisar:

```bash
sudo grep -nE "^(SES_.*_VERSION|COMPOSE_PROFILES)=" .env && sudo docker compose config --quiet
```

5. **Aplicar sólo Central** (A, B y PostgreSQL no se reinician):

```bash
sudo docker compose up -d --no-deps ses-central
sudo docker compose ps
```

6. **Navegador:** `Ctrl+F5` en `http://localhost:3002`; aparece la pestaña **Respaldos y restauración**.

**Volver atrás:** `SES_CENTRAL_VERSION=c63f83f-ux3-sin-commit` y repetir el paso 5. El ejecutor nuevo es compatible con la Central anterior (sólo agrega rutas).

- **Paquete `respaldos2` (`6848aec-resp2-sin-commit`): no se desplegó.** Traía el mantenimiento dentro de la pantalla de respaldos y quedó reemplazado por el respaldo en caliente.
- **Respaldo en caliente (20/12/2026, validado en VirtualBox):** respaldar una empresa **ya no exige mantenimiento**: se hace con sus usuarios operando (instantánea de PostgreSQL), y la pantalla ofrece «Respaldar» directamente. Cambian el backend (en el paquete) y el ejecutor (mensajes): **reinstalar el ejecutor** (paso 2) y actualizar Central con el paquete `respaldos3`, etiqueta local `6848aec-resp3-sin-commit`. Volver atrás: `SES_CENTRAL_VERSION=6848aec-resp1-sin-commit` (la versión anterior efectivamente desplegada). Esta versión reemplaza lo dicho arriba sobre mantenimiento y habilitación.
- **Imagen usada:** todo se ejecuta con la imagen de Central (`SES_CENTRAL_VERSION`), sin depender de las versiones de A y B.
- **Qué hace:** respaldar una empresa **no exige mantenimiento**: se respalda en caliente, con sus usuarios operando o con la empresa en mantenimiento, sin anunciar ni habilitar nada y sin cambiar su estado. `ses_global` también se respalda con SES funcionando. (Restaurar sí exige la empresa detenida: ver la restauración más abajo.) Los archivos quedan en `<SES_DATOS_DIR>/respaldos` (`.dump`, `.dump.json` y, en empresas, `.dump.documentos`).
- **Restaurar** una empresa desde la pantalla es 6D.2 (**validada en VirtualBox el 20/12/2026**; ajustes posteriores con `restauracion2`, también validados; **cerrada funcionalmente**; ver «Restauración de una empresa desde SES Central» al final de esta sección). `ses_global` y la recuperación en otro servidor siguen siendo manuales (secciones anteriores).

### Restauración de una empresa desde SES Central (documento 10, sección 21.8, 6D.2) — validada en VirtualBox (20/12/2026)

Desde «Respaldos y restauración» se restaura una empresa activa a **su misma base y su misma instancia**: «Restaurar» en un respaldo empresarial con manifiesto, anunciar y confirmar el mantenimiento, restaurar y **habilitar expresamente**. Las demás empresas siguen operando. Antes de reemplazar la base se comprueba que su historial de migraciones coincide **exactamente** (nombre y checksum) con el de la instancia asignada, en ejecución; si no coincide no se reemplaza nada ni se aplican migraciones. La base anterior queda como `<base>_previa_<fecha>` y no se elimina; HFSQL no se restaura. `ses_global` se restaura con el procedimiento manual.

**Credencial administrativa de PostgreSQL (una sola vez, en la VM).** El ejecutor la lee de un archivo privado y sólo la entrega al contenedor temporal que restaura. No va en `.env`, ni en Central, ni en el navegador. Crear el archivo con la clave de `ses_admin` (la `SES_POSTGRES_ADMIN_PASSWORD` del `.env`), con el mismo codificado de la sección anterior, sin dejarla en el historial del intérprete:

```bash
read -rsp "Clave de ses_admin: " CLAVE; echo
sudo install -d -m 750 -o root -g ses-ejecutor /etc/ses-ejecutor
printf 'postgresql://ses_admin:%s@postgres:5432/postgres\n' "$(printf %s "$CLAVE" | python3 -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.stdin.read(), safe=""))')" | sudo install -m 640 -o root -g ses-ejecutor /dev/stdin /etc/ses-ejecutor/postgres-admin.url
unset CLAVE
sudo ls -l /etc/ses-ejecutor/postgres-admin.url
```

El `ls` tiene que mostrar `-rw-r----- 1 root ses-ejecutor`. No imprimir ni copiar el contenido del archivo. Para usar otra ruta se define `SES_EJECUTOR_PG_ADMIN` en el entorno del servicio. Sin el archivo, la restauración se rechaza con un mensaje claro y no se modifica nada.

**Si la ventana informa «No se sabe si la restauración se hizo…»** (la restauración terminó sin un informe válido: corte, plazo vencido o salida ilegible), **no reintentes ni habilites la empresa**. Primero verificá en la VM las bases de la empresa (la actual y las `_nueva_` o `_previa_`) y que no quede un contenedor de mantenimiento en ejecución:

```bash
sudo docker compose -f /srv/ses/compose.yaml exec -T postgres psql -U ses_admin -d postgres -c "SELECT datname FROM pg_database WHERE datname LIKE 'compras%' ORDER BY 1;"
sudo docker ps --filter name=mantenimiento
```

Recién con eso claro se confirma de nuevo el mantenimiento y se decide reintentar o habilitar. `ses_global` no se restaura desde esta pantalla en ningún caso.

**Instalación** (mismo flujo que 6D.1; A, B y PostgreSQL no se reinician; cambian el ejecutor y Central):

1. **Preparar y copiar** (Windows, raíz del repositorio; reemplazar `usuario`):

```powershell
node scripts/prepararPaquete.mjs C:\Users\Dario\paquetes-ses\restauracion1 --sin-commit
scp -r -P 2222 C:\Users\Dario\paquetes-ses\restauracion1 usuario@127.0.0.1:paquete-restauracion1
```

2. **Credencial** (arriba) y **ejecutor** (VM):

```bash
sudo install -m 644 ~/paquete-restauracion1/ejecutor/*.mjs /opt/ses-ejecutor/
sudo systemctl restart ses-ejecutor
sudo curl -s --unix-socket /var/lib/ses-ejecutor/ejecutor.sock http://localhost/v1/respaldos/operacion
```

La última tiene que responder `"protocolo":4` y `"operacion":null`.

3. **Imagen de Central** (no pisa la actual) y **`.env`** (sólo `SES_CENTRAL_VERSION=9494b57-rest1-sin-commit`):

```bash
sudo docker build -t ses-compras:9494b57-rest1-sin-commit ~/paquete-restauracion1
cd /srv/ses && sudo cp -p .env .env.antes-rest1
sudo nano .env
sudo grep -nE "^(SES_.*_VERSION|COMPOSE_PROFILES)=" .env && sudo docker compose config --quiet
```

4. **Aplicar sólo Central** y recargar con `Ctrl+F5`:

```bash
sudo docker compose up -d --no-deps ses-central
sudo docker compose ps
```

**Si PostgreSQL rechaza la credencial administrativa** (en la ventana: «PostgreSQL rechazó la credencial administrativa del ejecutor…»), la base no se tocó pero la empresa quedó bloqueada. Verificá que la clave del archivo coincida con la de `ses_admin` en PostgreSQL (la `SES_POSTGRES_ADMIN_PASSWORD` del `.env`) y, si no, regenerá el archivo con el procedimiento de más arriba, sin mostrar su contenido; después confirmá de nuevo el mantenimiento de la empresa y repetí la restauración.

**Ajustes posteriores a la validación (`restauracion2`, etiqueta `9494b57-rest2-sin-commit`; validados en VirtualBox el 20/12/2026, salvo el mensaje de autenticación, probado sólo en desarrollo).** Cambian sólo Central (frontend y el mensaje de autenticación del backend): **no hace falta reinstalar el ejecutor ni tocar la credencial**. Se instala como los pasos 3 y 4 con la carpeta `paquete-restauracion2` y la etiqueta nueva (`.env.antes-rest2` como copia), y se vuelve atrás con `SES_CENTRAL_VERSION=9494b57-rest1-sin-commit`. Esperado: al habilitar una empresa restaurada el panel se cierra y el resumen muestra «Estado actual: … habilitada y operativa»; «Generar un respaldo» dice «Respaldo en caliente».

**Volver atrás (de `restauracion1`):** `SES_CENTRAL_VERSION=6848aec-resp3-sin-commit` y repetir el paso 4. El ejecutor nuevo es compatible con la Central anterior (sólo agrega una acción).

**Qué se espera ver:** sólo los respaldos empresariales identificables ofrecen «Restaurar» y el resto explica por qué; el panel muestra empresa, fecha del respaldo e instancia asignada; el mantenimiento se completa desde el mismo panel; «Restaurar este respaldo» se habilita sólo con la empresa en «Lista para mantenimiento»; la ventana final muestra la base `_previa_`; la empresa queda detenida hasta habilitarla. Procedimiento completo y alcance: documento 10, sección 21.8. **Todavía no se validó en VirtualBox.**

## 22. Actualizar SES Central desde su administración (documento 10, sección 21.9, 6D.3; **validada en VirtualBox y cerrada el 21/12/2026, con protocolo 6**)

### Pasar a las versiones por componente y canal (protocolo 6)

Hecho en VirtualBox el 21/12/2026. En otro servidor que ya tenga 6D.3 con protocolo 5, el orden es obligatorio: **primero el ejecutor, después Central** (la Central corregida declara el protocolo 6). No cambia `compose.yaml` ni las bases.

1. Reinstalar el ejecutor con un paquete que incluya los ajustes (suma `versiones.mjs`):

```bash
sudo install -m 644 ~/<paquete>/ejecutor/*.mjs /opt/ses-ejecutor/
```

2. **Sólo en un servidor de pruebas** (en producción no se define nada: el canal es `produccion`):

```bash
sudo mkdir -p /etc/systemd/system/ses-ejecutor.service.d
printf '[Service]\nEnvironment=SES_CANAL_VERSIONES=pruebas\n' | sudo tee /etc/systemd/system/ses-ejecutor.service.d/canal.conf
sudo systemctl daemon-reload && sudo systemctl restart ses-ejecutor
```

3. Comprobar el canal y el protocolo:

```bash
sudo journalctl -u ses-ejecutor -n 3 --no-pager
sudo curl -s --unix-socket /var/lib/ses-ejecutor/ejecutor.sock http://localhost/v1/central/versiones
```

Tiene que decir `Canal de versiones: pruebas` (o `produccion`) y responder `"protocolo":6` con las versiones de Central admitidas.

4. Publicar la versión de Central (con autorización; sección 16), por ejemplo `central-v1.1.0-prueba.2`, y actualizar **desde la pantalla de la Central instalada**. Esa pantalla anterior muestra juntas las versiones de ambos componentes: elegir la que empieza con `central-` (una de Compras se rechaza sin modificar nada).

Volver atrás el canal: borrar `canal.conf`, `daemon-reload` y reiniciar el ejecutor.

La pestaña **Actualización de SES Central** (sólo Supervisor) cambia la versión de SES Central a una **versión publicada en GHCR**, sin tocar las instancias A y B ni las bases de las empresas. La controla el **ejecutor del host**, que sigue aunque Central se reinicie. **Interrumpe unos minutos el acceso de todas las empresas**, porque Central también atiende `/compras/`: hacerlo sin actividad comercial.

**Primera instalación de la función (hecha en VirtualBox el 21/12/2026 con protocolo 5; en un servidor nuevo, una sola vez y a mano):**
1. **Reinstalar el ejecutor del host** (la primera vez fue con protocolo 5; hoy el paquete instala el 6; suma `actualizacionCentral.mjs`, `admision.mjs`, `imagen.mjs` y `versiones.mjs`, y cambia `ejecutor.mjs`, `operaciones.mjs`, `instalacion.mjs` y `respaldos.mjs`). Con un paquete preparado con `node scripts/prepararPaquete.mjs <carpeta> --sin-commit` y copiado a la VM:

```bash
sudo install -m 644 ~/paquete-central6d3/ejecutor/*.mjs /opt/ses-ejecutor/
sudo systemctl restart ses-ejecutor
sudo curl -s --unix-socket /var/lib/ses-ejecutor/ejecutor.sock http://localhost/v1/central/operacion
```

La última tiene que responder `"protocolo":6` y `"operacion":null`.

2. **Instalar a mano la primera Central con 6D.3** (como en las secciones 20 y 21: construir la imagen con una etiqueta local, cambiar sólo `SES_CENTRAL_VERSION` en `.env` y `sudo docker compose up -d --no-deps ses-central`). Su pantalla muestra la pestaña nueva y `GET /api/status` informa `version`.
3. **Para probar la actualización hace falta una segunda versión publicada** con el código de 6D.3 y una diferencia visible (la publicación requiere autorización del propietario: etiqueta Git y `publicar-imagen.yml`, como en la sección 16). Una versión publicada **anterior** a 6D.3 se rechaza a propósito: no trae `scripts/verificarCentral.mjs`. Una etiqueta local `-sin-commit` no se acepta como candidata; sí puede ser el destino de la recuperación.

**Qué hace al confirmar** (resumen; el detalle está en la sección 21.9): verifica el digest y la identidad de la imagen; rechaza si hay una distribución en curso (piloto elegida o iniciada, versión aprobada o empresas activas en PILOTO); **prevalida con la imagen candidata** que el historial de `ses_global` coincide exactamente (nombre y SHA-256) con sus migraciones, sin aplicar ninguna; respalda `ses_global` en caliente y guarda una copia de `.env`; cierra la admisión de Central y espera a que terminen las peticiones ya aceptadas (hasta 60 s) y, justo antes del cambio, **exige una confirmación vigente del cierre** (si se perdió, aborta sin modificar nada); cambia **sólo** `SES_CENTRAL_VERSION`; recrea sólo `ses-central` y verifica imagen, estado, `ses_global`, pantalla y reconexión con el ejecutor. Si falla después del cambio, repone `.env` y recrea la versión anterior, y la verifica: **sólo se da por recuperada si vuelve a ejecutarse exactamente la misma imagen** (Id) que corría antes; si no, queda «requiere intervención» y el mensaje indica ese Id.

**En la pantalla** mientras Central se reinicia no habrá respuesta unos segundos o minutos: es lo esperado. No hace falta repetir el pedido; al volver muestra el resultado (también tras recargar o cerrar el navegador). Al completarse, **recargar** para usar la pantalla nueva. Los desenlaces son cuatro: *no se modificó SES Central*, *actualizada*, *se recuperó la versión anterior* y *requiere intervención*.

**Dónde queda cada cosa** (sólo lectura):

```bash
sudo cat /var/lib/ses-ejecutor-estado/central.json
sudo ls -l /var/lib/ses-ejecutor-estado/env.central-anterior
sudo ls -lh "$(sudo sed -n 's/^SES_DATOS_DIR=//p' /srv/ses/.env)/respaldos" | grep ses_global | tail -3
```

**Si requiere intervención** (el mensaje de la ventana indica la versión y el servicio a revisar):
1. Ver qué ejecuta Central y qué dice `.env`:

```bash
cd /srv/ses && sudo docker compose ps ses-central
sudo grep -n "^SES_CENTRAL_VERSION=" .env
```

2. Para volver a la versión anterior, poner en `.env` el valor de `SES_CENTRAL_VERSION` que figura en el mensaje (o reponer la copia: `sudo cp -p /var/lib/ses-ejecutor-estado/env.central-anterior /srv/ses/.env`) y recrear sólo Central:

```bash
sudo docker compose up -d --no-deps ses-central
```

3. **`ses_global` no se restaura sola.** El respaldo previo queda en la carpeta de respaldos; restaurarlo es el procedimiento manual de la sección 21 sólo si se comprobó que la base se dañó (esta operación nunca aplica migraciones, así que no debería hacer falta).
4. Si Central no responde y la admisión quedó cerrada, se reabre sola a los 15 s de que el ejecutor deje de informar; si el ejecutor mismo no responde: `sudo systemctl restart ses-ejecutor`.

**Volver atrás de esta sección** es lo mismo que cualquier cambio de Central: poner la versión anterior en `SES_CENTRAL_VERSION` y recrear `ses-central`. El ejecutor de protocolo 6 sigue atendiendo a la Central anterior (conserva sus rutas).

**Estado de la validación (21/12/2026):** actualización desde la pantalla, ejecutor protocolo 6, versiones por componente y canal y menú validados en VirtualBox; 6D.3 cerrada (documento 10, sección 21.9). **Sin comprobar en la VM:** el regreso del acceso por el dominio público, el drenaje con una petición prolongada, una recuperación con una imagen que no arranca, una incompatibilidad real con `ses_global`, la interrupción del ejecutor y el canal `produccion` con una versión oficial.

**Actualización posterior (22/12/2026, 6E):** al actualizar a `central-v1.1.0-prueba.3` se comprobó el regreso del acceso por el dominio público. Desde esa versión, el aviso y el botón de recarga desaparecen una vez cargada la pantalla nueva (se determina por la identidad de la compilación) y «Ver detalle» conserva el resultado histórico. Los demás puntos de la lista anterior siguen sin comprobar.

---

## 23. Validación integral y cierre de 6E y de la etapa 6 (documento 10, sección 21.10; **validada en VirtualBox y cerrada el 22/12/2026**)

No agrega procedimientos: recorre los de las secciones 20 a 22 desde el dominio público, con las versiones de prueba publicadas desde el commit `b83b868` (`central-v1.1.0-prueba.3` y `v1.1.0-prueba.3`). Publicaciones, digest, cronología y evidencias: documento 10, sección 21.10.

**Comprobado:** actualización de Central, respaldo en caliente, instalación en la instancia vacía, piloto con aviso, bloqueo, traslado y habilitación, aprobación, suspensión y nueva aprobación, distribución a la segunda empresa, promoción automática, restauración de una empresa con habilitación expresa, conservación de datos y documentos, y rechazo del acceso administrativo a un usuario comercial.

**Estado final de la VM:** Central `central-v1.1.0-prueba.3`; A ESTABLE `v1.1.0-prueba.3` con las dos empresas; B PILOTO `v1.1.0-prueba.1` sin empresas; ejecutor protocolo 6, canal `pruebas`, sin operaciones pendientes; 4,1 GiB libres (86 % de uso).

**Sin comprobar:** migraciones estructurales nuevas o una incompatibilidad real, fallos inducidos de imagen o Docker, interrupción del ejecutor durante una operación, drenaje de una petición prolongada, base grande o carga real, duración exacta de la indisponibilidad pública, cierre del navegador con una operación en curso (sí la recuperación del resultado al recargar), restauración global, OCR o IA, registración definitiva con estas imágenes, publicación oficial y producción. Antes de publicar más versiones en esta VM hay que evaluar capacidad y retención de imágenes, caché y respaldos (no se limpió nada).
