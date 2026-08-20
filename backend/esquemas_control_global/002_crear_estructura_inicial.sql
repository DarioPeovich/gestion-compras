-- ============================================================
-- SES GLOBAL
-- Infraestructura global de Empresas, Usuarios y Sesiones
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;


-- ============================================================
-- EMPRESAS
-- ============================================================

CREATE TABLE ses_empresas (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    razon_social        VARCHAR(200) NOT NULL,
    cuit                VARCHAR(11) NOT NULL,

    -- Base PostgreSQL operativa correspondiente a la empresa.
    -- Ej.: BD_0001
    postgres_database   VARCHAR(63) NOT NULL,

    -- URL de gestionCompras_API correspondiente a la empresa.
    windev_api_url      TEXT NOT NULL,

    activa              BOOLEAN NOT NULL DEFAULT TRUE,

    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_ses_empresas_cuit
        UNIQUE (cuit),

    CONSTRAINT uq_ses_empresas_postgres_database
        UNIQUE (postgres_database),

    CONSTRAINT chk_ses_empresas_cuit
        CHECK (cuit ~ '^[0-9]{11}$'),

    CONSTRAINT chk_ses_empresas_razon_social
        CHECK (LENGTH(TRIM(razon_social)) > 0),

    CONSTRAINT chk_ses_empresas_postgres_database
        CHECK (LENGTH(TRIM(postgres_database)) > 0),

    CONSTRAINT chk_ses_empresas_windev_api_url
        CHECK (LENGTH(TRIM(windev_api_url)) > 0)
);


-- ============================================================
-- USUARIOS SES
-- ============================================================

CREATE TABLE ses_usuarios (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    login               VARCHAR(100) NOT NULL,
    password_hash       TEXT NOT NULL,

    empresa_id          UUID NULL,

    rol                 VARCHAR(30) NOT NULL,

    activo              BOOLEAN NOT NULL DEFAULT TRUE,

    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT fk_ses_usuarios_empresa
        FOREIGN KEY (empresa_id)
        REFERENCES ses_empresas(id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT,

    CONSTRAINT chk_ses_usuarios_login
        CHECK (LENGTH(TRIM(login)) > 0),

    CONSTRAINT chk_ses_usuarios_password_hash
        CHECK (LENGTH(TRIM(password_hash)) > 0),

    CONSTRAINT chk_ses_usuarios_rol
        CHECK (
            rol IN (
                'ADMIN_SES',
                'ADMIN_EMPRESA',
                'USUARIO'
            )
        ),

    -- ADMIN_SES no pertenece a ninguna empresa.
    -- Los demás usuarios obligatoriamente pertenecen a una.
    CONSTRAINT chk_ses_usuarios_empresa_por_rol
        CHECK (
            (rol = 'ADMIN_SES' AND empresa_id IS NULL)
            OR
            (rol IN ('ADMIN_EMPRESA', 'USUARIO') AND empresa_id IS NOT NULL)
        ),

    -- Necesario también para poder garantizar la coherencia
    -- usuario/empresa desde ses_sesiones.
    CONSTRAINT uq_ses_usuarios_id_empresa
        UNIQUE (id, empresa_id)
);


-- Login único global, sin distinguir mayúsculas/minúsculas.
-- "Dario", "DARIO" y "dario" son el mismo login.
CREATE UNIQUE INDEX ux_ses_usuarios_login_ci
    ON ses_usuarios (LOWER(TRIM(login)));

CREATE INDEX ix_ses_usuarios_empresa
    ON ses_usuarios (empresa_id);


-- ============================================================
-- SESIONES
-- ============================================================

CREATE TABLE ses_sesiones (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    -- No se guarda aquí el token real enviado al navegador.
    -- Se guarda únicamente su hash.
    token_hash          VARCHAR(128) NOT NULL,

    usuario_id          UUID NOT NULL,

    -- NULL únicamente para sesiones ADMIN_SES.
    empresa_id          UUID NULL,

    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at          TIMESTAMPTZ NOT NULL,
    revoked_at          TIMESTAMPTZ NULL,

    CONSTRAINT uq_ses_sesiones_token_hash
        UNIQUE (token_hash),

    CONSTRAINT fk_ses_sesiones_usuario
        FOREIGN KEY (usuario_id)
        REFERENCES ses_usuarios(id)
        ON UPDATE RESTRICT
        ON DELETE CASCADE,

    -- Garantiza que, cuando existe empresa_id, sea realmente
    -- la empresa correspondiente al usuario de esa sesión.
    CONSTRAINT fk_ses_sesiones_usuario_empresa
        FOREIGN KEY (usuario_id, empresa_id)
        REFERENCES ses_usuarios(id, empresa_id)
        ON UPDATE RESTRICT
        ON DELETE CASCADE,

    CONSTRAINT chk_ses_sesiones_expiracion
        CHECK (expires_at > created_at),

    CONSTRAINT chk_ses_sesiones_revocacion
        CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);


CREATE INDEX ix_ses_sesiones_usuario
    ON ses_sesiones (usuario_id);

CREATE INDEX ix_ses_sesiones_empresa
    ON ses_sesiones (empresa_id);

CREATE INDEX ix_ses_sesiones_expires_at
    ON ses_sesiones (expires_at);