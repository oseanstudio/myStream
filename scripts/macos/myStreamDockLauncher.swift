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
              NSWorkspace.shared.open(url)
        else {
            NSApplication.shared.terminate(nil)
            return
        }
    }
}

let app = NSApplication.shared
let launcher = Launcher()
app.delegate = launcher
app.setActivationPolicy(.regular)
withExtendedLifetime(launcher) { app.run() }
