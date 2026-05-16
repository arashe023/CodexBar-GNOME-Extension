import GLib from 'gi://GLib';

export class RefreshScheduler {
    constructor({store, bridge, intervalSeconds = 300}) {
        this._store = store;
        this._bridge = bridge;
        this._intervalSeconds = intervalSeconds;
        this._timeoutId = 0;
        this._inFlight = false;
        this._destroyed = false;
    }

    start() {
        if (this._destroyed)
            return;

        this.refreshNow();
        this._schedule();
    }

    setIntervalSeconds(intervalSeconds) {
        if (this._destroyed)
            return;

        const nextInterval = Math.max(30, intervalSeconds || 300);
        if (this._intervalSeconds === nextInterval)
            return;

        this._intervalSeconds = nextInterval;
        this._clearTimeout();
        this._schedule();
    }

    _schedule() {
        if (!this._timeoutId) {
            this._timeoutId = GLib.timeout_add_seconds(
                GLib.PRIORITY_DEFAULT,
                this._intervalSeconds,
                () => {
                    this.refreshNow();
                    return this._destroyed ? GLib.SOURCE_REMOVE : GLib.SOURCE_CONTINUE;
                });
        }
    }

    async refreshNow() {
        if (this._destroyed || this._inFlight)
            return;

        this._inFlight = true;
        this._store.setRefreshing(true);

        try {
            const data = await this._bridge.fetchStatus();
            if (!this._destroyed)
                this._store.setData(data);
        } catch (error) {
            if (!this._destroyed)
                this._store.setError(error);
        } finally {
            this._inFlight = false;
            if (!this._destroyed)
                this._store.setRefreshing(false);
        }
    }

    destroy() {
        this._destroyed = true;
        this._clearTimeout();
    }

    _clearTimeout() {
        if (this._timeoutId) {
            GLib.Source.remove(this._timeoutId);
            this._timeoutId = 0;
        }
    }
}
