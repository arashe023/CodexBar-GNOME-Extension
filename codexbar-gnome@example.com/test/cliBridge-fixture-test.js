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
        providers: ['codex', 'claude', 'gemini'],
        sourceMode: 'cli',
        timeoutSeconds: 5,
    });

    try {
        const data = await bridge.fetchStatus();
        assert(Array.isArray(data.providers), 'fetchStatus should return providers[]');
        assert(data.providers.length === 3, `expected 3 providers, got ${data.providers.length}`);

        const codex = providerById(data, 'codex');
        const claude = providerById(data, 'claude');
        const gemini = providerById(data, 'gemini');
        assert(codex, 'codex result should be preserved');
        assert(claude, 'claude result should be preserved');
        assert(gemini, 'gemini result should be preserved');
        assert(codex.status === 'ok', `codex should be ok, got ${codex.status}`);
        assert(codex.remaining === 75, `codex remaining should be preserved, got ${codex.remaining}`);
        assert(claude.status === 'error', `claude should be provider error, got ${claude.status}`);
        assert(claude.error === 'Claude CLI not found', 'claude provider error should be preserved');
        assert(gemini.status === 'ok', `gemini should be ok, got ${gemini.status}`);
        assert(gemini.source === 'api', `gemini should use api source, got ${gemini.source}`);
        assert(gemini.remaining === 90, `gemini remaining should be preserved, got ${gemini.remaining}`);

        const store = new CodexBarStore();
        store.setData(data);
        assert(store.lastError === null, 'provider error must not become store/global error');
        assert(store.getProviders().length === 3, 'store should retain merged providers');
        store.destroy();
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
    await testGlobalCommandFailure();
    print('ok - cliBridge mixed-provider fixture test passed');
} catch (error) {
    printerr(`error - ${error.message}`);
    throw error;
}
