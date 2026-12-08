import AppKit

@MainActor
final class Launcher: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ notification: Notification) {
        openStream()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        openStream()
        return true
    }

    private func openStream() {
        guard let text = Bundle.main.object(forInfoDictionaryKey: "StreamURL") as? String,
              let url = URL(string: text), url.scheme == "punktfunk",
              let app = myStream()
        else {
            NSApplication.shared.terminate(nil)
            return
        }
        NSWorkspace.shared.open([url], withApplicationAt: app, configuration: .init(), completionHandler: nil)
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
