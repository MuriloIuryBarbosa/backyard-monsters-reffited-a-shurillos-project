@echo off
setlocal EnableExtensions
pushd "%~dp0server" || exit /b 1

docker compose version >nul 2>&1
if errorlevel 1 (
    echo Docker Compose v2 nao foi encontrado.
    goto :failure
)

docker info >nul 2>&1
if errorlevel 1 (
    echo O Docker Desktop nao esta em execucao.
    echo Nenhum servico do projeto pode ser parado.
    goto :success
)

echo Parando os servicos do Backyard Monsters...
docker compose down --remove-orphans
if errorlevel 1 goto :failure

echo.
echo Servidor parado completamente.
echo Os volumes e os dados do banco foram preservados.
goto :success

:failure
echo.
echo Nao foi possivel parar completamente o servidor.
popd
exit /b 1

:success
popd
exit /b 0
