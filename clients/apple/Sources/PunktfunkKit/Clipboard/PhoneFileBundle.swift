import Foundation
#if os(iOS)
import UniformTypeIdentifiers
#endif

enum PhoneFileBundle {
    static let mime = "application/x-mystream-file-bundle"
    static let policy: UInt8 = 0x04

    #if os(iOS)
    private static let limit = 64 << 20

    @MainActor static func isFile(_ provider: NSItemProvider) -> Bool {
        if provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) { return true }
        return provider.hasItemConformingToTypeIdentifier(UTType.data.identifier)
            && !provider.hasItemConformingToTypeIdentifier(UTType.url.identifier)
            && (provider.suggestedName != nil || !provider.hasItemConformingToTypeIdentifier(UTType.text.identifier))
    }

    /// Assemble the user's copied regular files. The host enforces the same limits again.
    @MainActor static func read(_ providers: [NSItemProvider]) async -> Data? {
        let files = providers.filter { isFile($0) }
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
        if provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) {
            let result: (Data, Data)? = await withCheckedContinuation { continuation in
                provider.loadItem(forTypeIdentifier: UTType.fileURL.identifier, options: nil) { item, _ in
                    let url = (item as? URL) ?? (item as? Data).flatMap { URL(dataRepresentation: $0, relativeTo: nil) }
                    continuation.resume(returning: url.flatMap { readFile($0, budget: budget) })
                }
            }
            if let result { return result }
        }
        guard let type = provider.registeredTypeIdentifiers.first(where: { UTType($0)?.conforms(to: .data) == true })
        else { return nil }
        let name = provider.suggestedName
        // The provider may remove its temporary file as soon as the callback returns.
        return await withCheckedContinuation { continuation in
            _ = provider.loadFileRepresentation(forTypeIdentifier: type) { url, _ in
                continuation.resume(returning: url.flatMap { readFile($0, name: name, budget: budget) })
            }
        }
    }

    /// Read a regular file while its provider grants access and its bytes fit in the offer.
    private static func readFile(_ url: URL, name: String? = nil, budget: Int) -> (Data, Data)? {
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
            return (Data((name ?? url.lastPathComponent).utf8), bytes)
        } catch {
            return nil
        }
    }

    private static func append<T: FixedWidthInteger>(_ value: T, to data: inout Data) {
        withUnsafeBytes(of: value.bigEndian) { data.append(contentsOf: $0) }
    }
    #endif
}
