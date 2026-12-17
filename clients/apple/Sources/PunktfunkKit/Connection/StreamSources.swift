import Foundation

public struct StreamSource: Decodable, Identifiable, Sendable {
    public let id: String
    public let title: String
    public let geometry: Geometry?

    public struct Geometry: Decodable, Sendable {
        public let width: Int
        public let height: Int
        public let dpi: Int
    }

    public static func isApp(_ id: String) -> Bool {
        let prefix = "win-app:"
        return id.hasPrefix(prefix) && id.utf8.count == prefix.utf8.count + 64
            && id.utf8.dropFirst(prefix.utf8.count).allSatisfy {
                (48...57).contains($0) || (97...102).contains($0)
            }
    }

    /// Icons belong to the same paired host and source as the selected window.
    public func icon(to target: MgmtTarget) async throws -> Data? {
        guard Self.isApp(id) else { return nil }
        let response = try await LibraryClient.send("/api/v1/stream-sources/\(id)/icon", to: target)
        guard response.status == 200, response.body.count <= 128 * 1024 else { return nil }
        return response.body
    }

    /// A missing route belongs to a host that connects through the regular desktop flow.
    public static func list(_ target: MgmtTarget) async throws -> [StreamSource]? {
        let response = try await LibraryClient.send("/api/v1/stream-sources", to: target)
        if response.status == 404 { return nil }
        try LibraryClient.expectOK(response)
        return try JSONDecoder().decode([StreamSource].self, from: response.body)
            .filter { isApp($0.id) }
    }
}
