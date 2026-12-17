import Foundation

@main
struct AppWindowSizingTests {
    static func main() {
        let screen = CGSize(width: 1440, height: 900)
        let normal = AppWindowSizing.fit(width: 960, aspect: 16.0 / 9, available: screen)
        precondition(normal.width == 960 && normal.height == 540)
        for aspect: CGFloat in [0.35, 1, 16.0 / 9, 4] {
            let size = AppWindowSizing.fit(width: 3840, aspect: aspect, available: screen)
            precondition(size.width <= screen.width && size.height < screen.height)
            precondition(abs(size.width / size.height - aspect) < 0.00001)
        }
    }
}
