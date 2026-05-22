import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import {CliBridge} from './lib/cliBridge.js';
import {formatRelativeUpdatedAt} from './lib/formatters.js';

const KNOWN_PROVIDERS = [
    {id: 'codex', label: 'Codex'},
    {id: 'claude', label: 'Claude'},
    {id: 'gemini', label: 'Gemini'},
];

const SOURCE_VALUES = ['cli', 'auto', 'oauth', 'api', 'web'];

export default class CodexBarPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage({
            title: 'CodexBar',
            icon_name: 'utilities-system-monitor-symbolic',
        });
        window.add(page);

        // ── Providers ────────────────────────────────────────────────────────
        const providersGroup = new Adw.PreferencesGroup({
            title: 'Providers',
            description: 'Choose which providers to fetch status for.',
        });
        page.add(providersGroup);

        for (const provider of KNOWN_PROVIDERS) {
            const row = new Adw.SwitchRow({title: provider.label});
            row.active = settings.get_strv('enabled-providers').includes(provider.id);
            row.connect('notify::active', () => {
                const current = settings.get_strv('enabled-providers');
                const next = row.active
                    ? (current.includes(provider.id) ? current : [...current, provider.id])
                    : current.filter(p => p !== provider.id);
                settings.set_strv('enabled-providers', next);
            });
            providersGroup.add(row);
        }

        // ── Backend ──────────────────────────────────────────────────────────
        const backendGroup = new Adw.PreferencesGroup({title: 'Backend'});
        page.add(backendGroup);

        const commandRow = new Adw.EntryRow({title: 'Command path'});
        settings.bind('command-path', commandRow, 'text', Gio.SettingsBindFlags.DEFAULT);
        backendGroup.add(commandRow);

        const intervalRow = new Adw.SpinRow({
            title: 'Refresh interval',
            subtitle: 'Seconds between automatic status refreshes',
            adjustment: new Gtk.Adjustment({
                lower: 30,
                upper: 3600,
                step_increment: 30,
                page_increment: 300,
            }),
        });
        settings.bind(
            'refresh-interval-seconds',
            intervalRow,
            'value',
            Gio.SettingsBindFlags.DEFAULT);
        backendGroup.add(intervalRow);

        const sourceRow = new Adw.ComboRow({
            title: 'Source mode',
            subtitle: 'Data source passed to codexbar status (cli is safest on Linux)',
            model: Gtk.StringList.new(SOURCE_VALUES),
        });
        sourceRow.selected = Math.max(0, SOURCE_VALUES.indexOf(settings.get_string('source-mode')));
        sourceRow.connect('notify::selected', () => {
            settings.set_string('source-mode', SOURCE_VALUES[sourceRow.selected] ?? 'cli');
        });
        backendGroup.add(sourceRow);

        // ── Display ──────────────────────────────────────────────────────────
        const displayGroup = new Adw.PreferencesGroup({title: 'Display'});
        page.add(displayGroup);

        const panelProviderRow = new Adw.EntryRow({
            title: 'Provider shown in panel',
            show_apply_button: false,
        });
        settings.bind(
            'show-provider-in-panel',
            panelProviderRow,
            'text',
            Gio.SettingsBindFlags.DEFAULT);
        displayGroup.add(panelProviderRow);

        const compactRow = new Adw.SwitchRow({
            title: 'Compact mode',
            subtitle: 'Show less detail in provider rows',
        });
        settings.bind('compact-mode', compactRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        displayGroup.add(compactRow);

        // ── Status (read-only diagnostic) ────────────────────────────────────
        const statusGroup = new Adw.PreferencesGroup({
            title: 'Provider Status',
            description: 'Fetched once when this window opens. Use Refresh to update.',
        });
        page.add(statusGroup);

        // One ActionRow per known provider — subtitle shows live status text
        const statusRows = {};
        for (const provider of KNOWN_PROVIDERS) {
            const row = new Adw.ActionRow({
                title: provider.label,
                subtitle: '—',
            });
            statusGroup.add(row);
            statusRows[provider.id] = row;
        }

        // Refresh action row with icon button
        const refreshRow = new Adw.ActionRow({title: 'Refresh'});
        const refreshBtn = new Gtk.Button({
            icon_name: 'view-refresh-symbolic',
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
        });
        refreshRow.add_suffix(refreshBtn);
        refreshRow.activatable_widget = refreshBtn;
        statusGroup.add(refreshRow);

        // ── Status fetch ──────────────────────────────────────────────────────
        let bridge = null;
        let fetching = false;
        let closed = false;

        const fetchStatus = async () => {
            if (fetching || closed)
                return;

            fetching = true;
            refreshBtn.sensitive = false;
            for (const provider of KNOWN_PROVIDERS)
                statusRows[provider.id].subtitle = 'Checking…';

            // Build a short-lived bridge from the current settings values
            bridge?.destroy();
            bridge = new CliBridge({
                commandPath: settings.get_string('command-path') || 'codexbar',
                providers: settings.get_strv('enabled-providers'),
                sourceMode: settings.get_string('source-mode') || 'cli',
                timeoutSeconds: 15,
            });

            try {
                const data = await bridge.fetchStatus();
                if (closed)
                    return;

                for (const p of data.providers ?? []) {
                    const row = statusRows[p.id];
                    if (!row)
                        continue;

                    if (p.error) {
                        row.subtitle = `Error: ${p.error}`;
                    } else {
                        const when = formatRelativeUpdatedAt(p.updatedAt);
                        row.subtitle = `${(p.status ?? 'ok').toUpperCase()} · ${when}`;
                    }
                }
            } catch (error) {
                if (closed)
                    return;

                const msg = error instanceof Error ? error.message : String(error);
                for (const provider of KNOWN_PROVIDERS)
                    statusRows[provider.id].subtitle = `Failed: ${msg}`;
            } finally {
                fetching = false;
                if (!closed)
                    refreshBtn.sensitive = true;
                bridge?.destroy();
                bridge = null;
            }
        };

        refreshBtn.connect('clicked', () => fetchStatus());

        // Fire initial fetch when the window opens
        fetchStatus();

        // Ensure the short-lived bridge is destroyed if the window closes mid-fetch
        window.connect('destroy', () => {
            closed = true;
            bridge?.destroy();
            bridge = null;
        });
    }
}
