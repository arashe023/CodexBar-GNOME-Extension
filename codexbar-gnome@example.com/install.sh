#!/usr/bin/env bash
set -euo pipefail

UUID="codexbar-gnome@example.com"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
EXT_DIR="$HOME/.local/share/gnome-shell/extensions/$UUID"
BIN_DIR="$HOME/.local/bin"
CODEXBAR="$BIN_DIR/codexbar"
CODEXBAR_REAL="$BIN_DIR/codexbar-real"

mkdir -p "$EXT_DIR" "$BIN_DIR"
cp -R "$ROOT"/. "$EXT_DIR"/

if [[ -d "$EXT_DIR/schemas" ]]; then
  glib-compile-schemas "$EXT_DIR/schemas"
fi

if [[ -x "$CODEXBAR" && ! -x "$CODEXBAR_REAL" ]]; then
  mv "$CODEXBAR" "$CODEXBAR_REAL"
fi

if [[ -x "$CODEXBAR_REAL" ]]; then
  cp "$ROOT/bin/codexbar-wrapper" "$CODEXBAR"
  chmod +x "$CODEXBAR"
fi

if command -v gsettings >/dev/null && [[ -d "$EXT_DIR/schemas" ]]; then
  if [[ -x "$CODEXBAR" ]]; then
    GSETTINGS_SCHEMA_DIR="$EXT_DIR/schemas" \
      gsettings set org.gnome.shell.extensions.codexbar command-path "$CODEXBAR" || true
  else
    GSETTINGS_SCHEMA_DIR="$EXT_DIR/schemas" \
      gsettings set org.gnome.shell.extensions.codexbar command-path "codexbar" || true
  fi
  GSETTINGS_SCHEMA_DIR="$EXT_DIR/schemas" \
    gsettings set org.gnome.shell.extensions.codexbar source-mode "cli" || true
  GSETTINGS_SCHEMA_DIR="$EXT_DIR/schemas" \
    gsettings set org.gnome.shell.extensions.codexbar enabled-providers "['codex', 'claude', 'gemini']" || true
fi

if command -v gnome-extensions >/dev/null; then
  gnome-extensions disable "$UUID" >/dev/null 2>&1 || true
  gnome-extensions enable "$UUID" >/dev/null 2>&1 || true
fi

echo "Installed $UUID into $EXT_DIR"
