import AppKit

@MainActor
final class Launcher: NSObject, NSApplicationDelegate {
    private var renderer: Process?

    func applicationDidFinishLaunching(_ notification: Notification) {
        if let url = Bundle.main.url(forResource: "WindowsApp", withExtension: "icns"),
           let icon = NSImage(contentsOf: url) {
            NSApp.applicationIconImage = icon
        }
        guard let text = Bundle.main.object(forInfoDictionaryKey: "StreamURL") as? String,
              let url = URL(string: text), url.scheme == "punktfunk",
              let app = myStream(), let executable = Bundle(url: app)?.executableURL else {
            NSApp.terminate(nil)
            return
        }

        // The signed client keeps its own sandbox and identity. Only this tile owns its lifetime.
        let child = Process()
        child.executableURL = executable
        child.arguments = ["--mystream-window", text]
        child.terminationHandler = { _ in
            DispatchQueue.main.async { NSApp.terminate(nil) }
        }
        renderer = child
        do {
            try child.run()
        } catch {
            NSApp.terminate(nil)
        }
    }

    func applicationDidBecomeActive(_ notification: Notification) {
        focusStream()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        focusStream()
        return false
    }

    func applicationWillTerminate(_ notification: Notification) {
        guard let renderer, renderer.isRunning else { return }
        NSRunningApplication(processIdentifier: renderer.processIdentifier)?.terminate()
    }

    private func focusStream() {
        guard let renderer, renderer.isRunning,
              let client = NSRunningApplication(processIdentifier: renderer.processIdentifier)
        else { return }
        client.unhide()
        client.activate(options: [.activateAllWindows])
    }

    private func myStream() -> URL? {
        let identifier = "io.unom.punktfunk"
        let installed = (Bundle.main.object(forInfoDictionaryKey: "MyStreamApplicationPath") as? String)
            .map { URL(fileURLWithPath: $0, isDirectory: true) }
        let registered = NSWorkspace.shared.urlForApplication(withBundleIdentifier: identifier)
        return [installed, registered].compactMap { $0 }.first { url in
            let bundle = Bundle(url: url)
            return bundle?.bundleIdentifier == identifier
                && bundle?.object(forInfoDictionaryKey: "MyStreamSourceRevision") != nil
        }
    }
}

@main
struct DockLauncherMain {
    @MainActor static func main() {
        let app = NSApplication.shared
        let launcher = Launcher()
        app.delegate = launcher
        app.setActivationPolicy(.regular)
        withExtendedLifetime(launcher) { app.run() }
    }
}
