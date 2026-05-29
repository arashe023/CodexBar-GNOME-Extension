export class CodexBarStore {
    constructor() {
        this.providers = [];
        this.lastUpdated = null;
        this.isRefreshing = false;
        this.lastError = null;
        this.isStale = false;
        this.staleReason = null;
        this.staleAt = null;
        this._listeners = new Set();
        this._destroyed = false;
    }

    setData(data) {
        if (this._destroyed)
            return;

        this.providers = Array.isArray(data?.providers) ? data.providers : [];
        this.lastUpdated = data?.updatedAt ?? new Date().toISOString();
        this.lastError = null;
        this.isStale = Boolean(data?.stale);
        this.staleReason = typeof data?.staleReason === 'string' ? data.staleReason : null;
        this.staleAt = data?.staleAt ?? null;
        this._emitChange();
    }

    setError(error) {
        if (this._destroyed)
            return;

        this.lastError = error instanceof Error ? error.message : String(error);
        this.isStale = false;
        this.staleReason = null;
        this.staleAt = null;
        this._emitChange();
    }

    setRefreshing(value) {
        if (this._destroyed || this.isRefreshing === value)
            return;

        this.isRefreshing = value;
        this._emitChange();
    }

    getProviders() {
        return [...this.providers];
    }

    onChange(callback) {
        if (this._destroyed)
            return callback;

        this._listeners.add(callback);
        return callback;
    }

    offChange(callback) {
        this._listeners.delete(callback);
    }

    destroy() {
        this._destroyed = true;
        this._listeners.clear();
        this.providers = [];
        this.lastUpdated = null;
        this.lastError = null;
        this.isRefreshing = false;
        this.isStale = false;
        this.staleReason = null;
        this.staleAt = null;
    }

    _emitChange() {
        for (const listener of [...this._listeners]) {
            try {
                listener(this);
            } catch (error) {
                console.error(`CodexBar listener failed: ${error.message}`);
            }
        }
    }
}
