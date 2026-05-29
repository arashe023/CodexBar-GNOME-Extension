import CodexBarCore
import Commander
import Foundation

extension CodexBarCLI {
    enum ConfigSetProviderError: LocalizedError {
        case providerRequired
        case singleProviderRequired
        case invalidEnabled(String)
        case invalidSource(String)
        case unsupportedSource(provider: UsageProvider, source: ProviderSourceMode)
        case unsupportedAPIKey(provider: UsageProvider)

        var errorDescription: String? {
            switch self {
            case .providerRequired:
                "--provider is required."
            case .singleProviderRequired:
                "--provider must name a single provider for config set-provider."
            case let .invalidEnabled(value):
                "--enabled must be true or false, got '\(value)'."
            case let .invalidSource(value):
                "--source must be auto|web|cli|oauth|api, got '\(value)'."
            case let .unsupportedSource(provider, source):
                "Source \(source.rawValue) is not supported for \(provider.rawValue)."
            case let .unsupportedAPIKey(provider):
                "API key storage is not supported for \(provider.rawValue)."
            }
        }
    }

    static func runConfigValidate(_ values: ParsedValues) {
        let output = CLIOutputPreferences.from(values: values)
        let config = Self.loadConfig(output: output)
        let issues = CodexBarConfigValidator.validate(config)
        let hasErrors = issues.contains(where: { $0.severity == .error })

        switch output.format {
        case .text:
            if issues.isEmpty {
                print("Config: OK")
            } else {
                for issue in issues {
                    let provider = issue.provider?.rawValue ?? "config"
                    let field = issue.field ?? ""
                    let prefix = "[\(issue.severity.rawValue.uppercased())]"
                    let suffix = field.isEmpty ? "" : " (\(field))"
                    print("\(prefix) \(provider)\(suffix): \(issue.message)")
                }
            }
        case .json:
            Self.printJSON(issues, pretty: output.pretty)
        }

        Self.exit(code: hasErrors ? .failure : .success, output: output, kind: .config)
    }

    static func runConfigDump(_ values: ParsedValues) {
        let output = CLIOutputPreferences.from(values: values)
        let config = Self.loadConfig(output: output)
        Self.printJSON(config, pretty: output.pretty)
        Self.exit(code: .success, output: output, kind: .config)
    }

    static func runConfigSetProvider(_ values: ParsedValues) {
        let output = CLIOutputPreferences.from(values: values)
        let store = CodexBarConfigStore()

        do {
            let provider = try Self.configSingleProvider(from: values)
            let enabled = try Self.parseConfigEnabled(values.options["enabled"]?.last)
            let source = try Self.parseConfigSource(values.options["source"]?.last)
            let apiKey = try Self.configAPIKey(provider: provider, values: values)

            var config = try store.loadOrCreateDefault()
            config = try Self.updatedProviderConfig(
                config,
                provider: provider,
                enabled: enabled,
                source: source,
                apiKey: apiKey)
            try store.save(config)

            if output.format == .json {
                Self.printJSON(config, pretty: output.pretty)
            } else {
                print("Updated \(provider.rawValue) config.")
            }
            Self.exit(code: .success, output: output, kind: .config)
        } catch {
            Self.exit(code: .failure, message: error.localizedDescription, output: output, kind: .config)
        }
    }

    static func updatedProviderConfig(
        _ config: CodexBarConfig,
        provider: UsageProvider,
        enabled: Bool?,
        source: ProviderSourceMode?,
        apiKey: String?) throws -> CodexBarConfig
    {
        if let source {
            let supportedSources = ProviderDescriptorRegistry.descriptor(for: provider).fetchPlan.sourceModes
            guard supportedSources.contains(source) else {
                throw ConfigSetProviderError.unsupportedSource(provider: provider, source: source)
            }
        }

        if apiKey != nil, !ProviderConfigEnvironment.supportsAPIKeyOverride(provider: provider) {
            throw ConfigSetProviderError.unsupportedAPIKey(provider: provider)
        }

        var next = config.normalized()
        var providerConfig = next.providerConfig(for: provider) ?? ProviderConfig(id: provider)
        if let enabled {
            providerConfig.enabled = enabled
        }
        if let source {
            providerConfig.source = source
        }
        if let apiKey {
            providerConfig.apiKey = apiKey
        }
        next.setProviderConfig(providerConfig)
        return next.normalized()
    }

    static func parseConfigEnabled(_ raw: String?) throws -> Bool? {
        guard let raw else { return nil }
        switch raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "true", "1", "yes", "on":
            return true
        case "false", "0", "no", "off":
            return false
        default:
            throw ConfigSetProviderError.invalidEnabled(raw)
        }
    }

    static func parseConfigSource(_ raw: String?) throws -> ProviderSourceMode? {
        guard let raw else { return nil }
        let normalized = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard let source = ProviderSourceMode(rawValue: normalized)
        else {
            throw ConfigSetProviderError.invalidSource(raw)
        }
        return source
    }

    private static func configSingleProvider(from values: ParsedValues) throws -> UsageProvider {
        guard let selection = values.options["provider"]?.last.flatMap({ ProviderSelection(argument: $0) }) else {
            throw ConfigSetProviderError.providerRequired
        }
        switch selection {
        case let .single(provider):
            return provider
        case .both, .all, .custom:
            throw ConfigSetProviderError.singleProviderRequired
        }
    }

    private static func configAPIKey(provider: UsageProvider, values: ParsedValues) throws -> String? {
        guard values.flags.contains("apiKeyStdin") else { return nil }
        guard ProviderConfigEnvironment.supportsAPIKeyOverride(provider: provider) else {
            throw ConfigSetProviderError.unsupportedAPIKey(provider: provider)
        }
        let data = FileHandle.standardInput.readDataToEndOfFile()
        let value = String(data: data, encoding: .utf8)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return value.isEmpty ? nil : value
    }
}

struct ConfigOptions: CommanderParsable {
    @Flag(names: [.short("v"), .long("verbose")], help: "Enable verbose logging")
    var verbose: Bool = false

    @Flag(name: .long("json-output"), help: "Emit machine-readable logs")
    var jsonOutput: Bool = false

    @Option(name: .long("log-level"), help: "Set log level (trace|verbose|debug|info|warning|error|critical)")
    var logLevel: String?

    @Option(name: .long("format"), help: "Output format: text | json")
    var format: OutputFormat?

    @Flag(name: .long("json"), help: "")
    var jsonShortcut: Bool = false

    @Flag(name: .long("json-only"), help: "Emit JSON only (suppress non-JSON output)")
    var jsonOnly: Bool = false

    @Flag(name: .long("pretty"), help: "Pretty-print JSON output")
    var pretty: Bool = false

    @Option(name: .long("provider"), help: ProviderHelp.optionHelp)
    var provider: ProviderSelection?

    @Option(name: .long("enabled"), help: "Set provider enabled state: true | false")
    var enabled: String?

    @Option(name: .long("source"), help: UsageOptions.sourceHelp)
    var source: String?

    @Flag(name: .long("api-key-stdin"), help: "Read API key from stdin for API-key providers")
    var apiKeyStdin: Bool = false
}
