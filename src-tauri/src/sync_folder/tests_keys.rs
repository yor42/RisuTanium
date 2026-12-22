//! S2-WIPE, the Rust half: the key holder is zero after `clear`, after a replace and (by
//! the `Zeroizing` field) on drop, and a raw body of the wrong length is a static code.
//! `cargo test --lib sync_folder::tests_keys` selects them. Synthetic data only.

use super::keys::{KeyBodyError, SyncKeys, KEY_LEN, RAW_KEYS_LEN};

fn body(seed: u8) -> Vec<u8> {
    (0..RAW_KEYS_LEN).map(|i| seed.wrapping_add(i as u8) | 1).collect()
}

#[test]
fn s2_wipe_from_raw_takes_64_bytes_and_wipes_the_callers_copy() {
    let mut raw = body(5);
    let want = raw.clone();
    let keys = SyncKeys::from_raw(&mut raw).expect("64 bytes");
    assert!(raw.iter().all(|b| *b == 0), "the crossing buffer is wiped");
    assert_eq!(keys.id().unwrap()[..], want[..KEY_LEN]);
    assert_eq!(keys.enc().unwrap()[..], want[KEY_LEN..]);
}

#[test]
fn s2_wipe_a_wrong_length_is_a_static_code_and_still_wipes_the_buffer() {
    for len in [0usize, 63, 65, 128] {
        let mut raw = vec![7u8; len];
        let result = SyncKeys::from_raw(&mut raw);
        assert!(matches!(result, Err(KeyBodyError)), "{len} bytes");
        assert!(raw.iter().all(|b| *b == 0), "{len} bytes: the buffer is wiped");
    }
    assert_eq!(format!("{:?}", KeyBodyError), "bad-key-body");
}

#[test]
fn s2_wipe_clear_zeroes_the_held_bytes_in_place() {
    let mut raw = body(9);
    let mut keys = SyncKeys::from_raw(&mut raw).unwrap();
    assert_ne!(keys.probe(), [0u8; RAW_KEYS_LEN]);
    keys.clear();
    assert_eq!(keys.probe(), [0u8; RAW_KEYS_LEN], "the allocation itself is zero");
    assert!(!keys.is_live());
    assert!(keys.id().is_none() && keys.enc().is_none());
}

#[test]
fn s2_wipe_a_refused_replace_keeps_the_old_keys_and_an_accepted_one_holds_the_new() {
    let mut raw = body(3);
    let mut keys = SyncKeys::from_raw(&mut raw).unwrap();
    // A refused replacement still leaves the old keys intact and live.
    let before = keys.probe();
    assert!(keys.replace_from(&[1u8; 10]).is_err());
    assert_eq!(keys.probe(), before);
    assert!(keys.is_live());
    let fresh = body(100);
    keys.replace_from(&fresh).unwrap();
    assert_eq!(keys.probe()[..], fresh[..]);
}
