@echo off
cd /d "%~dp0"
echo Corriendo paso 21 y paso 22 contra la base del .env ...
node scripts\correr-sql.js sql\resultado-paso22.txt sql\paso21-fraccion-destino.sql sql\paso22-remitos-por-item.sql
if errorlevel 1 goto fin
echo.
echo Regenerando el cliente de Prisma ...
call npx prisma generate > sql\resultado-prisma-generate.txt 2>&1
type sql\resultado-prisma-generate.txt
:fin
echo.
echo Listo. Podes cerrar esta ventana.
pause
