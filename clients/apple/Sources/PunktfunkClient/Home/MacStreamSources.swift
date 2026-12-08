#if os(macOS)
import AppKit
import CryptoKit
import PunktfunkKit
import SwiftUI

struct MacStreamTarget: Codable, Hashable {
    static let sceneID = "remote-app"
    let hostID: UUID
    let sourceID: String
    let title: String

    static func == (a: Self, b: Self) -> Bool {
        a.hostID == b.hostID && a.sourceID == b.sourceID
    }

    func hash(into hasher: inout Hasher) {
        hasher.combine(hostID)
        hasher.combine(sourceID)
    }
}

struct MacStreamPicker: View {
    let host: StoredHost
    let connect: (StreamSource?) -> Void
    let unsupported: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var sources: [StreamSource]?
    @State private var error: String?
    @State private var reload = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(L10n.appleStreamSourcesTitle).font(.title2)
            Text(host.displayName).foregroundStyle(.secondary)
            Button { connect(nil) } label: {
                Label(L10n.libStreamDesktop, systemImage: "desktopcomputer")
            }
            Divider()
            if let error {
                Text(error)
            } else if let sources {
                if sources.isEmpty {
                    Text(L10n.appleStreamSourcesEmpty)
                } else {
                    List {
                        Section {
                            ForEach(sources) { source in
                                Button { connect(source) } label: {
                                    Label(source.title, systemImage: "macwindow")
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                }.buttonStyle(.plain)
                            }
                        } header: {
                            Text(L10n.appleStreamSourcesOpenApps)
                        }
                    }
                    .frame(minHeight: 200)
                }
            } else {
                ProgressView()
            }
            HStack {
                Button(L10n.appleStreamSourcesRetry) { reload += 1 }
                Spacer()
                Button(L10n.commonCancel) { dismiss() }.keyboardShortcut(.cancelAction)
            }
        }
        .padding(20)
        .frame(width: 460)
        .task(id: reload) {
            error = nil
            sources = nil
            do {
                let list = try await StreamSource.list(MgmtTarget.make(host: host).get())
                try Task.checkCancellation()
                if let list { sources = list } else { unsupported() }
            } catch is CancellationError {
                return
            } catch {
                self.error = String(localized: L10n.appleStreamSourcesFailed)
            }
        }
    }
}

enum MacStreamDock {
    /// The bundle path derives from the paired host and app ID so a pinned icon survives renames.
    static func open(_ target: MacStreamTarget) async throws {
        let bundle = try makeLauncher(target)
        _ = try await NSWorkspace.shared.openApplication(at: bundle, configuration: .init())
    }

    private static func makeLauncher(_ target: MacStreamTarget) throws -> URL {
        let files = FileManager.default
        let root = try files.url(
            for: .applicationSupportDirectory, in: .userDomainMask,
            appropriateFor: nil, create: true
        ).appendingPathComponent("myStream/Apps", isDirectory: true)
        let key = "\(target.hostID.uuidString):\(target.sourceID)"
        let digest = SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
        let folder = root.appendingPathComponent(digest, isDirectory: true)
        if let existing = try? files.contentsOfDirectory(
            at: folder, includingPropertiesForKeys: nil, options: .skipsHiddenFiles
        ).first(where: { $0.pathExtension == "app" }) { return existing }
        let title = String(String.UnicodeScalarView(target.title.unicodeScalars.prefix(DeepLinkLimits.name)))
        let forbidden = CharacterSet(charactersIn: "/:").union(.controlCharacters)
        let safeName = title.components(separatedBy: forbidden).joined(separator: " ")
            .trimmingCharacters(in: CharacterSet.whitespaces.union(CharacterSet(charactersIn: ".")))
        let label = safeName.isEmpty ? String(localized: L10n.appleStreamSourcesWindow) : safeName
        let bundle = folder.appendingPathComponent("\(label).app", isDirectory: true)
        let temporary = folder.appendingPathComponent(".\(UUID().uuidString).app", isDirectory: true)
        let contents = temporary.appendingPathComponent("Contents", isDirectory: true)
        let executable = contents.appendingPathComponent("MacOS", isDirectory: true)
        var link = DeepLink.connect(host: target.hostID, launchID: target.sourceID)
        link.name = label
        let plist: [String: Any] = [
            "CFBundleIdentifier": "io.unom.punktfunk.stream.\(digest)",
            "CFBundleExecutable": "myStreamDockLauncher",
            "CFBundleName": label,
            "CFBundleDisplayName": label,
            "CFBundlePackageType": "APPL",
            "CFBundleVersion": "1",
            "MyStreamApplicationPath": Bundle.main.bundleURL.path,
            "StreamURL": link.urlString
        ]
        try files.createDirectory(at: executable, withIntermediateDirectories: true)
        defer { try? files.removeItem(at: temporary) }
        let helper = Bundle.main.bundleURL
            .appendingPathComponent("Contents/Helpers/myStreamDockLauncher")
        try files.copyItem(at: helper, to: executable.appendingPathComponent("myStreamDockLauncher"))
        let data = try PropertyListSerialization.data(fromPropertyList: plist, format: .xml, options: 0)
        try data.write(to: contents.appendingPathComponent("Info.plist"))
        do {
            try files.moveItem(at: temporary, to: bundle)
        } catch where files.fileExists(atPath: bundle.path) {
            // Another window has already placed the same launcher.
        }
        return bundle
    }
}
#endif
