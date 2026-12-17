import Foundation

@main
struct PreviewDefaultsTest {
    static func main() throws {
        let defaults = AppGroup.defaults
        precondition(defaults === UserDefaults.standard)
        let key = "test.savedHost"
        if CommandLine.arguments.count == 2 {
            precondition(defaults.string(forKey: key) == CommandLine.arguments[1])
            return
        }
        let host = UUID().uuidString
        defaults.set(host, forKey: key)
        defer { defaults.removeObject(forKey: key) }
        precondition(defaults.synchronize())
        let renderer = Process()
        renderer.executableURL = Bundle.main.executableURL
        renderer.arguments = [host]
        try renderer.run()
        renderer.waitUntilExit()
        precondition(renderer.terminationStatus == 0)
    }
}
