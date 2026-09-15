@echo off
setlocal

set "REPO_ROOT=%~dp0.."

echo ===============================================
echo SES COMPRAS - DESARROLLO
echo ===============================================
echo.
echo Se utilizara la configuracion existente de backend/.env
echo y frontend/.env.local, sin sobrescribir variables.
echo ===============================================

start "SES COMPRAS - BACKEND DESARROLLO" /D "%REPO_ROOT%\backend" cmd.exe /D /K "npm run dev"
start "SES COMPRAS - FRONTEND DESARROLLO" /D "%REPO_ROOT%\frontend" cmd.exe /D /K "npm run dev"

endlocal
