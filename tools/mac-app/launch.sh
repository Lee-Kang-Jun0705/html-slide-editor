#!/bin/zsh
# [파일 가이드] HTML 편집기 실행 아이콘: 서버(48760)가 떠 있으면 크롬(없으면 기본 브라우저)으로 화면만 연다. 꺼져 있으면 켜고(창을 닫아도 계속 돈다) 연다.
# 편집기 폴더 자리는 build-app.sh 가 앱 안 root.txt 에 적어 둔다. 그 파일이 없으면 바탕화면의 「HTML편집기」로 본다.
# 맥 개인정보 보호: 편집기가 바탕화면·문서·다운로드 폴더 아래에 있으면 처음 한 번 이 앱에 그 폴더 접근 허용이 필요하다. 허용 여부는 기록 파일에 실제로 써 보아 판정한다.
ROOT="$(cat "${0:A:h}/root.txt" 2>/dev/null)"
[ -n "$ROOT" ] || ROOT="$HOME/Desktop/HTML편집기"
PORT=48760
LOG="$ROOT/server.log"
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
ours() { curl -s -m 2 "http://127.0.0.1:$PORT/" 2>/dev/null | grep -q '<title>HTML 편집기</title>'; }
alert() { osascript -e "display alert \"HTML 편집기\" message \"$1\"" >/dev/null 2>&1; }
if ! ours; then
  if ! { : >> "$LOG"; } 2>/dev/null; then
    alert "편집기를 켜려면 이 앱이 편집기 폴더($ROOT)를 써야 합니다. 곧 열리는 설정 화면의 「파일 및 폴더」에서 「HTML 편집기」의 해당 폴더(데스크탑·문서·다운로드)를 켠 뒤 아이콘을 다시 눌러 주세요."
    open "x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders"; exit 1
  fi
  if /usr/sbin/lsof -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
    alert "48760 포트를 다른 프로그램이 쓰고 있어 편집기를 켜지 못했습니다."; exit 1
  fi
  command -v node >/dev/null 2>&1 || { alert "node 가 없습니다. https://nodejs.org 에서 LTS 를 설치한 뒤 아이콘을 다시 눌러 주세요."; exit 1; }
  cd "$ROOT" || { alert "편집기 폴더($ROOT)를 찾지 못했습니다. 폴더를 옮겼으면 tools/mac-app/build-app.sh 를 다시 실행하세요."; exit 1; }
  echo "시작 $(date '+%F %T') (실행 아이콘으로 켬)" >> "$LOG"
  nohup perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV' node server.js >> "$LOG" 2>&1 < /dev/null &
  disown
  for i in {1..40}; do ours && break; sleep 0.25; done
  ours || { alert "편집기가 10초 안에 켜지지 않았습니다. $ROOT/server.log 끝을 확인하세요."; exit 1; }
fi
open -a "Google Chrome" "http://127.0.0.1:$PORT/" 2>/dev/null || open "http://127.0.0.1:$PORT/"
