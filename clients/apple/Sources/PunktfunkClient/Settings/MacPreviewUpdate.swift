#if os(macOS)
import AppKit
import CryptoKit
import PunktfunkKit
import SwiftUI

struct MacUpdateCommands: Commands {
    var body: some Commands {
        CommandGroup(after: .appInfo) {
            Button(L10n.appleUpdateCheck) { Task { await MacPreviewUpdate.check() } }
        }
    }
}

@MainActor
private enum MacPreviewUpdate {
    private static let api = URL(string: "https://api.github.com/repos/oseanstudio/myStream/releases?per_page=100")!
    private static let downloads = "https://github.com/oseanstudio/myStream/releases/download/"
    private static let sizeLimit = 512 * 1024 * 1024
    private static var active = false

    private struct Release: Decodable {
        let tagName: String
        let publishedAt: Date?
        let draft: Bool
        let assets: [Asset]
    }

    private struct Asset: Decodable, Sendable {
        let name: String
        let state: String
        let browserDownloadUrl: URL
        let digest: String?
        let size: Int
    }

    static func check() async {
        guard !active else { return }
        active = true
        defer { active = false }
        var accepted = false
        do {
            guard let asset = try await latest() else {
                notice(String(localized: L10n.appleUpdateLatest))
                return
            }
            let offer = NSAlert()
            offer.messageText = String(localized: L10n.appleUpdateAvailable)
            offer.addButton(withTitle: String(localized: L10n.appleUpdateInstall))
            offer.addButton(withTitle: String(localized: L10n.commonCancel))
            guard offer.runModal() == .alertFirstButtonReturn else { return }
            accepted = true
            try await install(asset)
        } catch {
            notice(String(localized: accepted ? L10n.appleUpdateInstallFailed : L10n.appleUpdateFailed))
        }
    }

    private static func latest() async throws -> Asset? {
        let bundle = Bundle.main
        guard let revision = bundle.object(forInfoDictionaryKey: "MyStreamSourceRevision") as? String,
              let stamp = bundle.object(forInfoDictionaryKey: "MyStreamBuildDate") as? String,
              let builtAt = ISO8601DateFormatter().date(from: stamp)
        else { throw CocoaError(.fileReadCorruptFile) }
        let (data, response) = try await URLSession.shared.data(from: api)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        let releases = try decoder.decode([Release].self, from: data)
        let newest = releases.sorted { ($0.publishedAt ?? .distantPast) > ($1.publishedAt ?? .distantPast) }
        for release in newest where !release.draft && (release.publishedAt ?? .distantPast) > builtAt {
            guard release.tagName.range(of: #"^macos-[0-9a-f]{12}$"#, options: .regularExpression) != nil
            else { continue }
            let url = downloads + release.tagName + "/myStream-macOS.zip"
            guard let asset = release.assets.first(where: {
                $0.name == "myStream-macOS.zip" && $0.state == "uploaded"
                    && $0.browserDownloadUrl.absoluteString == url && $0.size > 0 && $0.size <= sizeLimit
                    && $0.digest?.range(of: #"^sha256:[0-9a-f]{64}$"#, options: .regularExpression) != nil
            }) else { continue }
            return release.tagName == "macos-\(revision)" ? nil : asset
        }
        return nil
    }

    private static func install(_ asset: Asset) async throws {
        let bundle = Bundle.main.bundleURL
        let helper = bundle.appendingPathComponent("Contents/Helpers/myStreamUpdater.app", isDirectory: true)
        guard FileManager.default.isExecutableFile(atPath: helper
            .appendingPathComponent("Contents/MacOS/myStreamUpdater").path)
        else { throw CocoaError(.fileNoSuchFile) }
        let (temp, response) = try await URLSession.shared.download(from: asset.browserDownloadUrl)
        defer { try? FileManager.default.removeItem(at: temp) }
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              try temp.resourceValues(forKeys: [.fileSizeKey]).fileSize == asset.size
        else { throw URLError(.badServerResponse) }
        let valid = try await Task.detached {
            let file = try FileHandle(forReadingFrom: temp)
            defer { try? file.close() }
            var digest = SHA256()
            while let bytes = try file.read(upToCount: 1_048_576), !bytes.isEmpty {
                digest.update(data: bytes)
            }
            let hex = digest.finalize().map { String(format: "%02x", $0) }.joined()
            return "sha256:" + hex == asset.digest
        }.value
        guard valid else { throw CocoaError(.fileReadCorruptFile) }
        let archive = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).zip")
        try FileManager.default.moveItem(at: temp, to: archive)
        do {
            let configuration = NSWorkspace.OpenConfiguration()
            configuration.arguments = [
                archive.path, bundle.path, String(ProcessInfo.processInfo.processIdentifier),
                asset.digest ?? "", String(localized: L10n.appleUpdateInstallFailed)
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
