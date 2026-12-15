import AppKit
import CryptoKit

private struct InstallError: Error {}

@MainActor
private func install(_ args: [String]) async throws {
    let files = FileManager.default
    let archive = URL(fileURLWithPath: args[1])
    let installed = URL(fileURLWithPath: args[2], isDirectory: true)
    defer { try? files.removeItem(at: archive) }
    guard let pid = Int32(args[3]),
          Bundle(url: installed)?.bundleIdentifier == "io.unom.punktfunk",
          files.isWritableFile(atPath: installed.deletingLastPathComponent().path),
          try checksum(archive) == args[4]
    else { throw InstallError() }

    let work = try files.url(
        for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: installed, create: true)
    defer { try? files.removeItem(at: work) }
    try run("/usr/bin/ditto", ["-x", "-k", archive.path, work.path])
    let preview = work.appendingPathComponent("myStream.app", isDirectory: true)
    guard Bundle(url: preview)?.bundleIdentifier == "io.unom.punktfunk" else { throw InstallError() }
    try run("/usr/bin/codesign", ["--verify", "--deep", "--strict", preview.path])

    let clock = ContinuousClock()
    let deadline = clock.now + .seconds(15)
    while NSRunningApplication(processIdentifier: pid)?.isTerminated == false {
        guard clock.now < deadline else { throw InstallError() }
        try await Task.sleep(for: .milliseconds(150))
    }
    let backupName = ".myStream-\(UUID().uuidString).previous"
    let backup = installed.deletingLastPathComponent().appendingPathComponent(backupName)
    _ = try files.replaceItemAt(installed, withItemAt: preview, backupItemName: backupName,
        options: [.usingNewMetadataOnly, .withoutDeletingBackupItem])
    do {
        if args.count == 6 {
            _ = try await NSWorkspace.shared.openApplication(at: installed, configuration: .init())
        }
        try? files.removeItem(at: backup)
    } catch {
        _ = try? files.replaceItemAt(installed, withItemAt: backup)
        _ = try? await NSWorkspace.shared.openApplication(at: installed, configuration: .init())
        throw error
    }
}

private func checksum(_ archive: URL) throws -> String {
    let file = try FileHandle(forReadingFrom: archive)
    defer { try? file.close() }
    var digest = SHA256()
    while let bytes = try file.read(upToCount: 1_048_576), !bytes.isEmpty {
        digest.update(data: bytes)
    }
    return "sha256:" + digest.finalize().map { String(format: "%02x", $0) }.joined()
}

private func run(_ path: String, _ arguments: [String]) throws {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: path)
    process.arguments = arguments
    try process.run()
    process.waitUntilExit()
    guard process.terminationStatus == 0 else { throw InstallError() }
}

@main
struct UpdaterMain {
    @MainActor static func main() async {
        let args = CommandLine.arguments
        guard args.count == 6 || (args.count == 7 && args[6] == "--quiet") else { return }
        do {
            try await install(args)
        } catch {
            guard args.count == 6 else { return }
            NSApplication.shared.setActivationPolicy(.accessory)
            NSApplication.shared.activate(ignoringOtherApps: true)
            let alert = NSAlert()
            alert.messageText = args[5]
            alert.runModal()
        }
    }
}
