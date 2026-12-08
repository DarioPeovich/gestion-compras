-- Identidad WinDev de los usuarios SES (documento 12, I3). Aditiva: las filas existentes quedan en NULL.
ALTER TABLE ses_usuarios
    ADD COLUMN windev_user_id INTEGER NULL,
    ADD COLUMN apellido TEXT NULL,
    ADD COLUMN nombre TEXT NULL;

CREATE UNIQUE INDEX uq_ses_usuarios_empresa_windev_user
    ON ses_usuarios (empresa_id, windev_user_id);
