//! The programs the user added for local MCP servers. The page keeps the list; this side reads the same file itself and
//! lets the shell plugin start a program only when it is on it.
//!
//! The entry rules are the same table as `checkOwnProgram` in `src/ts/process/mcp/ownPrograms.ts`; the shared cases are
//! in `src/ts/process/mcp/tests/ownProgramVectors.json`.
//!
//! The grant is a runtime capability that holds until the app ends: a program taken off the list is refused at its next
//! start here and in the page, and the permission itself ends with the app run.

use std::collections::HashSet;
use std::io::Read;
use std::path::Path;
use std::sync::Mutex;

use tauri::{AppHandle, Manager, State};

const KEY: &str = "consent/mcp-own-programs.json";
const MAX_FILE_BYTES: u64 = 256 * 1024;
const MAX_LENGTH: usize = 256;
const BUILTIN_PROGRAMS: [&str; 5] = ["node", "npm", "npx", "uvx", "docker"];

/// The programs already granted in this app run.
pub struct Granted(Mutex<HashSet<String>>);

pub fn new_state() -> Granted {
    Granted(Mutex::new(HashSet::new()))
}

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
enum Refusal {
    Empty,
    TooLong,
    Character,
    Arguments,
    Script,
    Path,
    Builtin,
}

impl Refusal {
    fn code(self) -> &'static str {
        match self {
            Refusal::Empty => "empty",
            Refusal::TooLong => "too-long",
            Refusal::Character => "character",
            Refusal::Arguments => "arguments",
            Refusal::Script => "script",
            Refusal::Path => "path",
            Refusal::Builtin => "builtin",
        }
    }
}

/// The page trims with JavaScript's rule, which takes U+FEFF and leaves U+0085.
fn trims(c: char) -> bool {
    c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}')
}

/// Control, bidi and zero-width characters, line separators, then `"<>|?*`.
fn bad_character(c: char) -> bool {
    c.is_control()
        || matches!(
            c,
            '\u{061c}'
                | '\u{180e}'
                | '\u{200b}'..='\u{200f}'
                | '\u{2028}'..='\u{202e}'
                | '\u{2060}'..='\u{2064}'
                | '\u{2066}'..='\u{2069}'
                | '\u{feff}'
                | '"' | '<' | '>' | '|' | '?' | '*'
        )
}

fn ends_in_exe(text: &str) -> bool {
    text.to_ascii_lowercase().ends_with(".exe")
}

/// A path on Windows: `X:\...` or `\\server\share\...`, ending in `.exe`, with no `..` part.
fn windows_path(text: &str) -> Result<(), Refusal> {
    let separator = |c: char| c == '\\' || c == '/';
    let bytes = text.as_bytes();
    let drive = bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'\\';
    let share = text.strip_prefix(r"\\").is_some_and(|rest| {
        let mut parts = rest.splitn(2, '\\');
        let server = parts.next().unwrap_or("");
        let tail = parts.next().unwrap_or("");
        let mut after = tail.splitn(2, '\\');
        let name = after.next().unwrap_or("");
        !server.is_empty()
            && server != "."
            && !server.contains('/')
            && !name.is_empty()
            && !name.contains('/')
            && after.next().is_some()
    });
    if !(drive || share) || text.split(separator).any(|part| part == "..") {
        return Err(Refusal::Path);
    }
    let last = text.rsplit(separator).next().unwrap_or("");
    if ends_in_exe(last) {
        Ok(())
    } else if last.contains('.') {
        Err(Refusal::Script)
    } else {
        Err(Refusal::Path)
    }
}

/// Whether `text`, trimmed, is one program: a bare name, or a full path. It never holds arguments.
fn check_program(text: &str, windows: bool) -> Result<&str, Refusal> {
    let program = text.trim_matches(trims);
    if program.is_empty() {
        return Err(Refusal::Empty);
    }
    if program.chars().count() > MAX_LENGTH {
        return Err(Refusal::TooLong);
    }
    if program.chars().any(bad_character) || program.starts_with('-') || program.starts_with('$') {
        return Err(Refusal::Character);
    }
    if program == "." || program == ".." {
        return Err(Refusal::Path);
    }
    if program.ends_with('.') || program.ends_with(' ') {
        return Err(Refusal::Character);
    }
    if program.contains(['\\', '/', ':']) {
        if windows {
            windows_path(program)?;
        } else if !program.starts_with('/') || program.ends_with('/') || program.split('/').any(|part| part == "..") {
            return Err(Refusal::Path);
        }
        return Ok(program);
    }
    if program.chars().any(trims) {
        return Err(Refusal::Arguments);
    }
    // A `.cmd` or `.bat` file would run through the command interpreter.
    if windows && program.contains('.') && !ends_in_exe(program) {
        return Err(Refusal::Script);
    }
    if BUILTIN_PROGRAMS.contains(&program) {
        return Err(Refusal::Builtin);
    }
    Ok(program)
}

/// The entries of a stored file that follow the rules, or `None` for a file this build cannot read.
fn decode(bytes: &[u8], windows: bool) -> Option<Vec<String>> {
    if bytes.len() as u64 > MAX_FILE_BYTES {
        return None;
    }
    let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
    let data: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    if data.get("v")?.as_f64()? != 1.0 {
        return None;
    }
    Some(
        data.get("programs")?
            .as_array()?
            .iter()
            .filter_map(|entry| entry.as_str())
            .filter(|entry| check_program(entry, windows) == Ok(*entry))
            .map(str::to_string)
            .collect(),
    )
}

/// The list file's bytes, `None` when there is none. At most one byte past the limit is read.
fn read_list(base: &Path) -> Result<Option<Vec<u8>>, String> {
    let file = match std::fs::File::open(base.join(KEY)) {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("the program list could not be opened: {}", e)),
    };
    let mut bytes = Vec::new();
    file.take(MAX_FILE_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("the program list could not be read: {}", e))?;
    Ok(Some(bytes))
}

/// `Ok` only when `program` follows the rules as written and the stored list holds exactly it.
fn require_listed(base: &Path, program: &str, windows: bool) -> Result<(), String> {
    match check_program(program, windows) {
        Ok(checked) if checked == program => {}
        Ok(_) => return Err("the program name is not allowed: character".to_string()),
        Err(refusal) => return Err(format!("the program name is not allowed: {}", refusal.code())),
    }
    let bytes = read_list(base)?.ok_or_else(|| "the program is not on the list".to_string())?;
    let listed = decode(&bytes, windows).ok_or_else(|| "the program list cannot be read".to_string())?;
    if listed.iter().any(|entry| entry == program) {
        Ok(())
    } else {
        Err("the program is not on the list".to_string())
    }
}

/// Runs `add` once per program; the program counts as granted only after `add` succeeded. The lock is held meanwhile,
/// so two starts of one program cannot both add it.
fn grant_once(granted: &Granted, program: &str, add: impl FnOnce(usize) -> Result<(), String>) -> Result<(), String> {
    let mut set = granted.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if set.contains(program) {
        return Ok(());
    }
    add(set.len())?;
    set.insert(program.to_string());
    Ok(())
}

/// Lets the main window spawn `program` with any arguments, after it was found on the user's list.
#[tauri::command]
pub async fn mcp_own_program_allow(app: AppHandle, granted: State<'_, Granted>, program: String) -> Result<(), String> {
    if cfg!(mobile) {
        return Err("local programs are only supported in the desktop app".to_string());
    }
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let checked = program.clone();
    // The list is read at every start, so one taken off it is refused even after it was granted.
    tauri::async_runtime::spawn_blocking(move || require_listed(&base, &checked, cfg!(windows)))
        .await
        .map_err(|e| format!("the check task failed: {}", e))??;
    grant_once(&granted, &program, |index| {
        // `add_capability` panics on a permission it cannot resolve; this one is the shell plugin's own.
        let capability = tauri::ipc::CapabilityBuilder::new(format!("own-program-{}", index))
            .window("main")
            .local(true)
            .permission_scoped(
                "shell:allow-spawn",
                vec![serde_json::json!({ "name": program, "cmd": program, "args": true })],
                Vec::<serde_json::Value>::new(),
            );
        app.add_capability(capability).map_err(|e| e.to_string())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(serde::Deserialize)]
    struct Vector {
        input: String,
        #[serde(default)]
        repeat: Option<usize>,
        windows: String,
        posix: String,
    }

    fn vectors() -> Vec<Vector> {
        serde_json::from_str(include_str!("../../src/ts/process/mcp/tests/ownProgramVectors.json"))
            .expect("the shared vectors")
    }

    #[test]
    fn shared_vectors_are_judged_as_the_page_judges_them() {
        for vector in vectors() {
            let input = vector.input.repeat(vector.repeat.unwrap_or(1));
            for (windows, expected) in [(true, &vector.windows), (false, &vector.posix)] {
                let got = match check_program(&input, windows) {
                    Ok(_) => "ok",
                    Err(refusal) => refusal.code(),
                };
                assert_eq!(got, expected, "{:?} windows={}", input, windows);
            }
        }
    }

    fn scratch(name: &str, content: Option<&[u8]>) -> std::path::PathBuf {
        let base = std::env::temp_dir().join(format!("risu-own-programs-{}-{}", std::process::id(), name));
        std::fs::create_dir_all(base.join("consent")).expect("a scratch directory");
        match content {
            Some(bytes) => std::fs::write(base.join(KEY), bytes).expect("a scratch list"),
            None => {
                let _ = std::fs::remove_file(base.join(KEY));
            }
        }
        base
    }

    #[test]
    fn only_an_exact_listed_entry_that_follows_the_rules_passes() {
        let base = scratch("exact", Some(br#"{"v":1,"programs":["python","bad.cmd","python -m x"]}"#));
        assert!(require_listed(&base, "python", true).is_ok());
        assert!(require_listed(&base, "Python", true).is_err());
        assert!(require_listed(&base, " python", true).is_err());
        assert!(require_listed(&base, "ruby", true).is_err());
        assert!(require_listed(&base, "bad.cmd", true).is_err());
        assert!(require_listed(&base, "python -m x", true).is_err());
        assert!(require_listed(&base, "node", true).is_err());
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_missing_or_unreadable_list_admits_nothing() {
        let oversize = format!(r#"{{"v":1,"programs":["python"],"pad":"{}"}}"#, "x".repeat(MAX_FILE_BYTES as usize));
        let cases: [(&str, Option<&[u8]>); 5] = [
            ("missing", None),
            ("text", Some(b"not json")),
            ("version", Some(br#"{"v":2,"programs":["python"]}"#)),
            ("shape", Some(br#"{"v":1,"programs":"python"}"#)),
            ("oversize", Some(oversize.as_bytes())),
        ];
        for (name, content) in cases {
            let base = scratch(name, content);
            assert!(require_listed(&base, "python", true).is_err(), "{}", name);
            let _ = std::fs::remove_dir_all(base);
        }
    }

    #[test]
    fn a_program_is_granted_once_and_only_after_success() {
        let granted = new_state();
        let mut added = 0;
        assert!(grant_once(&granted, "python", |_| Err("no".to_string())).is_err());
        for _ in 0..2 {
            grant_once(&granted, "python", |_| {
                added += 1;
                Ok(())
            })
            .expect("a grant");
        }
        assert_eq!(added, 1);
    }
}
