//! The one place a document URI is built. Kotlin receives a finished string and carries
//! no policy.
//!
//! Shape: `content://<authority>/tree/<E(treeDocId)>/document/<E(treeDocId + "/" + rel)>`.
//!
//! `E` is Android's `Uri.encode` with no extra allowed characters, which is what
//! `DocumentsContract.buildDocumentUriUsingTree` applies through `Uri.Builder.appendPath`:
//! every UTF-8 byte outside `[A-Za-z0-9_.~!'()*-]` becomes `%XX` with upper-case hex.
//! That includes `%`, `#`, `?`, `/` and `:`. The grammar allows `%` and `#` in a name, so
//! an unencoded name could be decoded by Android into several segments (`x%2F.ssh`) or
//! cut short (`a#b`).
//!
//! Every URI is decoded back by Android's own path rule (`android_path_segments`) before
//! it is returned, and the decoded document id must equal the intended one.

use crate::folder_fs::grammar::{valid_segment, MAX_DEPTH};
use crate::folder_fs::{Code, FResult};
use crate::fs_guard::android_path_segments;

const MAX_AUTHORITY_BYTES: usize = 255;
const MAX_TREE_DOC_ID_BYTES: usize = 4096;

/// `Uri.encode(s)`.
pub(crate) fn encode_component(s: &str) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(s.len());
    for &byte in s.as_bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'.' | b'~' | b'!' | b'\'' | b'(' | b')' | b'*' | b'-') {
            out.push(byte as char);
        } else {
            out.push('%');
            out.push(HEX[(byte >> 4) as usize] as char);
            out.push(HEX[(byte & 15) as usize] as char);
        }
    }
    out
}

/// An authority is put into the URI unencoded, so it must be a plain host-like name.
fn plain_authority(authority: &str) -> bool {
    !authority.is_empty()
        && authority.len() <= MAX_AUTHORITY_BYTES
        && authority.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

fn usable_tree_doc_id(tree_doc_id: &str) -> bool {
    !tree_doc_id.is_empty()
        && tree_doc_id.len() <= MAX_TREE_DOC_ID_BYTES
        && !tree_doc_id.chars().any(|c| (c as u32) < 0x20 || c == '\u{7f}')
}

/// The document URI of `segments` below the tree `tree_doc_id`; no segments names the
/// tree's root document. Every segment passes the relative-path grammar first and a
/// `/` in a segment is refused, so a name is one path component for Android too.
/// Refusals are `Code::Invalid`, before anything is built.
pub(crate) fn document_uri(authority: &str, tree_doc_id: &str, segments: &[&str]) -> FResult<String> {
    if !plain_authority(authority) || !usable_tree_doc_id(tree_doc_id) || segments.len() > MAX_DEPTH {
        return Err(Code::Invalid);
    }
    for segment in segments {
        if !valid_segment(segment) || segment.contains('/') {
            return Err(Code::Invalid);
        }
    }
    let mut doc_id = tree_doc_id.to_owned();
    for segment in segments {
        doc_id.push('/');
        doc_id.push_str(segment);
    }
    let uri = format!(
        "content://{authority}/tree/{}/document/{}",
        encode_component(tree_doc_id),
        encode_component(&doc_id)
    );
    let decoded = android_path_segments(&uri).ok_or(Code::Invalid)?;
    if decoded.len() != 4 || decoded[0] != "tree" || decoded[1] != tree_doc_id || decoded[2] != "document" || decoded[3] != doc_id {
        return Err(Code::Invalid);
    }
    Ok(uri)
}
