import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import {CliBridge} from './lib/cliBridge.js';
import {formatCredits, formatRelativeUpdatedAt} from './lib/formatters.js';
import {getSupportedProviders} from './lib/providerRegistry.js';

const KNOWN_PROVIDERS = getSupportedProviders();
const TERMINAL_LAUNCHERS = [
    command => ['kgx', '--', ...command],
    command => ['gnome-terminal', '--', ...command],
    command => ['ptyxis', '--', ...command],
    command => ['x-terminal-emulator', '-e', ...command],
    command => ['konsole', '-e', ...command],
    command => ['xfce4-terminal', '-x', ...command],
    command => ['xterm', '-e', ...command],
];

export default class CodexBarPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage({
            title: 'CodexBar',
            icon_name: 'utilities-system-monitor-symbolic',
        });
        window.add(page);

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

        // ── Providers ────────────────────────────────────────────────────────
        const providerControls = {};
        let loadingConfig = false;

        for (const provider of KNOWN_PROVIDERS) {
            const group = new Adw.PreferencesGroup({
                title: provider.name,
                description: provider.description,
            });
            page.add(group);

            const enabledRow = new Adw.SwitchRow({
                title: 'Enabled',
                subtitle: provider.usesCodexBarConfig
                    ? 'Stored in CodexBar config'
                    : 'Stored in GNOME settings',
            });
            enabledRow.active = this._providerEnabled(settings, provider.id);
            group.add(enabledRow);

            const sourceOptions = provider.sourceOptions ?? ['cli'];
            const sourceRow = new Adw.ComboRow({
                title: 'Data Source',
                subtitle: this._sourceSubtitle(provider),
                model: Gtk.StringList.new(sourceOptions),
            });
            sourceRow.selected = Math.max(0, sourceOptions.indexOf(this._providerSource(settings, provider)));
            sourceRow.sensitive = this._providerEnabled(settings, provider.id) && sourceOptions.length > 1;
            group.add(sourceRow);

            const statusRow = new Adw.ActionRow({
                title: 'Connection',
                subtitle: this._providerEnabled(settings, provider.id) ? 'Ready' : 'Disabled',
            });
            group.add(statusRow);

            const authRow = new Adw.ActionRow({
                title: 'Connection/Auth',
                subtitle: this._authSubtitle(provider),
            });
            const hasAuthAction = Boolean(provider.authPageUrl) || Boolean(provider.loginCommand);
            authRow.sensitive = this._providerEnabled(settings, provider.id) && hasAuthAction;
            if (provider.authPageUrl) {
                const oauthButton = new Gtk.Button({
                    label: 'Open OAuth',
                    valign: Gtk.Align.CENTER,
                    css_classes: ['flat'],
                });
                oauthButton.connect('clicked', () => {
                    this._openProviderOAuth(provider, statusRow);
                });
                authRow.add_suffix(oauthButton);
            }
            if (provider.loginCommand) {
                const loginBtn = new Gtk.Button({
                    label: 'Run Login',
                    valign: Gtk.Align.CENTER,
                    css_classes: ['flat'],
                });
                loginBtn.connect('clicked', () => {
                    this._runProviderLoginCommand(provider, statusRow);
                });
                authRow.add_suffix(loginBtn);
            }
            group.add(authRow);

            let apiKeyRow = null;
            if (provider.supportsApiKeyInput) {
                apiKeyRow = new Adw.PasswordEntryRow({
                    title: 'API Key',
                    show_apply_button: true,
                });
                apiKeyRow.sensitive = this._providerEnabled(settings, provider.id);
                apiKeyRow.connect('apply', async () => {
                    if (loadingConfig)
                        return;

                    const value = apiKeyRow.text?.trim() ?? '';
                    if (!value) {
                        statusRow.subtitle = 'Enter API key then apply';
                        return;
                    }

                    await this._writeProviderConfig(settings, provider, {apiKey: value}, statusRow);
                    apiKeyRow.text = '';
                });
                group.add(apiKeyRow);
            }

            providerControls[provider.id] = {
                enabledRow,
                sourceRow,
                sourceOptions,
                statusRow,
                authRow,
                apiKeyRow,
                hasAuthAction,
            };

            enabledRow.connect('notify::active', async () => {
                if (loadingConfig)
                    return;

                this._setProviderEnabled(settings, provider.id, enabledRow.active);
                statusRow.subtitle = enabledRow.active ? 'Ready' : 'Disabled';
                sourceRow.sensitive = enabledRow.active && sourceOptions.length > 1;
                authRow.sensitive = enabledRow.active && hasAuthAction;
                if (apiKeyRow)
                    apiKeyRow.sensitive = enabledRow.active;
                if (provider.usesCodexBarConfig) {
                    await this._writeProviderConfig(settings, provider, {
                        enabled: enabledRow.active,
                    }, statusRow);
                }
            });

            sourceRow.connect('notify::selected', async () => {
                if (loadingConfig)
                    return;

                const source = sourceOptions[sourceRow.selected] ?? provider.defaultSource ?? sourceOptions[0];
                settings.set_string(this._sourceKey(provider.id), source);
                if (provider.usesCodexBarConfig) {
                    await this._writeProviderConfig(settings, provider, {source}, statusRow);
                }
            });
        }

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
            for (const provider of KNOWN_PROVIDERS) {
                const row = providerControls[provider.id]?.statusRow;
                if (row)
                    row.subtitle = this._providerEnabled(settings, provider.id) ? 'Checking…' : 'Disabled';
            }

            bridge?.destroy();
            bridge = new CliBridge({
                commandPath: settings.get_string('command-path') || 'codexbar',
                providers: settings.get_strv('enabled-providers'),
                sourceMode: settings.get_string('source-mode') || 'cli',
                sourceModes: this._providerSourceMap(settings),
                timeoutSeconds: 15,
            });

            try {
                const data = await bridge.fetchStatus();
                if (closed)
                    return;

                for (const p of data.providers ?? []) {
                    const row = providerControls[p.id]?.statusRow;
                    if (!row)
                        continue;

                    const errorMessage = this._errorMessage(p.error);
                    if (errorMessage) {
                        row.subtitle = `Error: ${errorMessage}`;
                    } else {
                        const when = formatRelativeUpdatedAt(p.updatedAt);
                        const staleSuffix = data.stale ? ' · stale' : '';
                        row.subtitle = `${this._statusSubtitle(p, when)}${staleSuffix}`;
                    }
                }
            } catch (error) {
                if (closed)
                    return;

                const msg = error instanceof Error ? error.message : String(error);
                for (const provider of KNOWN_PROVIDERS)
                    providerControls[provider.id].statusRow.subtitle = `Failed: ${msg}`;
            } finally {
                fetching = false;
                if (!closed)
                    refreshBtn.sensitive = true;
                bridge?.destroy();
                bridge = null;
            }
        };

        refreshBtn.connect('clicked', () => fetchStatus());

        const loadConfig = async () => {
            loadingConfig = true;
            const configBridge = new CliBridge({
                commandPath: settings.get_string('command-path') || 'codexbar',
                timeoutSeconds: 10,
            });
            try {
                const config = await configBridge.fetchConfig();
                this._applyConfigToControls(settings, config, providerControls);
            } catch (error) {
                const msg = error instanceof Error ? error.message : String(error);
                for (const provider of KNOWN_PROVIDERS) {
                    if (provider.usesCodexBarConfig)
                        providerControls[provider.id].statusRow.subtitle = `Config unavailable: ${msg}`;
                }
            } finally {
                loadingConfig = false;
                configBridge.destroy();
                fetchStatus();
            }
        };

        loadConfig();

        window.connect('destroy', () => {
            closed = true;
            bridge?.destroy();
            bridge = null;
        });
    }

    _statusSubtitle(provider, when) {
        const parts = [(provider.status ?? 'ok').toUpperCase(), when];
        if (provider.source)
            parts.push(provider.source);
        if (provider.account)
            parts.push(provider.account);
        if (provider.plan)
            parts.push(provider.plan);

        const credits = formatCredits(provider.credits);
        if (credits)
            parts.push(credits);

        return parts.filter(Boolean).join(' · ');
    }

    _errorMessage(error) {
        if (!error)
            return '';
        if (typeof error === 'string')
            return error;
        if (typeof error === 'object')
            return String(error.message ?? '');
        return String(error);
    }

    _authSubtitle(provider) {
        const parts = [];
        if (provider.authPageUrl)
            parts.push('OAuth page');
        if (provider.loginCommand)
            parts.push(provider.loginCommand.join(' '));
        if (provider.supportsApiKeyInput)
            parts.push('API key supported');
        return parts.length > 0 ? parts.join(' · ') : 'No auth action required';
    }

    _openProviderOAuth(provider, statusRow) {
        if (!provider.authPageUrl)
            return;

        try {
            Gio.AppInfo.launch_default_for_uri(provider.authPageUrl, null);
            statusRow.subtitle = 'Opened OAuth page';
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            statusRow.subtitle = `OAuth open failed: ${msg}`;
        }
    }

    _runProviderLoginCommand(provider, statusRow) {
        if (!provider.loginCommand || provider.loginCommand.length === 0)
            return;

        for (const buildArgv of TERMINAL_LAUNCHERS) {
            const argv = buildArgv(provider.loginCommand);
            try {
                Gio.Subprocess.new(argv, Gio.SubprocessFlags.NONE);
                statusRow.subtitle = `Login command started: ${provider.loginCommand.join(' ')}`;
                return;
            } catch (_error) {
                // Try the next terminal candidate.
            }
        }

        statusRow.subtitle = `Run in terminal: ${provider.loginCommand.join(' ')}`;
    }

    _sourceSubtitle(provider) {
        if (provider.id === 'gemini')
            return 'Gemini CLI OAuth API';
        if (provider.id === 'dev')
            return 'Local mock data, no command is executed';
        return 'Used for codexbar status --source';
    }

    _sourceKey(providerId) {
        return `${providerId}-source-mode`;
    }

    _providerSource(settings, provider) {
        const fallback = provider.defaultSource || settings.get_string('source-mode') || 'cli';
        try {
            return settings.get_string(this._sourceKey(provider.id)) || fallback;
        } catch (_error) {
            return fallback;
        }
    }

    _providerSourceMap(settings) {
        return Object.fromEntries(KNOWN_PROVIDERS.map(provider => [
            provider.id,
            this._providerSource(settings, provider),
        ]));
    }

    _providerEnabled(settings, providerId) {
        return settings.get_strv('enabled-providers').includes(providerId);
    }

    _setProviderEnabled(settings, providerId, enabled) {
        const current = settings.get_strv('enabled-providers');
        const next = enabled
            ? (current.includes(providerId) ? current : [...current, providerId])
            : current.filter(p => p !== providerId);
        settings.set_strv('enabled-providers', next);
    }

    _applyConfigToControls(settings, config, providerControls) {
        const configs = new Map((config?.providers ?? []).map(provider => [provider.id, provider]));
        for (const provider of KNOWN_PROVIDERS) {
            const controls = providerControls[provider.id];
            const providerConfig = configs.get(provider.id);

            if (provider.usesCodexBarConfig && providerConfig) {
                if (typeof providerConfig.enabled === 'boolean') {
                    controls.enabledRow.active = providerConfig.enabled;
                    this._setProviderEnabled(settings, provider.id, providerConfig.enabled);
                }
                if (providerConfig.source && controls.sourceOptions.includes(providerConfig.source)) {
                    controls.sourceRow.selected = controls.sourceOptions.indexOf(providerConfig.source);
                    settings.set_string(this._sourceKey(provider.id), providerConfig.source);
                }
            }

            const enabled = this._providerEnabled(settings, provider.id);
            controls.sourceRow.sensitive = enabled && controls.sourceOptions.length > 1;
            controls.authRow.sensitive = enabled && controls.hasAuthAction;
            if (controls.apiKeyRow)
                controls.apiKeyRow.sensitive = enabled;
            controls.statusRow.subtitle = enabled ? 'Ready' : 'Disabled';
        }
    }

    async _writeProviderConfig(settings, provider, update, statusRow) {
        statusRow.subtitle = 'Saving…';
        const bridge = new CliBridge({
            commandPath: settings.get_string('command-path') || 'codexbar',
            timeoutSeconds: 10,
        });
        try {
            await bridge.setProviderConfig(provider.id, update);
            statusRow.subtitle = 'Saved';
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            statusRow.subtitle = `Save failed: ${msg}`;
        } finally {
            bridge.destroy();
        }
    }
}
