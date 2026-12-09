#if os(macOS)
import Darwin
import Foundation

/// Owner-only storage in the preview's app sandbox. Consult the migration source only
/// when an identity file is absent. A failed read leaves the existing identity in place.
struct MacPreviewIdentityStorage {
    let directory: URL
    private static let limit = 256 * 1024

    func load(account: String, seed: () throws -> Data) throws -> Data {
        guard !account.isEmpty, !account.contains("/"), !account.utf8.contains(0) else {
            throw POSIXError(.EINVAL)
        }
        try FileManager.default.createDirectory(
            at: directory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let parent = try checked(open(directory.path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC))
        defer { _ = close(parent) }
        _ = try privateStat(parent, type: mode_t(S_IFDIR))
        let name = "\(account).json"
        if let data = try read(name, in: parent) { return data }

        var backup = URLResourceValues()
        backup.isExcludedFromBackup = true
        var appDirectory = directory
        try? appDirectory.setResourceValues(backup)

        let data = try seed()
        guard !data.isEmpty, data.count <= Self.limit else { throw POSIXError(.EINVAL) }
        let temporary = ".\(UUID().uuidString).tmp"
        let fd = try checked(openat(
            parent, temporary, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, mode_t(0o600)))
        defer { _ = unlinkat(parent, temporary, 0) }

        let file = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        try file.write(contentsOf: data)
        try file.synchronize()
        try file.close()

        // Publish the complete file. If another process won the race, use its identity.
        if renameatx_np(parent, temporary, parent, name, UInt32(RENAME_EXCL)) == 0 {
            return data
        }
        guard errno == EEXIST else { throw fileError() }
        guard let stored = try read(name, in: parent) else { throw POSIXError(.ENOENT) }
        return stored
    }

    private func read(_ name: String, in parent: Int32) throws -> Data? {
        let fd = openat(parent, name, O_RDONLY | O_NONBLOCK | O_NOFOLLOW | O_CLOEXEC)
        if fd == -1, errno == ENOENT { return nil }

        let file = FileHandle(fileDescriptor: try checked(fd), closeOnDealloc: true)
        let info = try privateStat(fd, type: mode_t(S_IFREG))
        guard info.st_size > 0, info.st_size <= off_t(Self.limit),
              let data = try file.read(upToCount: Self.limit + 1),
              data.count == Int(info.st_size) else { throw POSIXError(.EIO) }
        return data
    }

    private func privateStat(_ fd: Int32, type: mode_t) throws -> stat {
        var info = stat()
        _ = try checked(fstat(fd, &info))
        guard info.st_uid == geteuid(), info.st_mode & mode_t(S_IFMT | 0o077) == type else {
            throw POSIXError(.EACCES)
        }
        return info
    }

    private func checked(_ result: Int32) throws -> Int32 {
        guard result != -1 else { throw fileError() }
        return result
    }

    private func fileError() -> POSIXError {
        POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)
    }
}
#endif
