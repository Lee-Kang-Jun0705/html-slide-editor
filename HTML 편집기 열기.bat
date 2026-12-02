@echo off
rem 윈도우용: HTML 편집기 서버를 띄우고 크롬(없으면 기본 브라우저)으로 연다. node 가 깔려 있어야 한다(https://nodejs.org)
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo node 가 없습니다. https://nodejs.org 에서 LTS 를 설치한 뒤 다시 실행하세요. & pause & exit /b 1)
start "HTML 편집기 서버" /min node server.js
timeout /t 2 /nobreak >nul
start "" chrome "http://127.0.0.1:48760/" 2>nul || start "" "http://127.0.0.1:48760/"
