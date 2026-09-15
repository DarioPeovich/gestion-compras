@echo off
setlocal

set "REPO_ROOT=%~dp0.."

echo ===============================================
echo SES COMPRAS - ENTORNO E2E
echo ===============================================
echo.
echo Frontend: http://localhost:4174
echo Backend:  http://localhost:3001
echo.
echo Usuario esperado: operador_e2e
echo Empresa esperada: SES TEST E2E
echo PostgreSQL esperada: compras_e2e
echo ===============================================

start "SES COMPRAS - BACKEND E2E" /D "%REPO_ROOT%\backend" cmd.exe /D /K "set PORT=3001&&npm run dev"
start "SES COMPRAS - FRONTEND E2E" /D "%REPO_ROOT%\frontend" cmd.exe /D /K "set VITE_API_URL=http://localhost:3001/api&&npm run dev -- --port 4174"

endlocal
