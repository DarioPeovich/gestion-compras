-- La empresa de ses_sesiones representa la empresa histórica de emisión.
-- Usuario y empresa pasan a tener relaciones independientes, preservando
-- todas las filas existentes y evitando cascadas destructivas.

BEGIN;

ALTER TABLE ses_sesiones
    DROP CONSTRAINT fk_ses_sesiones_usuario_empresa;

ALTER TABLE ses_sesiones
    DROP CONSTRAINT fk_ses_sesiones_usuario;

ALTER TABLE ses_usuarios
    DROP CONSTRAINT uq_ses_usuarios_id_empresa;

ALTER TABLE ses_sesiones
    ADD CONSTRAINT fk_ses_sesiones_usuario
        FOREIGN KEY (usuario_id)
        REFERENCES ses_usuarios(id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT;

ALTER TABLE ses_sesiones
    ADD CONSTRAINT fk_ses_sesiones_empresa
        FOREIGN KEY (empresa_id)
        REFERENCES ses_empresas(id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT;

COMMIT;
