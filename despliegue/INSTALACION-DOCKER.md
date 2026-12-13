# SES Compras con Docker Compose — paso 1: imagen, PostgreSQL 17 y SES ESTABLE

Documento 10, sección 18.9. **Estado: validado funcionalmente en Ubuntu VirtualBox (12/12/2026)**, con los pendientes de la sección 8. No reemplaza a [INSTALACION.md](INSTALACION.md) (instalación tradicional, que se conserva). Quedan fuera de este paso: respaldo coherente de PostgreSQL y documentos (paso 2), Cloudflare Tunnel, SES PILOTO y el enrutamiento por empresa.

**Modelo.** La imagen `ses-compras:<versión>` contiene sólo el código del paquete (backend, frontend compilado, `VERSION.json`, dependencias y clientes Prisma, más `psql`, `pg_dump` y `pg_restore` 17). **No contiene configuración, claves, datos ni documentos.** Todo eso vive en `/srv/ses` del anfitrión.

```
/srv/ses/
  compose.yaml               (copia de despliegue/compose.yaml del paquete)
  .env                       (variables de Compose, permisos 600; plantilla compose.ejemplo.env)
  config/ses-estable.env     (configuración de SES, permisos 600; plantilla configuracion.docker.ejemplo.env)
  datos/postgres/            (datos de PostgreSQL)
  datos/documentos/          (SES_DOCUMENT_STORAGE_ROOT)
  datos/logs/                (SES_LOG_DIR)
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
sudo mkdir -p /srv/ses/config /srv/ses/datos/postgres /srv/ses/datos/documentos /srv/ses/datos/logs
sudo chown -R 1000:1000 /srv/ses/datos/documentos /srv/ses/datos/logs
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
2. Activación del Supervisor, alta de la empresa (con la base creada en el paso 5) y del administrador, vinculación con un usuario WinDev y consultas de proveedores, artículos y costos. WinDev debe ser alcanzable **desde el contenedor** (la IP de Windows por la red de la VM; no `localhost`).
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
