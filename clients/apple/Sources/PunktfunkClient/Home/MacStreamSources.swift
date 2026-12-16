#if os(macOS)
import AppKit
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
    /// The helper signs the finished bundle after the name and icon are in place.
    @MainActor static func open(_ target: MacStreamTarget, icon: Data?) async throws {
        let title = String(String.UnicodeScalarView(target.title.unicodeScalars.prefix(DeepLinkLimits.name)))
        let job = PreviewRequest.Shortcut(
            host: target.hostID, source: target.sourceID,
            title: title.isEmpty ? String(localized: L10n.appleStreamSourcesWindow) : title,
            icon: icon.flatMap(makeIcon))
        try await PreviewRequest(.shortcut(job)).send()
    }

    /// Decode only the small square PNG the Windows icon route serves.
    private static func makeIcon(_ data: Data) -> Data? {
        guard data.starts(with: [137, 80, 78, 71, 13, 10, 26, 10]),
              let source = CGImageSourceCreateWithData(data as CFData, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [String: Any],
              properties[kCGImagePropertyPixelWidth as String] as? Int == 128,
              properties[kCGImagePropertyPixelHeight as String] as? Int == 128,
              let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { return nil }
        guard let icon = CFDataCreateMutable(nil, 0),
              let destination = CGImageDestinationCreateWithData(icon, "com.apple.icns" as CFString, 1, nil)
        else { return nil }
        CGImageDestinationAddImage(destination, image, nil)
        guard CGImageDestinationFinalize(destination) else { return nil }

        return icon as Data
    }
}
#endif
