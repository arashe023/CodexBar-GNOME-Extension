import CodexBarCore
import Commander
import Foundation

extension CodexBarCLI {
    static func runStatus(_ values: ParsedValues) async {
        let output = CLIOutputPreferences(format: .json, jsonOnly: true, pretty: values.flags.contains("pretty"))
        let config = Self.loadConfig(output: output)
        let selection = Self.decodeProvider(from: values, config: config)
        let sourceModeRaw = values.options["source"]?.last
        let parsedSourceMode = Self.decodeSourceMode(from: values)
        if sourceModeRaw != nil, parsedSourceMode == nil {
            Self.exit(
                code: .failure,
                message: "Error: --source must be auto|web|cli|oauth|api.",
                output: output,
                kind: .args)
        }

        let providers = selection.asList
        #if !os(macOS)
        if let parsedSourceMode {
            let requiresWeb = providers.contains { provider in
                Self.sourceModeRequiresWebSupport(parsedSourceMode, provider: provider)
            }
            if requiresWeb {
                Self.exit(
                    code: .failure,
                    message: "Error: selected source requires web support and is only supported on macOS.",
                    output: output,
                    kind: .runtime)
            }
        }
        #endif

        let tokenContext: TokenAccountCLIContext
        do {
            tokenContext = try TokenAccountCLIContext(
                selection: TokenAccountCLISelection(label: nil, index: nil, allAccounts: false),
                config: config,
                verbose: values.flags.contains("verbose"))
        } catch {
            Self.printJSON(Self.makeStatusPayload(from: [
                ProviderPayload(
                    providerID: "cli",
                    account: nil,
                    version: nil,
                    source: "cli",
                    status: nil,
                    usage: nil,
                    credits: nil,
                    antigravityPlanInfo: nil,
                    openaiDashboard: nil,
                    error: Self.makeErrorPayload(error, kind: .config)),
            ]), pretty: output.pretty)
            Self.exit(code: .failure, output: output, kind: .config)
        }

        let browserDetection = BrowserDetection()
        let command = UsageCommandContext(
            format: .json,
            includeCredits: true,
            sourceModeOverride: parsedSourceMode,
            antigravityPlanDebug: false,
            augmentDebug: false,
            webDebugDumpHTML: false,
            webTimeout: Self.decodeWebTimeout(from: values) ?? 60,
            verbose: values.flags.contains("verbose"),
            useColor: false,
            resetStyle: Self.resetTimeDisplayStyleFromDefaults(),
            jsonOnly: true,
            fetcher: UsageFetcher(),
            claudeFetcher: ClaudeUsageFetcher(browserDetection: browserDetection),
            browserDetection: browserDetection)

        var usageOutput = UsageCommandOutput()
        for provider in providers {
            let status = await Self.fetchStatus(for: provider)
            let providerOutput = await ProviderInteractionContext.$current.withValue(.background) {
                await Self.fetchUsageOutputs(
                    provider: provider,
                    status: status,
                    tokenContext: tokenContext,
                    command: command)
            }
            usageOutput.merge(providerOutput)
        }

        Self.printJSON(Self.makeStatusPayload(from: usageOutput.payload), pretty: output.pretty)
        Self.exit(code: usageOutput.exitCode, output: output, kind: .provider)
    }

    static func makeStatusPayload(from payloads: [ProviderPayload], now: Date = Date()) -> CLIStatusPayload {
        CLIStatusPayload(
            schemaVersion: CLIStatusPayload.currentSchemaVersion,
            updatedAt: now,
            providers: payloads.map { Self.makeStatusProviderPayload(from: $0) })
    }

    private static func makeStatusProviderPayload(from payload: ProviderPayload) -> CLIStatusProviderPayload {
        let provider = UsageProvider(rawValue: payload.provider)
        let metadata = provider.flatMap { ProviderDescriptorRegistry.metadata[$0] }
        let window = payload.usage?.primary ?? payload.usage?.secondary ?? payload.usage?.tertiary
        let statusError = Self.makeStatusErrorPayload(from: payload.error)
        let errorMessage = statusError?.message
        let serviceStatus = payload.status?.indicator.rawValue
        let status = errorMessage == nil ? (serviceStatus ?? "ok") : "error"
        let account = provider.flatMap { payload.usage?.accountEmail(for: $0) } ?? payload.account
        let plan = provider.flatMap { payload.usage?.loginMethod(for: $0) }

        return CLIStatusProviderPayload(
            id: payload.provider,
            name: metadata?.displayName ?? payload.provider,
            account: account,
            plan: plan,
            version: payload.version,
            status: status,
            statusDescription: payload.status?.description,
            used: window?.usedPercent,
            limit: window == nil ? nil : 100.0,
            remaining: window?.remainingPercent,
            resetAt: window?.resetsAt,
            windows: Self.makeStatusWindowPayloads(
                usage: payload.usage,
                metadata: metadata),
            credits: Self.makeStatusCreditsPayload(from: payload.credits),
            source: payload.source,
            updatedAt: payload.usage?.updatedAt,
            error: statusError)
    }

    private static func makeStatusErrorPayload(from error: ProviderErrorPayload?) -> CLIStatusErrorPayload? {
        guard let error else { return nil }
        let message = error.message.trimmingCharacters(in: .whitespacesAndNewlines)
        let lowercased = message.lowercased()
        let kind = error.kind ?? .provider

        let mapped: (code: String, retriable: Bool, category: String) = switch kind {
        case .args:
            ("invalid_args", false, "args")
        case .config:
            ("config_error", false, "config")
        case .runtime:
            if lowercased.contains("timed out") || lowercased.contains("timeout") {
                ("timeout", true, "runtime")
            } else if lowercased.contains("failed to start") || lowercased.contains("not found") {
                ("cli_missing", false, "runtime")
            } else {
                ("runtime_error", true, "runtime")
            }
        case .provider:
            if lowercased.contains("timed out") || lowercased.contains("timeout") {
                ("timeout", true, "network")
            } else if lowercased.contains("auth") || lowercased.contains("login") ||
                lowercased.contains("oauth") || lowercased.contains("not logged in")
            {
                ("auth_missing", false, "auth")
            } else if lowercased.contains("quota") || lowercased.contains("limit exceeded") {
                ("quota_exceeded", false, "quota")
            } else if lowercased.contains("network") || lowercased.contains("connection") ||
                lowercased.contains("failed to fetch")
            {
                ("network_error", true, "network")
            } else {
                ("provider_error", false, "provider")
            }
        }

        return CLIStatusErrorPayload(
            code: mapped.code,
            message: message.isEmpty ? "Unknown error" : message,
            retriable: mapped.retriable,
            category: mapped.category)
    }

    private static func makeStatusCreditsPayload(from credits: CreditsSnapshot?) -> CLIStatusCreditsPayload? {
        guard let credits else { return nil }
        return CLIStatusCreditsPayload(
            remaining: credits.remaining,
            updatedAt: credits.updatedAt)
    }

    private static func makeStatusWindowPayloads(
        usage: UsageSnapshot?,
        metadata: ProviderMetadata?) -> [CLIStatusWindowPayload]?
    {
        guard let usage else { return nil }

        var windows: [CLIStatusWindowPayload] = []
        if let primary = usage.primary {
            windows.append(Self.makeStatusWindowPayload(
                id: "session",
                title: metadata?.sessionLabel ?? "Session",
                window: primary))
        }
        if let secondary = usage.secondary {
            windows.append(Self.makeStatusWindowPayload(
                id: "weekly",
                title: metadata?.weeklyLabel ?? "Weekly",
                window: secondary))
        }
        if let tertiary = usage.tertiary {
            windows.append(Self.makeStatusWindowPayload(
                id: "tertiary",
                title: metadata?.opusLabel ?? "Extra",
                window: tertiary))
        }
        if let extraRateWindows = usage.extraRateWindows {
            for extra in extraRateWindows {
                windows.append(Self.makeStatusWindowPayload(
                    id: extra.id,
                    title: extra.title,
                    window: extra.window))
            }
        }

        return windows.isEmpty ? nil : windows
    }

    private static func makeStatusWindowPayload(
        id: String,
        title: String,
        window: RateWindow) -> CLIStatusWindowPayload
    {
        CLIStatusWindowPayload(
            id: id,
            title: title,
            used: window.usedPercent,
            limit: 100.0,
            remaining: window.remainingPercent,
            resetAt: window.resetsAt,
            resetDescription: window.resetDescription)
    }
}

#if DEBUG
extension CodexBarCLI {
    static func _statusSignatureForTesting() -> CommandSignature {
        CommandSignature.describe(StatusOptions())
    }

    static func _makeStatusPayloadForTesting(from payloads: [ProviderPayload], now: Date) -> CLIStatusPayload {
        self.makeStatusPayload(from: payloads, now: now)
    }
}
#endif
