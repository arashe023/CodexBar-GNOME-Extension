import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {CliBridge} from './lib/cliBridge.js';
import {CodexBarSettings} from './lib/settings.js';
import {CodexBarStore} from './lib/store.js';
import {RefreshScheduler} from './lib/refreshScheduler.js';
import {CodexBarIndicator} from './ui/indicator.js';

export default class CodexBarExtension extends Extension {
    enable() {
        if (this._indicator)
            this.disable();

        this._settings = new CodexBarSettings(this.getSettings());
        this._store = new CodexBarStore();
        this._bridge = new CliBridge({
            commandPath: this._settings.commandPath,
            providers: this._settings.enabledProviders,
            sourceMode: this._settings.sourceMode,
            sourceModes: this._settings.sourceModes,
            timeoutSeconds: 20,
        });
        this._scheduler = new RefreshScheduler({
            store: this._store,
            bridge: this._bridge,
            intervalSeconds: this._settings.refreshIntervalSeconds,
        });
        this._indicator = new CodexBarIndicator(this._store, this._scheduler, this._settings, this);
        this._settingsChanged = this._settings.onChanged(() => this._applySettings());

        Main.panel.addToStatusArea(this.uuid, this._indicator);
        this._scheduler.start();
    }

    disable() {
        if (this._settingsChanged) {
            this._settings.offChanged(this._settingsChanged);
            this._settingsChanged = null;
        }

        this._scheduler?.destroy();
        this._scheduler = null;

        this._indicator?.destroy();
        this._indicator = null;

        this._bridge?.destroy();
        this._bridge = null;

        this._store?.destroy();
        this._store = null;

        this._settings?.destroy();
        this._settings = null;
    }

    _applySettings() {
        this._bridge?.setCommandPath(this._settings.commandPath);
        this._bridge?.setProviders(this._settings.enabledProviders);
        this._bridge?.setSourceMode(this._settings.sourceMode);
        this._bridge?.setSourceModes(this._settings.sourceModes);
        this._scheduler?.setIntervalSeconds(this._settings.refreshIntervalSeconds);
        this._scheduler?.refreshNow();
    }
}
