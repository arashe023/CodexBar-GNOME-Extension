#!/usr/bin/env gjs -m
import GLib from 'gi://GLib';

import {CliBridge} from '../lib/cliBridge.js';
import {CodexBarStore} from '../lib/store.js';

const scriptDir = GLib.path_get_dirname(import.meta.url.replace('file://', ''));
const fakeCodexBar = GLib.build_filenamev([scriptDir, 'fixtures', 'fake-codexbar']);

function assert(condition, message) {
    if (!condition)
        throw new Error(message);
}

function providerById(data, id) {
    return data.providers.find(provider => provider.id === id);
}

async function testMixedProviderMerge() {
    const bridge = new CliBridge({
        commandPath: fakeCodexBar,
        providers: ['codex', 'claude', 'gemini', 'dev'],
        sourceMode: 'cli',
        sourceModes: {
            codex: 'oauth',
            claude: 'cli',
            gemini: 'api',
            dev: 'mock',
        },
        timeoutSeconds: 5,
    });

    try {
        const data = await bridge.fetchStatus();
        assert(data.schemaVersion === 2, `expected schemaVersion=2, got ${data.schemaVersion}`);
        assert(Array.isArray(data.providers), 'fetchStatus should return providers[]');
        assert(data.providers.length === 4, `expected 4 providers, got ${data.providers.length}`);

        const codex = providerById(data, 'codex');
        const claude = providerById(data, 'claude');
        const gemini = providerById(data, 'gemini');
        const dev = providerById(data, 'dev');
        assert(codex, 'codex result should be preserved');
        assert(claude, 'claude result should be preserved');
        assert(gemini, 'gemini result should be preserved');
        assert(dev, 'dev mock result should be present');
        assert(codex.status === 'ok', `codex should be ok, got ${codex.status}`);
        assert(codex.account === 'user@example.com', `codex account should be preserved, got ${codex.account}`);
        assert(codex.plan === 'Pro', `codex plan should be preserved, got ${codex.plan}`);
        assert(codex.version === '1.2.3', `codex version should be preserved, got ${codex.version}`);
        assert(codex.statusDescription === 'Operational', 'codex status description should be preserved');
        assert(codex.source === 'oauth', `codex should use provider source map, got ${codex.source}`);
        assert(codex.remaining === 75, `codex remaining should be preserved, got ${codex.remaining}`);
        assert(Array.isArray(codex.windows) && codex.windows.length === 2, 'codex windows should be preserved');
        assert(codex.credits?.remaining === 42.5, `codex credits should be preserved, got ${codex.credits?.remaining}`);
        assert(claude.status === 'error', `claude should be provider error, got ${claude.status}`);
        assert(claude.error?.code === 'cli_missing', `claude error code should be normalized, got ${claude.error?.code}`);
        assert(claude.error?.message === 'Claude CLI not found', 'claude provider error should be preserved');
        assert(gemini.status === 'ok', `gemini should be ok, got ${gemini.status}`);
        assert(gemini.source === 'api', `gemini should use api source, got ${gemini.source}`);
        assert(gemini.remaining === 90, `gemini remaining should be preserved, got ${gemini.remaining}`);
        assert(dev.status === 'ok', `dev should be ok, got ${dev.status}`);
        assert(dev.source === 'mock', `dev should use mock source, got ${dev.source}`);
        assert(dev.account === 'developer@example.test', `dev account should be preserved, got ${dev.account}`);
        assert(dev.plan === 'Development Pro', `dev plan should be preserved, got ${dev.plan}`);
        assert(dev.version === '0.0.0-dev', `dev version should be preserved, got ${dev.version}`);
        assert(dev.statusDescription === 'Mock data for development', 'dev status description should be preserved');
        assert(dev.remaining === 63, `dev remaining should be preserved, got ${dev.remaining}`);
        assert(Array.isArray(dev.windows) && dev.windows.length === 2, 'dev windows should be preserved');
        assert(dev.credits?.remaining === 123.5, `dev credits should be preserved, got ${dev.credits?.remaining}`);

        const store = new CodexBarStore();
        store.setData(data);
        assert(store.lastError === null, 'provider error must not become store/global error');
        assert(store.getProviders().length === 4, 'store should retain merged providers');
        store.destroy();
    } finally {
        bridge.destroy();
    }
}

async function testMockProviderDoesNotRunCommand() {
    const bridge = new CliBridge({
        commandPath: '/tmp/codexbar-gnome-missing-command',
        providers: ['dev'],
        sourceMode: 'cli',
        timeoutSeconds: 1,
    });

    try {
        const data = await bridge.fetchStatus();
        const dev = providerById(data, 'dev');
        assert(dev, 'dev mock result should be present without command');
        assert(dev.source === 'mock', `dev should use mock source, got ${dev.source}`);
        assert(dev.remaining === 63, `dev remaining should be preserved, got ${dev.remaining}`);
    } finally {
        bridge.destroy();
    }
}

async function testSourceModeFallback() {
    const bridge = new CliBridge({
        commandPath: fakeCodexBar,
        providers: ['codex'],
        sourceMode: 'cli',
        timeoutSeconds: 5,
    });

    try {
        const data = await bridge.fetchStatus();
        const codex = providerById(data, 'codex');
        assert(codex.source === 'cli', `codex should fall back to global source mode, got ${codex.source}`);
    } finally {
        bridge.destroy();
    }
}

async function testScenarioMatrix() {
    const bridge = new CliBridge({
        commandPath: fakeCodexBar,
        providers: ['degraded', 'auth_missing', 'quota_exceeded', 'network_error', 'partial_data', 'disabled'],
        sourceMode: 'cli',
        timeoutSeconds: 5,
    });

    try {
        const data = await bridge.fetchStatus();
        const degraded = providerById(data, 'degraded');
        const authMissing = providerById(data, 'auth_missing');
        const quotaExceeded = providerById(data, 'quota_exceeded');
        const networkError = providerById(data, 'network_error');
        const partialData = providerById(data, 'partial_data');
        const disabled = providerById(data, 'disabled');

        assert(degraded?.status === 'major', `degraded status should be major, got ${degraded?.status}`);
        assert(authMissing?.error?.code === 'auth_missing', `auth_missing error code mismatch: ${authMissing?.error?.code}`);
        assert(quotaExceeded?.error?.code === 'quota_exceeded', `quota_exceeded error code mismatch: ${quotaExceeded?.error?.code}`);
        assert(networkError?.error?.code === 'network_error', `network_error code mismatch: ${networkError?.error?.code}`);
        assert(networkError?.error?.retriable === true, 'network error should be retriable');
        assert(partialData?.status === 'ok', `partial_data should stay ok, got ${partialData?.status}`);
        assert(disabled?.status === 'none', `disabled should remain none, got ${disabled?.status}`);
    } finally {
        bridge.destroy();
    }
}

async function testLegacyNormalization() {
    const bridge = new CliBridge({
        commandPath: fakeCodexBar,
        timeoutSeconds: 5,
    });

    try {
        const normalized = bridge._normalizeStatusPayload({
            updatedAt: '2026-05-17T00:00:00Z',
            providers: [
                {
                    id: 'legacy',
                    name: 'Legacy',
                    status: 'error',
                    source: 'cli',
                    error: 'Legacy error string',
                },
            ],
        });
        const legacy = providerById(normalized, 'legacy');
        assert(normalized.schemaVersion === 1, `legacy payload should default to schemaVersion=1, got ${normalized.schemaVersion}`);
        assert(legacy?.error?.message === 'Legacy error string', 'legacy error message should be normalized');
        assert(legacy?.error?.code === 'provider_error', `legacy error code mismatch: ${legacy?.error?.code}`);
    } finally {
        bridge.destroy();
    }
}

async function testStaleCacheFallback() {
    const bridge = new CliBridge({
        commandPath: fakeCodexBar,
        providers: ['codex'],
        timeoutSeconds: 5,
    });

    try {
        const fresh = await bridge.fetchStatus();
        assert(fresh.stale !== true, 'fresh payload must not be stale');
        bridge.setCommandPath('/tmp/codexbar-gnome-missing-command');
        const stale = await bridge.fetchStatus();
        assert(stale.stale === true, 'stale cache payload should be returned after global failure');
        assert(typeof stale.staleReason === 'string' && stale.staleReason.length > 0, 'stale reason must be captured');
        assert(providerById(stale, 'codex')?.stale === true, 'provider stale flag should be true');
    } finally {
        bridge.destroy();
    }
}

async function testConfigDump() {
    const bridge = new CliBridge({
        commandPath: fakeCodexBar,
        timeoutSeconds: 5,
    });

    try {
        const config = await bridge.fetchConfig();
        assert(Array.isArray(config.providers), 'config dump should preserve providers[]');
        assert(providerById(config, 'codex')?.source === 'oauth', 'config source should be preserved');
    } finally {
        bridge.destroy();
    }
}

async function testSetProviderConfigWithAPIKey() {
    const bridge = new CliBridge({
        commandPath: fakeCodexBar,
        timeoutSeconds: 5,
    });

    try {
        const config = await bridge.setProviderConfig('openai', {
            enabled: false,
            source: 'api',
            apiKey: 'test-key-123',
        });
        assert(Array.isArray(config.providers), 'set-provider should return providers[]');
        const openai = providerById(config, 'openai');
        assert(openai, 'set-provider should preserve target provider');
        assert(openai.enabled === false, `enabled should be false, got ${openai.enabled}`);
        assert(openai.source === 'api', `source should be api, got ${openai.source}`);
        assert(openai.hasApiKey === true, `hasApiKey should be true, got ${openai.hasApiKey}`);
    } finally {
        bridge.destroy();
    }
}

async function testGlobalCommandFailure() {
    const bridge = new CliBridge({
        commandPath: '/tmp/codexbar-gnome-missing-command',
        providers: ['codex', 'claude'],
        sourceMode: 'cli',
        timeoutSeconds: 1,
    });

    try {
        let failedGlobally = false;
        try {
            await bridge.fetchStatus();
        } catch (error) {
            failedGlobally = error.message.startsWith('Failed to start ');
        }
        assert(failedGlobally, 'missing command should be global failure');
    } finally {
        bridge.destroy();
    }
}

try {
    await testMixedProviderMerge();
    await testMockProviderDoesNotRunCommand();
    await testSourceModeFallback();
    await testScenarioMatrix();
    await testLegacyNormalization();
    await testStaleCacheFallback();
    await testConfigDump();
    await testSetProviderConfigWithAPIKey();
    await testGlobalCommandFailure();
    print('ok - cliBridge mixed-provider fixture test passed');
} catch (error) {
    printerr(`error - ${error.message}`);
    throw error;
}
