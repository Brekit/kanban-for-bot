#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
app="${1:-$PWD/macos/Kanban Float.app}"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp macos/Info.plist "$app/Contents/"
cp LICENSE ui/fonts/OFL.txt "$app/Contents/Resources/"
npm exec --yes --package=esbuild@0.28.2 -- esbuild macos/read.mjs --bundle --platform=node --outfile="$app/Contents/Resources/read.cjs"
node macos/build-board.mjs "$PWD" > "$app/Contents/Resources/board.html"
swiftc -swift-version 6 macos/main.swift macos/LocalBoard.swift -o "$app/Contents/MacOS/KanbanFloat"
codesign --force --sign - "$app"
