#if os(iOS)
import UIKit
import UniformTypeIdentifiers
import PunktfunkShared

/// An offscreen editing buffer gives the system keyboard a place to commit swipe input.
final class PhoneTextEntry: UITextView, UITextViewDelegate {
    private let sendText: (String) -> Void
    private let sendDelete: () -> Void
    var didDismiss: (() -> Void)?
    var canDismiss: (() -> Bool)?
    var offerFiles: ((Data) -> Bool)?
    private var sent = ""

    init(sendText: @escaping (String) -> Void, sendDelete: @escaping () -> Void) {
        self.sendText = sendText
        self.sendDelete = sendDelete
        super.init(frame: CGRect(x: 0, y: 0, width: 1, height: 1), textContainer: nil)
        backgroundColor = .clear
        textColor = .clear
        tintColor = .clear
        accessibilityElementsHidden = true
        autocapitalizationType = .none
        pasteConfiguration = UIPasteConfiguration(
            acceptableTypeIdentifiers: [UTType.plainText.identifier, UTType.fileURL.identifier])
        delegate = self
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("not used") }

    override var canResignFirstResponder: Bool { canDismiss?() ?? true }

    func resetBuffer() {
        sent = ""
        text = ""
    }

    /// A system Paste control reads the clipboard only when the player taps it.
    func accessory(with keyRow: UIView?) -> UIInputView {
        let config = UIPasteControl.Configuration()
        config.displayMode = .iconOnly
        let paste = UIPasteControl(configuration: config)
        paste.target = self
        let row = UIStackView(arrangedSubviews: [keyRow ?? UIView(), paste])
        row.alignment = .center
        row.spacing = 8
        row.translatesAutoresizingMaskIntoConstraints = false
        let height = max(44, keyRow?.intrinsicContentSize.height ?? 0)
        let accessory = UIInputView(frame: CGRect(x: 0, y: 0, width: 0, height: height),
                                    inputViewStyle: .keyboard)
        accessory.addSubview(row)
        NSLayoutConstraint.activate([
            row.leadingAnchor.constraint(equalTo: accessory.leadingAnchor, constant: 8),
            row.trailingAnchor.constraint(equalTo: accessory.trailingAnchor, constant: -8),
            row.topAnchor.constraint(equalTo: accessory.topAnchor),
            row.bottomAnchor.constraint(equalTo: accessory.bottomAnchor),
        ])
        return accessory
    }

    override func deleteBackward() {
        if text.isEmpty { sendDelete() } else { super.deleteBackward() }
    }

    /// Keep Apple's regular text paste path. Files use the session's explicit clipboard offer.
    override func paste(itemProviders: [NSItemProvider]) {
        guard itemProviders.contains(where: { $0.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) }) else {
            super.paste(itemProviders: itemProviders)
            return
        }
        Task { [weak self] in
            let data = await PhoneFileBundle.read(itemProviders)
            guard let self, self.isFirstResponder else { return }
            if let data, self.offerFiles?(data) == true { return }
            self.showFilePasteFailure()
        }
    }

    private func showFilePasteFailure() {
        var responder: UIResponder? = self
        while let current = responder, !(current is UIViewController) { responder = current.next }
        guard let controller = responder as? UIViewController, controller.presentedViewController == nil else { return }
        let alert = UIAlertController(title: String(localized: L10n.appleFilePasteFailed),
                                      message: String(localized: L10n.appleFilePasteHint), preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: String(localized: L10n.commonOk), style: .default))
        controller.present(alert, animated: true)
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
