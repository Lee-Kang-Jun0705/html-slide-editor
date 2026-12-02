#!/bin/bash
# HTML 편집기를 띄우고 크롬(없으면 기본 브라우저)으로 연다. 서버가 이미 떠 있으면 바로 연다. node 가 깔려 있어야 한다(https://nodejs.org)
DIR="$(cd "$(dirname "$0")" && pwd)"
PORT=48760
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! /usr/sbin/lsof -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  if ! command -v node >/dev/null 2>&1; then
    echo "node 가 없습니다. https://nodejs.org 에서 LTS 를 설치한 뒤 다시 실행하세요."
    read -r -p "Enter 를 누르면 닫힙니다. " _
    exit 1
  fi
  cd "$DIR" || exit 1
  nohup node server.js >"$DIR/server.log" 2>&1 &
  sleep 1
fi
/usr/bin/open -a "Google Chrome" "http://127.0.0.1:$PORT/" 2>/dev/null || /usr/bin/open "http://127.0.0.1:$PORT/"
