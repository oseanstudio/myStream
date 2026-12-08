#if os(iOS)
import AVFoundation
import PunktfunkCore
import PunktfunkShared
import UIKit

@MainActor
final class PhoneStreamViewport: NSObject {
    let layer = CALayer()
    let video = AVSampleBufferDisplayLayer()
    private let pointer = CALayer()
    private var source = CGSize.zero
    private var pixelsPerPoint: CGFloat = 1
    private var placement = VideoPlacement.empty
    private var zoom: CGFloat = 1
    private var origin = CGPoint.zero
    private var focus: CGPoint?
    private var cursor: PunktfunkConnection.CursorStateEvent?
    private var shapes: [UInt32: (image: CGImage, hotspot: CGPoint, text: Bool)] = [:]
    private weak var connection: PunktfunkConnection?
    private var clientDraws: Bool?
    private var showsCursor = false
    var active = false

    var textCursorVisible: Bool {
        guard showsCursor, let cursor, cursor.visible else { return false }
        return shapes[cursor.serial]?.text == true
    }

    override init() {
        super.init()
        pointer.isHidden = true
        pointer.minificationFilter = .linear
        layer.addSublayer(video)
        layer.addSublayer(pointer)
    }

    func start(_ connection: PunktfunkConnection) {
        self.connection = connection
        guard connection.hostSupportsCursor else { return }
        syncCursorRender()
        let thread = Thread { [weak self] in
            while self != nil {
                do {
                    var state = try connection.nextCursorState(timeoutMs: 100)
                    while let next = try connection.nextCursorState() { state = next }
                    while let shape = try connection.nextCursorShape() {
                        DispatchQueue.main.async {
                            guard let self, self.connection === connection else { return }
                            self.cache(shape)
                        }
                    }
                    if let state {
                        DispatchQueue.main.async {
                            guard let self, self.connection === connection else { return }
                            self.cursor = state
                            if state.visible {
                                self.focus = CGPoint(x: CGFloat(state.x), y: CGFloat(state.y))
                            }
                            self.updateLayers()
                        }
                    }
                } catch { return }
            }
        }
        thread.name = "mystream-phone-cursor"
        thread.start()
    }

    func stop() {
        connection?.setCursorRender(clientDraws: false)
        connection = nil
        cursor = nil
        focus = nil
        shapes.removeAll()
        clientDraws = nil
        zoom = 1
        updateLayers()
    }

    /// The same fit and dimensions place the picture, the pointer, and input coordinates.
    func layout(
        _ bounds: CGRect, mode: CGSize, fit: VideoFit, scale: CGFloat, active: Bool, showsCursor: Bool
    ) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        layer.bounds = CGRect(origin: .zero, size: bounds.size)
        layer.position = CGPoint(x: bounds.midX, y: bounds.midY)
        video.frame = layer.bounds
        CATransaction.commit()
        self.active = active
        self.showsCursor = showsCursor
        if !active { zoom = 1 }
        pixelsPerPoint = max(scale, 1)
        source = mode
        placement = fit.place(
            view: (Int((bounds.width * pixelsPerPoint).rounded()),
                   Int((bounds.height * pixelsPerPoint).rounded())),
            frame: (Int(mode.width), Int(mode.height)))
        syncCursorRender()
        updateLayers()
    }

    func magnify(by factor: CGFloat, around point: CGPoint) {
        guard active, !placement.isEmpty, factor.isFinite, factor > 0 else { return }
        if focus == nil {
            let p = unproject(point)
            focus = placement.frame(fromView: CGPoint(x: p.x * pixelsPerPoint, y: p.y * pixelsPerPoint))
        }
        zoom = min(6, max(1, zoom * factor))
        updateLayers()
    }

    func unproject(_ point: CGPoint) -> CGPoint {
        let center = CGPoint(x: layer.bounds.midX, y: layer.bounds.midY)
        return CGPoint(x: center.x + (point.x - center.x - origin.x) / zoom,
                       y: center.y + (point.y - center.y - origin.y) / zoom)
    }

    /// Older hosts composite the pointer. Follow the last input position on those hosts.
    func noteInput(_ event: PunktfunkInputEvent) {
        guard active, connection?.hostSupportsCursor != true, !placement.isEmpty else { return }
        switch UInt32(event.kind) {
        case PUNKTFUNK_INPUT_KIND_MOUSE_MOVE_ABS.rawValue:
            focus = CGPoint(x: CGFloat(event.x), y: CGFloat(event.y))
        case PUNKTFUNK_INPUT_KIND_MOUSE_MOVE.rawValue:
            let p = focus ?? CGPoint(x: source.width / 2, y: source.height / 2)
            focus = CGPoint(x: p.x + CGFloat(event.x), y: p.y + CGFloat(event.y))
        default:
            return
        }
        if let p = focus {
            focus = CGPoint(x: min(max(p.x, 0), source.width), y: min(max(p.y, 0), source.height))
        }
        updateLayers()
    }

    private func syncCursorRender() {
        guard let connection, connection.hostSupportsCursor, clientDraws != showsCursor else { return }
        clientDraws = showsCursor
        connection.setCursorRender(clientDraws: showsCursor)
        if !showsCursor { cursor = nil }
    }

    private func cache(_ shape: PunktfunkConnection.CursorShapeEvent) {
        guard shape.width > 0, shape.height > 0, shape.width <= 120, shape.height <= 120,
              shape.rgba.count == shape.width * shape.height * 4,
              let provider = CGDataProvider(data: shape.rgba as CFData),
              let image = CGImage(
                width: shape.width, height: shape.height, bitsPerComponent: 8,
                bitsPerPixel: 32, bytesPerRow: shape.width * 4, space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue),
                provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
        else { return }
        if shapes.count >= 64 { shapes.removeAll() }
        shapes[shape.serial] = (image, CGPoint(x: CGFloat(shape.hotX), y: CGFloat(shape.hotY)),
                                Self.isTextCursor(shape))
        updateLayers()
    }

    /// A text cursor has two caps joined by a thin, straight vertical stem.
    private static func isTextCursor(_ shape: PunktfunkConnection.CursorShapeEvent) -> Bool {
        let widths = (0..<shape.height).map { y in
            (0..<shape.width).filter { x in shape.rgba[(y * shape.width + x) * 4 + 3] >= 128 }.count
        }
        guard let top = widths.firstIndex(where: { $0 > 0 }),
              let bottom = widths.lastIndex(where: { $0 > 0 }), bottom - top >= 8 else { return false }
        let capRows = max(2, (bottom - top) / 5)
        let topWidth = widths[top..<(top + capRows)].max() ?? 0
        let bottomWidth = widths[(bottom - capRows + 1)...bottom].max() ?? 0
        let stem = widths[(top + capRows)...(bottom - capRows)]
        let stemWidth = stem.max() ?? 0
        return stem.allSatisfy { $0 > 0 } && stemWidth <= 4
            && min(topWidth, bottomWidth) >= max(3, stemWidth * 2)
            && abs(topWidth - bottomWidth) <= 2
    }

    private func updateLayers() {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        defer { CATransaction.commit() }
        let b = layer.bounds
        if zoom > 1, let focus, !placement.isEmpty {
            let p = placement.view(fromFrame: focus)
            origin = CGPoint(
                x: offset(span: b.width, start: placement.dstX, length: placement.dstWidth, at: p.x),
                y: offset(span: b.height, start: placement.dstY, length: placement.dstHeight, at: p.y))
        } else {
            origin = .zero
        }
        layer.setAffineTransform(CGAffineTransform(a: zoom, b: 0, c: 0, d: zoom,
                                                   tx: origin.x, ty: origin.y))
        guard showsCursor, let cursor, cursor.visible, let shape = shapes[cursor.serial],
              !placement.isEmpty else { pointer.isHidden = true; return }
        let p = placement.view(fromFrame: CGPoint(x: CGFloat(cursor.x), y: CGFloat(cursor.y)))
        let scale = CGFloat(min(placement.scaleX, placement.scaleY)) / pixelsPerPoint
        pointer.contents = shape.image
        pointer.frame = CGRect(x: p.x / pixelsPerPoint - shape.hotspot.x * scale,
                               y: p.y / pixelsPerPoint - shape.hotspot.y * scale,
                               width: CGFloat(shape.image.width) * scale,
                               height: CGFloat(shape.image.height) * scale)
        pointer.isHidden = false
    }

    private func offset(span: CGFloat, start: Int, length: Int, at pixel: CGFloat) -> CGFloat {
        let center = span / 2
        let leading = center + (CGFloat(start) / pixelsPerPoint - center) * zoom
        let trailing = leading + CGFloat(length) / pixelsPerPoint * zoom
        if trailing - leading <= span { return center - (leading + trailing) / 2 }
        let desired = (center - pixel / pixelsPerPoint) * zoom
        return min(-leading, max(span - trailing, desired))
    }
}
#endif
