-- ============================================================
-- SES GLOBAL
-- 003 - Creación del usuario Supervisor inicial
--
-- El usuario Supervisor representa al ADMIN_SES principal.
-- Se crea sin contraseña para permitir que la establezca
-- obligatoriamente en su primer acceso.
-- ============================================================


-- ------------------------------------------------------------
-- Permitir password_hash NULL durante la activación inicial
-- del usuario Supervisor.
-- ------------------------------------------------------------

ALTER TABLE ses_usuarios
    ALTER COLUMN password_hash DROP NOT NULL;


-- ------------------------------------------------------------
-- Crear Supervisor
-- ------------------------------------------------------------

INSERT INTO ses_usuarios (
    login,
    password_hash,
    empresa_id,
    rol,
    activo
)
VALUES (
    'Supervisor',
    NULL,
    NULL,
    'ADMIN_SES',
    TRUE
);