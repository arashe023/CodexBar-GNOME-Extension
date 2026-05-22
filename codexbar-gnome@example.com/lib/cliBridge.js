import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const DEFAULT_PROVIDERS = ['codex', 'claude', 'gemini'];
const DEFAULT_SOURCE_MODE = 'cli';
const PROVIDER_SOURCE_MODE_OVERRIDES = {
    gemini: {
        cli: 'api',
    },
};

export class CliBridge {
    constructor({
        commandPath = 'codexbar',
        providers = DEFAULT_PROVIDERS,
        sourceMode = DEFAULT_SOURCE_MODE,
        timeoutSeconds = 20,
    } = {}) {
        this._commandPath = commandPath;
        this._providers = this._sanitizeProviders(providers);
        this._sourceMode = this._sanitizeSourceMode(sourceMode);
        this._timeoutSeconds = timeoutSeconds;
        this._activeRuns = new Set();
        this._delays = new Set();
        this._destroyed = false;
    }

    async fetchStatus() {
        const providers = [...this._providers];
        const payloads = await Promise.all(providers.map(async provider => {
            try {
                return await this._fetchProviderStatus(provider);
            } catch (error) {
                if (this._isGlobalCommandError(error))
                    throw error;
                return this._makeProviderErrorPayload(provider, error);
            }
        }));

        return this._mergePayloads(payloads);
    }

    async _fetchProviderStatus(provider) {
        const argv = [
            this._commandPath,
            'status',
            '--json',
        ];

        if (provider)
            argv.push('--provider', provider);
        const sourceMode = this._sourceModeForProvider(provider);
        if (sourceMode)
            argv.push('--source', sourceMode);

        const data = await this._runJson(argv);
        if (!this._shouldRetryData(data))
            return data;

        await this._delay(1200);
        return await this._runJson(argv);
    }

    setCommandPath(commandPath) {
        if (this._destroyed)
            return;

        this._commandPath = commandPath || 'codexbar';
    }

    setProviders(providers) {
        if (this._destroyed)
            return;

        this._providers = this._sanitizeProviders(providers);
    }

    setSourceMode(sourceMode) {
        if (this._destroyed)
            return;

        this._sourceMode = this._sanitizeSourceMode(sourceMode);
    }

    destroy() {
        this._destroyed = true;
        for (const delay of this._delays) {
            GLib.Source.remove(delay.id);
            delay.resolve();
        }
        this._delays.clear();

        for (const run of this._activeRuns) {
            if (run.timeoutId)
                GLib.Source.remove(run.timeoutId);
            run.cancellable.cancel();
            try {
                run.proc.force_exit();
            } catch (_error) {
                // The process may already have exited.
            }
        }
        this._activeRuns.clear();
    }

    _runJson(argv) {
        if (this._destroyed)
            return Promise.reject(new Error('CodexBar bridge is disabled.'));

        let proc;
        try {
            proc = Gio.Subprocess.new(
                argv,
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
        } catch (error) {
            return Promise.reject(new Error(`Failed to start ${argv[0]}: ${error.message}`));
        }

        const cancellable = new Gio.Cancellable();
        const run = {
            proc,
            cancellable,
            timeoutId: 0,
        };
        this._activeRuns.add(run);
        let timedOut = false;

        if (this._timeoutSeconds > 0) {
            run.timeoutId = GLib.timeout_add_seconds(
                GLib.PRIORITY_DEFAULT,
                this._timeoutSeconds,
                () => {
                    timedOut = true;
                    run.timeoutId = 0;
                    cancellable.cancel();
                    try {
                        proc.force_exit();
                    } catch (_error) {
                        // The process may already have exited.
                    }
                    return GLib.SOURCE_REMOVE;
                });
        }

        return new Promise((resolve, reject) => {
            proc.communicate_utf8_async(null, cancellable, (source, result) => {
                this._activeRuns.delete(run);
                if (run.timeoutId) {
                    GLib.Source.remove(run.timeoutId);
                    run.timeoutId = 0;
                }

                let stdout = '';
                let stderr = '';
                try {
                    [, stdout, stderr] = source.communicate_utf8_finish(result);
                } catch (error) {
                    if (timedOut)
                        reject(new Error(`Command timed out after ${this._timeoutSeconds}s.`));
                    else
                        reject(new Error(`Command failed: ${error.message}`));
                    return;
                }

                const exitStatus = source.get_exit_status();
                if (exitStatus !== 0) {
                    const parsed = this._tryParseJson(stdout);
                    if (parsed) {
                        resolve(parsed);
                        return;
                    }

                    const message = stderr?.trim() || `Command exited with status ${exitStatus}.`;
                    reject(new Error(message));
                    return;
                }

                const parsed = this._tryParseJson(stdout);
                if (parsed)
                    resolve(parsed);
                else
                    reject(new Error('Invalid CodexBar JSON.'));
            });
        });
    }

    _tryParseJson(stdout) {
        try {
            const data = JSON.parse(stdout);
            if (!data || !Array.isArray(data.providers))
                throw new Error('Missing providers array.');
            return data;
        } catch (_error) {
            return null;
        }
    }

    _sanitizeProviders(providers) {
        const cleaned = (providers ?? [])
            .map(provider => String(provider).trim())
            .filter(provider => provider.length > 0);

        return cleaned.length > 0 ? cleaned : DEFAULT_PROVIDERS;
    }

    _mergePayloads(payloads) {
        const providers = payloads.flatMap(payload => {
            if (!Array.isArray(payload?.providers))
                return [];
            return payload.providers;
        });
        const updatedAt = payloads
            .map(payload => payload?.updatedAt)
            .filter(Boolean)
            .sort()
            .at(-1) ?? new Date().toISOString();

        return {updatedAt, providers};
    }

    _makeProviderErrorPayload(provider, error) {
        return {
            updatedAt: new Date().toISOString(),
            providers: [{
                id: provider,
                name: provider,
                status: 'error',
                source: this._sourceModeForProvider(provider),
                error: error instanceof Error ? error.message : String(error),
            }],
        };
    }

    _sanitizeSourceMode(sourceMode) {
        const value = String(sourceMode ?? '').trim();
        return value || DEFAULT_SOURCE_MODE;
    }

    _sourceModeForProvider(provider) {
        const sourceMode = this._sourceMode;
        return PROVIDER_SOURCE_MODE_OVERRIDES[provider]?.[sourceMode] ?? sourceMode;
    }

    _shouldRetryData(data) {
        const providers = Array.isArray(data?.providers) ? data.providers : [];
        return providers.some(provider => {
            const error = String(provider?.error ?? '').toLowerCase();
            return error.includes('timed out') || error.includes('timeout');
        });
    }

    _isGlobalCommandError(error) {
        const message = error instanceof Error ? error.message : String(error);
        return message.startsWith('Failed to start ') || message === 'Invalid CodexBar JSON.';
    }

    _delay(milliseconds) {
        return new Promise(resolve => {
            const delay = {
                id: 0,
                resolve,
            };
            delay.id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, milliseconds, () => {
                this._delays.delete(delay);
                resolve();
                return GLib.SOURCE_REMOVE;
            });
            this._delays.add(delay);
        });
    }
}
