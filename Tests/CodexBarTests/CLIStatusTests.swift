import CodexBarCore
import Commander
import Foundation
import Testing
@testable import CodexBarCLI

struct CLIStatusTests {
    @Test
    func `status signature accepts json and provider`() throws {
        let parser = CommandParser(signature: CodexBarCLI._statusSignatureForTesting())
        let parsed = try parser.parse(arguments: ["--json", "--provider", "codex", "--pretty"])

        #expect(parsed.flags.contains("jsonShortcut"))
        #expect(parsed.flags.contains("pretty"))
        #expect(parsed.options["provider"] == ["codex"])
    }

    @Test
    func `status payload flattens usage window`() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let reset = Date(timeIntervalSince1970: 1_800_003_600)
        let usage = UsageSnapshot(
            primary: RateWindow(
                usedPercent: 42,
                windowMinutes: 300,
                resetsAt: reset,
                resetDescription: nil),
            secondary: nil,
            updatedAt: now,
            identity: nil)
        let payload = ProviderPayload(
            provider: .codex,
            account: nil,
            version: nil,
            source: "cli",
            status: nil,
            usage: usage,
            credits: nil,
            antigravityPlanInfo: nil,
            openaiDashboard: nil,
            error: nil)

        let status = CodexBarCLI._makeStatusPayloadForTesting(from: [payload], now: now)
        let provider = status.providers[0]

        #expect(status.schemaVersion == CLIStatusPayload.currentSchemaVersion)
        #expect(status.updatedAt == now)
        #expect(provider.id == "codex")
        #expect(provider.name == "Codex")
        #expect(provider.account == nil)
        #expect(provider.plan == nil)
        #expect(provider.version == nil)
        #expect(provider.status == "ok")
        #expect(provider.used == 42)
        #expect(provider.limit == 100)
        #expect(provider.remaining == 58)
        #expect(provider.resetAt == reset)
        #expect(provider.credits == nil)
        #expect(provider.source == "cli")
    }

    @Test
    func `status payload includes optional detail fields`() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let creditsUpdatedAt = Date(timeIntervalSince1970: 1_800_000_030)
        let usage = UsageSnapshot(
            primary: RateWindow(
                usedPercent: 25,
                windowMinutes: 300,
                resetsAt: nil,
                resetDescription: "today at 3:00 PM"),
            secondary: nil,
            updatedAt: now,
            identity: ProviderIdentitySnapshot(
                providerID: .codex,
                accountEmail: "user@example.com",
                accountOrganization: nil,
                loginMethod: "Pro"))
        let payload = ProviderPayload(
            provider: .codex,
            account: "fallback@example.com",
            version: "1.2.3",
            source: "oauth",
            status: ProviderStatusPayload(
                indicator: .minor,
                description: "Degraded performance",
                updatedAt: now,
                url: "https://status.example.com"),
            usage: usage,
            credits: CreditsSnapshot(remaining: 42.5, events: [], updatedAt: creditsUpdatedAt),
            antigravityPlanInfo: nil,
            openaiDashboard: nil,
            error: nil)

        let status = CodexBarCLI._makeStatusPayloadForTesting(from: [payload], now: now)
        let provider = status.providers[0]

        #expect(provider.account == "user@example.com")
        #expect(provider.plan == "Pro")
        #expect(provider.version == "1.2.3")
        #expect(provider.status == "minor")
        #expect(provider.statusDescription == "Degraded performance")
        #expect(provider.credits?.remaining == 42.5)
        #expect(provider.credits?.updatedAt == creditsUpdatedAt)
    }

    @Test
    func `status payload reports provider errors`() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let payload = ProviderPayload(
            providerID: "codex",
            account: nil,
            version: nil,
            source: "auto",
            status: nil,
            usage: nil,
            credits: nil,
            antigravityPlanInfo: nil,
            openaiDashboard: nil,
            error: ProviderErrorPayload(code: 1, message: "No data", kind: .provider))

        let status = CodexBarCLI._makeStatusPayloadForTesting(from: [payload], now: now)
        let provider = status.providers[0]

        #expect(status.schemaVersion == CLIStatusPayload.currentSchemaVersion)
        #expect(provider.status == "error")
        #expect(provider.error?.code == "provider_error")
        #expect(provider.error?.message == "No data")
        #expect(provider.error?.retriable == false)
        #expect(provider.error?.category == "provider")
        #expect(provider.used == nil)
        #expect(provider.remaining == nil)
    }
}
