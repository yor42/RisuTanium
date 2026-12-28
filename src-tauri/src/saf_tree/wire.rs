//! The wire between Rust and the Kotlin `saf-tree` plugin: the arguments each verb takes
//! and the decoders of each reply, with no Tauri type. Everything here is host-testable.
//!
//! Every string in a reply is in Kotlin's escape form: printable ASCII as it is, any
//! other UTF-16 unit (and the backslash) as `\uXXXX`. A surrogate pair therefore arrives
//! as two units and is paired again here; a lone surrogate, a raw character outside
//! printable ASCII and any other backslash sequence make the reply malformed. A reply
//! that does not match its verb's shape is malformed too, and malformed is `io`: it is
//! never a guess.
//!
//! Arguments are the finished strings Rust built (a document URI) or took from the
//! persisted list (a release); a string Kotlin would refuse is refused here first as the
//! same `not-found` Kotlin gives.

use serde_json::{json, Value};

use super::tree_io::{Entry, EntryKind, Grant, Identity, KotlinKind, PickerAnswer, TreeErr};
use crate::folder_fs::grammar::MAX_DEPTH;
use crate::folder_fs::{Code, FResult};

/// `DocumentsContract.Document.MIME_TYPE_DIR`.
pub(crate) const DIRECTORY_MIME: &str = "vnd.android.document/directory";

/// The verbs of the plugin, as the Kotlin commands are named.
pub(crate) const VERB_NO_BACKUP_DIR: &str = "noBackupDir";
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub(crate) const VERB_PICK: &str = "pick";
pub(crate) const VERB_TAKE: &str = "takePersistable";
pub(crate) const VERB_RELEASE: &str = "releasePersistable";
pub(crate) const VERB_PERSISTED: &str = "persisted";
pub(crate) const VERB_ROOT_INFO: &str = "rootInfo";
pub(crate) const VERB_QUERY: &str = "query";
pub(crate) const VERB_LIST: &str = "list";
pub(crate) const VERB_OPEN_READ: &str = "openRead";
pub(crate) const VERB_CREATE_FILE: &str = "createFile";
pub(crate) const VERB_CREATE_DIR: &str = "createDir";
pub(crate) const VERB_OPEN_WRITE: &str = "openWrite";
pub(crate) const VERB_RENAME: &str = "rename";
pub(crate) const VERB_MOVE: &str = "move";
pub(crate) const VERB_DELETE_FILE: &str = "deleteFile";

/// Why a plugin call gave no usable reply.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum CallError {
    /// Kotlin rejected the call with this kind.
    Kotlin(KotlinKind),
    /// No reply within the bounded wait. The call may still complete later.
    Timeout,
    /// The reply was not the shape the verb promises.
    Malformed,
}

impl CallError {
    /// The seam's error; `grant_still_held` is the persisted-list answer read after a
    /// `security` rejection. A timeout and a malformed reply are `io`.
    pub(crate) fn to_tree_err(self, grant_still_held: bool) -> TreeErr {
        match self {
            CallError::Kotlin(kind) => super::tree_io::map_kotlin_error(kind, grant_still_held),
            CallError::Timeout | CallError::Malformed => TreeErr::Io,
        }
    }

    pub(crate) fn is_security(self) -> bool {
        self == CallError::Kotlin(KotlinKind::Security)
    }
}

/// The kind a rejection's `message` names; an unknown message is an I/O failure.
pub(crate) fn kotlin_kind(message: Option<&str>) -> KotlinKind {
    match message {
        Some("security") => KotlinKind::Security,
        Some("not-found") => KotlinKind::FileNotFound,
        Some("refused") => KotlinKind::Refused,
        Some("is-directory") => KotlinKind::IsDirectory,
        Some("uncertain") => KotlinKind::Uncertain,
        _ => KotlinKind::Io,
    }
}

type Decoded<T> = Result<T, CallError>;

// ---------------------------------------------------------------------------
// Strings
// ---------------------------------------------------------------------------

/// Decodes Kotlin's escape form; `None` for anything that is not that form.
pub(crate) fn unescape(text: &str) -> Option<String> {
    let mut units: Vec<u16> = Vec::with_capacity(text.len());
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        match c {
            '\\' => {
                if chars.next() != Some('u') {
                    return None;
                }
                let mut unit: u16 = 0;
                for _ in 0..4 {
                    let digit = chars.next()?.to_digit(16)?;
                    unit = unit << 4 | digit as u16;
                }
                units.push(unit);
            }
            ' '..='~' => units.push(c as u16),
            _ => return None,
        }
    }
    String::from_utf16(&units).ok()
}

fn text_of(value: &Value) -> Decoded<String> {
    value.as_str().and_then(unescape).ok_or(CallError::Malformed)
}

fn field<'a>(object: &'a Value, name: &str) -> Decoded<&'a Value> {
    object.as_object().and_then(|map| map.get(name)).ok_or(CallError::Malformed)
}

fn field_text(object: &Value, name: &str) -> Decoded<String> {
    text_of(field(object, name)?)
}

fn field_bool(object: &Value, name: &str) -> Decoded<bool> {
    field(object, name)?.as_bool().ok_or(CallError::Malformed)
}

/// `-1` is "the provider gave none"; any other negative number is malformed.
fn optional_count(object: &Value, name: &str) -> Decoded<Option<u64>> {
    let number = field(object, name)?.as_i64().ok_or(CallError::Malformed)?;
    match number {
        -1 => Ok(None),
        n if n >= 0 => Ok(Some(n as u64)),
        _ => Err(CallError::Malformed),
    }
}

fn is_unrepresentable(object: &Value) -> bool {
    object.as_object().is_some_and(|map| map.get("unrepresentable") == Some(&Value::Bool(true)))
}

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

/// Kotlin's shape check accepts printable ASCII only (no space) in a URI string, so a
/// string outside it is refused here with the answer Kotlin gives.
fn checked_uri(uri: &str) -> Decoded<&str> {
    if !uri.is_empty() && uri.bytes().all(|b| (0x21..=0x7e).contains(&b)) {
        Ok(uri)
    } else {
        Err(CallError::Kotlin(KotlinKind::IllegalArgument))
    }
}

/// The printable-ASCII form of a name argument: `Uri.encode`, which Kotlin decodes strictly.
fn encoded_name(name: &str) -> String {
    super::uri::encode_component(name)
}

/// `createFile`: the parent document and the requested name.
pub(crate) fn args_create_file(parent_uri: &str, name: &str) -> Decoded<Value> {
    Ok(json!({ "parentUri": checked_uri(parent_uri)?, "nameEnc": encoded_name(name) }))
}

/// `createDir`: the parent document and the requested directory name.
pub(crate) fn args_create_dir(parent_uri: &str, name: &str) -> Decoded<Value> {
    Ok(json!({ "parentUri": checked_uri(parent_uri)?, "nameEnc": encoded_name(name) }))
}

/// `openWrite`: the document and the mode string.
pub(crate) fn args_open_write(doc_uri: &str, mode: &str) -> Decoded<Value> {
    Ok(json!({ "docUri": checked_uri(doc_uri)?, "mode": mode }))
}

/// `rename`: the document and its new name.
pub(crate) fn args_rename(doc_uri: &str, name: &str) -> Decoded<Value> {
    Ok(json!({ "docUri": checked_uri(doc_uri)?, "nameEnc": encoded_name(name) }))
}

/// `move`: the document, its parent and the target parent.
pub(crate) fn args_move(doc_uri: &str, from_parent_uri: &str, to_parent_uri: &str) -> Decoded<Value> {
    Ok(json!({
        "docUri": checked_uri(doc_uri)?,
        "fromParentUri": checked_uri(from_parent_uri)?,
        "toParentUri": checked_uri(to_parent_uri)?,
    }))
}

/// `deleteFile`: the document.
pub(crate) fn args_delete_file(doc_uri: &str) -> Decoded<Value> {
    args_query(doc_uri)
}

/// `takePersistable` and `releasePersistable`.
pub(crate) fn args_uri(uri: &str) -> Decoded<Value> {
    Ok(json!({ "uri": checked_uri(uri)? }))
}

pub(crate) fn args_root_info(tree_uri: &str) -> Decoded<Value> {
    Ok(json!({ "treeUri": checked_uri(tree_uri)? }))
}

pub(crate) fn args_query(doc_uri: &str) -> Decoded<Value> {
    Ok(json!({ "docUri": checked_uri(doc_uri)? }))
}

pub(crate) fn args_open_read(doc_uri: &str) -> Decoded<Value> {
    args_query(doc_uri)
}

pub(crate) fn args_list(tree_uri: &str, doc_uri: &str) -> Decoded<Value> {
    Ok(json!({ "treeUri": checked_uri(tree_uri)?, "docUri": checked_uri(doc_uri)? }))
}

/// The tree URI and the document URI of `segments` below the tree, both built by
/// `uri::document_uri` and so both refused for a name outside the grammar.
pub(crate) fn tree_and_document(authority: &str, tree_doc_id: &str, segments: &[&str]) -> FResult<(String, String)> {
    if segments.len() > MAX_DEPTH {
        return Err(Code::Invalid);
    }
    let root = super::uri::document_uri(authority, tree_doc_id, &[])?;
    let document = super::uri::document_uri(authority, tree_doc_id, segments)?;
    let tree = root.split_once("/document/").map(|(tree, _)| tree.to_owned()).ok_or(Code::Invalid)?;
    Ok((tree, document))
}

// ---------------------------------------------------------------------------
// Replies
// ---------------------------------------------------------------------------

/// `noBackupDir`: `{path}`.
pub(crate) fn decode_no_backup(reply: &Value) -> Decoded<String> {
    field_text(reply, "path")
}

/// `pick`: `{cancelled:true}` or `{uri,flags}`.
pub(crate) fn decode_pick(reply: &Value) -> Decoded<PickerAnswer> {
    if reply.as_object().and_then(|map| map.get("cancelled")) == Some(&Value::Bool(true)) {
        return Ok(PickerAnswer::Cancelled);
    }
    let uri = field_text(reply, "uri")?;
    let flags = field(reply, "flags")?.as_i64().ok_or(CallError::Malformed)?;
    // The intent's flags are an int; its bits, not its sign, are what is tested.
    let flags = u32::try_from(flags).or_else(|_| i32::try_from(flags).map(|signed| signed as u32)).map_err(|_| CallError::Malformed)?;
    Ok(PickerAnswer::Picked { uri, flags })
}

/// `takePersistable` and `releasePersistable`: an object.
pub(crate) fn decode_empty(reply: &Value) -> Decoded<()> {
    if reply.is_object() {
        Ok(())
    } else {
        Err(CallError::Malformed)
    }
}

/// `openRead`: `{fd}`, a non-negative descriptor.
pub(crate) fn decode_fd(reply: &Value) -> Decoded<i32> {
    let fd = field(reply, "fd")?.as_i64().ok_or(CallError::Malformed)?;
    i32::try_from(fd).ok().filter(|fd| *fd >= 0).ok_or(CallError::Malformed)
}

/// What `createFile`, `rename` and `move` answer: the id of the document the provider
/// made or left, or the marker of an id that has no text form.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Changed {
    Id(String),
    Unrepresentable,
}

/// `createFile`, `rename` and `move`: `{id}` or `{unrepresentable:true}`.
pub(crate) fn decode_changed(reply: &Value) -> Decoded<Changed> {
    if is_unrepresentable(reply) {
        return Ok(Changed::Unrepresentable);
    }
    Ok(Changed::Id(field_text(reply, "id")?))
}

/// The identity of a tree-form grant, `content://<authority>/tree/<treeDocId>` and
/// nothing after it; any other form of grant is `None`.
pub(crate) fn tree_identity(uri: &str) -> Option<Identity> {
    let segments = crate::fs_guard::android_path_segments(uri)?;
    let [tree, tree_doc_id] = segments.as_slice() else {
        return None;
    };
    if tree != "tree" || tree_doc_id.is_empty() {
        return None;
    }
    let rest = &uri[uri.find("://")? + 3..];
    let authority = &rest[..rest.find(['/', '\\', '?', '#']).unwrap_or(rest.len())];
    Some((authority.to_owned(), tree_doc_id.clone()))
}

/// `persisted`: `{rows:[{uri,read,write}|{unrepresentable:true}]}`. A grant whose URI has
/// no text form cannot be named, matched or released, so it is left out of the list.
pub(crate) fn decode_persisted(reply: &Value) -> Decoded<Vec<Grant>> {
    let rows = field(reply, "rows")?.as_array().ok_or(CallError::Malformed)?;
    let mut grants = Vec::with_capacity(rows.len());
    for row in rows {
        if is_unrepresentable(row) {
            continue;
        }
        let uri = field_text(row, "uri")?;
        grants.push(Grant { tree: tree_identity(&uri), read: field_bool(row, "read")?, write: field_bool(row, "write")?, uri });
    }
    Ok(grants)
}

/// One document row as the provider reported it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct DocRow {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) mime: String,
    pub(crate) size: Option<u64>,
    pub(crate) mtime_ms: Option<u64>,
    pub(crate) flags: i32,
}

impl DocRow {
    pub(crate) fn is_dir(&self) -> bool {
        self.mime == DIRECTORY_MIME
    }

    /// A directory has length 0; a file whose provider gave no size has length 0 too,
    /// because `Entry` carries no unknown length.
    pub(crate) fn to_entry(&self) -> Entry {
        if self.is_dir() {
            Entry { name: self.name.clone(), kind: EntryKind::Dir, len: 0, mtime_ms: self.mtime_ms }
        } else {
            Entry { name: self.name.clone(), kind: EntryKind::File, len: self.size.unwrap_or(0), mtime_ms: self.mtime_ms }
        }
    }
}

/// A row, or the marker of an entry whose text has no form.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum RowReply {
    Row(DocRow),
    Unrepresentable,
}

fn decode_row_value(row: &Value) -> Decoded<RowReply> {
    if is_unrepresentable(row) {
        return Ok(RowReply::Unrepresentable);
    }
    let flags = field(row, "flags")?.as_i64().and_then(|f| i32::try_from(f).ok()).ok_or(CallError::Malformed)?;
    Ok(RowReply::Row(DocRow {
        id: field_text(row, "id")?,
        name: field_text(row, "name")?,
        mime: field_text(row, "mime")?,
        size: optional_count(row, "size")?,
        mtime_ms: optional_count(row, "mtime")?,
        flags,
    }))
}

/// `query` and `rootInfo`: one row.
pub(crate) fn decode_row(reply: &Value) -> Decoded<RowReply> {
    decode_row_value(reply)
}

/// `list`: `{rows:[...]}`.
pub(crate) fn decode_list(reply: &Value) -> Decoded<Vec<RowReply>> {
    field(reply, "rows")?.as_array().ok_or(CallError::Malformed)?.iter().map(decode_row_value).collect()
}
