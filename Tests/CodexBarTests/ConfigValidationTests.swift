import CodexBarCore
import Foundation
import Testing
@testable import CodexBarCLI

struct ConfigValidationTests {
    @Test
    func `reports unsupported source`() {
        var config = CodexBarConfig.makeDefault()
        config.setProviderConfig(ProviderConfig(id: .codex, source: .api))
        let issues = CodexBarConfigValidator.validate(config)
        #expect(issues.contains(where: { $0.code == "unsupported_source" }))
    }

    @Test
    func `reports missing API key when source API`() {
        var config = CodexBarConfig.makeDefault()
        config.setProviderConfig(ProviderConfig(id: .zai, source: .api, apiKey: nil))
        let issues = CodexBarConfigValidator.validate(config)
        #expect(issues.contains(where: { $0.code == "api_key_missing" }))
    }

    @Test
    func `reports invalid region`() {
        var config = CodexBarConfig.makeDefault()
        config.setProviderConfig(ProviderConfig(id: .minimax, region: "nowhere"))
        let issues = CodexBarConfigValidator.validate(config)
        #expect(issues.contains(where: { $0.code == "invalid_region" }))
    }

    @Test
    func `warns on unsupported token accounts`() {
        let accounts = ProviderTokenAccountData(
            version: 1,
            accounts: [ProviderTokenAccount(id: UUID(), label: "a", token: "t", addedAt: 0, lastUsed: nil)],
            activeIndex: 0)
        var config = CodexBarConfig.makeDefault()
        config.setProviderConfig(ProviderConfig(id: .gemini, tokenAccounts: accounts))
        let issues = CodexBarConfigValidator.validate(config)
        #expect(issues.contains(where: { $0.code == "token_accounts_unused" }))
    }

    @Test
    func `allows ollama token accounts`() {
        let accounts = ProviderTokenAccountData(
            version: 1,
            accounts: [ProviderTokenAccount(id: UUID(), label: "a", token: "t", addedAt: 0, lastUsed: nil)],
            activeIndex: 0)
        var config = CodexBarConfig.makeDefault()
        config.setProviderConfig(ProviderConfig(id: .ollama, tokenAccounts: accounts))
        let issues = CodexBarConfigValidator.validate(config)
        #expect(!issues.contains(where: { $0.code == "token_accounts_unused" && $0.provider == .ollama }))
    }

    @Test
    func `accepts kilo extras config field`() {
        var config = CodexBarConfig.makeDefault()
        config.setProviderConfig(ProviderConfig(id: .kilo, extrasEnabled: true))
        let issues = CodexBarConfigValidator.validate(config)
        #expect(!issues.contains(where: { $0.provider == .kilo && $0.field == "extrasEnabled" }))
    }

    @Test
    func `set provider updates enabled and source`() throws {
        let config = try CodexBarCLI.updatedProviderConfig(
            CodexBarConfig.makeDefault(),
            provider: .codex,
            enabled: true,
            source: .oauth,
            apiKey: nil)

        let codex = try #require(config.providerConfig(for: .codex))
        #expect(codex.enabled == true)
        #expect(codex.source == .oauth)
    }

    @Test
    func `set provider rejects unsupported source`() throws {
        #expect(throws: CodexBarCLI.ConfigSetProviderError.self) {
            _ = try CodexBarCLI.updatedProviderConfig(
                CodexBarConfig.makeDefault(),
                provider: .codex,
                enabled: nil,
                source: .api,
                apiKey: nil)
        }
    }

    @Test
    func `set provider rejects api key for unsupported provider`() throws {
        #expect(throws: CodexBarCLI.ConfigSetProviderError.self) {
            _ = try CodexBarCLI.updatedProviderConfig(
                CodexBarConfig.makeDefault(),
                provider: .codex,
                enabled: nil,
                source: nil,
                apiKey: "sk-test")
        }
    }

    @Test
    func `set provider accepts api key for supported provider`() throws {
        let config = try CodexBarCLI.updatedProviderConfig(
            CodexBarConfig.makeDefault(),
            provider: .openai,
            enabled: true,
            source: .api,
            apiKey: "sk-test")

        let openai = try #require(config.providerConfig(for: .openai))
        #expect(openai.enabled == true)
        #expect(openai.source == .api)
        #expect(openai.apiKey == "sk-test")
    }
}
