export class CodexBarSettings {
    constructor(settings) {
        this._settings = settings;
        this._signalIds = new Set();
    }

    get commandPath() {
        return this._settings.get_string('command-path') || 'codexbar';
    }

    get refreshIntervalSeconds() {
        return Math.max(30, this._settings.get_int('refresh-interval-seconds') || 300);
    }

    get enabledProviders() {
        return this._settings.get_strv('enabled-providers');
    }

    get sourceMode() {
        return this._settings.get_string('source-mode') || 'cli';
    }

    get sourceModes() {
        return {
            codex: this._settings.get_string('codex-source-mode') || this.sourceMode,
            claude: this._settings.get_string('claude-source-mode') || this.sourceMode,
            gemini: this._settings.get_string('gemini-source-mode') || 'api',
            dev: this._settings.get_string('dev-source-mode') || 'mock',
        };
    }

    get showProviderInPanel() {
        return this._settings.get_string('show-provider-in-panel');
    }

    get compactMode() {
        return this._settings.get_boolean('compact-mode');
    }

    onChanged(callback) {
        const signalId = this._settings.connect('changed', () => callback(this));
        this._signalIds.add(signalId);
        return signalId;
    }

    offChanged(signalId) {
        if (!this._signalIds.delete(signalId))
            return;

        this._settings.disconnect(signalId);
    }

    destroy() {
        for (const signalId of this._signalIds)
            this._settings.disconnect(signalId);

        this._signalIds.clear();
        this._settings = null;
    }
}
