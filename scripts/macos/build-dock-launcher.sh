#!/usr/bin/env bash
set -euo pipefail

app="${1:?supply a macOS app bundle}"
source="$(dirname "$0")"
build="$(mktemp -d)"
trap 'rm -rf "$build"' EXIT
helpers="$app/Contents/Helpers"
updater="$helpers/myStreamUpdater.app"
mkdir -p "$updater/Contents/MacOS"

build_universal() {
    for arch in arm64 x86_64; do
        xcrun --sdk macosx swiftc -parse-as-library -O -target "$arch-apple-macos14.0" "$source/$1.swift" -o "$build/$arch"
    done
    xcrun lipo -create "$build/arm64" "$build/x86_64" -output "$2"
}

build_universal myStreamDockLauncher "$helpers/myStreamDockLauncher"
codesign --force --sign - --timestamp=none "$helpers/myStreamDockLauncher"
build_universal myStreamUpdater "$updater/Contents/MacOS/myStreamUpdater"
cat > "$updater/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleExecutable</key><string>myStreamUpdater</string>
    <key>CFBundleIdentifier</key><string>io.unom.punktfunk.updater</string>
    <key>CFBundleName</key><string>myStream Updater</string>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleVersion</key><string>1</string>
    <key>LSUIElement</key><true/>
</dict>
</plist>
PLIST
codesign --force --sign - --timestamp=none "$updater"
