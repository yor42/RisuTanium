//! The relative-path grammar, re-validated in Rust. It mirrors
//! `normalizeWorkspacePath` in `paths.ts` (no empty, dot or dot-dot segments, no
//! trailing dot or space, no reserved device stems, the same length and depth
//! limits) and adds what a real file system needs on top: no `$`-device names
//! (`CONIN$`, `CONOUT$`) and no superscript device digits. Paths arrive already
//! normalized (NFC, no leading `/` or `./`); nothing is normalized here, so a
//! leading or trailing `/` is an empty segment and refused.

use super::{Code, FResult};

pub(crate) const MAX_SEGMENT_BYTES: usize = 255;
pub(crate) const MAX_PATH_BYTES: usize = 1024;
pub(crate) const MAX_DEPTH: usize = 32;

/// A file path: at least one segment.
pub(crate) fn parse_rel(rel: &str) -> FResult<Vec<&str>> {
    let segments = split(rel)?;
    if segments.is_empty() {
        return Err(Code::Invalid);
    }
    Ok(segments)
}

/// A directory path: the empty string is the root and has no segments.
pub(crate) fn parse_dir(rel: &str) -> FResult<Vec<&str>> {
    split(rel)
}

fn split(rel: &str) -> FResult<Vec<&str>> {
    if rel.is_empty() {
        return Ok(Vec::new());
    }
    if rel.len() > MAX_PATH_BYTES {
        return Err(Code::Invalid);
    }
    let segments: Vec<&str> = rel.split('/').collect();
    if segments.len() > MAX_DEPTH {
        return Err(Code::Invalid);
    }
    for segment in &segments {
        if !valid_segment(segment) {
            return Err(Code::Invalid);
        }
    }
    Ok(segments)
}

fn forbidden(c: char) -> bool {
    c.is_control() && (c as u32) < 0x20
        || c == '\u{7f}'
        || matches!(c, '\\' | '<' | '>' | ':' | '"' | '|' | '?' | '*')
}

pub(crate) fn valid_segment(segment: &str) -> bool {
    if segment.is_empty() || segment == "." || segment == ".." {
        return false;
    }
    if segment.len() > MAX_SEGMENT_BYTES {
        return false;
    }
    if segment.chars().any(forbidden) {
        return false;
    }
    if segment.ends_with('.') || segment.ends_with(' ') {
        return false;
    }
    let stem = segment.split('.').next().unwrap_or(segment);
    !reserved_stem(stem)
}

fn reserved_stem(stem: &str) -> bool {
    let lower = stem.to_lowercase();
    if matches!(
        lower.as_str(),
        "con" | "prn" | "aux" | "nul" | "conin$" | "conout$"
    ) {
        return true;
    }
    for device in ["com", "lpt"] {
        if let Some(digit) = lower.strip_prefix(device) {
            let mut chars = digit.chars();
            if let (Some(c), None) = (chars.next(), chars.next()) {
                if matches!(c, '1'..='9' | '\u{b9}' | '\u{b2}' | '\u{b3}') {
                    return true;
                }
            }
        }
    }
    false
}
