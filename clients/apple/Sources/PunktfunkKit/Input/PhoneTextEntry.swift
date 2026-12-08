#if os(iOS)
import UIKit

/// An offscreen editing buffer gives the system keyboard a place to commit swipe input.
final class PhoneTextEntry: UITextView, UITextViewDelegate {
    private let sendText: (String) -> Void
    private let sendDelete: () -> Void
    var didDismiss: (() -> Void)?
    var canDismiss: (() -> Bool)?
    private var sent = ""

    init(sendText: @escaping (String) -> Void, sendDelete: @escaping () -> Void) {
        self.sendText = sendText
        self.sendDelete = sendDelete
        super.init(frame: CGRect(x: -2, y: -2, width: 1, height: 1), textContainer: nil)
        backgroundColor = .clear
        textColor = .clear
        tintColor = .clear
        accessibilityElementsHidden = true
        autocapitalizationType = .none
        delegate = self
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("not used") }

    override var canResignFirstResponder: Bool { canDismiss?() ?? true }

    func resetBuffer() {
        sent = ""
        text = ""
    }

    override func deleteBackward() {
        if text.isEmpty { sendDelete() } else { super.deleteBackward() }
    }

    /// Wait for IME composition to settle, then forward the replacement after the common prefix.
    func textViewDidChange(_ textView: UITextView) {
        guard markedTextRange == nil else { return }
        let edited = text ?? ""
        let prefix = zip(sent, edited).prefix(while: { $0.0 == $0.1 }).count
        for _ in sent.dropFirst(prefix) { sendDelete() }
        let inserted = edited.dropFirst(prefix)
        if !inserted.isEmpty { sendText(String(inserted)) }
        sent = String(edited.suffix(256))
        if sent != edited { text = sent }
    }

    func textViewDidEndEditing(_ textView: UITextView) {
        resetBuffer()
        didDismiss?()
    }
}
#endif
