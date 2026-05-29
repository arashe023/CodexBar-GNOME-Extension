# CodexBar GNOME Extension

[![GNOME Extension CI](https://github.com/steipete/codexbar/actions/workflows/gnome-extension.yml/badge.svg)](https://github.com/steipete/codexbar/actions/workflows/gnome-extension.yml)

Show AI provider usage (Codex, Claude, Gemini) from the
[CodexBar CLI](https://github.com/steipete/codexbar) in the GNOME top panel.

## RC-1 compatibility

- `codexbar v0.1.0-rc.1`
- `codexbar-gnome@example.com v0.1.0-rc.1`

This RC pair is validated together. The extension expects the `status --json`
contract with `schemaVersion` and provider-level error objects, while still
supporting legacy payloads through an internal adapter.

RC-1 scope is **Contract Freeze Only**:

- No `codexbar providers --json` endpoint is added in RC-1.
- Provider policy stays in `providerRegistry.js` + manual docs for this release.

Test note for this RC:

- Swift focused filter tests built successfully, but Linux test discovery
  reported 0 matching tests in this environment.
- Full `make check` passed outside sandbox.

The extension is a thin frontend — all provider auth, parsing, and status
collection happen inside the `codexbar` CLI binary. The extension only
executes the CLI, parses its JSON output, and renders the result.

## Requirements

- GNOME Shell 47 or later (tested on 47, 48, 50)
- `codexbar` CLI available on `PATH` (or set an absolute path in Settings)
- At least one AI provider authenticated through the CLI

## Install from ZIP (recommended)

```bash
gnome-extensions install --force codexbar-gnome@example.com.zip
gnome-extensions enable codexbar-gnome@example.com
```

On Wayland, log out and back in after the first install if the icon does not appear.

Verify:

```bash
gnome-extensions info codexbar-gnome@example.com
```

## Install from source

```bash
./codexbar-gnome@example.com/install.sh
```

The script copies extension files, compiles the GSettings schema, and
re-enables the extension. Re-run it to update.

## Install the CodexBar CLI

Build from source (requires Swift toolchain):

```bash
swift build -c release --product CodexBarCLI
mkdir -p ~/.local/bin
ln -sf "$(pwd)/.build/release/CodexBarCLI" ~/.local/bin/codexbar
```

Or install a pre-built release tarball that provides `codexbar` for Linux.

Verify the CLI is reachable from a login shell:

```bash
command -v codexbar
codexbar status --json --provider codex
```

## Provider authentication and policy

Authentication happens entirely through the CLI — never through the extension.
For RC-1, provider policy is defined in the extension `providerRegistry.js`
and intentionally does not depend on a runtime CLI metadata endpoint.

| Provider | Source options | Auth actions | API key input |
|----------|----------------|--------------|---------------|
| Codex    | `oauth`, `cli` | `Open OAuth`, `Run Login (codex login)` | Disabled |
| Claude   | `oauth`, `cli` | `Open OAuth`, `Run Login (claude login)` | Disabled |
| Gemini   | `api` | `Open OAuth`, `Run Login (gemini)` | Disabled |
| Development | `mock` | None | Disabled |

After authenticating each provider, verify with:

```bash
codexbar status --json --provider codex
codexbar status --json --provider claude
codexbar status --json --provider gemini --source api
```

## Settings

Open the preferences window:

```bash
gnome-extensions prefs codexbar-gnome@example.com
```

Key settings:

| Setting | Default | Description |
|---------|---------|-------------|
| Enabled providers | codex, claude, gemini | Which providers to poll |
| Command path | `codexbar` | Absolute path if GNOME Shell cannot find the CLI |
| Refresh interval | 300 s | How often to re-poll the CLI |
| Per-provider source | provider defaults | Source is configured per provider in the corresponding provider card |
| Connection/Auth | provider defaults | Use `Open OAuth` / `Run Login` buttons in each provider card |

## Update

**From ZIP:**

```bash
gnome-extensions install --force codexbar-gnome@example.com.zip
```

**From source:**

```bash
git pull
./codexbar-gnome@example.com/install.sh
```

Settings are preserved across updates.

## Uninstall

```bash
./codexbar-gnome@example.com/install.sh --uninstall
```

Or:

```bash
gnome-extensions uninstall codexbar-gnome@example.com
```

## Troubleshooting

### `AI!` appears in the panel

`AI!` means the CLI command failed to start or returned invalid JSON — a
global error. Check that `codexbar` is on the PATH visible to GNOME Shell:

```bash
# Confirm codexbar is found
command -v codexbar

# Set an absolute path in Settings if GNOME Shell cannot find it
gnome-extensions prefs codexbar-gnome@example.com
# → Backend → Command path → /home/<you>/.local/bin/codexbar
```

Or set it from the command line:

```bash
GSETTINGS_SCHEMA_DIR="$HOME/.local/share/gnome-shell/extensions/codexbar-gnome@example.com/schemas" \
  gsettings set org.gnome.shell.extensions.codexbar command-path "$HOME/.local/bin/codexbar"
```

### A single provider shows an error

Provider-specific errors (e.g. "Claude CLI not found", "Not logged in")
appear only in that provider's row and never change the panel to `AI!`.
Check the provider row in the popup menu or the **Provider Status** section
in the preferences window for the exact error message.

### Extension does not appear after install

On Wayland, log out and back in. On X11, restart GNOME Shell with
`Alt+F2` → `r` → Enter.

### Reading GNOME Shell logs

```bash
journalctl --user -f -o cat /usr/bin/gnome-shell
```

Or open Looking Glass: `Alt+F2` → `lg` → Enter.

## Build a release ZIP

```bash
./codexbar-gnome@example.com/package.sh
# Produces: codexbar-gnome@example.com.zip
```

The script runs `dev-check.sh`, recompiles the schema, and validates the
ZIP structure before reporting success.

## Development checks

```bash
# Full static check suite (syntax, schema, secrets, fixture test)
./codexbar-gnome@example.com/dev-check.sh

# Fixture test only (no live GNOME Shell needed)
gjs -m codexbar-gnome@example.com/test/cliBridge-fixture-test.js
```
