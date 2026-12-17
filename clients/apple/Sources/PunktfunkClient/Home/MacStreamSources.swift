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

    /// Dedicated renderers accept only saved host IDs and Windows app IDs.
    static let launched: Self? = {
        let arguments = ProcessInfo.processInfo.arguments
        guard arguments.count == 3, arguments[1] == "--mystream-window",
              let url = URL(string: arguments[2]), let link = try? DeepLink(url: url),
              link.route == .connect, link.fp == nil, link.pq == nil, link.host == nil,
              let host = UUID(uuidString: link.hostRef),
              let source = link.launch, StreamSource.isApp(source) else { return nil }
        return Self(hostID: host, sourceID: source,
                    title: link.name ?? String(localized: L10n.appleStreamSourcesWindow))
    }()

    static func == (a: Self, b: Self) -> Bool {
        a.hostID == b.hostID && a.sourceID == b.sourceID
    }

    func hash(into hasher: inout Hasher) {
        hasher.combine(hostID)
        hasher.combine(sourceID)
    }
}

/// Window placement uses Windows logical pixels. The encoder follows Mac display pixels.
struct MacStreamWindow: NSViewRepresentable {
    let title: String
    let geometry: StreamSource.Geometry?
    let decoded: CGSize?

    final class Coordinator {
        var aspect: CGFloat?
        var receivedGeometry = false
    }

    func makeCoordinator() -> Coordinator { Coordinator() }
    func makeNSView(context: Context) -> NSView { NSView() }

    func updateNSView(_ view: NSView, context: Context) {
        let state = context.coordinator
        DispatchQueue.main.async {
            guard let window = view.window, let screen = window.screen ?? NSScreen.main else { return }
            window.title = title
            window.isRestorable = false
            guard !window.inLiveResize, !window.styleMask.contains(.fullScreen) else { return }
            var logical: CGSize?
            if let geometry, (1...65535).contains(geometry.width), (1...65535).contains(geometry.height),
               (48...960).contains(geometry.dpi) {
                let scale = 96 / CGFloat(geometry.dpi)
                logical = CGSize(width: CGFloat(geometry.width) * scale, height: CGFloat(geometry.height) * scale)
            }
            guard let image = decoded ?? logical, image.width > 0, image.height > 0 else { return }
            let ratio = image.width / image.height
            let initial = state.aspect == nil || (logical != nil && !state.receivedGeometry)
            // Ignore even-pixel encoder rounding as the user drags the window.
            if !initial, let old = state.aspect, abs(ratio / old - 1) < 0.01 { return }
            state.aspect = ratio
            state.receivedGeometry = logical != nil
            let visible = screen.visibleFrame
            let width = initial ? (logical?.width ?? image.width) : window.contentLayoutRect.width
            let size = AppWindowSizing.fit(width: width, aspect: ratio, available: visible.size)
            window.contentAspectRatio = image
            let content = NSRect(origin: .zero, size: size)
            var frame = window.frameRect(forContentRect: content)
            frame.origin.x = initial ? visible.midX - frame.width / 2 : window.frame.minX
            frame.origin.y = initial ? visible.midY - frame.height / 2 : window.frame.maxY - frame.height
            window.setFrame(window.constrainFrameRect(frame, to: screen), display: true)
        }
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
    /// Publish the saved pairing before the Dock launcher starts a separate client process.
    @MainActor static func open(_ target: MacStreamTarget, icon: Data?) async throws {
        let title = String(String.UnicodeScalarView(target.title.unicodeScalars.prefix(DeepLinkLimits.name)))
        let job = PreviewRequest.Shortcut(
            host: target.hostID, source: target.sourceID,
            title: title.isEmpty ? String(localized: L10n.appleStreamSourcesWindow) : title,
            icon: icon.flatMap(makeIcon))
        guard AppGroup.defaults.synchronize() else { throw CocoaError(.fileWriteUnknown) }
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
