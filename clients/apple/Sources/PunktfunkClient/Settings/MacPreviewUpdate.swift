#if os(macOS)
import AppKit
import CryptoKit
import PunktfunkKit
import SwiftUI

struct MacUpdateCommands: Commands {
    @ObservedObject private var updater = MacPreviewUpdate.shared

    var body: some Commands {
        CommandGroup(after: .appInfo) {
            Button(L10n.appleUpdateCheck) { Task { await updater.check() } }
                .disabled(updater.isBusy)
        }
    }
}

@MainActor
final class MacPreviewUpdate: ObservableObject {
    static let shared = MacPreviewUpdate()

    @Published private var available: PreviewReleaseFeed.Update?
    @Published private(set) var isBusy = false
    private var checkedOnLaunch = false

    var hasUpdate: Bool { available != nil }

    func checkOnLaunch() {
        guard !checkedOnLaunch else { return }
        checkedOnLaunch = true
        Task { await check(interactive: false) }
    }

    func check(interactive: Bool = true) async {
        guard !isBusy else { return }
        isBusy = true
        defer { isBusy = false }
        do {
            available = try await PreviewReleaseFeed.latest(.mac)
        } catch {
            if interactive { Self.notice(String(localized: L10n.appleUpdateFailed)) }
            return
        }
        if interactive {
            if let available {
                await Self.offer(available)
            } else {
                Self.notice(String(localized: L10n.appleUpdateLatest))
            }
        }
    }

    func confirmUpdate() async {
        guard !isBusy, let available else { return }
        isBusy = true
        defer { isBusy = false }
        await Self.offer(available)
    }

    private static func offer(_ update: PreviewReleaseFeed.Update) async {
        let alert = NSAlert()
        alert.messageText = String(localized: L10n.appleUpdateAvailable)
        alert.addButton(withTitle: String(localized: L10n.appleUpdateInstall))
        alert.addButton(withTitle: String(localized: L10n.commonCancel))
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        do {
            try await install(update)
        } catch {
            notice(String(localized: L10n.appleUpdateInstallFailed))
        }
    }

    private static func install(_ update: PreviewReleaseFeed.Update) async throws {
        let bundle = Bundle.main.bundleURL
        let helper = bundle.appendingPathComponent("Contents/Helpers/myStreamUpdater.app", isDirectory: true)
        guard FileManager.default.isExecutableFile(atPath: helper
            .appendingPathComponent("Contents/MacOS/myStreamUpdater").path)
        else { throw CocoaError(.fileNoSuchFile) }
        let (temp, response) = try await URLSession.shared.download(from: update.downloadURL)
        defer { try? FileManager.default.removeItem(at: temp) }
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              try temp.resourceValues(forKeys: [.fileSizeKey]).fileSize == update.size
        else { throw URLError(.badServerResponse) }
        let valid = try await Task.detached {
            let file = try FileHandle(forReadingFrom: temp)
            defer { try? file.close() }
            var digest = SHA256()
            while let bytes = try file.read(upToCount: 1_048_576), !bytes.isEmpty {
                digest.update(data: bytes)
            }
            let hex = digest.finalize().map { String(format: "%02x", $0) }.joined()
            return "sha256:" + hex == update.digest
        }.value
        guard valid else { throw CocoaError(.fileReadCorruptFile) }
        let archive = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).zip")
        try FileManager.default.moveItem(at: temp, to: archive)
        do {
            let configuration = NSWorkspace.OpenConfiguration()
            configuration.arguments = [
                archive.path, bundle.path, String(ProcessInfo.processInfo.processIdentifier),
                update.digest, String(localized: L10n.appleUpdateInstallFailed)
            ]
            _ = try await NSWorkspace.shared.openApplication(at: helper, configuration: configuration)
        } catch {
            try? FileManager.default.removeItem(at: archive)
            throw error
        }
        NSApplication.shared.terminate(nil)
    }

    private static func notice(_ title: String) {
        let alert = NSAlert()
        alert.messageText = title
        alert.addButton(withTitle: String(localized: L10n.commonOk))
        alert.runModal()
    }
}
#endif
