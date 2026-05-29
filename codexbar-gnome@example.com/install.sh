#!/usr/bin/env bash
# Install or uninstall the CodexBar GNOME extension from source.
#
# Usage:
#   ./install.sh            install / update
#   ./install.sh --uninstall   remove the extension
set -euo pipefail

UUID="codexbar-gnome@example.com"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
EXT_DIR="$HOME/.local/share/gnome-shell/extensions/$UUID"
BIN_DIR="$HOME/.local/bin"
CODEXBAR="$BIN_DIR/codexbar"
CODEXBAR_REAL="$BIN_DIR/codexbar-real"

# ── Uninstall ─────────────────────────────────────────────────────────────────
if [[ "${1:-}" == "--uninstall" ]]; then
    if command -v gnome-extensions >/dev/null 2>&1; then
        gnome-extensions disable "$UUID" >/dev/null 2>&1 || true
    fi
    if [[ -d "$EXT_DIR" ]]; then
        rm -rf "$EXT_DIR"
        echo "Uninstalled $UUID from $EXT_DIR"
    else
        echo "$UUID is not installed at $EXT_DIR"
    fi
    exit 0
fi

# ── Install / update ──────────────────────────────────────────────────────────
mkdir -p "$EXT_DIR" "$BIN_DIR"

# Copy extension files; remove dev-only directories from the install target.
cp -R "$ROOT"/. "$EXT_DIR"/
rm -rf "$EXT_DIR/test"

# Compile GSettings schema so GNOME Shell can read it.
if [[ -d "$EXT_DIR/schemas" ]]; then
    glib-compile-schemas "$EXT_DIR/schemas"
fi

# Optional: install the PATH-fix wrapper so GNOME Shell always finds codexbar.
# Only wraps an existing codexbar binary; never replaces a non-wrapper binary.
if [[ -x "$CODEXBAR" && ! -x "$CODEXBAR_REAL" ]]; then
    mv "$CODEXBAR" "$CODEXBAR_REAL"
fi

if [[ -x "$CODEXBAR_REAL" ]]; then
    cp "$ROOT/bin/codexbar-wrapper" "$CODEXBAR"
    chmod +x "$CODEXBAR"
fi

# Write safe defaults into GSettings.
if command -v gsettings >/dev/null 2>&1 && [[ -d "$EXT_DIR/schemas" ]]; then
    _gs() {
        GSETTINGS_SCHEMA_DIR="$EXT_DIR/schemas" \
            gsettings set org.gnome.shell.extensions.codexbar "$@" || true
    }
    if [[ -x "$CODEXBAR" ]]; then
        _gs command-path "$CODEXBAR"
    else
        _gs command-path "codexbar"
    fi
    _gs source-mode "cli"
    _gs codex-source-mode "oauth"
    _gs claude-source-mode "oauth"
    _gs gemini-source-mode "api"
    _gs dev-source-mode "mock"
    _gs enabled-providers "['codex', 'claude', 'gemini']"
fi

# Re-enable the extension so changes take effect without a Shell restart.
if command -v gnome-extensions >/dev/null 2>&1; then
    gnome-extensions disable "$UUID" >/dev/null 2>&1 || true
    gnome-extensions enable  "$UUID" >/dev/null 2>&1 || true
fi

echo "Installed $UUID → $EXT_DIR"
echo "If the extension is not visible, log out and back in (required on Wayland)."
