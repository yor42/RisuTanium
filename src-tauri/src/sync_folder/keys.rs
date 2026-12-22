//! Key derivation of the sync folder (#410): `K_id`, `K_enc` and `K_commit` from the
//! folder key, and the per-object key of an envelope. Slots, the key holder and
//! unlock belong to a later stage; this module only derives.
//!
//! `K_x = HKDF-SHA256(FK, salt = folderId, info = "RTS v1 " || label)`. A derived key
//! lives in `Zeroizing` storage, so a dropped key is wiped; ring's own stack
//! temporaries are not claimed (MC-698).

// The first non-test caller is a later stage.
#![cfg_attr(not(test), allow(dead_code))]

use ring::hkdf::{Salt, HKDF_SHA256};
use zeroize::Zeroizing;

use super::sink::Id26;

pub(crate) const KEY_LEN: usize = 32;

const INFO_PREFIX: &[u8] = b"RTS v1 ";

/// Which key of the schedule: the label that follows the info prefix.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum KeyLabel {
    Id,
    Enc,
    Commit,
}

impl KeyLabel {
    pub(crate) const fn text(self) -> &'static [u8] {
        match self {
            KeyLabel::Id => b"id",
            KeyLabel::Enc => b"enc",
            KeyLabel::Commit => b"commit",
        }
    }
}

/// HKDF-SHA256 into 32 bytes, with the info given as consecutive pieces.
pub(crate) fn hkdf32(ikm: &[u8], salt: &[u8], info: &[&[u8]]) -> Zeroizing<[u8; KEY_LEN]> {
    let mut out = Zeroizing::new([0u8; KEY_LEN]);
    Salt::new(HKDF_SHA256, salt)
        .extract(ikm)
        .expand(info, HKDF_SHA256)
        .and_then(|okm| okm.fill(&mut out[..]))
        .expect("HKDF-SHA256 yields 32 bytes");
    out
}

/// One key of the schedule for a folder.
pub(crate) fn derive_key(fk: &[u8; KEY_LEN], folder_id: &Id26, label: KeyLabel) -> Zeroizing<[u8; KEY_LEN]> {
    hkdf32(fk, folder_id.as_str().as_bytes(), &[INFO_PREFIX, label.text()])
}
