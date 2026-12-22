//! The floor: paths no folder command touches whatever the user approved. Pure
//! functions over normalized path segments, folded like `denyPathKey` in
//! `workspacePolicy.ts`. The table `tests/fixtures/folder-floor-cases.json`
//! pins every verdict and is shared with the TypeScript side.

use std::path::Path;
use std::sync::OnceLock;

/// `denyPathKey` without the NFC step (names arrive NFC): lower case, then Greek
/// final sigma to sigma, because `to_lowercase` applies the context-dependent
/// final-sigma rule.
pub(crate) fn fold_key(s: &str) -> String {
    s.to_lowercase().replace('\u{3c2}', "\u{3c3}")
}

/// Directories whose whole content is floor: a segment equal to one of these, at
/// any depth, closes the path. Entries keep their real spelling; reads compare
/// them folded, the bind check compares them folded only on a folding volume.
const FLOOR_TREES: [&str; 28] = [
    ".ssh",
    ".gnupg",
    ".aws",
    ".kube",
    ".azure",
    ".password-store",
    ".mozilla",
    "BraveSoftware",
    "google-chrome",
    "microsoft-edge",
    "Microsoft Edge",
    "org.chromium.Chromium",
    "com.vivaldi.Vivaldi",
    "Opera Software",
    "com.operasoftware.Opera",
    "com.operasoftware.OperaGX",
    "com.opera.Opera",
    "google-chrome-beta",
    "google-chrome-unstable",
    "google-chrome-canary",
    "Microsoft Edge Beta",
    "Microsoft Edge Dev",
    "Microsoft Edge Canary",
    "microsoft-edge-beta",
    "microsoft-edge-dev",
    ".thunderbird",
    "legacy_credentials",
    "org.mozilla.firefox",
];
/// Directories a root may never sit in (bind time) that stay listable: only
/// their named files are floor.
const BIND_ONLY_DIRS: [&str; 2] = [".git", ".docker"];
/// Floor subtrees named by a contiguous run of segments (vendor layouts whose
/// first segment alone, such as `Google`, is no floor).
const FLOOR_SHAPES: [[&str; 2]; 21] = [
    ["Google", "Chrome"],
    ["Microsoft", "Edge"],
    ["Firefox", "Profiles"],
    [".config", "gcloud"],
    ["Roaming", "gcloud"],
    [".config", "mozilla"],
    ["Chromium", "User Data"],
    ["Application Support", "Chromium"],
    [".config", "chromium"],
    ["Vivaldi", "User Data"],
    ["Application Support", "Vivaldi"],
    [".config", "vivaldi"],
    [".config", "opera"],
    ["Google", "Chrome Beta"],
    ["Google", "Chrome Dev"],
    ["Google", "Chrome SxS"],
    ["Google", "Chrome Canary"],
    ["Microsoft", "Edge Beta"],
    ["Microsoft", "Edge Dev"],
    ["Microsoft", "Edge SxS"],
    ["Thunderbird", "Profiles"],
];
const FLOOR_EXTENSIONS: [&str; 9] = [".pem", ".key", ".p12", ".pfx", ".jks", ".keystore", ".kdb", ".kdbx", ".ppk"];
const FLOOR_PREFIXES: [&str; 4] = ["id_rsa", "id_dsa", "id_ecdsa", "id_ed25519"];
const FLOOR_NAMES: [&str; 12] = [
    "keystore.properties",
    ".netrc",
    "_netrc",
    ".npmrc",
    ".pypirc",
    ".git-credentials",
    "credentials.json",
    ".pgpass",
    "pgpass.conf",
    "application_default_credentials.json",
    "credentials.db",
    "access_tokens.db",
];
const ENV_TEMPLATES: [&str; 3] = [".env.example", ".env.sample", ".env.template"];

/// The directory tables in the form a comparison needs: folded, or as spelled.
struct Tables {
    trees: Vec<String>,
    bind_only: Vec<String>,
    shapes: Vec<Vec<String>>,
}

fn build_tables(fold: bool) -> Tables {
    let key = |s: &str| if fold { fold_key(s) } else { s.to_owned() };
    Tables {
        trees: FLOOR_TREES.iter().map(|s| key(s)).collect(),
        bind_only: BIND_ONLY_DIRS.iter().map(|s| key(s)).collect(),
        shapes: FLOOR_SHAPES.iter().map(|shape| shape.iter().map(|s| key(s)).collect()).collect(),
    }
}

/// The folded tables when `fold` is set, the spelled ones otherwise; built once.
fn tables(fold: bool) -> &'static Tables {
    static FOLDED: OnceLock<Tables> = OnceLock::new();
    static SPELLED: OnceLock<Tables> = OnceLock::new();
    if fold {
        FOLDED.get_or_init(|| build_tables(true))
    } else {
        SPELLED.get_or_init(|| build_tables(false))
    }
}

/// Whether `keys` contains `shape` as a contiguous run.
fn has_shape(keys: &[String], shape: &[String]) -> bool {
    keys.windows(shape.len()).any(|window| window == shape)
}

/// Whether reading `segments` (a file, or a directory being listed or walked) is
/// refused. An empty path is the root and is never floor.
pub(crate) fn read_floor(segments: &[&str]) -> bool {
    let keys: Vec<String> = segments.iter().map(|s| fold_key(s)).collect();
    let table = tables(true);
    // The directory classes run before the leaf rules: the `.env.` branch below
    // returns early.
    if keys.iter().any(|k| table.trees.contains(k)) {
        return true;
    }
    if table.shapes.iter().any(|shape| has_shape(&keys, shape)) {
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
pub(crate) fn git_segment(segments: &[&str]) -> bool {
    segments.iter().any(|s| fold_key(s) == ".git")
}

/// A listing or a walk prefix of `segments` is refused. `.git` and `.docker` are
/// listable; only their named files are floor.
pub(crate) fn dir_listing_floor(segments: &[&str]) -> bool {
    read_floor(segments)
}

/// A write, delete or move source or destination.
pub(crate) fn write_floor(segments: &[&str]) -> bool {
    git_segment(segments) || read_floor(segments)
}

/// The bind-time check: a root equal to or inside one of the floor directories,
/// inside a floor shape, or whose last component starts a floor shape (a root at
/// `Google` would reach `Chrome` below it). `fold_case` is the volume's case rule
/// (Windows and macOS fold), a parameter and never a `cfg!`.
pub(crate) fn floor_dir(components: &[&str], fold_case: bool) -> bool {
    let table = tables(fold_case);
    let keys: Vec<String> = components.iter().map(|c| if fold_case { fold_key(c) } else { (*c).to_owned() }).collect();
    if keys.iter().any(|k| table.trees.contains(k) || table.bind_only.contains(k)) {
        return true;
    }
    table.shapes.iter().any(|shape| {
        has_shape(&keys, shape)
            || (1..shape.len()).any(|len| keys.len() >= len && keys[keys.len() - len..] == shape[..len])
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
