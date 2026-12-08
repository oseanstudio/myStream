#if os(macOS)
import PunktfunkShared
import SwiftUI

extension SettingsView {
    var swapCommandControl: Binding<Bool> {
        let layout = scoped(SettingsFields.modifierLayout)
        return Binding {
            layout.wrappedValue == ModifierLayout.macShortcuts.rawValue
        } set: { enabled in
            if enabled {
                layout.wrappedValue = ModifierLayout.macShortcuts.rawValue
            } else if layout.wrappedValue == ModifierLayout.macShortcuts.rawValue {
                layout.wrappedValue = ModifierLayout.mac.rawValue
            }
        }
    }
}
#endif
