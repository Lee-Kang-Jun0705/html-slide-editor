#!/bin/zsh
# [파일 가이드] ~/Applications/HTML 편집기.app 을 만든다(다른 자리에 만들려면 HE_APP=<경로>). 아이콘 그림이 있으면 tools/mac-app/AppIcon.icns 를 넣는다.
# 앱은 이 스크립트가 든 편집기 폴더를 가리킨다(Resources/root.txt). 편집기 폴더를 옮겼으면 다시 실행한다.
set -e
M="${0:A:h}"; APP="${HE_APP:-$HOME/Applications/HTML 편집기.app}"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cc -O2 -o "$APP/Contents/MacOS/launch" "$M/launcher.c"
cp "$M/launch.sh" "$APP/Contents/Resources/launch.sh"
print -r -- "${M:h:h}" > "$APP/Contents/Resources/root.txt"
[ -f "$M/AppIcon.icns" ] && cp "$M/AppIcon.icns" "$APP/Contents/Resources/AppIcon.icns"
cat > "$APP/Contents/Info.plist" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleDisplayName</key><string>HTML 편집기</string>
<key>CFBundleName</key><string>HTML 편집기</string>
<key>CFBundleExecutable</key><string>launch</string>
<key>CFBundleIconFile</key><string>AppIcon</string>
<key>CFBundleIdentifier</key><string>kr.htmleditor.launcher</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>LSUIElement</key><true/>
<key>NSDesktopFolderUsageDescription</key><string>HTML 편집기 프로그램과 문서가 이 폴더 아래에 있으면, 편집기를 켜고 기록을 쓰려고 접근합니다.</string>
<key>NSDocumentsFolderUsageDescription</key><string>HTML 편집기 프로그램과 문서가 이 폴더 아래에 있으면, 편집기를 켜고 기록을 쓰려고 접근합니다.</string>
<key>NSDownloadsFolderUsageDescription</key><string>HTML 편집기 프로그램과 문서가 이 폴더 아래에 있으면, 편집기를 켜고 기록을 쓰려고 접근합니다.</string>
</dict></plist>
PL
codesign --force --deep -s - "$APP"
touch "$APP"; echo "만듦: $APP"
