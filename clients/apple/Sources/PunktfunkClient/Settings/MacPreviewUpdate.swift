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
            Toggle(L10n.appleUpdateAutoInstall, isOn: $updater.automatic)
        }
    }
}

private final class DownloadProgress: NSObject, URLSessionDownloadDelegate {
    let progress: UpdateProgress

    init(_ progress: UpdateProgress) { self.progress = progress }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask,
                    didFinishDownloadingTo location: URL) {}

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask,
                    didWriteData bytesWritten: Int64, totalBytesWritten: Int64,
                    totalBytesExpectedToWrite size: Int64) {
        guard size > 0 else { return }
        Task { @MainActor in progress.downloaded(Double(totalBytesWritten) / Double(size)) }
    }
}

@MainActor
final class MacPreviewUpdate: ObservableObject {
    static let shared = MacPreviewUpdate()

    @Published private var available: PreviewReleaseFeed.Update?
    @Published private(set) var isBusy = false
    private var checkedOnLaunch = false
    private var staged: (PreviewReleaseFeed.Update, URL)?
    @Published var automatic = UserDefaults.standard.bool(forKey: "myStream.autoInstall") {
        didSet {
            UserDefaults.standard.set(automatic, forKey: "myStream.autoInstall")
            if automatic { Task { await check(interactive: false) } }
            else { discard() }
        }
    }

    private func discard() {
        if let staged { try? FileManager.default.removeItem(at: staged.1) }
        staged = nil
    }

    func installOnQuit(_ app: NSApplication) -> NSApplication.TerminateReply {
        guard automatic, let staged else { return .terminateNow }
        self.staged = nil
        Task {
            try? await Self.handoff(staged.0, archive: staged.1, reopen: false)
            app.reply(toApplicationShouldTerminate: true)
        }
        return .terminateLater
    }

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
        if staged?.0.digest != available?.digest { discard() }
        if interactive {
            if let available {
                await offer(available)
            } else {
                Self.notice(String(localized: L10n.appleUpdateLatest))
            }
        } else if automatic, let available, staged == nil,
                  let archive = try? await Self.download(available) {
            if automatic { staged = (available, archive) }
            else { try? FileManager.default.removeItem(at: archive) }
        }
    }

    func confirmUpdate() async {
        guard !isBusy, let available else { return }
        isBusy = true
        defer { isBusy = false }
        await offer(available)
    }

    private func offer(_ update: PreviewReleaseFeed.Update) async {
        let alert = NSAlert()
        alert.messageText = String(localized: L10n.appleUpdateAvailable)
        alert.addButton(withTitle: String(localized: L10n.appleUpdateInstall))
        alert.addButton(withTitle: String(localized: L10n.commonCancel))
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        let progress = UpdateProgress()
        defer { progress.close() }
        do {
            let archive: URL
            if let staged, staged.0.digest == update.digest {
                archive = staged.1
                self.staged = nil
            } else {
                progress.show(String(localized: L10n.appleUpdateDownloading))
                archive = try await Self.download(update, progress: progress)
            }
            progress.show(String(localized: L10n.appleUpdateVerifying))
            try await Self.handoff(update, archive: archive, reopen: true)
            NSApplication.shared.terminate(nil)
        } catch {
            progress.close()
            Self.notice(String(localized: L10n.appleUpdateInstallFailed))
        }
    }

    private static func download(_ update: PreviewReleaseFeed.Update, progress: UpdateProgress? = nil) async throws -> URL {
        let bundle = Bundle.main.bundleURL
        let helper = bundle.appendingPathComponent("Contents/Helpers/myStreamUpdater.app", isDirectory: true)
        guard FileManager.default.isExecutableFile(atPath: helper
            .appendingPathComponent("Contents/MacOS/myStreamUpdater").path)
        else { throw CocoaError(.fileNoSuchFile) }
        let (temp, response) = try await URLSession.shared.download(
            from: update.downloadURL, delegate: progress.map(DownloadProgress.init))
        progress?.show(String(localized: L10n.appleUpdateVerifying))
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
        return archive
    }

    private static func handoff(_ update: PreviewReleaseFeed.Update, archive: URL, reopen: Bool) async throws {
        let job = PreviewRequest.Update(
            digest: update.digest, reopen: reopen,
            installing: String(localized: L10n.appleUpdateInstalling),
            reopening: String(localized: L10n.appleUpdateReopening),
            failure: String(localized: L10n.appleUpdateInstallFailed))
        do {
            try await PreviewRequest(.update(job)).send(archive: archive)
        } catch {
            try? FileManager.default.removeItem(at: archive)
            throw error
        }
    }

    private static func notice(_ title: String) {
        let alert = NSAlert()
        alert.messageText = title
        alert.addButton(withTitle: String(localized: L10n.commonOk))
        alert.runModal()
    }
}
#endif
