@echo off
chcp 65001 >nul
cd /d "%~dp0"
title TinyPDF LITE

where python >nul 2>nul
if %errorlevel%==0 (
    python start.py
    goto :end
)

where py >nul 2>nul
if %errorlevel%==0 (
    py -3 start.py
    goto :end
)

echo.
echo [HATA] Bilgisayarinizda Python 3 bulunamadi!
echo Lutfen https://www.python.org/downloads/ adresinden Python 3 kurun
echo (kurulumda "Add Python to PATH" kutucugunu isaretleyin).
echo.
pause

:end
