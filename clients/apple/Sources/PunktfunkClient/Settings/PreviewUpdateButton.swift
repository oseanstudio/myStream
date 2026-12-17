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
        Group {
            if updater.hasUpdate {
                Button { Task { await updater.installAvailable() } } label: { label }
                    .labelStyle(.titleAndIcon)
                    .help(L10n.clientUpdateAvailable)
            } else {
                Button { Task { await updater.check() } } label: {
                    Label(L10n.appleUpdateCheck, systemImage: "arrow.down.circle")
                }
                .labelStyle(.iconOnly)
                .help(L10n.appleUpdateCheck)
            }
        }
        .disabled(updater.isBusy)
        .onAppear { updater.checkOnLaunch() }
        #else
        Group {
            if let release {
                Link(destination: release) { label }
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
}
#endif
