# CodexBar GNOME Runtime Test

This GNOME Shell extension is an MVP frontend for the Swift CLI. Provider auth, parsing, and status collection stay inside `codexbar`.

## Dev Check

Run the lightweight extension checks without a live GNOME Shell session:

```bash
./codexbar-gnome@example.com/dev-check.sh
```

Run only the mixed-provider bridge fixture:

```bash
gjs -m codexbar-gnome@example.com/test/cliBridge-fixture-test.js
```

## Build or Install the CLI

From the repository root:

```bash
swift build -c release --product CodexBarCLI
mkdir -p ~/.local/bin
ln -sf "$(pwd)/.build/release/CodexBarCLI" ~/.local/bin/codexbar
```

Or install a release tarball that provides `codexbar` for Linux.

Confirm the Shell-visible command:

```bash
command -v codexbar
codexbar status --json --provider codex
codexbar status --json --provider claude
codexbar status --json --provider gemini --source api
```

The extension keeps the Linux-safe `cli` source for Codex and Claude, and uses the CLI's `api` source for Gemini.

If GNOME Shell does not inherit your shell `PATH`, set an absolute command path:

```bash
GSETTINGS_SCHEMA_DIR="$HOME/.local/share/gnome-shell/extensions/codexbar-gnome@example.com/schemas" \
  gsettings set org.gnome.shell.extensions.codexbar command-path "$HOME/.local/bin/codexbar"
```

## Install the Extension

```bash
./codexbar-gnome@example.com/install.sh
```

Then restart GNOME Shell if needed and enable the extension:

```bash
gnome-extensions enable codexbar-gnome@example.com
gnome-extensions info codexbar-gnome@example.com
```

On Wayland, log out and back in if the extension was not loaded after install.

## Runtime Checks

Set the MVP provider list:

```bash
GSETTINGS_SCHEMA_DIR="$HOME/.local/share/gnome-shell/extensions/codexbar-gnome@example.com/schemas" \
  gsettings set org.gnome.shell.extensions.codexbar enabled-providers "['codex', 'claude', 'gemini']"
GSETTINGS_SCHEMA_DIR="$HOME/.local/share/gnome-shell/extensions/codexbar-gnome@example.com/schemas" \
  gsettings set org.gnome.shell.extensions.codexbar source-mode "cli"
```

Expected mixed-result behavior:

- If Codex succeeds and Claude fails, the panel should still show Codex usage normally.
- The Claude tab/row should show only the Claude error.
- The panel should show `AI!` only when the CLI command itself cannot start or returns invalid JSON.
- Temporarily set `command-path` to a missing command to confirm the global `AI!` state, then restore it.
- Confirm a single provider failure never changes the panel to `AI!`.

Read GNOME Shell logs:

```bash
journalctl --user -f -o cat /usr/bin/gnome-shell
```

You can also open Looking Glass with `Alt+F2`, then `lg`, then Enter.
