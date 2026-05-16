import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class CodexBarPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage({
            title: 'CodexBar',
            icon_name: 'utilities-system-monitor-symbolic',
        });
        window.add(page);

        const commandGroup = new Adw.PreferencesGroup({
            title: 'Backend',
        });
        page.add(commandGroup);

        const commandRow = new Adw.EntryRow({
            title: 'Command path',
        });
        settings.bind('command-path', commandRow, 'text', Gio.SettingsBindFlags.DEFAULT);
        commandGroup.add(commandRow);

        const intervalRow = new Adw.SpinRow({
            title: 'Refresh interval',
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
        commandGroup.add(intervalRow);

        const providersRow = new Adw.EntryRow({
            title: 'Enabled providers',
        });
        providersRow.text = settings.get_strv('enabled-providers').join(',');
        providersRow.connect('changed', () => {
            const providers = providersRow.text
                .split(',')
                .map(provider => provider.trim())
                .filter(provider => provider.length > 0);
            settings.set_strv('enabled-providers', providers);
        });
        commandGroup.add(providersRow);

        const sourceRow = new Adw.ComboRow({
            title: 'Source mode',
            model: Gtk.StringList.new(['cli', 'auto', 'oauth', 'api', 'web']),
        });
        const sourceValues = ['cli', 'auto', 'oauth', 'api', 'web'];
        sourceRow.selected = Math.max(0, sourceValues.indexOf(settings.get_string('source-mode')));
        sourceRow.connect('notify::selected', () => {
            settings.set_string('source-mode', sourceValues[sourceRow.selected] ?? 'cli');
        });
        commandGroup.add(sourceRow);

        const displayGroup = new Adw.PreferencesGroup({
            title: 'Display',
        });
        page.add(displayGroup);

        const panelProviderRow = new Adw.EntryRow({
            title: 'Provider shown in panel',
        });
        settings.bind(
            'show-provider-in-panel',
            panelProviderRow,
            'text',
            Gio.SettingsBindFlags.DEFAULT);
        displayGroup.add(panelProviderRow);

        const compactRow = new Adw.SwitchRow({
            title: 'Compact mode',
        });
        settings.bind('compact-mode', compactRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        displayGroup.add(compactRow);
    }
}
