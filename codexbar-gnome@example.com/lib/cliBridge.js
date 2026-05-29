import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const DEFAULT_PROVIDERS = ['codex', 'claude', 'gemini'];
const DEFAULT_SOURCE_MODE = 'cli';
const MOCK_PROVIDER_ID = 'dev';
const STATUS_SCHEMA_VERSION = 2;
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
        sourceModes = {},
        timeoutSeconds = 20,
    } = {}) {
        this._commandPath = commandPath;
        this._providers = this._sanitizeProviders(providers);
        this._sourceMode = this._sanitizeSourceMode(sourceMode);
        this._sourceModes = this._sanitizeSourceModes(sourceModes);
        this._timeoutSeconds = timeoutSeconds;
        this._activeRuns = new Set();
        this._delays = new Set();
        this._inFlightStatus = null;
        this._lastSuccessfulStatus = null;
        this._destroyed = false;
    }

    async fetchStatus() {
        if (this._inFlightStatus)
            return await this._inFlightStatus;

        const request = this._fetchStatusOnce();
        this._inFlightStatus = request;
        try {
            return await request;
        } finally {
            if (this._inFlightStatus === request)
                this._inFlightStatus = null;
        }
    }

    async _fetchStatusOnce() {
        const providers = [...this._providers];
        try {
            const payloads = await Promise.all(providers.map(async provider => {
                try {
                    return await this._fetchProviderStatus(provider);
                } catch (error) {
                    if (this._isGlobalCommandError(error))
                        throw error;
                    return this._makeProviderErrorPayload(provider, error);
                }
            }));
            const merged = this._mergePayloads(payloads);
            const normalized = this._normalizeStatusPayload(merged);
            this._lastSuccessfulStatus = this._clonePayload(normalized);
            return normalized;
        } catch (error) {
            if (this._lastSuccessfulStatus)
                return this._makeStalePayload(error);
            throw error;
        }
    }

    async _fetchProviderStatus(provider) {
        if (provider === MOCK_PROVIDER_ID)
            return this._makeMockProviderPayload();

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

    setSourceModes(sourceModes) {
        if (this._destroyed)
            return;

        this._sourceModes = this._sanitizeSourceModes(sourceModes);
    }

    async fetchConfig() {
        return await this._runJson([
            this._commandPath,
            'config',
            'dump',
            '--json',
        ]);
    }

    async setProviderConfig(provider, {enabled = null, source = null, apiKey = null} = {}) {
        const argv = [
            this._commandPath,
            'config',
            'set-provider',
            '--provider',
            provider,
            '--json',
        ];

        if (enabled !== null)
            argv.push('--enabled', enabled ? 'true' : 'false');
        if (source)
            argv.push('--source', source);
        if (apiKey !== null)
            argv.push('--api-key-stdin');

        const stdinText = apiKey !== null ? `${apiKey}\n` : null;
        return await this._runJson(argv, stdinText);
    }

    destroy() {
        this._destroyed = true;
        this._inFlightStatus = null;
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

    _runJson(argv, stdinText = null) {
        if (this._destroyed)
            return Promise.reject(new Error('CodexBar bridge is disabled.'));

        const flags = stdinText === null
            ? Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE
            : Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE;

        let proc;
        try {
            proc = Gio.Subprocess.new(
                argv,
                flags);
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
            proc.communicate_utf8_async(stdinText, cancellable, (source, result) => {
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

        return {
            schemaVersion: STATUS_SCHEMA_VERSION,
            updatedAt,
            providers,
        };
    }

    _makeProviderErrorPayload(provider, error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
            schemaVersion: STATUS_SCHEMA_VERSION,
            updatedAt: new Date().toISOString(),
            providers: [{
                id: provider,
                name: provider,
                status: 'error',
                source: this._sourceModeForProvider(provider),
                error: this._makeErrorObject(message),
            }],
        };
    }

    _makeMockProviderPayload() {
        const updatedAt = new Date();
        const sessionReset = new Date(updatedAt.getTime() + 4 * 60 * 60 * 1000);
        const weeklyReset = new Date(updatedAt.getTime() + 5 * 24 * 60 * 60 * 1000);

        return {
            schemaVersion: STATUS_SCHEMA_VERSION,
            updatedAt: updatedAt.toISOString(),
            providers: [{
                id: MOCK_PROVIDER_ID,
                name: 'Development',
                account: 'developer@example.test',
                plan: 'Development Pro',
                version: '0.0.0-dev',
                status: 'ok',
                statusDescription: 'Mock data for development',
                used: 37,
                limit: 100,
                remaining: 63,
                resetAt: sessionReset.toISOString(),
                source: 'mock',
                windows: [
                    {
                        id: 'session',
                        title: 'Session',
                        used: 37,
                        limit: 100,
                        remaining: 63,
                        resetAt: sessionReset.toISOString(),
                        resetDescription: 'in 4 hours',
                    },
                    {
                        id: 'weekly',
                        title: 'Weekly',
                        used: 12,
                        limit: 100,
                        remaining: 88,
                        resetAt: weeklyReset.toISOString(),
                        resetDescription: 'in 5 days',
                    },
                ],
                credits: {
                    remaining: 123.5,
                    updatedAt: updatedAt.toISOString(),
                },
                error: null,
            }],
        };
    }

    _sanitizeSourceMode(sourceMode) {
        const value = String(sourceMode ?? '').trim();
        return value || DEFAULT_SOURCE_MODE;
    }

    _sanitizeSourceModes(sourceModes) {
        const cleaned = {};
        for (const [provider, source] of Object.entries(sourceModes ?? {})) {
            const providerId = String(provider ?? '').trim();
            const sourceMode = String(source ?? '').trim();
            if (providerId && sourceMode)
                cleaned[providerId] = sourceMode;
        }
        return cleaned;
    }

    _sourceModeForProvider(provider) {
        if (provider === MOCK_PROVIDER_ID)
            return 'mock';

        if (this._sourceModes[provider])
            return this._sourceModes[provider];

        const sourceMode = this._sourceMode;
        return PROVIDER_SOURCE_MODE_OVERRIDES[provider]?.[sourceMode] ?? sourceMode;
    }

    _shouldRetryData(data) {
        const providers = Array.isArray(data?.providers) ? data.providers : [];
        return providers.some(provider => {
            const error = this._errorMessage(provider).toLowerCase();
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

    _normalizeStatusPayload(data) {
        const providers = Array.isArray(data?.providers) ? data.providers : [];
        const normalizedProviders = providers.map(provider => this._normalizeProvider(provider))
            .filter(provider => provider !== null);

        return {
            schemaVersion: Number.isFinite(data?.schemaVersion) ? data.schemaVersion : 1,
            updatedAt: this._normalizeISODate(data?.updatedAt) ?? new Date().toISOString(),
            stale: Boolean(data?.stale),
            staleAt: this._normalizeISODate(data?.staleAt),
            staleReason: typeof data?.staleReason === 'string' ? data.staleReason : null,
            providers: normalizedProviders,
        };
    }

    _normalizeProvider(provider) {
        const id = String(provider?.id ?? '').trim();
        if (!id)
            return null;

        const status = String(provider?.status ?? '').trim() || 'unknown';
        const source = String(provider?.source ?? '').trim() || this._sourceModeForProvider(id);
        return {
            ...provider,
            id,
            name: String(provider?.name ?? '').trim() || id,
            status,
            source,
            updatedAt: this._normalizeISODate(provider?.updatedAt),
            resetAt: this._normalizeISODate(provider?.resetAt),
            windows: this._normalizeWindows(provider?.windows),
            error: this._normalizeError(provider?.error),
            stale: Boolean(provider?.stale),
        };
    }

    _normalizeWindows(windows) {
        if (!Array.isArray(windows))
            return null;

        const normalized = windows
            .map(window => {
                const id = String(window?.id ?? '').trim();
                if (!id)
                    return null;
                return {
                    ...window,
                    id,
                    title: String(window?.title ?? '').trim() || id,
                    resetAt: this._normalizeISODate(window?.resetAt),
                };
            })
            .filter(window => window !== null);
        return normalized.length > 0 ? normalized : null;
    }

    _normalizeError(error) {
        if (!error)
            return null;

        if (typeof error === 'string')
            return this._makeErrorObject(error);

        const message = String(error?.message ?? '').trim();
        const code = String(error?.code ?? '').trim() || this._errorCodeFromMessage(message);
        const category = String(error?.category ?? '').trim() || this._errorCategoryFromCode(code);
        const retriable = typeof error?.retriable === 'boolean'
            ? error.retriable
            : this._isRetriableCode(code);

        return {
            code,
            message: message || 'Unknown error',
            retriable,
            category,
        };
    }

    _makeErrorObject(message) {
        const normalizedMessage = String(message ?? '').trim();
        const code = this._errorCodeFromMessage(normalizedMessage);
        return {
            code,
            message: normalizedMessage || 'Unknown error',
            retriable: this._isRetriableCode(code),
            category: this._errorCategoryFromCode(code),
        };
    }

    _errorCodeFromMessage(message) {
        const lower = String(message ?? '').toLowerCase();
        if (lower.includes('timed out') || lower.includes('timeout'))
            return 'timeout';
        if (lower.includes('failed to start') || lower.includes('not found'))
            return 'cli_missing';
        if (lower.includes('auth') || lower.includes('sign in') || lower.includes('oauth'))
            return 'auth_missing';
        if (lower.includes('quota') || lower.includes('limit exceeded'))
            return 'quota_exceeded';
        if (lower.includes('network') || lower.includes('connection') || lower.includes('failed to fetch'))
            return 'network_error';
        return 'provider_error';
    }

    _errorCategoryFromCode(code) {
        const normalized = String(code ?? '').toLowerCase();
        if (normalized === 'timeout' || normalized === 'network_error')
            return 'network';
        if (normalized === 'auth_missing')
            return 'auth';
        if (normalized === 'quota_exceeded')
            return 'quota';
        if (normalized === 'cli_missing')
            return 'runtime';
        if (normalized === 'invalid_args')
            return 'args';
        if (normalized === 'config_error')
            return 'config';
        return 'provider';
    }

    _isRetriableCode(code) {
        const normalized = String(code ?? '').toLowerCase();
        return normalized === 'timeout' || normalized === 'network_error' || normalized === 'runtime_error';
    }

    _errorMessage(provider) {
        if (!provider)
            return '';
        if (typeof provider.error === 'string')
            return provider.error;
        if (provider.error && typeof provider.error === 'object')
            return String(provider.error.message ?? '');
        return '';
    }

    _normalizeISODate(value) {
        if (!value || typeof value !== 'string')
            return null;
        const date = new Date(value);
        if (Number.isNaN(date.getTime()))
            return null;
        return date.toISOString();
    }

    _clonePayload(payload) {
        return JSON.parse(JSON.stringify(payload));
    }

    _makeStalePayload(error) {
        const stale = this._clonePayload(this._lastSuccessfulStatus);
        const message = error instanceof Error ? error.message : String(error);
        stale.stale = true;
        stale.staleAt = new Date().toISOString();
        stale.staleReason = message;
        stale.providers = Array.isArray(stale.providers)
            ? stale.providers.map(provider => ({
                ...provider,
                stale: true,
            }))
            : [];
        return stale;
    }
}
