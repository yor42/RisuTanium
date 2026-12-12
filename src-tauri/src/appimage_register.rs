//! First-run file-type registration for a bare AppImage. An AppImage installs no
//! MIME or desktop entries by itself, so with the user's consent the app writes
//! them under `~/.local/share`. The decision and the file contents are std only so
//! they can be tested without a Linux host; the dialog and the writes sit in `apply`.

use std::path::{Path, PathBuf};

/// The same shared-mime-info file the deb and rpm install.
pub const MIME_XML: &str = include_str!("../risutanium-mime.xml");
const MIME_TYPES: [&str; 4] = [
    "application/x-risutanium-module",
    "application/x-risutanium-preset",
    "application/x-risutanium-charx",
    "application/x-risutanium-byaf",
];
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub const CHOICE_FILE: &str = "appimage-file-types";

#[derive(Debug, PartialEq, Eq)]
pub enum Choice {
    Declined,
    /// The AppImage path the entry was written for.
    Registered(String),
}

pub fn parse_choice(text: &str) -> Option<Choice> {
    let text = text.trim_end_matches(['\r', '\n']);
    if text == "no" {
        return Some(Choice::Declined);
    }
    text.strip_prefix("yes ").map(|path| Choice::Registered(path.to_string()))
}

pub fn format_choice(choice: &Choice) -> String {
    match choice {
        Choice::Declined => "no\n".to_string(),
        Choice::Registered(path) => format!("yes {}\n", path),
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Action {
    Skip,
    Prompt,
    /// Registered earlier, but the AppImage now lives elsewhere.
    Refresh,
}

pub fn decide(stored: Option<Choice>, current: &str) -> Action {
    match stored {
        None => Action::Prompt,
        Some(Choice::Declined) => Action::Skip,
        Some(Choice::Registered(path)) if path == current => Action::Skip,
        Some(Choice::Registered(_)) => Action::Refresh,
    }
}

/// The Exec argument, quoted by the desktop entry rules: a double-quoted string
/// with backslashes before `"`, `` ` ``, `$` and `\`, and `%` doubled.
fn quote_exec(path: &str) -> String {
    let mut out = String::from("\"");
    for c in path.chars() {
        match c {
            '"' | '`' | '$' => {
                out.push_str("\\\\");
                out.push(c);
            }
            // A literal backslash is `\\` in the quoted string, and the key-value layer doubles each of those.
            '\\' => out.push_str("\\\\\\\\"),
            '%' => out.push_str("%%"),
            _ => out.push(c),
        }
    }
    out.push('"');
    out
}

pub fn desktop_entry(appimage: &str) -> String {
    format!(
        "[Desktop Entry]\nType=Application\nName=RisuTanium\nExec={} %F\nTerminal=false\nCategories=Utility;\nMimeType={};\n",
        quote_exec(appimage),
        MIME_TYPES.join(";")
    )
}

pub fn target_paths(data_home: &Path) -> (PathBuf, PathBuf) {
    (
        data_home.join("mime/packages/risutanium.xml"),
        data_home.join("applications/risutanium-appimage.desktop"),
    )
}

#[cfg(target_os = "linux")]
pub fn write_registration(data_home: &Path, appimage: &str) -> std::io::Result<()> {
    let (mime, desktop) = target_paths(data_home);
    for (path, text) in [(mime, MIME_XML.to_string()), (desktop, desktop_entry(appimage))] {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(path, text)?;
    }
    // Best effort: a missing tool only delays the types until the next session.
    let _ = std::process::Command::new("update-mime-database").arg(data_home.join("mime")).status();
    let _ = std::process::Command::new("update-desktop-database").arg(data_home.join("applications")).status();
    Ok(())
}

#[cfg(target_os = "linux")]
pub fn run(app: &tauri::AppHandle) {
    use tauri::Manager;
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
    let Some(appimage) = std::env::var("APPIMAGE").ok().filter(|p| !p.is_empty()) else { return };
    let Ok(config_dir) = app.path().app_data_dir() else { return };
    let Some(data_home) = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))
    else {
        return;
    };
    let marker = config_dir.join(CHOICE_FILE);
    let stored = std::fs::read_to_string(&marker).ok().and_then(|t| parse_choice(&t));
    let save = move |choice: Choice| {
        let _ = std::fs::create_dir_all(marker.parent().unwrap_or(Path::new(".")));
        let _ = std::fs::write(&marker, format_choice(&choice));
    };
    match decide(stored, &appimage) {
        Action::Skip => {}
        Action::Refresh => {
            if write_registration(&data_home, &appimage).is_ok() {
                save(Choice::Registered(appimage));
            }
        }
        Action::Prompt => {
            app.dialog()
                .message("Register RisuTanium for .risum, .risup, .charx and .byaf files, so your file manager opens them here? This adds two small files under ~/.local/share. You can remove them later.")
                .title("RisuTanium")
                .buttons(MessageDialogButtons::OkCancelCustom("Register".into(), "Not now".into()))
                .show(move |yes| {
                    if yes {
                        if write_registration(&data_home, &appimage).is_ok() {
                            save(Choice::Registered(appimage));
                        }
                    } else {
                        save(Choice::Declined);
                    }
                });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn choice_round_trips() {
        for c in [Choice::Declined, Choice::Registered("/a b/App.AppImage".into())] {
            assert_eq!(parse_choice(&format_choice(&c)), Some(c));
        }
        assert_eq!(parse_choice("garbage"), None);
    }

    #[test]
    fn decision_table() {
        assert_eq!(decide(None, "/x"), Action::Prompt);
        assert_eq!(decide(Some(Choice::Declined), "/x"), Action::Skip);
        assert_eq!(decide(Some(Choice::Registered("/x".into())), "/x"), Action::Skip);
        assert_eq!(decide(Some(Choice::Registered("/x".into())), "/y"), Action::Refresh);
    }

    #[test]
    fn desktop_entry_quotes_exec_and_lists_every_type() {
        let entry = desktop_entry("/h/a \"b\"$c%d\\e.AppImage");
        assert!(entry.contains("Exec=\"/h/a \\\\\"b\\\\\"\\\\$c%%d\\\\\\\\e.AppImage\" %F\n"));
        for t in MIME_TYPES {
            assert!(entry.contains(t));
            assert!(MIME_XML.contains(t));
        }
    }

    #[test]
    fn targets_sit_under_the_data_home() {
        let (mime, desktop) = target_paths(Path::new("/d"));
        assert!(mime.ends_with("mime/packages/risutanium.xml"));
        assert!(desktop.ends_with("applications/risutanium-appimage.desktop"));
    }
}
