#if os(macOS) || os(iOS)
import PunktfunkKit
import SwiftUI

struct PreviewUpdateButton: View {
    #if os(macOS)
    @ObservedObject private var updater = MacPreviewUpdate.shared
    #else
    @State private var release: URL?
    @State private var checked = false
    #endif

    var body: some View {
        #if os(macOS)
        row {
            if updater.hasUpdate {
                Button { Task { await updater.confirmUpdate() } } label: { label }
                    .buttonStyle(.borderedProminent)
            } else {
                Button { Task { await updater.check() } } label: {
                    Label(L10n.appleUpdateCheck, systemImage: "arrow.clockwise")
                }
                .buttonStyle(.bordered)
            }
        }
        .disabled(updater.isBusy)
        .onAppear { updater.checkOnLaunch() }
        #else
        Group {
            if let release {
                row { Link(destination: release) { label }.buttonStyle(.borderedProminent) }
            }
        }
        .task {
            guard !checked else { return }
            release = try? await PreviewReleaseFeed.latest(.iPhone)?.releaseURL
            if !Task.isCancelled { checked = true }
        }
        #endif
    }

    private var label: some View {
        Label(L10n.clientUpdateAvailable, systemImage: "arrow.down.circle")
    }

    private func row<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        HStack {
            Spacer()
            content()
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
        .background(.bar)
    }
}
#endif
