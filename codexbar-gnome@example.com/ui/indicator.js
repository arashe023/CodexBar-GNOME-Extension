import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {
    formatPanelText,
    formatRelativeUpdatedAt,
    truncateText,
} from '../lib/formatters.js';
import {getProviderMeta} from '../lib/providerRegistry.js';
import {ProviderRow} from './providerRow.js';

export const CodexBarIndicator = GObject.registerClass(
class CodexBarIndicator extends PanelMenu.Button {
    _init(store, scheduler, settings, extension = null) {
        super._init(0.0, 'CodexBar');

        this._store = store;
        this._scheduler = scheduler;
        this._settings = settings;
        this._extension = extension;
        this._activeProviderId = '';
        this._storeChanged = this._store.onChange(() => this._sync());
        this._settingsChanged = this._settings.onChanged(() => this._sync());

        this._panelBox = new St.BoxLayout({
            style_class: 'codexbar-panel-badge',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._panelIcon = new St.Icon({
            icon_name: 'utilities-system-monitor-symbolic',
            style_class: 'codexbar-panel-icon',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._label = new St.Label({
            text: 'AI',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'codexbar-panel-label',
        });
        this._panelBox.add_child(this._panelIcon);
        this._panelBox.add_child(this._label);
        this.add_child(this._panelBox);

        this._sync();
    }

    destroy() {
        if (this._storeChanged) {
            this._store.offChange(this._storeChanged);
            this._storeChanged = null;
        }

        if (this._settingsChanged) {
            this._settings.offChanged(this._settingsChanged);
            this._settingsChanged = null;
        }

        this._store = null;
        this._scheduler = null;
        this._settings = null;
        this._extension = null;
        super.destroy();
    }

    _sync() {
        if (!this._store)
            return;

        this._label.text = formatPanelText(this._store, {
            providerId: this._settings?.showProviderInPanel,
        });
        this._syncActiveProvider();
        this._syncPanelStyle();
        this._rebuildMenu();
    }

    _syncActiveProvider() {
        const providers = this._store.getProviders();
        const preferred = this._settings?.showProviderInPanel;
        if (preferred && providers.some(provider => provider.id === preferred)) {
            this._activeProviderId = preferred;
            return;
        }

        if (this._activeProviderId && providers.some(provider => provider.id === this._activeProviderId))
            return;

        this._activeProviderId = providers[0]?.id ?? '';
    }

    _syncPanelStyle() {
        this._panelBox.remove_style_class_name('codexbar-panel-badge-error');
        this._panelBox.remove_style_class_name('codexbar-panel-badge-refreshing');
        this._panelBox.remove_style_class_name('codexbar-panel-badge-stale');
        this._panelBox.remove_style_class_name('codexbar-panel-badge-ready');

        const activeProvider = this._activeProvider();
        if (this._store.lastError) {
            this._panelBox.add_style_class_name('codexbar-panel-badge-error');
            this._panelIcon.icon_name = 'dialog-warning-symbolic';
        } else if (this._store.isRefreshing) {
            this._panelBox.add_style_class_name('codexbar-panel-badge-refreshing');
            this._panelIcon.icon_name = 'view-refresh-symbolic';
        } else if (this._store.isStale) {
            this._panelBox.add_style_class_name('codexbar-panel-badge-stale');
            this._panelIcon.icon_name = 'dialog-warning-symbolic';
        } else {
            this._panelBox.add_style_class_name('codexbar-panel-badge-ready');
            this._panelIcon.icon_name = getProviderMeta(activeProvider?.id).icon ?? 'utilities-system-monitor-symbolic';
        }
    }

    _rebuildMenu() {
        this.menu.removeAll();

        const providers = this._store.getProviders();
        const activeProvider = this._activeProvider();

        this.menu.addMenuItem(this._buildCard(() => {
            const card = new St.BoxLayout({
                vertical: true,
                x_expand: true,
                style_class: 'codexbar-card',
            });

            card.add_child(this._buildTabs(providers));
            card.add_child(this._buildDivider());

            if (this._store.lastError)
                card.add_child(this._buildShellError());
            else if (this._store.isStale)
                card.add_child(this._buildStaleNotice());

            if (activeProvider) {
                const detail = new ProviderRow(activeProvider, {
                    compact: this._settings?.compactMode ?? false,
                });
                card.add_child(detail);
            } else {
                card.add_child(this._buildEmptyState());
            }

            card.add_child(this._buildDivider());
            card.add_child(this._buildActions(activeProvider));
            return card;
        }));
    }

    _buildCard(buildChild) {
        const item = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
        });
        item.add_style_class_name('codexbar-card-item');
        item.add_child(buildChild());
        return item;
    }

    _buildTabs(providers) {
        const tabs = new St.BoxLayout({
            x_expand: true,
            style_class: 'codexbar-tabs',
        });

        for (const provider of providers) {
            const button = new St.Button({
                style_class: this._tabClass(provider),
                can_focus: true,
                x_expand: true,
            });

            const content = new St.BoxLayout({
                vertical: true,
                x_expand: true,
                style_class: 'codexbar-tab-content',
            });

            content.add_child(new St.Icon({
                icon_name: getProviderMeta(provider.id).icon,
                style_class: 'codexbar-tab-icon',
                x_align: Clutter.ActorAlign.CENTER,
            }));
            content.add_child(new St.Label({
                text: provider.name || getProviderMeta(provider.id).name || provider.id || 'AI',
                x_align: Clutter.ActorAlign.CENTER,
                style_class: 'codexbar-tab-label',
            }));
            content.add_child(this._buildTabMeter(provider));

            button.set_child(content);
            button.connect('clicked', () => {
                this._activeProviderId = provider.id;
                this._rebuildMenu();
            });
            tabs.add_child(button);
        }

        return tabs;
    }

    _buildTabMeter(provider) {
        const track = new St.Widget({
            x_expand: true,
            style_class: 'codexbar-tab-meter',
        });
        const used = Number(provider?.used);
        const remaining = Number(provider?.remaining);
        const limit = Number(provider?.limit);
        let percent = Number.isFinite(used) ? used : 0;
        if (!Number.isFinite(used) && Number.isFinite(remaining) && Number.isFinite(limit) && limit > 0)
            percent = 100 - (remaining / limit) * 100;
        if (percent <= 0)
            return track;

        const width = Math.round(42 * Math.min(1, percent / 100));
        track.add_child(new St.Widget({
            style_class: provider.error ? 'codexbar-tab-meter-fill-error' : 'codexbar-tab-meter-fill',
            style: `width: ${width}px;`,
        }));
        return track;
    }

    _buildShellError() {
        const box = new St.BoxLayout({
            vertical: true,
            style_class: 'codexbar-error-card',
        });
        box.add_child(new St.Label({
            text: 'Refresh failed',
            style_class: 'codexbar-section-title',
        }));
        box.add_child(new St.Label({
            text: truncateText(this._store.lastError, 180),
            style_class: 'codexbar-provider-error',
        }));
        return box;
    }

    _buildStaleNotice() {
        const box = new St.BoxLayout({
            vertical: true,
            style_class: 'codexbar-error-card',
        });
        box.add_child(new St.Label({
            text: 'Showing cached status',
            style_class: 'codexbar-section-title',
        }));
        const reason = this._store.staleReason
            ? truncateText(this._store.staleReason, 180)
            : 'Latest refresh failed. Retry to update.';
        box.add_child(new St.Label({
            text: reason,
            style_class: 'codexbar-provider-error',
        }));
        return box;
    }

    _buildEmptyState() {
        const box = new St.BoxLayout({
            vertical: true,
            style_class: 'codexbar-empty-card',
        });
        box.add_child(new St.Label({
            text: 'CodexBar',
            style_class: 'codexbar-detail-title',
        }));
        box.add_child(new St.Label({
            text: this._store.isRefreshing ? 'Refreshing provider status...' : 'No provider status yet',
            style_class: 'codexbar-detail-subtitle',
        }));
        return box;
    }

    _buildActions(activeProvider) {
        const box = new St.BoxLayout({
            vertical: true,
            style_class: 'codexbar-actions',
        });

        box.add_child(this._buildAction('view-refresh-symbolic', 'Refresh Providers', () => {
            this._scheduler?.refreshNow();
        }));

        const meta = getProviderMeta(activeProvider?.id);
        if (meta.dashboard)
            box.add_child(this._buildAction('office-chart-bar-symbolic', 'Usage Dashboard', () => this._openUri(meta.dashboard)));
        if (meta.status)
            box.add_child(this._buildAction('network-wireless-signal-excellent-symbolic', 'Status Page', () => this._openUri(meta.status)));

        if (this._extension?.openPreferences) {
            box.add_child(this._buildDivider());
            box.add_child(this._buildAction('emblem-system-symbolic', 'Settings...', () => {
                this._extension.openPreferences();
            }));
        }

        box.add_child(this._buildAction('dialog-information-symbolic', 'About CodexBar', () => this._openUri('https://github.com/steipete/codexbar')));
        return box;
    }

    _buildAction(iconName, label, callback) {
        const button = new St.Button({
            style_class: 'codexbar-action-button',
            can_focus: true,
            x_expand: true,
        });
        const row = new St.BoxLayout({
            x_expand: true,
            style_class: 'codexbar-action-row',
        });
        row.add_child(new St.Icon({
            icon_name: iconName,
            style_class: 'codexbar-action-icon',
        }));
        row.add_child(new St.Label({
            text: label,
            x_expand: true,
            style_class: 'codexbar-action-label',
        }));
        button.set_child(row);
        button.connect('clicked', callback);
        return button;
    }

    _buildDivider() {
        return new St.Widget({
            x_expand: true,
            style_class: 'codexbar-divider',
        });
    }

    _tabClass(provider) {
        const classes = ['codexbar-tab'];
        if (provider.id === this._activeProviderId)
            classes.push('codexbar-tab-active');
        if (provider.error)
            classes.push('codexbar-tab-error');
        return classes.join(' ');
    }

    _activeProvider() {
        const providers = this._store.getProviders();
        return providers.find(provider => provider.id === this._activeProviderId) ?? providers[0] ?? null;
    }

    _openUri(uri) {
        try {
            Gio.AppInfo.launch_default_for_uri(uri, null);
        } catch (_error) {
            // Opening external links is best-effort and must not break the menu.
        }
    }
});
