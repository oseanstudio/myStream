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

    func installAvailable() async {
        guard !isBusy, let available else { return }
        isBusy = true
        defer { isBusy = false }
        await install(available)
    }

    private func offer(_ update: PreviewReleaseFeed.Update) async {
        let alert = NSAlert()
        alert.messageText = String(localized: L10n.appleUpdateAvailable)
        alert.addButton(withTitle: String(localized: L10n.appleUpdateInstall))
        alert.addButton(withTitle: String(localized: L10n.commonCancel))
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        await install(update)
    }

    private func install(_ update: PreviewReleaseFeed.Update) async {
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
            Self.notice(String(localized: L10n.appleUpdatePrepareFailed))
        }
    }

    private static func download(_ update: PreviewReleaseFeed.Update, progress: UpdateProgress? = nil) async throws -> URL {
        let bundle = Bundle.main.bundleURL
        let helper = bundle.appendingPathComponent("Contents/Helpers/myStreamUpdater.app", isDirectory: true)
        guard FileManager.default.isExecutableFile(atPath: helper
            .appendingPathComponent("Contents/MacOS/myStreamUpdater").path)
        else { throw CocoaError(.fileNoSuchFile) }
        let temp = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).zip")
        do {
            try await fetch(update, to: temp, progress: progress)
            progress?.show(String(localized: L10n.appleUpdateVerifying))
            try await verify(temp, digest: update.digest)
            return temp
        } catch {
            try? FileManager.default.removeItem(at: temp)
            throw error
        }
    }

    /// Keep the temporary download before the completion handler returns.
    private static func fetch(_ update: PreviewReleaseFeed.Update, to archive: URL, progress: UpdateProgress?) async throws {
        var observation: NSKeyValueObservation?
        defer { observation?.invalidate() }
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            let task = URLSession.shared.downloadTask(with: update.downloadURL) { file, response, error in
                do {
                    if let error { throw error }
                    guard let file, (response as? HTTPURLResponse)?.statusCode == 200,
                          try file.resourceValues(forKeys: [.fileSizeKey]).fileSize == update.size
                    else { throw URLError(.badServerResponse) }
                    try FileManager.default.moveItem(at: file, to: archive)
                    continuation.resume()
                } catch {
                    continuation.resume(throwing: error)
                }
            }
            if let progress {
                observation = task.observe(\.countOfBytesReceived, options: [.new]) { _, change in
                    guard let bytes = change.newValue else { return }
                    Task { @MainActor in progress.downloaded(Double(bytes) / Double(update.size)) }
                }
            }
            task.resume()
        }
    }

    private static func verify(_ temp: URL, digest expected: String) async throws {
        let valid = try await Task.detached {
            let file = try FileHandle(forReadingFrom: temp)
            defer { try? file.close() }
            var digest = SHA256()
            while let bytes = try file.read(upToCount: 1_048_576), !bytes.isEmpty {
                digest.update(data: bytes)
            }
            let hex = digest.finalize().map { String(format: "%02x", $0) }.joined()
            return "sha256:" + hex == expected
        }.value
        guard valid else { throw CocoaError(.fileReadCorruptFile) }
    }

    private static func handoff(_ update: PreviewReleaseFeed.Update, archive: URL, reopen: Bool) async throws {
        let job = PreviewRequest.Update(
            digest: update.digest, reopen: reopen,
            installing: String(localized: L10n.appleUpdateInstalling),
            reopening: String(localized: L10n.appleUpdateReopening),
            failure: String(localized: L10n.appleUpdateRelaunchFailed))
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
