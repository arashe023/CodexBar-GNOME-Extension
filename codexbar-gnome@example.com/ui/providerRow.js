import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {
    formatPercent,
    formatProviderMetric,
    formatRelativeUpdatedAt,
    formatResetDistance,
    truncateText,
} from '../lib/formatters.js';

const PROGRESS_WIDTH = 366;

export const ProviderRow = GObject.registerClass(
class ProviderRow extends PopupMenu.PopupBaseMenuItem {
    _init(provider, {compact = false} = {}) {
        super._init({
            reactive: false,
            can_focus: false,
            style_class: 'codexbar-provider-detail-item',
        });

        const box = new St.BoxLayout({
            vertical: true,
            x_expand: true,
            style_class: 'codexbar-provider-detail',
        });

        box.add_child(this._buildHeader(provider));

        if (provider.error) {
            box.add_child(this._buildError(provider));
        } else {
            const windows = this._windows(provider);
            for (const window of windows)
                box.add_child(this._buildUsageSection(window));
            if (!compact)
                box.add_child(this._buildMetaSection(provider, windows));
        }

        this.add_child(box);
    }

    _buildHeader(provider) {
        const header = new St.BoxLayout({
            x_expand: true,
            style_class: 'codexbar-detail-header',
        });

        const titleBox = new St.BoxLayout({
            vertical: true,
            x_expand: true,
        });
        titleBox.add_child(new St.Label({
            text: provider.name || provider.id || 'Provider',
            style_class: 'codexbar-detail-title',
        }));
        titleBox.add_child(new St.Label({
            text: formatRelativeUpdatedAt(provider.updatedAt),
            style_class: 'codexbar-detail-subtitle',
        }));

        const status = new St.Label({
            text: this._statusText(provider),
            x_align: Clutter.ActorAlign.END,
            y_align: Clutter.ActorAlign.CENTER,
            style_class: this._statusClass(provider),
        });

        header.add_child(titleBox);
        header.add_child(status);
        return header;
    }

    _buildError(provider) {
        const box = new St.BoxLayout({
            vertical: true,
            style_class: 'codexbar-error-card',
        });
        box.add_child(new St.Label({
            text: 'Needs attention',
            style_class: 'codexbar-section-title',
        }));
        box.add_child(new St.Label({
            text: truncateText(provider.error, 220),
            style_class: 'codexbar-provider-error',
        }));
        return box;
    }

    _buildUsageSection(window) {
        const section = new St.BoxLayout({
            vertical: true,
            style_class: 'codexbar-usage-section',
        });

        section.add_child(new St.Label({
            text: window.title,
            style_class: 'codexbar-section-title',
        }));
        section.add_child(this._buildProgress(window));

        const row = new St.BoxLayout({
            x_expand: true,
            style_class: 'codexbar-usage-row',
        });
        row.add_child(new St.Label({
            text: this._usageText(window),
            x_expand: true,
            style_class: 'codexbar-usage-primary',
        }));

        const reset = formatResetDistance(window.resetAt) || window.resetDescription || '';
        if (reset) {
            row.add_child(new St.Label({
                text: reset,
                x_align: Clutter.ActorAlign.END,
                style_class: 'codexbar-usage-secondary',
            }));
        }
        section.add_child(row);

        return section;
    }

    _buildProgress(window) {
        const used = this._usedPercent(window);
        const track = new St.Widget({
            x_expand: true,
            style_class: 'codexbar-progress-track',
        });

        if (used <= 0)
            return track;

        const fillWidth = Math.round(PROGRESS_WIDTH * Math.min(1, used / 100));
        track.add_child(new St.Widget({
            y_align: Clutter.ActorAlign.FILL,
            style_class: 'codexbar-progress-fill',
            style: `width: ${fillWidth}px;`,
        }));

        return track;
    }

    _buildMetaSection(provider, windows) {
        const box = new St.BoxLayout({
            vertical: true,
            style_class: 'codexbar-meta-section',
        });

        if (windows.length === 0) {
            const metric = formatProviderMetric(provider);
            if (metric) {
                box.add_child(new St.Label({
                    text: metric,
                    style_class: 'codexbar-detail-muted',
                }));
            }
        }

        if (provider.source) {
            box.add_child(new St.Label({
                text: `Source: ${provider.source}`,
                style_class: 'codexbar-detail-muted',
            }));
        }

        return box;
    }

    _windows(provider) {
        const windows = Array.isArray(provider?.windows)
            ? provider.windows
                .map(window => this._normalizeWindow(window))
                .filter(Boolean)
            : [];
        if (windows.length > 0)
            return windows;

        const fallback = this._normalizeWindow({
            id: 'session',
            title: 'Session',
            used: provider.used,
            limit: provider.limit,
            remaining: provider.remaining,
            resetAt: provider.resetAt,
        });
        return fallback ? [fallback] : [];
    }

    _normalizeWindow(window) {
        const used = Number(window?.used);
        const remaining = Number(window?.remaining);
        const limit = Number(window?.limit);
        const hasMetric = Number.isFinite(used) || Number.isFinite(remaining);
        if (!hasMetric)
            return null;

        return {
            id: String(window.id ?? 'window'),
            title: String(window.title ?? 'Usage'),
            used: Number.isFinite(used) ? used : null,
            limit: Number.isFinite(limit) ? limit : null,
            remaining: Number.isFinite(remaining) ? remaining : null,
            resetAt: window.resetAt ?? null,
            resetDescription: window.resetDescription ?? '',
        };
    }

    _usageText(window) {
        const used = this._usedPercent(window);
        const formatted = formatPercent(used);
        const metric = formatProviderMetric(window);
        if (formatted && metric)
            return `${formatted} used (${metric})`;
        if (metric)
            return metric;
        return formatted ? `${formatted} used` : 'No usage data';
    }

    _usedPercent(window) {
        if (Number.isFinite(window?.used))
            return Math.max(0, Math.min(100, window.used));
        if (Number.isFinite(window?.remaining) && Number.isFinite(window?.limit) && window.limit > 0)
            return Math.max(0, Math.min(100, 100 - (window.remaining / window.limit) * 100));
        return 0;
    }

    _statusText(provider) {
        const status = String(provider.status ?? '').toLowerCase();
        if (provider.error || status === 'error')
            return 'Issue';
        if (status === 'ok' || status === 'none')
            return 'OK';
        return provider.status || 'Unknown';
    }

    _statusClass(provider) {
        const status = String(provider.status ?? 'unknown').toLowerCase();
        if (provider.error || status === 'error')
            return 'codexbar-status-pill codexbar-status-pill-error';
        if (status === 'ok' || status === 'none')
            return 'codexbar-status-pill codexbar-status-pill-ok';
        return 'codexbar-status-pill codexbar-status-pill-warning';
    }
});
