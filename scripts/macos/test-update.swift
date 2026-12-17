import CryptoKit
import Foundation

@main
struct UpdateTests {
    struct ExpectedFailure: Error {}

    @MainActor static func main() async throws {
        let files = FileManager.default
        let root = files.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try files.createDirectory(at: root, withIntermediateDirectories: false)
        defer { try? files.removeItem(at: root) }
        let archive = root.appendingPathComponent("source.zip")
        let payload = root.appendingPathComponent("payload.zip")
        let bytes = Data(repeating: 42, count: 1_048_577)
        let digest = SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
        let release = PreviewReleaseFeed.Update(downloadURL: archive, releaseURL: archive,
                                                 digest: "sha256:" + digest, size: bytes.count)
        try bytes.write(to: archive)
        try stage(archive, to: payload, release: release)
        let staged = try Data(contentsOf: payload)
        precondition(staged == bytes)
        for count in [bytes.count - 1, bytes.count, bytes.count + 1] {
            try Data(repeating: 1, count: count).write(to: archive)
            do {
                try stage(archive, to: root.appendingPathComponent(UUID().uuidString), release: release)
                fatalError("accepted invalid archive")
            } catch {}
        }
        let installed = root.appendingPathComponent("current.app", isDirectory: true)
        let next = root.appendingPathComponent("new.app", isDirectory: true)
        try files.createDirectory(at: installed, withIntermediateDirectories: false)
        for fail in [true, false] {
            try files.createDirectory(at: next, withIntermediateDirectories: false)
            try Data().write(to: next.appendingPathComponent("marker"))
            do {
                try await replaceClient(at: installed, with: next) { destination in
                    precondition(destination.path == installed.path)
                    precondition(files.fileExists(atPath: destination.appendingPathComponent("marker").path))
                    if fail { throw ExpectedFailure() }
                }
                precondition(!fail)
            } catch is ExpectedFailure { precondition(fail) }
            precondition(files.fileExists(atPath: installed.path))
            precondition(files.fileExists(atPath: installed.appendingPathComponent("marker").path) != fail)
        }
    }
}
