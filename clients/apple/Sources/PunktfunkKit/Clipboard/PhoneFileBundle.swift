import Foundation
#if os(iOS)
import UniformTypeIdentifiers
#endif

enum PhoneFileBundle {
    static let mime = "application/x-mystream-file-bundle"
    static let policy: UInt8 = 0x04

    #if os(iOS)
    private static let limit = 64 << 20

    /// Assemble the user's copied regular files. The host enforces the same limits again.
    @MainActor static func read(_ providers: [NSItemProvider]) async -> Data? {
        let files = providers.filter { $0.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) }
        guard (1...16).contains(files.count) else { return nil }
        var bundle = Data("MYSTRM01".utf8)
        append(UInt16(files.count), to: &bundle)
        for provider in files {
            guard let (name, data) = await load(provider, budget: limit - bundle.count),
                  (1...240).contains(name.count), name.count + data.count + 6 <= limit - bundle.count
            else { return nil }
            append(UInt16(name.count), to: &bundle)
            append(UInt32(data.count), to: &bundle)
            bundle.append(name)
            bundle.append(data)
        }
        return bundle
    }

    @MainActor private static func load(_ provider: NSItemProvider, budget: Int) async -> (Data, Data)? {
        guard budget >= 6 else { return nil }
        return await withCheckedContinuation { continuation in
            provider.loadItem(forTypeIdentifier: UTType.fileURL.identifier, options: nil) { item, _ in
                let url = (item as? URL) ?? (item as? Data).flatMap { URL(dataRepresentation: $0, relativeTo: nil) }
                continuation.resume(returning: url.flatMap { readFile($0, budget: budget) })
            }
        }
    }

    private static func readFile(_ url: URL, budget: Int) -> (Data, Data)? {
        guard url.isFileURL else { return nil }
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let info = try? url.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey]),
              info.isRegularFile == true, info.isSymbolicLink != true,
              let size = info.fileSize, size <= budget,
              let file = try? FileHandle(forReadingFrom: url) else { return nil }
        defer { try? file.close() }
        do {
            let bytes = try file.read(upToCount: budget + 1) ?? Data()
            guard bytes.count == size else { return nil }
            return (Data(url.lastPathComponent.utf8), bytes)
        } catch {
            return nil
        }
    }

    private static func append<T: FixedWidthInteger>(_ value: T, to data: inout Data) {
        withUnsafeBytes(of: value.bigEndian) { data.append(contentsOf: $0) }
    }
    #endif
}
