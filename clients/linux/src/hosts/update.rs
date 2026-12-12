use adw::prelude::*;
use gtk::{gio, glib};
use pf_client_core::update::{self, Applier, Status};
use pf_l10n::{client, common, desktop};

/// Check the installed Linux client's signed channel when the home page opens.
pub(super) fn button(parent: &adw::NavigationView) -> gtk::Button {
    let button = gtk::Button::with_label(client::client_update_available());
    button.add_css_class("suggested-action");
    button.set_visible(false);
    let weak_parent = parent.downgrade();
    let weak_button = button.downgrade();
    glib::spawn_future_local(async move {
        let result = gio::spawn_blocking(|| update::check(crate::cli::version_string())).await;
        let (Ok(status), Some(button)) = (result, weak_button.upgrade()) else {
            return;
        };
        if status.update_available {
            button.connect_clicked(move |button| {
                if let Some(parent) = weak_parent.upgrade() {
                    offer(&parent, button, &status);
                }
            });
            button.set_visible(true);
        }
    });
    button
}

fn offer(parent: &adw::NavigationView, button: &gtk::Button, status: &Status) {
    let heading = client::client_update_available();
    let version = desktop::desktop_client_update_version(&status.latest);
    let dialog = adw::AlertDialog::new(Some(heading), Some(&version));
    dialog.add_response("cancel", common::common_cancel());
    if status.applier == Applier::Helper {
        dialog.add_response("install", desktop::desktop_client_update_install());
        dialog.set_response_appearance("install", adw::ResponseAppearance::Suggested);
        let parent = parent.downgrade();
        let button = button.downgrade();
        dialog.connect_response(Some("install"), move |_, _| {
            if let (Some(parent), Some(button)) = (parent.upgrade(), button.upgrade()) {
                install(parent, button);
            }
        });
    } else {
        dialog.set_body(&format!(
            "{version}\n\n{}\n\n{}",
            desktop::desktop_client_update_command(),
            status.command
        ));
        dialog.add_response("copy", desktop::desktop_client_update_copy());
        let clipboard = button.clipboard();
        let command = status.command.clone();
        dialog.connect_response(Some("copy"), move |_, _| clipboard.set_text(&command));
    }
    dialog.present(Some(parent));
}

fn install(parent: adw::NavigationView, button: gtk::Button) {
    button.set_sensitive(false);
    glib::spawn_future_local(async move {
        let result = gio::spawn_blocking(|| update::apply(crate::cli::version_string())).await;
        button.set_sensitive(true);
        let message = match result {
            Ok(outcome) if outcome.ok => {
                button.set_visible(false);
                if outcome.staged {
                    desktop::desktop_client_update_reboot()
                } else {
                    desktop::desktop_client_update_done()
                }
            }
            _ => desktop::desktop_client_update_failed(),
        };
        let dialog = adw::AlertDialog::new(None, Some(message));
        dialog.add_response("ok", common::common_ok());
        dialog.present(Some(&parent));
    });
}
