# Endpoints empresariales de Sucursales e IVA

Los siguientes endpoints están protegidos y resuelven la instalación WinDev exclusivamente desde la empresa asociada a la sesión:

```text
autenticarRequest
→ resolverContextoEmpresa
→ controlador
```

No utilizan `resolverPrismaEmpresa` porque no consultan PostgreSQL:

- `GET /api/sucursales`: conserva `{ ok: true, data: lista }`.
- `GET /api/sucursales/depositos/:sucursalId`: conserva `{ ok: true, data: lista }`. `sucursalId` selecciona funcionalmente la sucursal y no modifica empresa, base ni URL.
- `GET /api/iva-tipos`: conserva `{ ok: true, data: lista }`.

La URL se obtiene de `req.contextoEmpresa.windevApiUrl`; no existe fallback a `WINDEV_API_URL`, localhost ni valores de body, query o params. Los paths base empresariales se preservan y los parámetros funcionales se codifican.

Respuestas de seguridad comunes:

- `401`: sesión ausente o inválida.
- `403`: usuario sin empresa, incluido `ADMIN_SES`/Supervisor.

La futura sucursal predeterminada, las sucursales autorizadas y la sucursal activa no forman parte de estos contratos actuales.

---

# Endpoint de Remitos

## POST /api/remitos/registrar

Registra un Remito de Compra independiente del modelo de comprobantes.

### Persistencia

Cabecera:

- compras_remitos

Detalle:

- compras_remitos_detalle

### Validaciones

- proveedor obligatorio
- punto de venta obligatorio
- número obligatorio
- fecha válida
- depósito obligatorio
- sucursal obligatoria
- al menos un artículo
- cantidades mayores que cero
- identificador HFSQL válido
- ausencia de conceptos manuales
- duplicado por proveedor + punto de venta + número

### Integración

Luego de persistir el remito:

1. genera operacionID
2. llama a WinDev
3. actualiza stock
4. consulta confirmación si corresponde
5. devuelve resultado al frontend

### Diferencias respecto a Facturas

Los Remitos:

- no generan comprobantes
- no generan IVA
- no generan tributos
- no generan cuenta corriente
- no actualizan costos
- únicamente actualizan stock

---

# Identidad GroupWare ↔ usuario SES

La infraestructura de estos endpoints apareció como prerrequisito durante el diseño del portal y la captura móvil del Repositorio Documental. No constituye un módulo funcional prioritario independiente.

El backend ya dispone del modelo de usuarios SES en `SES_GLOBAL`, autenticación y sesiones. `idExternal` se trata como string y representa el identificador externo destinado a vincular GroupWare con un usuario SES. La infraestructura WinDev está preparada, pero la vinculación operativa con usuarios reales mediante este campo permanece pendiente.

## GET /apicompras/usuarios

Devuelve los usuarios WinDev GroupWare necesarios para la integración con SES.

En cada solicitud el endpoint:

1. abre una conexión local a `CSGroupWare`;
2. declara dinámicamente mediante `HDeclareExternal` los archivos `GPU_User`, `GPU_User_Group`, `GPU_Group` y `GPU_WebUser`;
3. ejecuta una consulta SQL embebida;
4. relaciona usuario, pertenencia y grupo mediante `INNER JOIN`;
5. relaciona opcionalmente `GPU_WebUser` mediante `LEFT JOIN`;
6. construye la respuesta;
7. libera las declaraciones y cierra los recursos locales.

`CSGroupWare` no queda como conexión persistente de la inicialización general de la API.

### Campos de respuesta

```text
userID
login
nombre
apellido
grupo
idExternal
```

`idExternal` puede estar vacío cuando el usuario GroupWare todavía no fue vinculado.

No se documentan códigos HTTP adicionales no comprobados; la implementación actual expresa principalmente sus estados en el JSON de respuesta.

## POST /apicompras/usuarios/{userID}/vincular

```http
POST /apicompras/usuarios/{userID}/vincular
Content-Type: application/json
```

Body:

```json
{
  "idExternal": "..."
}
```

El contrato vincula un usuario WinDev GroupWare con un usuario SES. La persistencia de `idExternal` está disponible en WinDev; su utilización operativa con el catálogo real de `SES_GLOBAL` continúa pendiente:

```text
GPU_User.UserID
        ↓
GPU_WebUser.IDExternal
        ↓
ID del usuario SES
```

### Invariantes

- `userID` debe ser válido y corresponder a un usuario existente en `GPU_User`.
- `idExternal` es obligatorio y se trata como string.
- Un usuario GroupWare sólo puede vincularse a un usuario SES.
- Un usuario SES no puede vincularse simultáneamente a dos usuarios GroupWare.
- Un vínculo existente distinto no se sobrescribe silenciosamente.

### Estados funcionales

| Estado | Significado |
|---|---|
| `VINCULADO` | Se persistió el vínculo en `GPU_WebUser.IDExternal`. |
| `YA_VINCULADO` | El usuario ya tenía exactamente el mismo vínculo; la operación es idempotente y no lo modifica innecesariamente. |
| `YA_VINCULADO_OTRO_USUARIO` | El usuario GroupWare ya posee otro `IDExternal`; no se reemplaza. |
| `SES_USUARIO_YA_VINCULADO` | El `idExternal` solicitado ya pertenece a otro usuario GroupWare. |

### Pruebas manuales mediante WDTestREST

Se realizaron las siguientes pruebas manuales; no son pruebas automatizadas:

- `userID = 1`, `idExternal = SES-USER-001`: `VINCULADO`.
- Repetición exacta: `YA_VINCULADO`.
- Usuario 1 con otro identificador: `YA_VINCULADO_OTRO_USUARIO`.
- Otro usuario GroupWare con `SES-USER-001`: `SES_USUARIO_YA_VINCULADO`.
- Un GET posterior confirmó `GPU_WebUser.IDExternal = SES-USER-001` para `userID = 1`.

`SES-USER-001` es un identificador ficticio de prueba. Todavía no existe el usuario SES real correspondiente.
