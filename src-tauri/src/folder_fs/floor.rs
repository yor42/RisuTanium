//! The floor: paths no folder command touches whatever the user approved. Pure
//! functions over normalized path segments, folded like `denyPathKey` in
//! `workspacePolicy.ts`. The table `tests/fixtures/folder-floor-cases.json`
//! pins every verdict and is shared with the TypeScript side.

use std::path::Path;

/// `denyPathKey` without the NFC step (names arrive NFC): lower case, then Greek
/// final sigma to sigma, because `to_lowercase` applies the context-dependent
/// final-sigma rule.
pub(crate) fn fold_key(s: &str) -> String {
    s.to_lowercase().replace('\u{3c2}', "\u{3c3}")
}

/// Directories whose whole content is floor.
const FLOOR_TREES: [&str; 3] = [".ssh", ".gnupg", ".aws"];
/// Directories a root may never sit in (bind time).
const FLOOR_DIRS: [&str; 5] = [".ssh", ".gnupg", ".aws", ".git", ".docker"];
const FLOOR_EXTENSIONS: [&str; 6] = [".pem", ".key", ".p12", ".pfx", ".jks", ".keystore"];
const FLOOR_PREFIXES: [&str; 4] = ["id_rsa", "id_dsa", "id_ecdsa", "id_ed25519"];
const FLOOR_NAMES: [&str; 7] = [
    "keystore.properties",
    ".netrc",
    "_netrc",
    ".npmrc",
    ".pypirc",
    ".git-credentials",
    "credentials.json",
];
const ENV_TEMPLATES: [&str; 3] = [".env.example", ".env.sample", ".env.template"];

/// Whether reading `segments` (a file, or a directory being listed or walked) is
/// refused. An empty path is the root and is never floor.
pub(crate) fn read_floor(segments: &[&str]) -> bool {
    let keys: Vec<String> = segments.iter().map(|s| fold_key(s)).collect();
    if keys.iter().any(|k| FLOOR_TREES.contains(&k.as_str())) {
        return true;
    }
    let Some(leaf) = keys.last() else {
        return false;
    };
    if leaf == ".env" {
        return true;
    }
    if leaf.starts_with(".env.") {
        return !ENV_TEMPLATES.contains(&leaf.as_str());
    }
    if FLOOR_EXTENSIONS.iter().any(|ext| leaf.ends_with(ext)) {
        return true;
    }
    if FLOOR_PREFIXES.iter().any(|prefix| leaf.starts_with(prefix)) {
        return true;
    }
    if FLOOR_NAMES.contains(&leaf.as_str()) {
        return true;
    }
    if keys.len() >= 2 {
        let parent = keys[keys.len() - 2].as_str();
        if (parent == ".docker" && leaf == "config.json") || (parent == ".git" && leaf == "config") {
            return true;
        }
    }
    false
}

/// Whether any segment is `.git`: no write, delete or move reaches into it.
#[allow(dead_code)] // the write stage
pub(crate) fn git_segment(segments: &[&str]) -> bool {
    segments.iter().any(|s| fold_key(s) == ".git")
}

/// A listing or a walk prefix of `segments` is refused. `.git` and `.docker` are
/// listable; only their named files are floor.
pub(crate) fn dir_listing_floor(segments: &[&str]) -> bool {
    read_floor(segments)
}

/// A write, delete or move source or destination.
#[allow(dead_code)] // the write stage
pub(crate) fn write_floor(segments: &[&str]) -> bool {
    git_segment(segments) || read_floor(segments)
}

/// The bind-time check: a root equal to or inside one of the floor directories.
/// `fold_case` is the volume's case rule (Windows and macOS fold), a parameter
/// and never a `cfg!`.
pub(crate) fn floor_dir(components: &[&str], fold_case: bool) -> bool {
    components.iter().any(|component| {
        if fold_case {
            let key = fold_key(component);
            FLOOR_DIRS.contains(&key.as_str())
        } else {
            FLOOR_DIRS.contains(component)
        }
    })
}

/// `floor_dir` over the components of a canonical path.
pub(crate) fn floor_dir_path(path: &Path, fold_case: bool) -> bool {
    let parts: Vec<String> = path
        .components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect();
    let refs: Vec<&str> = parts.iter().map(String::as_str).collect();
    floor_dir(&refs, fold_case)
}
