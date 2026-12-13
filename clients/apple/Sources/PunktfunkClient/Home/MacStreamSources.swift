#if os(macOS)
import AppKit
import CryptoKit
import ImageIO
import PunktfunkKit
import SwiftUI

extension StoredHost {
    /// A manually added Windows app-sharing host uses the dedicated preview port.
    func offersWindowsApps(in adverts: [DiscoveredHost]) -> Bool {
        port == 48100 || adverts.contains { matches($0) && $0.offersStreamSources }
    }
}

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
            Divider()
            HStack {
                Button { connect(nil) } label: {
                    Label(L10n.libStreamDesktop, systemImage: "desktopcomputer")
                }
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
    static func open(_ target: MacStreamTarget, icon: Data?) async throws {
        let bundle = try makeLauncher(target, icon: icon)
        _ = try await NSWorkspace.shared.openApplication(at: bundle, configuration: .init())
    }

    private static func makeLauncher(_ target: MacStreamTarget, icon: Data?) throws -> URL {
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
        ).first(where: { $0.pathExtension == "app" }) {
            if let icon { try? updateIcon(icon, at: existing) }
            return existing
        }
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
        var plist: [String: Any] = [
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
        if let icon, (try? writeIcon(icon, to: contents)) == true {
            plist["CFBundleIconFile"] = "WindowsApp.icns"
        }
        try writeInfo(plist, at: contents.appendingPathComponent("Info.plist"))
        do {
            try files.moveItem(at: temporary, to: bundle)
        } catch where files.fileExists(atPath: bundle.path) {
            // Another window has already placed the same launcher.
        }
        return bundle
    }

    private static func updateIcon(_ icon: Data, at bundle: URL) throws {
        let contents = bundle.appendingPathComponent("Contents", isDirectory: true)
        let info = contents.appendingPathComponent("Info.plist")
        let data = try Data(contentsOf: info)
        guard var plist = try PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any],
              try writeIcon(icon, to: contents) else { return }
        if plist["CFBundleIconFile"] as? String != "WindowsApp.icns" {
            plist["CFBundleIconFile"] = "WindowsApp.icns"
            try writeInfo(plist, at: info)
        }
    }

    private static func writeInfo(_ plist: [String: Any], at url: URL) throws {
        let data = try PropertyListSerialization.data(fromPropertyList: plist, format: .xml, options: 0)
        try data.write(to: url, options: .atomic)
    }

    /// Decode only the small square PNG the Windows icon route serves.
    private static func writeIcon(_ data: Data, to contents: URL) throws -> Bool {
        guard data.starts(with: [137, 80, 78, 71, 13, 10, 26, 10]),
              let source = CGImageSourceCreateWithData(data as CFData, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [String: Any],
              properties[kCGImagePropertyPixelWidth as String] as? Int == 128,
              properties[kCGImagePropertyPixelHeight as String] as? Int == 128,
              let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { return false }
        guard let icon = CFDataCreateMutable(nil, 0),
              let destination = CGImageDestinationCreateWithData(icon, "com.apple.icns" as CFString, 1, nil)
        else { return false }
        CGImageDestinationAddImage(destination, image, nil)
        guard CGImageDestinationFinalize(destination) else { return false }

        let resources = contents.appendingPathComponent("Resources", isDirectory: true)
        try FileManager.default.createDirectory(at: resources, withIntermediateDirectories: true)
        try (icon as Data).write(to: resources.appendingPathComponent("WindowsApp.icns"), options: .atomic)
        return true
    }
}
#endif
