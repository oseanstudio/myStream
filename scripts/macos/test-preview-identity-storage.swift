import Foundation

@main
struct PreviewIdentityStorageTests {
    private enum Failure: Error { case denied, unexpectedSeed }

    static func main() throws {
        let files = FileManager.default
        let root = files.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        defer { try? files.removeItem(at: root) }
        let directory = root.appendingPathComponent("Pairing", isDirectory: true)
        let store = MacPreviewIdentityStorage(directory: directory)

        // Both pairing identities reuse the exact migrated contents on the next launch.
        for account in ["client-identity", "client-identity-mldsa87"] {
            let identity = Data("fixture-\(account)".utf8)
            let migrated = try store.load(account: account) { identity }
            let reopened = try MacPreviewIdentityStorage(directory: directory).load(account: account) {
                throw Failure.unexpectedSeed
            }
            precondition(migrated == identity && reopened == identity)
            let path = directory.appendingPathComponent("\(account).json").path
            let attributes = try files.attributesOfItem(atPath: path)
            precondition((attributes[.posixPermissions] as? NSNumber)?.intValue == 0o600)
        }

        // A denied Keychain read creates no file, and a later approval can migrate it.
        do {
            _ = try store.load(account: "denied") { throw Failure.denied }
            preconditionFailure("Expected the migration error")
        } catch Failure.denied {}
        precondition(!files.fileExists(atPath: directory.appendingPathComponent("denied.json").path))
        let recovered = try store.load(account: "denied") { Data("original".utf8) }
        precondition(recovered == Data("original".utf8))

        // If another launch stores an identity first, the second write must keep it.
        let winner = Data("winner".utf8)
        let concurrent = try store.load(account: "concurrent") {
            _ = try store.load(account: "concurrent") { winner }
            return Data("loser".utf8)
        }
        precondition(concurrent == winner)

        let untrusted = root.appendingPathComponent("untrusted.json")
        try Data("outside".utf8).write(to: untrusted)
        let link = directory.appendingPathComponent("symlink.json")
        try files.createSymbolicLink(at: link, withDestinationURL: untrusted)
        do {
            _ = try store.load(account: "symlink") { throw Failure.unexpectedSeed }
            preconditionFailure("Expected the symbolic link to be rejected")
        } catch is POSIXError {}
        print("Verified pairing migration, reuse, private permissions, and write races.")
    }
}
