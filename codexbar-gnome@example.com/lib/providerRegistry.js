const SUPPORTED_PROVIDERS = [
    {
        id: 'codex',
        name: 'Codex',
        icon: 'applications-science-symbolic',
        dashboard: 'https://chatgpt.com/codex/settings/usage',
        status: 'https://status.openai.com/',
        authPageUrl: 'https://chatgpt.com/auth/login',
        description: 'OpenAI Codex',
        sourceOptions: ['oauth', 'cli'],
        defaultSource: 'oauth',
        loginCommand: ['codex', 'login'],
        supportsApiKeyInput: false,
        usesCodexBarConfig: true,
    },
    {
        id: 'claude',
        name: 'Claude',
        icon: 'weather-clear-symbolic',
        dashboard: 'https://claude.ai/settings/usage',
        status: 'https://status.claude.com/',
        authPageUrl: 'https://claude.ai/login',
        description: 'Anthropic Claude',
        sourceOptions: ['oauth', 'cli'],
        defaultSource: 'oauth',
        loginCommand: ['claude', 'login'],
        supportsApiKeyInput: false,
        usesCodexBarConfig: true,
    },
    {
        id: 'gemini',
        name: 'Gemini',
        icon: 'starred-symbolic',
        dashboard: 'https://aistudio.google.com/',
        status: 'https://status.cloud.google.com/',
        authPageUrl: 'https://aistudio.google.com/',
        description: 'Google Gemini',
        sourceOptions: ['api'],
        defaultSource: 'api',
        loginCommand: ['gemini'],
        supportsApiKeyInput: false,
        usesCodexBarConfig: true,
    },
    {
        id: 'dev',
        name: 'Development',
        icon: 'applications-engineering-symbolic',
        dashboard: null,
        status: null,
        authPageUrl: null,
        description: 'Mock provider for UI development',
        sourceOptions: ['mock'],
        defaultSource: 'mock',
        loginCommand: null,
        supportsApiKeyInput: false,
        usesCodexBarConfig: false,
    },
];

export const ProviderRegistry = Object.fromEntries(
    SUPPORTED_PROVIDERS.map(provider => [provider.id, provider]));

export function getProviderMeta(id) {
    const providerId = String(id ?? '').trim();
    const meta = ProviderRegistry[providerId];
    if (meta)
        return meta;

    const fallbackName = providerId
        ? providerId.charAt(0).toUpperCase() + providerId.slice(1)
        : 'Provider';
    return {
        id: providerId,
        name: fallbackName,
        icon: 'application-x-executable-symbolic',
        dashboard: null,
        status: null,
        authPageUrl: null,
        description: fallbackName,
        sourceOptions: ['cli'],
        defaultSource: 'cli',
        loginCommand: null,
        supportsApiKeyInput: false,
        usesCodexBarConfig: false,
    };
}

export function getSupportedProviders() {
    return [...SUPPORTED_PROVIDERS];
}

export function getSupportedProviderIds() {
    return SUPPORTED_PROVIDERS.map(provider => provider.id);
}
