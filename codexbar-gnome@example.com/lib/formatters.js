export function formatPanelText(store, {providerId = ''} = {}) {
    if (store.lastError)
        return 'AI!';
    if (store.isRefreshing)
        return 'AI…';
    if (store.isStale)
        return 'AI~';

    const providers = store.getProviders();
    const provider = providerId
        ? providers.find(item => item.id === providerId) ?? providers[0]
        : providers[0];
    if (!provider)
        return 'AI';

    const metric = formatProviderMetric(provider, {preferRemaining: true});
    return metric || 'AI';
}

export function formatProviderMetric(provider, {preferRemaining = false} = {}) {
    const remaining = asNumber(provider?.remaining);
    const used = asNumber(provider?.used);
    const limit = asNumber(provider?.limit);

    if (preferRemaining && remaining !== null && limit !== null)
        return `${formatNumber(remaining)}/${formatNumber(limit)}`;
    if (remaining !== null && limit !== null)
        return `${formatNumber(remaining)}/${formatNumber(limit)} left`;
    if (used !== null && limit !== null)
        return `${formatNumber(used)}/${formatNumber(limit)} used`;
    if (used !== null)
        return `${formatNumber(used)} used`;
    if (remaining !== null)
        return `${formatNumber(remaining)} left`;
    return '';
}

export function formatCredits(credits) {
    const remaining = asNumber(credits?.remaining);
    if (remaining === null)
        return '';

    return `${formatNumber(remaining)} credits`;
}

export function formatReset(value) {
    if (!value)
        return '';

    const date = new Date(value);
    if (Number.isNaN(date.getTime()))
        return '';

    return date.toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

export function formatUpdatedAt(value) {
    if (!value)
        return 'Never updated';

    const date = new Date(value);
    if (Number.isNaN(date.getTime()))
        return 'Last update unknown';

    return `Updated ${date.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
    })}`;
}

export function formatRelativeUpdatedAt(value) {
    if (!value)
        return 'Never updated';

    const date = new Date(value);
    if (Number.isNaN(date.getTime()))
        return 'Last update unknown';

    const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
    if (seconds < 45)
        return 'Updated just now';
    if (seconds < 90)
        return 'Updated 1 min ago';

    const minutes = Math.floor(seconds / 60);
    if (minutes < 60)
        return `Updated ${minutes} min ago`;

    const hours = Math.floor(minutes / 60);
    if (hours < 24)
        return `Updated ${hours}h ago`;

    const days = Math.floor(hours / 24);
    return `Updated ${days}d ago`;
}

export function formatResetDistance(value) {
    if (!value)
        return '';

    const date = new Date(value);
    if (Number.isNaN(date.getTime()))
        return '';

    const seconds = Math.max(0, Math.floor((date.getTime() - Date.now()) / 1000));
    const minutes = Math.floor(seconds / 60);
    if (minutes < 1)
        return 'Resets soon';
    if (minutes < 60)
        return `Resets in ${minutes}m`;

    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;
    if (hours < 24)
        return remainingMinutes > 0 ? `Resets in ${hours}h ${remainingMinutes}m` : `Resets in ${hours}h`;

    const days = Math.floor(hours / 24);
    const remainingHours = hours % 24;
    return remainingHours > 0 ? `Resets in ${days}d ${remainingHours}h` : `Resets in ${days}d`;
}

export function formatPercent(value) {
    const number = asNumber(value);
    if (number === null)
        return '';
    return `${formatNumber(number)}%`;
}

export function truncateText(value, maxLength = 120) {
    const text = String(value ?? '').trim();
    if (text.length <= maxLength)
        return text;
    return `${text.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
}

function asNumber(value) {
    return Number.isFinite(value) ? value : null;
}

function formatNumber(value) {
    if (Math.abs(value - Math.round(value)) < 0.05)
        return String(Math.round(value));
    return value.toFixed(1);
}
