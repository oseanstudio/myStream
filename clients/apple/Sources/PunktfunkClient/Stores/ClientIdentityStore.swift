// Stores the P-256 and ML-DSA-87 identities used for pairing and reconnecting. Each
// identity has a certificate and private key. Signed builds use the data-protection
// Keychain. Mac previews migrate the same identities from the login Keychain into
// their app sandbox. A denied read never authorizes creating a new identity.

import Foundation
import os
import PunktfunkKit
import Security

final class ClientIdentityStore: @unchecked Sendable {
    /// The P-256 identity: pairing, and the name a host knows this device by.
    static let shared = ClientIdentityStore(account: "client-identity", mint: generateIdentity)
    /// The ML-DSA-87 identity, an item of its own beside the P-256 one.
    static let postQuantum = ClientIdentityStore(
        account: "client-identity-mldsa87", mint: generateIdentityMLDSA87)

    private let account: String
    private let mint: () throws -> ClientIdentity
    private static let log = Logger(subsystem: "io.unom.punktfunk", category: "client-identity")

    #if os(macOS)
    private static let usePreviewIdentityStorage =
        Bundle.main.object(forInfoDictionaryKey: "PunktfunkUsePreviewIdentityStorage") as? Bool == true
    private static let useLoginKeychain =
        Bundle.main.object(forInfoDictionaryKey: "PunktfunkUseLoginKeychain") as? Bool == true
    #else
    private static let useLoginKeychain = false
    #endif

    private init(account: String, mint: @escaping () throws -> ClientIdentity) {
        self.account = account
        self.mint = mint
    }

    enum IdentityError: Error {
        /// The Keychain refused access (locked, ACL denied, …) — an identity may exist.
        case keychain(OSStatus)
        case invalidStoredIdentity
        /// The identity lives only in memory (Keychain write failed); good enough to
        /// present on a connect, not good enough to pair against.
        case notPersisted
    }

    private let lock = NSLock()
    private var cached: (identity: ClientIdentity, persisted: Bool)?

    /// Read or create the identity off the main actor. A session may use a memory-only identity.
    func load() throws -> (identity: ClientIdentity, persisted: Bool) {
        lock.lock()
        defer { lock.unlock() }
        return try loadLocked(retryPersistence: false)
    }

    /// Load the durable identity, retrying persistence before pairing when needed.
    private func loadLocked(retryPersistence: Bool) throws -> (identity: ClientIdentity, persisted: Bool) {
        if let cached, cached.persisted || !retryPersistence { return cached }

        #if os(macOS)
        if Self.usePreviewIdentityStorage { return try loadPreviewIdentity() }
        #endif

        let (stored, dataProtection) = copyStored()
        switch stored {
        case .found(let identity):
            let hit = (identity, true)
            cached = hit
            return hit
        case .absent:
            break // genuine first run — mint below
        case .corrupt:
            SecItemDelete(query(dataProtection: dataProtection) as CFDictionary)
        case .denied(let status):
            Self.log.error("Read device identity from Keychain failed (status \(status, privacy: .public))")
            throw IdentityError.keychain(status)
        }

        let fresh = try cached?.identity ?? mint()
        let entry: (ClientIdentity, Bool)
        switch add(fresh, dataProtection: dataProtection) {
        case errSecSuccess:
            entry = (fresh, true)
        case errSecDuplicateItem:
            // Lost a first-run race with another instance — the stored identity is the
            // durable one, never overwrite it.
            if case .found(let identity) = copyStored().result {
                entry = (identity, true)
            } else {
                entry = (fresh, false)
            }
        case let status:
            Self.log.error("Save device identity to Keychain failed (status \(status, privacy: .public))")
            entry = (fresh, false)
        }
        cached = entry
        return entry
    }

    /// Retry a failed Keychain write before the host durably trusts this identity.
    func loadForPairing() throws -> ClientIdentity {
        lock.lock()
        defer { lock.unlock() }
        let (identity, persisted) = try loadLocked(retryPersistence: true)
        guard persisted else { throw IdentityError.notPersisted }
        return identity
    }

    #if os(macOS)
    /// Import the existing preview identity once. Leave the login Keychain item available
    /// to older previews and preserve the same certificate and private key.
    private func loadPreviewIdentity() throws -> (identity: ClientIdentity, persisted: Bool) {
        let support = try FileManager.default.url(
            for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let directory = support.appendingPathComponent("myStream", isDirectory: true)
            .appendingPathComponent("Pairing", isDirectory: true)
        let data = try MacPreviewIdentityStorage(directory: directory).load(account: account) {
            let identity: ClientIdentity
            switch read(dataProtection: false) {
            case .found(let previous): identity = previous
            case .absent: identity = try mint()
            case .corrupt: throw IdentityError.invalidStoredIdentity
            case .denied(let status): throw IdentityError.keychain(status)
            }
            return try JSONEncoder().encode(Stored(identity))
        }
        guard let stored = try? JSONDecoder().decode(Stored.self, from: data) else {
            throw IdentityError.invalidStoredIdentity
        }
        let entry = (stored.identity, true)
        cached = entry
        return entry
    }
    #endif

    private struct Stored: Codable {
        var certPEM: String
        var keyPEM: String

        init(_ identity: ClientIdentity) {
            certPEM = identity.certPEM
            keyPEM = identity.keyPEM
        }

        var identity: ClientIdentity {
            ClientIdentity(certPEM: certPEM, keyPEM: keyPEM)
        }
    }

    private enum ReadResult {
        case found(ClientIdentity)
        case absent
        case corrupt
        case denied(OSStatus)
    }

    /// Item coordinates. We prefer the DATA-PROTECTION keychain: with the app's
    /// `keychain-access-groups` entitlement, items there are gated by the app's identity
    /// (team + bundle id) instead of a per-binary ACL — so a SIGNED build reads them across
    /// rebuilds with NO Keychain prompt (a per-binary ACL re-prompts on every resign, which
    /// is why an ad-hoc-signed app asked every launch). An ad-hoc / unsigned build (e.g.
    /// `swift run`) has no such entitlement — `SecItem*` returns `errSecMissingEntitlement`
    /// there, and we fall back to the legacy file keychain (still works, with the old prompt).
    private func query(dataProtection: Bool) -> [String: Any] {
        var q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "io.unom.punktfunk",
            kSecAttrAccount as String: account,
        ]
        if dataProtection { q[kSecUseDataProtectionKeychain as String] = true }
        return q
    }

    /// A build without data-protection access can use the login Keychain.
    private func copyStored() -> (result: ReadResult, dataProtection: Bool) {
        if Self.useLoginKeychain { return (read(dataProtection: false), false) }
        let result = read(dataProtection: true)
        if case .denied(errSecMissingEntitlement) = result {
            return (read(dataProtection: false), false)
        }
        // An item added before the this-device-only switch keeps the accessibility class it was
        // added with — it would keep riding backups forever, because the identity is never
        // regenerated. Re-stamp it on the way past (best-effort: a refusal just leaves the old
        // class, and the identity still reads).
        if case .found = result {
            SecItemUpdate(
                query(dataProtection: true) as CFDictionary,
                [kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
                    as CFDictionary)
        }
        return (result, true)
    }

    private func read(dataProtection: Bool) -> ReadResult {
        var lookup = query(dataProtection: dataProtection)
        lookup[kSecReturnData as String] = true
        var out: CFTypeRef?
        switch SecItemCopyMatching(lookup as CFDictionary, &out) {
        case errSecSuccess:
            guard let data = out as? Data,
                  let stored = try? JSONDecoder().decode(Stored.self, from: data)
            else { return .corrupt }
            return .found(stored.identity)
        case errSecItemNotFound:
            return .absent
        case let status:
            return .denied(status)
        }
    }

    /// Write the identity to the selected Keychain and apply device-only protection where available.
    private func add(_ identity: ClientIdentity, dataProtection: Bool) -> OSStatus {
        guard let data = try? JSONEncoder().encode(Stored(identity)) else { return errSecParam }
        var add = query(dataProtection: dataProtection)
        add[kSecValueData as String] = data
        if !dataProtection { return SecItemAdd(add as CFDictionary, nil) }
        // After-first-unlock so a background reconnect can still read it, THIS DEVICE ONLY so it
        // never rides an encrypted backup or a device migration: this key is the whole credential
        // a host pairs with, and a restored backup would silently re-pair the restoring device
        // with every host. The access-group entitlement (not a per-binary ACL) gates it, so it
        // still survives rebuilds prompt-free.
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(add as CFDictionary, nil)
        guard status == errSecMissingEntitlement else { return status }
        // Ad-hoc / unsigned build: persist to the legacy file keychain instead.
        var legacy = query(dataProtection: false)
        legacy[kSecValueData as String] = data
        return SecItemAdd(legacy as CFDictionary, nil)
    }
}

extension ClientIdentityStore {
    /// `host`'s ML-DSA-87 pin as the saved store holds it now: the copy in hand may predate a
    /// connect that moved the pin.
    fileprivate static func savedPin(_ host: StoredHost) -> PQPin? {
        let saved = StoredHost.loadAll(recentFirst: false).first { $0.id == host.id }
        return (saved ?? host).pqPin
    }

    /// What a connect to `host` carries of the rollover: this device's ML-DSA-87 identity, and
    /// the saved pin of a paired host. nil while that identity lives in memory alone: a pin
    /// confirmed on a key lost at exit would lock this device out. Blocking Keychain work on the
    /// first load.
    static func pqTrust(for host: StoredHost) -> PQTrust? {
        guard let identity = pqIdentity() else { return nil }
        let pin = host.pinnedSHA256 == nil ? nil : savedPin(host)
        return PQTrust(
            identity: identity, hostPin: pin.flatMap { $0.sha256.count == 32 ? $0 : nil })
    }

    /// This device's ML-DSA-87 identity, for a connect or a pairing to offer. nil while it lives
    /// in memory alone. Blocking Keychain work on the first load.
    static func pqIdentity() -> ClientIdentity? {
        guard let kept = try? postQuantum.load(), kept.persisted else { return nil }
        return kept.identity
    }
}

extension MgmtTarget {
    /// `host`'s management API as this device's stored identity: its ML-DSA-87 one once the
    /// host's pin is saved. Blocking Keychain work on the first load; the app warms both
    /// identities at launch.
    static func make(host: StoredHost, port: UInt16? = nil) -> Result<MgmtTarget, MgmtTargetMissing> {
        var host = host
        host.pqPin = ClientIdentityStore.savedPin(host)
        let held = host.pqPin != nil
        return make(
            host: host, port: port, identity: (try? ClientIdentityStore.shared.load())?.identity,
            pqIdentity: held ? (try? ClientIdentityStore.postQuantum.load())?.identity : nil)
    }
}
