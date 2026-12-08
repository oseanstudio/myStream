#!/usr/bin/env bash
set -euo pipefail

app="${1:?supply a macOS app bundle}"
source="$(dirname "$0")/myStreamDockLauncher.swift"
build="$(mktemp -d)"
trap 'rm -rf "$build"' EXIT
for arch in arm64 x86_64; do
    xcrun --sdk macosx swiftc -O -target "$arch-apple-macos14.0" "$source" -o "$build/$arch"
done
mkdir -p "$app/Contents/Helpers"
helper="$app/Contents/Helpers/myStreamDockLauncher"
xcrun lipo -create "$build/arm64" "$build/x86_64" -output "$helper"
codesign --force --sign - --timestamp=none "$helper"
