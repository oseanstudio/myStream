#if os(macOS) || os(iOS)
import Foundation

enum PreviewReleaseFeed {
    enum Channel {
        case mac, iPhone

        var tagPrefix: String { self == .mac ? "macos-" : "ios-" }
        var assetName: String { self == .mac ? "myStream-macOS.zip" : "myStream-iOS.ipa" }
    }

    struct Update: Sendable {
        let downloadURL: URL
        let releaseURL: URL
        let digest: String
        let size: Int
    }

    private struct Release: Decodable {
        let tagName: String
        let publishedAt: Date?
        let draft: Bool
        let assets: [Asset]
    }

    private struct Asset: Decodable {
        let name: String
        let state: String
        let browserDownloadUrl: URL
        let digest: String?
        let size: Int
    }

    private static let api = URL(string: "https://api.github.com/repos/oseanstudio/myStream/releases?per_page=100")!
    private static let releases = "https://github.com/oseanstudio/myStream/releases/"
    private static let sizeLimit = 512 * 1024 * 1024

    /// The updater checks the containing client's revision independently.
    static func latest(_ channel: Channel, bundle: Bundle = .main) async throws -> Update? {
        guard let revision = bundle.object(forInfoDictionaryKey: "MyStreamSourceRevision") as? String,
              let stamp = bundle.object(forInfoDictionaryKey: "MyStreamBuildDate") as? String,
              let builtAt = ISO8601DateFormatter().date(from: stamp)
        else { return nil }
        var request = URLRequest(url: api)
        request.timeoutInterval = 15
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        return try select(data, channel: channel, revision: revision, builtAt: builtAt)
    }

    /// Select a compatible published artifact from this repo's release feed.
    static func select(_ data: Data, channel: Channel, revision: String, builtAt: Date) throws -> Update? {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        let items = try decoder.decode([Release].self, from: data)
        let newest = items.sorted { ($0.publishedAt ?? .distantPast) > ($1.publishedAt ?? .distantPast) }
        let pattern = "^(" + channel.tagPrefix + "|hosts-)[0-9a-f]{12}$"
        for release in newest where !release.draft && (release.publishedAt ?? .distantPast) > builtAt {
            guard release.tagName.range(of: pattern, options: .regularExpression) != nil
            else { continue }
            let download = releases + "download/" + release.tagName + "/" + channel.assetName
            guard let asset = release.assets.first(where: {
                $0.name == channel.assetName && $0.state == "uploaded"
                    && $0.browserDownloadUrl.absoluteString == download && $0.size > 0 && $0.size <= sizeLimit
                    && $0.digest?.range(of: #"^sha256:[0-9a-f]{64}$"#, options: .regularExpression) != nil
            }), let digest = asset.digest,
                let page = URL(string: releases + "tag/" + release.tagName) else { continue }
            if release.tagName.hasSuffix("-" + revision) { return nil }
            return Update(downloadURL: asset.browserDownloadUrl, releaseURL: page, digest: digest, size: asset.size)
        }
        return nil
    }
}
#endif
