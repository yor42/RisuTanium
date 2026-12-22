//! Object ids of the sync folder (#410): the 32-byte ids a sealed envelope carries, their
//! 52-character text form, and the domain-separated HMACs that make them.
//!
//! Every id is `HMAC-SHA256(K_id, domain || ...)`. The domain byte keeps an object id, a
//! root id and an index id from ever sharing a MAC input; `0x04` is reserved.

// The first non-test caller is a later stage.
#![cfg_attr(not(test), allow(dead_code))]

use ring::digest::{self, Context, SHA256};
use ring::hmac;

use super::sink::Id26;

pub(crate) const ID32_LEN: usize = 32;
/// 32 bytes are 256 bits; 52 base32hex characters carry 260, so the last 4 bits are zero.
pub(crate) const OID_TEXT_LEN: usize = 52;

const ALPHABET: &[u8; 32] = b"0123456789abcdefghijklmnopqrstuv";

pub(crate) const DOMAIN_OID: u8 = 0x01;
pub(crate) const DOMAIN_ROOT: u8 = 0x02;
pub(crate) const DOMAIN_INDEX: u8 = 0x03;

/// A 32-byte object id: an object's oid, a root's or an index's `id32`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub(crate) struct Id32(pub(crate) [u8; ID32_LEN]);

impl Id32 {
    pub(crate) fn as_bytes(&self) -> &[u8; ID32_LEN] {
        &self.0
    }

    /// The canonical 52-character text.
    pub(crate) fn to_text(self) -> String {
        let mut out = String::with_capacity(OID_TEXT_LEN);
        let (mut acc, mut bits) = (0u32, 0u32);
        for byte in self.0 {
            acc = ((acc << 8) | u32::from(byte)) & 0xFFFF;
            bits += 8;
            while bits >= 5 {
                bits -= 5;
                out.push(ALPHABET[((acc >> bits) & 31) as usize] as char);
            }
        }
        if bits > 0 {
            out.push(ALPHABET[((acc << (5 - bits)) & 31) as usize] as char);
        }
        out
    }

    /// Canonical text only: 52 lowercase base32hex characters whose 4 trailing bits are zero.
    pub(crate) fn parse(text: &str) -> Option<Id32> {
        if text.len() != OID_TEXT_LEN {
            return None;
        }
        let mut out = [0u8; ID32_LEN];
        let (mut acc, mut bits, mut at) = (0u32, 0u32, 0usize);
        for b in text.bytes() {
            let value = match b {
                b'0'..=b'9' => b - b'0',
                b'a'..=b'v' => b - b'a' + 10,
                _ => return None,
            };
            acc = ((acc << 5) | u32::from(value)) & 0xFFFF;
            bits += 5;
            if bits >= 8 {
                bits -= 8;
                if at == ID32_LEN {
                    return None;
                }
                out[at] = ((acc >> bits) & 0xFF) as u8;
                at += 1;
            }
        }
        // The 4 bits left over must be zero, so each id has exactly one text.
        if at != ID32_LEN || (acc & ((1 << bits) - 1)) != 0 {
            return None;
        }
        Some(Id32(out))
    }
}

/// SHA-256 of an object's plaintext, the digest the oid MAC covers.
pub(crate) fn plain_digest(plain: &[u8]) -> [u8; 32] {
    let mut out = [0u8; 32];
    out.copy_from_slice(digest::digest(&SHA256, plain).as_ref());
    out
}

/// Incremental form of `oid_of` for a sealer that sees the plaintext in pieces.
pub(crate) struct OidHasher {
    key: hmac::Key,
    kind: u8,
    ctx: Context,
}

impl OidHasher {
    pub(crate) fn new(k_id: &[u8; 32], kind: u8) -> OidHasher {
        OidHasher { key: hmac::Key::new(hmac::HMAC_SHA256, k_id), kind, ctx: Context::new(&SHA256) }
    }

    pub(crate) fn update(&mut self, bytes: &[u8]) {
        self.ctx.update(bytes);
    }

    pub(crate) fn finish(self) -> Id32 {
        let digest = self.ctx.finish();
        oid_from_digest(&self.key, self.kind, digest.as_ref())
    }
}

fn oid_from_digest(key: &hmac::Key, kind: u8, digest: &[u8]) -> Id32 {
    let mut ctx = hmac::Context::with_key(key);
    ctx.update(&[DOMAIN_OID, kind]);
    ctx.update(digest);
    mac_id(ctx.sign().as_ref())
}

fn mac_id(tag: &[u8]) -> Id32 {
    let mut out = [0u8; ID32_LEN];
    out.copy_from_slice(tag);
    Id32(out)
}

/// An object's oid: `HMAC(K_id, 0x01 || kind || SHA-256(plain))`.
pub(crate) fn oid_of(k_id: &[u8; 32], kind: u8, plain: &[u8]) -> Id32 {
    let key = hmac::Key::new(hmac::HMAC_SHA256, k_id);
    oid_from_digest(&key, kind, &plain_digest(plain))
}

fn named_id(k_id: &[u8; 32], domain: u8, id: &Id26) -> Id32 {
    let key = hmac::Key::new(hmac::HMAC_SHA256, k_id);
    let mut ctx = hmac::Context::with_key(&key);
    ctx.update(&[domain]);
    ctx.update(id.as_str().as_bytes());
    mac_id(ctx.sign().as_ref())
}

/// A root's `id32`: `HMAC(K_id, 0x02 || snapId)`. A root renamed to another snapId fails it.
pub(crate) fn root_id32(k_id: &[u8; 32], snap_id: &Id26) -> Id32 {
    named_id(k_id, DOMAIN_ROOT, snap_id)
}

/// An index's `id32`: `HMAC(K_id, 0x03 || packId)`.
pub(crate) fn index_id32(k_id: &[u8; 32], pack_id: &Id26) -> Id32 {
    named_id(k_id, DOMAIN_INDEX, pack_id)
}
