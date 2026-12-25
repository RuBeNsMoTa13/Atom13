@echo off
title Atom
color 0c
echo ========================================================
echo        ATOM ONLINE
echo        Criado por Rubens Mota // Versao 2.0
echo ========================================================
echo.

cd /d "%~dp0"

echo [1/3] Verificando motor neural local Ollama (opcional)...
curl -s http://localhost:11434/api/tags >nul 2>&1
if %errorlevel% neq 0 (
    echo [INFO] Ollama local offline. O A.T.O.M. operara com APIs em Nuvem ^(Gemini / Groq^).
) else (
    echo [OK] Motor neural Ollama online.
)

rem O "call" antes de python: quem instala o Python pelo pyenv tem um python.bat, e sem o "call" a janela fecharia aqui
rem Depois de atualizar o Atom pode faltar alguma biblioteca nova: instala so se precisar
call python -c "import fastapi, uvicorn, httpx, cryptography" >nul 2>&1
if %errorlevel% neq 0 (
    echo [INFO] Instalando bibliotecas que faltam...
    call python -m pip install -r requirements.txt
)

echo [2/3] O navegador abre sozinho quando o Atom estiver pronto...
rem Espera em segundo plano o servidor responder: aberto antes, o navegador mostraria "nao foi possivel conectar"
start "" /b cmd /c "curl -s -o nul --retry 60 --retry-delay 1 --retry-connrefused http://127.0.0.1:8000/ & start http://localhost:8000"

echo [3/3] Iniciando servidor FastAPI Atom...
echo.
echo ========================================================
echo  A.T.O.M. operacional em http://localhost:8000
echo  Pressione Ctrl+C para encerrar o servidor.
echo ========================================================
echo.

call python -m uvicorn backend.server:app --host 127.0.0.1 --port 8000 --reload
pause
