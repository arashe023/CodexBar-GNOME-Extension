#!/usr/bin/env bash
# Build a distributable GNOME extension ZIP.
# Output: <repo-root>/codexbar-gnome@example.com.zip
#
# Usage:
#   ./codexbar-gnome@example.com/package.sh
#
# The ZIP contains extension files at root level (no wrapping directory),
# which is the layout expected by `gnome-extensions install` and
# extensions.gnome.org.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UUID="codexbar-gnome@example.com"
REPO_ROOT="$(cd "$ROOT/.." && pwd)"
OUT="$REPO_ROOT/$UUID.zip"

echo "Running dev checks..."
bash "$ROOT/dev-check.sh"

echo "Compiling GSettings schema..."
glib-compile-schemas "$ROOT/schemas"

echo "Building $UUID.zip..."
rm -f "$OUT"

# Build the ZIP with extension files at root level.
# Exclude dev-only files that must not ship to end users.
cd "$ROOT"
zip -r "$OUT" \
  metadata.json \
  extension.js \
  prefs.js \
  stylesheet.css \
  install.sh \
  README.md \
  lib/ \
  ui/ \
  bin/ \
  schemas/org.gnome.shell.extensions.codexbar.gschema.xml \
  schemas/gschemas.compiled \
  -x '*.DS_Store' \
  -x '__pycache__/*' \
  -x '*.pyc'

# Validate the ZIP structure with Python (universally available on Linux).
python3 - "$OUT" <<'PY'
import zipfile, sys

path = sys.argv[1]
required = [
    'metadata.json',
    'extension.js',
    'prefs.js',
    'schemas/gschemas.compiled',
    'schemas/org.gnome.shell.extensions.codexbar.gschema.xml',
    'lib/cliBridge.js',
    'lib/store.js',
    'ui/indicator.js',
]

with zipfile.ZipFile(path) as zf:
    names = set(zf.namelist())
    missing = [r for r in required if r not in names]
    if missing:
        raise SystemExit(f'ZIP validation failed – missing: {missing}')
    print(f'ok - ZIP contains {len(names)} files, structure valid')
PY

echo "Built: $OUT"
