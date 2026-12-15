use adw::prelude::*;
use gtk::{gio, glib};
use pf_client_core::update::{self, Applier, Status};
use pf_l10n::{client, common, desktop};

fn auto_file() -> std::path::PathBuf {
    glib::user_config_dir()
        .join("myStream")
        .join("automatic-updates")
}

pub(super) fn github_menu() -> gtk::MenuButton {
    let menu = gtk::MenuButton::builder()
        .label(client::client_update_check())
        .build();
    let popover = gtk::Popover::new();
    let content = gtk::Box::new(gtk::Orientation::Vertical, 8);
    let auto = gtk::CheckButton::with_label(client::client_update_auto_install());
    auto.set_active(auto_file().is_file());
    auto.set_sensitive(!update::apply_disabled() && !update::check_disabled());
    let action = gtk::Button::with_label(client::client_update_check());
    let message = gtk::Label::new(None);
    message.set_wrap(true);
    message.set_max_width_chars(40);
    content.append(&message);
    content.append(&action);
    content.append(&auto);
    popover.set_child(Some(&content));
    menu.set_popover(Some(&popover));

    let ready = std::rc::Rc::new(std::cell::Cell::new(false));
    let weak = menu.downgrade();
    let status = message.clone();
    let choice = auto.clone();
    let run = move |button: &gtk::Button| {
        if !button.is_sensitive() {
            return;
        }
        button.set_sensitive(false);
        choice.set_sensitive(false);
        let weak = weak.clone();
        let status = status.clone();
        let choice = choice.clone();
        let button = button.clone();
        let ready = ready.clone();
        glib::spawn_future_local(async move {
            let mut install = ready.get();
            let mut done = false;
            if !install {
                let check =
                    gio::spawn_blocking(|| update::check(crate::cli::version_string())).await;
                match check {
                    Ok(s) if s.error.is_none() => {
                        ready.set(s.update_available);
                        install = ready.get() && choice.is_active();
                        status.set_text(if ready.get() {
                            client::client_update_available()
                        } else {
                            client::client_update_none()
                        });
                    }
                    _ => status.set_text(client::client_update_error()),
                }
            }
            if install && !update::apply_disabled() {
                let result =
                    gio::spawn_blocking(|| update::apply(crate::cli::version_string())).await;
                done = matches!(result, Ok(outcome) if outcome.ok);
                if done {
                    ready.set(false);
                }
                status.set_text(if done {
                    desktop::desktop_client_update_done()
                } else {
                    client::client_update_write_error()
                });
            }
            if let Some(menu) = weak.upgrade() {
                menu.set_label(if ready.get() {
                    client::client_update_available()
                } else {
                    client::client_update_check()
                });
            }
            button.set_label(if ready.get() {
                desktop::desktop_client_update_install()
            } else {
                client::client_update_check()
            });
            button.set_sensitive(!done && !(ready.get() && update::apply_disabled()));
            choice.set_sensitive(!update::apply_disabled() && !update::check_disabled());
        });
    };
    action.connect_clicked(run);
    let weak_action = action.downgrade();
    auto.connect_toggled(move |toggle| {
        let path = auto_file();
        let enabled = toggle.is_active();
        let result = if enabled {
            std::fs::create_dir_all(path.parent().unwrap())
                .and_then(|_| std::fs::File::create_new(path).map(drop))
        } else {
            std::fs::remove_file(path)
        };
        if result.is_err() {
            message.set_text(client::client_update_write_error());
            toggle.set_sensitive(false);
            return;
        }
        if enabled {
            if let Some(action) = weak_action.upgrade() {
                action.emit_clicked();
            }
        }
    });
    action.emit_clicked();
    menu
}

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
