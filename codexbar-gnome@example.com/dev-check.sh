#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UUID="$(basename "$ROOT")"
SCHEMA_DIR="$ROOT/schemas"
SCHEMA_FILE="$SCHEMA_DIR/org.gnome.shell.extensions.codexbar.gschema.xml"

pass() {
  printf 'ok - %s\n' "$1"
}

fail() {
  printf 'error - %s\n' "$1" >&2
  exit 1
}

require_file() {
  [[ -f "$ROOT/$1" ]] || fail "missing $1"
}

require_file "metadata.json"
require_file "extension.js"
require_file "prefs.js"
require_file "install.sh"
require_file "bin/codexbar-wrapper"
require_file "lib/cliBridge.js"
require_file "lib/store.js"
require_file "lib/settings.js"
require_file "lib/refreshScheduler.js"
require_file "lib/formatters.js"
require_file "lib/providerRegistry.js"
require_file "ui/indicator.js"
require_file "ui/providerRow.js"
require_file "test/cliBridge-fixture-test.js"
require_file "test/fixtures/fake-codexbar"
require_file "stylesheet.css"
require_file "README.md"
[[ -f "$SCHEMA_FILE" ]] || fail "missing schema file"
pass "required files exist"

python3 - "$ROOT/metadata.json" "$UUID" <<'PY'
import json
import sys

metadata_path, expected_uuid = sys.argv[1:3]
with open(metadata_path, encoding="utf-8") as handle:
    data = json.load(handle)

uuid = data.get("uuid")
if uuid != expected_uuid:
    raise SystemExit(f"metadata uuid {uuid!r} does not match folder {expected_uuid!r}")
PY
pass "metadata.json is valid and uuid matches folder"

glib-compile-schemas --strict "$SCHEMA_DIR"
pass "schema compiles"

bash -n "$ROOT/install.sh" "$ROOT/bin/codexbar-wrapper"
pass "shell scripts parse"

[[ -x "$ROOT/install.sh" ]] || fail "install.sh is not executable"
[[ -x "$ROOT/bin/codexbar-wrapper" ]] || fail "bin/codexbar-wrapper is not executable"
[[ -x "$ROOT/test/cliBridge-fixture-test.js" ]] || fail "test/cliBridge-fixture-test.js is not executable"
[[ -x "$ROOT/test/fixtures/fake-codexbar" ]] || fail "test/fixtures/fake-codexbar is not executable"
pass "shell scripts are executable"

mapfile -t js_files < <(find "$ROOT" -type f \( -name '*.js' -o -name '*.mjs' \) | sort)

if grep -RIn --include='*.js' --include='*.mjs' 'imports\.' "$ROOT"; then
  fail "old imports.* usage found"
fi
pass "no old imports.* usage"

if command -v node >/dev/null; then
  for file in "${js_files[@]}"; do
    node --check "$file" >/dev/null
  done
  pass "JavaScript syntax checks pass"
else
  printf 'skip - node not found; JavaScript syntax checks skipped\n'
fi

if command -v gjs >/dev/null; then
  gjs -m "$ROOT/lib/cliBridge.js" >/dev/null
  gjs -m "$ROOT/lib/store.js" >/dev/null
  gjs -m "$ROOT/lib/settings.js" >/dev/null
  gjs -m "$ROOT/lib/refreshScheduler.js" >/dev/null
  gjs -m "$ROOT/lib/formatters.js" >/dev/null
  pass "non-Shell GJS modules load"
  gjs -m "$ROOT/test/cliBridge-fixture-test.js" >/dev/null
  pass "cliBridge fixture test passes"
else
  printf 'skip - gjs not found; module load and fixture checks skipped\n'
fi

if grep -RInE 'console\.(log|debug|info|warn|error)|log(Error|ger)?|print\(' "$ROOT" \
  --include='*.js' --include='*.mjs' | grep -Ei 'token|cookie|secret|password|authorization|bearer|oauth'; then
  fail "possible secret logging found"
fi
pass "no obvious secret logging"

if grep -RInE 'token|cookie|secret|password|authorization|bearer' "$ROOT/schemas" "$ROOT"/*.json 2>/dev/null; then
  fail "possible secret storage in metadata or schemas"
fi
pass "no obvious secret storage in metadata or schemas"

pass "CodexBar GNOME dev checks complete"
