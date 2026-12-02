@echo off
rem 윈도우용: HTML 편집기 서버를 띄우고 크롬(없으면 기본 브라우저)으로 연다. node 가 깔려 있어야 한다(https://nodejs.org)
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo node 가 없습니다. https://nodejs.org 에서 LTS 를 설치한 뒤 다시 실행하세요. & pause & exit /b 1)
start "HTML 편집기 서버" /min node server.js
timeout /t 2 /nobreak >nul
rem 크롬이 깔려 있으면 크롬으로, 없으면 기본 브라우저로 연다(없는 프로그램 이름으로 start 하면 넘어가지 않고 멈춰 서는 것을 자동 시험에서 봐서, 먼저 확인한다)
set "HE_AP=Software\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe"
reg query "HKCU\%HE_AP%" >nul 2>nul || reg query "HKLM\%HE_AP%" >nul 2>nul
if errorlevel 1 (start "" "http://127.0.0.1:48760/") else (start "" chrome "http://127.0.0.1:48760/")
