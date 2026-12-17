@echo off
cd /d "%~dp0"
python serve.py 8080 || py serve.py 8080
pause
