@echo off
REM ===================================================================
REM  Cheque OCR - start everything with one double-click.
REM
REM  Starts the Python OCR service, waits until its engines are actually
REM  loaded, starts the Java backend, waits for it, then opens the UI.
REM  Each service gets its own window so you can watch its logs.
REM
REM  To change how many cheques run in parallel, edit
REM  config\ocr-config.properties and run this again.
REM ===================================================================
setlocal
cd /d "%~dp0"

echo.
echo  ============================================
echo   Cheque OCR - starting
echo  ============================================
echo.

REM ---- pre-flight checks -------------------------------------------
if not exist "ocr-service\venv\Scripts\python.exe" (
  echo  [X] Python virtualenv missing: ocr-service\venv
  echo.
  echo      Create it first:
  echo        cd ocr-service
  echo        python -m venv venv
  echo        venv\Scripts\pip install -r requirements.txt
  echo.
  pause
  exit /b 1
)

where mvn >nul 2>&1
if errorlevel 1 (
  echo  [X] Maven ^(mvn^) is not on PATH - the Java backend cannot start.
  pause
  exit /b 1
)

REM ---- report the configured concurrency ----------------------------
set "POOL=?"
for /f "usebackq tokens=2 delims==" %%A in (`findstr /b /c:"ocr.worker.pool-size" config\ocr-config.properties`) do set "POOL=%%A"
echo  Worker threads: %POOL%   (from config\ocr-config.properties)
echo.

REM ---- 1. Python OCR service ---------------------------------------
echo  [1/2] Starting Python OCR service on port 8000 . . .
start "Cheque OCR - Python (:8000)" /d "%~dp0ocr-service" cmd /k venv\Scripts\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8000

REM It loads one OCR engine per worker thread, so this is the slow one.
set /a tries=0
:waitpy
ping -n 3 127.0.0.1 >nul
curl -s -o nul http://127.0.0.1:8000/health
if not errorlevel 1 goto pyready
set /a tries+=1
if %tries% lss 90 goto waitpy
echo  [X] Python service never answered on port 8000 - check its window.
pause
exit /b 1
:pyready
echo        ready.
echo.

REM ---- 2. Java backend ---------------------------------------------
echo  [2/2] Starting Java backend on port 8080 . . .
start "Cheque OCR - Java (:8080)" /d "%~dp0backend" cmd /k mvn spring-boot:run

set /a tries=0
:waitjava
ping -n 3 127.0.0.1 >nul
curl -s -o nul http://127.0.0.1:8080/
if not errorlevel 1 goto javaready
set /a tries+=1
if %tries% lss 90 goto waitjava
echo  [X] Java backend never answered on port 8080 - check its window.
pause
exit /b 1
:javaready
echo        ready.
echo.

REM ---- open the UI --------------------------------------------------
echo  ============================================
echo   Ready. Opening http://localhost:8080/
echo.
echo   Both services run in their own windows.
echo   Close this window whenever you like - or
echo   run stop.bat to shut both services down.
echo  ============================================
echo.
start "" http://localhost:8080/

ping -n 4 127.0.0.1 >nul
endlocal
