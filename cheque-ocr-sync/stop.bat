@echo off
REM ===================================================================
REM  Cheque OCR - stop both services.
REM
REM  Kills whatever is listening on 8000 (Python OCR) and 8080 (Java
REM  backend). Safe to run when they are already stopped.
REM ===================================================================
setlocal

echo.
echo  Stopping Cheque OCR services . . .
echo.

call :killport 8000 "Python OCR service"
call :killport 8080 "Java backend"

echo.
echo  Done.
ping -n 4 127.0.0.1 >nul
endlocal
exit /b 0

:killport
set "PORT=%~1"
set "LABEL=%~2"
set "FOUND="
for /f "tokens=5" %%P in ('netstat -ano -p tcp ^| findstr /r /c:"LISTENING" ^| findstr /c:":%PORT% "') do (
  if not defined FOUND (
    set "FOUND=1"
    echo   - %LABEL% ^(port %PORT%^): stopping PID %%P
    taskkill /pid %%P /f >nul 2>&1
  )
)
if not defined FOUND echo   - %LABEL% ^(port %PORT%^): not running
exit /b 0
