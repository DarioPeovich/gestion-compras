# Imagen de SES Compras (documento 10, sección 18.9). Se construye DESDE EL PAQUETE que genera scripts/prepararPaquete.mjs:
# este archivo viaja en la raíz del paquete y el contexto de construcción es esa carpeta.
#
#   docker build -t ses-compras:<versión de VERSION.json> <carpeta del paquete>
#
# La imagen NO contiene configuración, claves, datos ni documentos: todo eso se monta o se pasa por entorno al ejecutar (compose.yaml).
# Debian/glibc (no Alpine): es la plataforma en la que se validaron sharp, argon2 y los motores de Prisma.
# La misma versión de Node que se validó en Ubuntu. Para fijar la base por «digest», reemplazar la etiqueta por node:24.24.0-bookworm-slim@sha256:<digest>.
ARG NODE_IMAGE=node:24.24.0-bookworm-slim

# ---- Dependencias de producción y clientes Prisma (mismos pasos que INSTALACION.md, sección 3) ----
FROM ${NODE_IMAGE} AS dependencias
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev
COPY backend/prisma ./prisma
RUN npm run prisma:generate

# ---- Imagen final ----
FROM ${NODE_IMAGE}
# postgresql-client-17: pg_dump, pg_restore y psql de la MISMA versión mayor que el servidor (los scripts de actualización y restauración los usan).
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl gnupg openssl \
    && curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc | gpg --dearmor -o /usr/share/keyrings/pgdg.gpg \
    && echo "deb [signed-by=/usr/share/keyrings/pgdg.gpg] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
    && apt-get update && apt-get install -y --no-install-recommends postgresql-client-17 \
    && apt-get purge -y --auto-remove curl gnupg \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
WORKDIR /app
# Misma disposición que el paquete: iniciarProduccion.mjs y el servicio de actualización buscan VERSION.json y frontend/dist relativos al backend.
COPY --chown=node:node backend ./backend
COPY --chown=node:node frontend/dist ./frontend/dist
COPY --chown=node:node frontend/dist-central ./frontend/dist-central
COPY --chown=node:node VERSION.json ./VERSION.json
COPY --from=dependencias --chown=node:node /app/backend/node_modules ./backend/node_modules
COPY --from=dependencias --chown=node:node /app/backend/generated ./backend/generated

USER node
WORKDIR /app/backend
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/api/status').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "scripts/iniciarProduccion.mjs"]
