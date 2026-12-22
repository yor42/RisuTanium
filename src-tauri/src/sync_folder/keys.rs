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
use zeroize::{Zeroize, Zeroizing};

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

/// The raw body that crosses from the page: `K_id` then `K_enc`.
pub(crate) const RAW_KEYS_LEN: usize = 2 * KEY_LEN;

/// A raw body that is not exactly `RAW_KEYS_LEN` bytes. Its text is a static code.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct KeyBodyError;

impl KeyBodyError {
    pub(crate) const CODE: &'static str = "bad-key-body";
}

impl std::fmt::Debug for KeyBodyError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(Self::CODE)
    }
}

/// The folder's `K_id` and `K_enc`, held in one boxed, wiped allocation. It has no
/// `Debug`, no `Clone` and no accessor that copies. Not claimed: copies the IPC layer
/// made of the raw body and ring's stack temporaries (MC-698).
pub(crate) struct SyncKeys {
    bytes: Box<Zeroizing<[u8; RAW_KEYS_LEN]>>,
    live: bool,
}

impl SyncKeys {
    pub(crate) fn empty() -> SyncKeys {
        SyncKeys { bytes: Box::new(Zeroizing::new([0u8; RAW_KEYS_LEN])), live: false }
    }

    /// Takes the 64-byte raw body and wipes the caller's copy on every path.
    pub(crate) fn from_raw(raw: &mut [u8]) -> Result<SyncKeys, KeyBodyError> {
        let mut keys = SyncKeys::empty();
        let result = keys.replace_from(raw);
        raw.zeroize();
        result.map(|()| keys)
    }

    /// Wipes the held keys in place, then takes the new ones.
    pub(crate) fn replace_from(&mut self, raw: &[u8]) -> Result<(), KeyBodyError> {
        if raw.len() != RAW_KEYS_LEN {
            return Err(KeyBodyError);
        }
        self.clear();
        self.bytes.copy_from_slice(raw);
        self.live = true;
        Ok(())
    }

    pub(crate) fn clear(&mut self) {
        self.bytes.zeroize();
        self.live = false;
    }

    pub(crate) fn is_live(&self) -> bool {
        self.live
    }

    pub(crate) fn id(&self) -> Option<&[u8; KEY_LEN]> {
        self.live.then(|| self.bytes[..KEY_LEN].try_into().expect("32 bytes"))
    }

    pub(crate) fn enc(&self) -> Option<&[u8; KEY_LEN]> {
        self.live.then(|| self.bytes[KEY_LEN..].try_into().expect("32 bytes"))
    }

    /// The held bytes, for the wipe test only.
    #[cfg(test)]
    pub(crate) fn probe(&self) -> [u8; RAW_KEYS_LEN] {
        **self.bytes
    }
}

/// One key of the schedule for a folder.
pub(crate) fn derive_key(fk: &[u8; KEY_LEN], folder_id: &Id26, label: KeyLabel) -> Zeroizing<[u8; KEY_LEN]> {
    hkdf32(fk, folder_id.as_str().as_bytes(), &[INFO_PREFIX, label.text()])
}
