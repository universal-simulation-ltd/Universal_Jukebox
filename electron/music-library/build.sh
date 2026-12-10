#!/usr/bin/env bash
# Compiles the Mac Music-library helper (JukeboxMusicLibrary.swift) for the
# desktop app: Apple silicon and Intel in one file. macOS only, with Xcode's
# command-line tools; the Windows build never calls it.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$here/build"
mkdir -p "$out"
for arch in arm64 x86_64; do
  xcrun swiftc -O -target "$arch-apple-macos11" -framework iTunesLibrary -framework AppKit \
    "$here/JukeboxMusicLibrary.swift" -o "$out/JukeboxMusicLibrary-$arch"
done
lipo -create "$out/JukeboxMusicLibrary-arm64" "$out/JukeboxMusicLibrary-x86_64" -output "$out/JukeboxMusicLibrary"
rm "$out/JukeboxMusicLibrary-arm64" "$out/JukeboxMusicLibrary-x86_64"
echo "built $out/JukeboxMusicLibrary"
