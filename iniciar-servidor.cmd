@echo off
setlocal EnableExtensions
pushd "%~dp0server" || exit /b 1

docker compose version >nul 2>&1
if errorlevel 1 (
    echo Instale o Docker Desktop com Docker Compose v2.
    goto :failure
)

docker info >nul 2>&1
if errorlevel 1 (
    echo Iniciando o Docker Desktop...
    docker desktop start --timeout 120
    if errorlevel 1 goto :failure
)

docker compose config --quiet
if errorlevel 1 goto :failure
set "WEB_CONTAINER="
for /f "delims=" %%I in ('docker compose ps -aq web') do set "WEB_CONTAINER=%%I"
if not defined WEB_CONTAINER goto :setup

echo Iniciando o PostgreSQL, o Redis e o servidor local...
docker compose start --wait --wait-timeout 120 db redis web
if errorlevel 1 goto :failure
goto :check

:setup
echo Preparando os conteineres do servidor...
docker compose up -d --build --no-recreate --wait --wait-timeout 120 web
if errorlevel 1 goto :failure

:check
powershell.exe -NoProfile -Command ^
    "$binding = docker compose port web 3001;" ^
    "if ($LASTEXITCODE -ne 0 -or -not $binding) { exit 1 };" ^
    "$url = 'http://localhost:' + ($binding -replace '^.*:', '') + '/painel/';" ^
    "for ($attempt = 0; $attempt -lt 30; $attempt++) {" ^
    "  curl.exe --silent --fail --head --max-time 2 --output NUL $url;" ^
    "  if ($LASTEXITCODE -eq 0) {" ^
    "    Write-Host ('Painel do jogador disponivel em ' + $url); exit 0" ^
    "  };" ^
    "  Start-Sleep -Seconds 1" ^
    "}; exit 1"
if errorlevel 1 goto :failure
popd
exit /b 0

:failure
echo.
echo Nao foi possivel iniciar o servidor. Consulte a secao "Ambiente local" no README.
popd
exit /b 1
