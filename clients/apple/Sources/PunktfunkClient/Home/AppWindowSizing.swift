#if os(macOS)
import Foundation

enum AppWindowSizing {
    /// Preserve the full image even for portrait windows and very wide tools.
    static func fit(width: CGFloat, aspect: CGFloat, available: CGSize) -> CGSize {
        let limit = min(available.width * 0.94, max(1, available.height - 52) * aspect)
        let result = min(max(width, 160, 100 * aspect), limit)
        return CGSize(width: result, height: result / aspect)
    }
}
#endif
