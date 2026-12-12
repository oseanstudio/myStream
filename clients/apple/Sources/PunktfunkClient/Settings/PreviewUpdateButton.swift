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
                row {
                    Button { Task { await updater.confirmUpdate() } } label: {
                        label
                    }
                    .disabled(updater.isBusy)
                }
            }
        }
        .onAppear { updater.checkOnLaunch() }
        #else
        Group {
            if let release {
                row { Link(destination: release) { label } }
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
            content().buttonStyle(.borderedProminent)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
        .background(.bar)
    }
}
#endif
