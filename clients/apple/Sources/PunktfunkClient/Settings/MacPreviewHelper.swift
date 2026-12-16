#if os(macOS)
import AppKit

/// Launch Services delivers documents from sandboxed clients even when it drops arguments.
struct PreviewRequest: Codable, Sendable {
    struct Shortcut: Codable, Sendable {
        let host: UUID
        let source: String
        let title: String
        let icon: Data?
    }

    struct Update: Codable, Sendable {
        let digest: String
        let reopen: Bool
        let installing: String
        let reopening: String
        let failure: String
    }

    enum Action: Codable, Sendable {
        case shortcut(Shortcut)
        case update(Update)
    }

    let process: Int32
    let action: Action

    init(_ action: Action) {
        process = ProcessInfo.processInfo.processIdentifier
        self.action = action
    }

    @MainActor
    func send(archive: URL? = nil) async throws {
        let files = FileManager.default
        let base = archive?.deletingPathExtension() ?? files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let request = base.appendingPathExtension("mystreamrequest")
        let ready = request.appendingPathExtension("ready")
        defer {
            try? files.removeItem(at: request)
            try? files.removeItem(at: ready)
        }
        try PropertyListEncoder().encode(self).write(to: request, options: .atomic)
        let helper = Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/myStreamUpdater.app")
        let config = NSWorkspace.OpenConfiguration()
        config.activates = false
        config.createsNewApplicationInstance = true
        config.promptsUserIfNeeded = false
        let worker = try await NSWorkspace.shared.open([request], withApplicationAt: helper, configuration: config)
        let deadline = ContinuousClock.now + .seconds(90)
        while !files.fileExists(atPath: ready.path) {
            guard !worker.isTerminated, ContinuousClock.now < deadline else { throw CocoaError(.fileReadUnknown) }
            try await Task.sleep(for: .milliseconds(100))
        }
    }
}

@MainActor
final class UpdateProgress {
    private let panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 340, height: 92),
                                styleMask: [.titled], backing: .buffered, defer: false)
    private let label = NSTextField(labelWithString: "")
    private let indicator = NSProgressIndicator()

    init() {
        panel.title = "myStream"
        panel.isReleasedWhenClosed = false
        panel.hidesOnDeactivate = false
        label.font = .systemFont(ofSize: 14, weight: .medium)
        label.frame = NSRect(x: 24, y: 48, width: 292, height: 22)
        indicator.frame = NSRect(x: 24, y: 20, width: 292, height: 16)
        indicator.style = .bar
        panel.contentView?.addSubview(label)
        panel.contentView?.addSubview(indicator)
        panel.center()
    }

    func show(_ status: String) {
        label.stringValue = status
        indicator.isIndeterminate = true
        indicator.startAnimation(nil)
        panel.orderFrontRegardless()
        panel.displayIfNeeded()
    }

    func downloaded(_ fraction: Double) {
        indicator.isIndeterminate = false
        indicator.doubleValue = fraction * 100
    }

    func close() { panel.close() }
}
#endif
