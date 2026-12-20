//! The key of a tree: `saf:` plus 32 lower-case hex characters.
//!
//! The key leaves the store: the page keeps it in its folder-bindings record and, hashed,
//! in its undo journal, and both travel in backups. A later build must therefore derive
//! the same key for the same tree. This derivation is frozen:
//!
//! - it has its own fold (`frozen_fold`), not the floor rule's `fold_key`, which belongs
//!   to another rule and is free to change;
//! - the fold maps one `char` at a time, so no context rule (final sigma) is involved;
//! - the hash input starts with a fixed domain tag line;
//! - `GOLDEN` in the tests pins exact outputs as a compatibility guard. A toolchain or
//!   Unicode-table change that moves one fails there instead of silently re-keying trees.
//!
//! A different rule would be a new, separately named derivation, never an edit of this one.
//! The codec never recomputes a stored key.

use sha2::{Digest, Sha256};

/// The first line of the hash input. Frozen.
const DOMAIN_TAG: &str = "risu-saf-tree-key-v1";
const HEX_LEN: usize = 32;

/// The fold of the path part of a tree document id: each `char` lowercased on its own,
/// then Greek final sigma to sigma. Frozen; see the module comment.
pub(crate) fn frozen_fold(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for c in path.chars() {
        for lower in c.to_lowercase() {
            out.push(if lower == '\u{3c2}' { '\u{3c3}' } else { lower });
        }
    }
    out
}

/// Whether `volume` is a volume id the store accepts: `primary` or an SD-card id such as
/// `1A2B-3C4D` (upper-case hex).
pub(crate) fn is_volume(volume: &str) -> bool {
    if volume == "primary" {
        return true;
    }
    let bytes = volume.as_bytes();
    bytes.len() == 9
        && bytes[4] == b'-'
        && bytes
            .iter()
            .enumerate()
            .all(|(i, b)| i == 4 || b.is_ascii_digit() || (b'A'..=b'F').contains(b))
}

/// `<volume>:<path>` split at the first `:`, with a valid volume. The path may be empty.
pub(crate) fn split_tree_doc_id(tree_doc_id: &str) -> Option<(&str, &str)> {
    let (volume, path) = tree_doc_id.split_once(':')?;
    is_volume(volume).then_some((volume, path))
}

/// The 32 hex characters of a tree: SHA-256 over the domain tag line, the authority, the
/// volume (verbatim) and the folded path.
pub(crate) fn derive_key_hex(authority: &str, volume: &str, path: &str) -> String {
    let input = format!("{DOMAIN_TAG}\n{authority}\n{volume}:{}", frozen_fold(path));
    let mut hex = crate::folder_fs::walk::sha256_hex(input.as_bytes());
    hex.truncate(HEX_LEN);
    hex
}

/// The key of a tree document id, or `None` when its volume is not accepted.
pub(crate) fn derive_key(authority: &str, tree_doc_id: &str) -> Option<String> {
    let (volume, path) = split_tree_doc_id(tree_doc_id)?;
    Some(derive_key_hex(authority, volume, path))
}

/// The page-facing form of a store key.
pub(crate) fn canon(key_hex: &str) -> String {
    format!("saf:{key_hex}")
}

/// The store key of a page-facing `saf:<hex>` string, if it is well formed.
pub(crate) fn key_of_canon(canon: &str) -> Option<&str> {
    let hex = canon.strip_prefix("saf:")?;
    is_key_hex(hex).then_some(hex)
}

/// 32 lower-case hex characters.
pub(crate) fn is_key_hex(text: &str) -> bool {
    text.len() == HEX_LEN && text.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
