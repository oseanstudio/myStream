import AppKit
import CryptoKit

private struct InstallError: Error {}

private let files = FileManager.default
private let installed = Bundle.main.bundleURL.deletingLastPathComponent()
    .deletingLastPathComponent().deletingLastPathComponent()

/// Read the sandbox download once. Extract only the exact bytes verified against GitHub.
private func prepare(_ archive: URL, release: PreviewReleaseFeed.Update, work: URL) throws -> URL {
    guard files.isWritableFile(atPath: installed.deletingLastPathComponent().path) else { throw InstallError() }
    let payload = work.appendingPathComponent("update.zip")
    try stage(archive, to: payload, release: release)
    try run("/usr/bin/ditto", ["-x", "-k", payload.path, work.path])
    let preview = work.appendingPathComponent("myStream.app", isDirectory: true)
    guard Bundle(url: preview)?.bundleIdentifier == "io.unom.punktfunk",
          let revision = Bundle(url: preview)?.object(forInfoDictionaryKey: "MyStreamSourceRevision") as? String,
          release.releaseURL.lastPathComponent.hasSuffix("-" + revision),
          revision.count == 12
    else { throw InstallError() }
    try run("/usr/bin/codesign", ["--verify", "--deep", "--strict", preview.path])
    return preview
}

@MainActor
private func install(_ job: PreviewRequest.Update, request: URL, parent: NSRunningApplication) async throws {
    let archive = request.deletingPathExtension().appendingPathExtension("zip")
    let work = try files.url(
        for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: installed, create: true)
    defer { try? files.removeItem(at: work) }
    guard let client = Bundle(url: installed),
          let release = try await PreviewReleaseFeed.latest(.mac, bundle: client),
          release.digest == job.digest else { throw InstallError() }
    let preview = try await Task.detached {
        try prepare(archive, release: release, work: work)
    }.value
    guard !parent.isTerminated, files.fileExists(atPath: request.path) else { throw InstallError() }
    let progress = job.reopen ? UpdateProgress() : nil
    progress?.show(job.installing)
    defer { progress?.close() }
    try Data().write(to: request.appendingPathExtension("ready"), options: .atomic)
    defer { try? files.removeItem(at: archive) }
    let deadline = ContinuousClock.now + .seconds(30)
    // Launch Services can retain a terminated application until its next workspace refresh.
    while kill(parent.processIdentifier, 0) == 0 || errno != ESRCH {
        guard ContinuousClock.now < deadline else { throw InstallError() }
        try await Task.sleep(for: .milliseconds(100))
    }
    let config = NSWorkspace.OpenConfiguration()
    config.promptsUserIfNeeded = false
    config.createsNewApplicationInstance = true
    do {
        try await replaceClient(at: installed, with: preview) { destination in
            guard job.reopen else { return }
            progress?.show(job.reopening)
            let app = try await NSWorkspace.shared.openApplication(at: destination, configuration: config)
            guard !app.isTerminated else { throw InstallError() }
        }
    } catch {
        NSLog("myStream update: %@", String(describing: error))
        if job.reopen {
            progress?.close()
            let alert = NSAlert()
            alert.messageText = job.failure
            alert.runModal()
            _ = try? await NSWorkspace.shared.openApplication(at: installed, configuration: config)
        }
        throw error
    }
}

/// Keep the previous bundle until Launch Services accepts the replacement.
@MainActor
func replaceClient(at installed: URL, with preview: URL, launch: (URL) async throws -> Void) async throws {
    let backupName = ".myStream-\(UUID().uuidString).previous"
    let backup = installed.deletingLastPathComponent().appendingPathComponent(backupName)
    let destination = URL(fileURLWithPath: installed.path, isDirectory: true)
    do {
        _ = try files.replaceItemAt(installed, withItemAt: preview, backupItemName: backupName,
            options: [.usingNewMetadataOnly, .withoutDeletingBackupItem])
        try await launch(destination)
        try? files.removeItem(at: backup)
    } catch {
        if files.fileExists(atPath: backup.path) {
            if files.fileExists(atPath: destination.path) {
                _ = try files.replaceItemAt(destination, withItemAt: backup, options: .usingNewMetadataOnly)
            } else {
                try files.moveItem(at: backup, to: destination)
            }
        }
        throw error
    }
}

/// Keep the pinned path and icon when refreshing a launcher from its saved URL.
private func shortcut(_ job: PreviewRequest.Shortcut, container: URL) throws -> (URL, String?) {
    guard job.source.range(of: #"^win-app:[0-9a-f]{64}$"#, options: .regularExpression) != nil
    else { throw InstallError() }
    let key = "\(job.host.uuidString):\(job.source)"
    let digest = SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
    let folder = container.appendingPathComponent("Library/Application Support/myStream/Apps/\(digest)")
    let forbidden = CharacterSet(charactersIn: "/:").union(.controlCharacters)
    let name = job.title.components(separatedBy: forbidden).joined(separator: " ")
        .trimmingCharacters(in: CharacterSet.whitespaces.union(CharacterSet(charactersIn: ".")))
    let title = name.isEmpty ? "myStream" : String(name.prefix(60))
    try files.createDirectory(at: folder, withIntermediateDirectories: true)
    let existing = try files.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil,
                                                  options: .skipsHiddenFiles).first { $0.pathExtension == "app" }
    let bundle = existing ?? folder.appendingPathComponent("\(title).app")
    let identifier = "io.unom.punktfunk.stream.\(digest)"
    let oldInfo = try? Data(contentsOf: bundle.appendingPathComponent("Contents/Info.plist"))
    let previous = oldInfo.flatMap { try? PropertyListDecoder().decode([String: String].self, from: $0) }
    let legacy = previous?["CFBundleIdentifier"] == identifier
        && ["1", "2"].contains(previous?["CFBundleVersion"] ?? "")
    let temporary = folder.appendingPathComponent(".\(UUID().uuidString).app")
    let contents = temporary.appendingPathComponent("Contents")
    let executable = contents.appendingPathComponent("MacOS/myStreamDockLauncher")
    try files.createDirectory(at: executable.deletingLastPathComponent(), withIntermediateDirectories: true)
    defer { try? files.removeItem(at: temporary) }
    let helper = installed.appendingPathComponent("Contents/Helpers/myStreamDockLauncher")
    let launcher = try Data(contentsOf: helper)
    guard files.createFile(atPath: executable.path, contents: launcher, attributes: [.posixPermissions: 0o755])
    else { throw InstallError() }
    var link = URLComponents()
    link.scheme = "punktfunk"
    link.host = "connect"
    link.path = "/" + job.host.uuidString
    link.queryItems = [URLQueryItem(name: "launch", value: job.source), URLQueryItem(name: "name", value: title)]
    guard let stream = link.string else { throw InstallError() }
    var info = [
        "CFBundleIdentifier": identifier,
        "CFBundleExecutable": "myStreamDockLauncher",
        "CFBundleName": title, "CFBundleDisplayName": title,
        "CFBundlePackageType": "APPL", "CFBundleVersion": "3",
        "MyStreamApplicationPath": installed.path, "StreamURL": stream
    ]
    let savedIcon = bundle.appendingPathComponent("Contents/Resources/WindowsApp.icns")
    if let icon = job.icon ?? (try? Data(contentsOf: savedIcon)) {
        let resources = contents.appendingPathComponent("Resources")
        try files.createDirectory(at: resources, withIntermediateDirectories: true)
        try icon.write(to: resources.appendingPathComponent("WindowsApp.icns"))
        info["CFBundleIconFile"] = "WindowsApp.icns"
    }
    let plist = try PropertyListSerialization.data(fromPropertyList: info, format: .xml, options: 0)
    try plist.write(to: contents.appendingPathComponent("Info.plist"))
    // The signature covers the final Info.plist and icon, including for an existing pinned path.
    try run("/usr/bin/codesign", ["--force", "--sign", "-", "--timestamp=none", temporary.path])
    try run("/usr/bin/codesign", ["--verify", "--strict", temporary.path])
    if existing != nil {
        _ = try files.replaceItemAt(bundle, withItemAt: temporary, options: .usingNewMetadataOnly)
    } else {
        try files.moveItem(at: temporary, to: bundle)
    }
    return (bundle, legacy ? identifier : nil)
}

/// Keep the verified archive in the installer's private replacement directory.
func stage(_ archive: URL, to payload: URL, release: PreviewReleaseFeed.Update) throws {
    let file = try FileHandle(forReadingFrom: archive)
    defer { try? file.close() }
    guard files.createFile(atPath: payload.path, contents: nil) else { throw InstallError() }
    let output = try FileHandle(forWritingTo: payload)
    defer { try? output.close() }
    var digest = SHA256()
    var remaining = release.size
    while let bytes = try file.read(upToCount: 1_048_576), !bytes.isEmpty {
        remaining -= bytes.count
        guard remaining >= 0 else { throw InstallError() }
        digest.update(data: bytes)
        try output.write(contentsOf: bytes)
    }
    let actual = "sha256:" + digest.finalize().map { String(format: "%02x", $0) }.joined()
    guard remaining == 0, actual == release.digest else { throw InstallError() }
}

private func run(_ path: String, _ arguments: [String]) throws {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: path)
    process.arguments = arguments
    try process.run()
    process.waitUntilExit()
    guard process.terminationStatus == 0 else { throw InstallError() }
}

@MainActor
private final class RequestHandler: NSObject, NSApplicationDelegate {
    private var started = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in
            if self?.started == false { NSApp.terminate(nil) }
        }
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        guard !started, urls.count == 1 else { return }
        started = true
        Task {
            defer { application.terminate(nil) }
            do { try await handle(urls[0]) }
            catch { NSLog("myStream helper: %@", error.localizedDescription) }
        }
    }

    private func handle(_ request: URL) async throws {
        let container = files.homeDirectoryForCurrentUser.appendingPathComponent(
            "Library/Containers/io.unom.punktfunk/Data")
        let directory = container.appendingPathComponent("tmp").resolvingSymlinksInPath()
        guard request.isFileURL, request.pathExtension == "mystreamrequest",
              UUID(uuidString: request.deletingPathExtension().lastPathComponent) != nil,
              request.resolvingSymlinksInPath().deletingLastPathComponent().path == directory.path,
              let size = try request.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= 524288
        else { throw InstallError() }
        let job = try PropertyListDecoder().decode(PreviewRequest.self, from: Data(contentsOf: request))
        guard let parent = NSRunningApplication(processIdentifier: job.process),
              parent.bundleIdentifier == "io.unom.punktfunk",
              parent.bundleURL?.resolvingSymlinksInPath().path == installed.resolvingSymlinksInPath().path
        else { throw InstallError() }
        switch job.action {
        case .update(let update):
            try await install(update, request: request, parent: parent)
        case .shortcut(let details):
            let (bundle, legacy) = try await Task.detached { try shortcut(details, container: container) }.value
            // A running URL forwarder would send the same click back to the library.
            if let legacy {
                for tile in NSRunningApplication.runningApplications(withBundleIdentifier: legacy)
                    where tile.bundleURL?.resolvingSymlinksInPath().path == bundle.resolvingSymlinksInPath().path {
                    guard tile.terminate() || tile.isTerminated else { throw InstallError() }
                    for _ in 0..<30 where !tile.isTerminated { try await Task.sleep(for: .milliseconds(100)) }
                    guard tile.isTerminated else { throw InstallError() }
                }
            }
            let config = NSWorkspace.OpenConfiguration()
            config.promptsUserIfNeeded = false
            _ = try await NSWorkspace.shared.openApplication(at: bundle, configuration: config)
            try Data().write(to: request.appendingPathExtension("ready"), options: .atomic)
        }
    }
}

#if !UPDATE_TEST
@main
struct UpdaterMain {
    @MainActor static func main() {
        let app = NSApplication.shared
        let handler = RequestHandler()
        app.delegate = handler
        withExtendedLifetime(handler) { app.run() }
    }
}
#endif
