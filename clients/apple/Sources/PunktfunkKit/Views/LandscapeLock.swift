// The phone console holds landscape until its stream opens.

#if os(iOS)
import UIKit

/// Locks the phone console to landscape. A stream follows the phone's orientation.
@MainActor
public enum LandscapeLock {
    /// Under this shorter screen side, in points, a screen is a phone's. The smallest iPad is 744.
    static let phoneSide: CGFloat = 600

    /// The console is on screen.
    public static var console = false {
        didSet { if console != oldValue { refresh() } }
    }

    /// A stream is up.
    public static var streaming = false {
        didSet { if streaming != oldValue { refresh() } }
    }

    /// The orientations `window` may take now.
    public static func mask(for window: UIWindow?) -> UIInterfaceOrientationMask {
        guard let scene = window?.windowScene, holds(scene) else { return .all }
        return .landscape
    }

    /// Only a phone showing the console outside a stream needs the lock.
    private static func holds(_ scene: UIWindowScene) -> Bool {
        let size = scene.screen.bounds.size
        guard scene.session.role == .windowApplication, min(size.width, size.height) < phoneSide
        else { return false }
        return console && !streaming
    }

    /// Ask every app scene again. One that now holds turns to landscape at once.
    static func refresh() {
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes
        where scene.session.role == .windowApplication {
            for window in scene.windows {
                window.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations()
            }
            if holds(scene) {
                scene.requestGeometryUpdate(.iOS(interfaceOrientations: .landscape))
            }
        }
    }
}
#endif
