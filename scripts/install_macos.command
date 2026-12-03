#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PLUGIN_NAME="io.github.karrkwong.livedeck.ulanziPlugin"
SRC_DIR="$SCRIPT_DIR/$PLUGIN_NAME"

if [ ! -d "$SRC_DIR" ]; then
  SRC_DIR="$(cd "$SCRIPT_DIR/.." && pwd)/plugin/$PLUGIN_NAME"
fi

if [ ! -d "$SRC_DIR" ]; then
  echo "Error: Could not locate $PLUGIN_NAME next to this installer."
  exit 1
fi

TARGET_BASE="$HOME/Library/Application Support/Ulanzi/UlanziDeck/Plugins"
TARGET_DIR="$TARGET_BASE/$PLUGIN_NAME"

echo "Installing Ulanzi Live Deck..."
echo "Source: $SRC_DIR"
echo "Target: $TARGET_DIR"

mkdir -p "$TARGET_BASE"
rm -rf "$TARGET_DIR"
cp -R "$SRC_DIR" "$TARGET_DIR"

if pgrep -x "Ulanzi Studio" >/dev/null 2>&1 || pgrep -x "UlanziDeck" >/dev/null 2>&1; then
  echo "Restarting Ulanzi Studio to load the new plugin..."
  pkill -x "Ulanzi Studio" >/dev/null 2>&1 || true
  pkill -x "UlanziDeck" >/dev/null 2>&1 || true
  sleep 1
  if [ -d "/Applications/Ulanzi Studio.app" ]; then
    open -a "/Applications/Ulanzi Studio.app"
  fi
fi

echo ""
echo "Done! Ulanzi Live Deck is installed."
echo "Open Ulanzi Studio -> search 'Live Deck' in the right plugin panel -> drag widgets onto your keys."
