//! S3-POLICY: the pure writer planner. `cargo test --lib sync_folder::tests_policy`.

use super::pack::MAX_ENTRIES;
use super::policy::{plan, Item, PackClass, PlanErr, PACK_CAP};

const MIB: u64 = 1 << 20;

fn item(kind: u8, len: u64) -> Item {
    Item { kind, len }
}

#[test]
fn kinds_map_to_their_classes() {
    assert_eq!(PackClass::of_kind(1), Some(PackClass::Leaf));
    for kind in [2, 6, 7] {
        assert_eq!(PackClass::of_kind(kind), Some(PackClass::Tree));
    }
    for kind in [3, 4] {
        assert_eq!(PackClass::of_kind(kind), Some(PackClass::Asset));
    }
    assert_eq!(PackClass::of_kind(5), Some(PackClass::Side));
    for kind in [0, 8, 9, 10, 11] {
        assert_eq!(PackClass::of_kind(kind), None);
    }
    assert_eq!(PackClass::Leaf.target(), 16 * MIB);
    assert_eq!(PackClass::Tree.target(), 16 * MIB);
    assert_eq!(PackClass::Side.target(), 64 * MIB);
    assert_eq!(PackClass::Asset.target(), 64 * MIB);
}

#[test]
fn an_object_above_target_becomes_a_pack_of_one() {
    let items = [item(1, 4 * MIB), item(1, 17 * MIB), item(1, 4 * MIB)];
    let packs = plan(&items).unwrap();
    let shapes: Vec<Vec<usize>> = packs.iter().map(|p| p.items.clone()).collect();
    assert_eq!(shapes, vec![vec![0], vec![1], vec![2]]);
    // A pack still under target does not take an object that carries it over.
    let packs = plan(&[item(3, 10 * MIB), item(3, 70 * MIB)]).unwrap();
    let shapes: Vec<Vec<usize>> = packs.iter().map(|p| p.items.clone()).collect();
    assert_eq!(shapes, vec![vec![0], vec![1]]);
}

#[test]
fn an_object_at_target_may_still_share_a_pack_with_nothing_else_past_target() {
    let packs = plan(&[item(1, 16 * MIB), item(1, 1)]).unwrap();
    let shapes: Vec<Vec<usize>> = packs.iter().map(|p| p.items.clone()).collect();
    assert_eq!(shapes, vec![vec![0], vec![1]]);
    let packs = plan(&[item(1, 8 * MIB), item(1, 8 * MIB)]).unwrap();
    assert_eq!(packs.len(), 1);
    assert_eq!(packs[0].bytes, 16 * MIB);
}

#[test]
fn classes_never_share_a_pack_and_come_out_leaf_side_asset_tree() {
    let items = [item(2, 10), item(3, 10), item(5, 10), item(1, 10), item(6, 10), item(4, 10), item(7, 10)];
    let packs = plan(&items).unwrap();
    let got: Vec<(PackClass, Vec<usize>)> = packs.iter().map(|p| (p.class, p.items.clone())).collect();
    assert_eq!(
        got,
        vec![
            (PackClass::Leaf, vec![3]),
            (PackClass::Side, vec![2]),
            (PackClass::Asset, vec![1, 5]),
            (PackClass::Tree, vec![0, 4, 6]),
        ]
    );
}

#[test]
fn a_full_pack_closes_and_the_next_object_opens_a_new_one() {
    let items: Vec<Item> = (0..5).map(|_| item(3, 30 * MIB)).collect();
    let packs = plan(&items).unwrap();
    let shapes: Vec<Vec<usize>> = packs.iter().map(|p| p.items.clone()).collect();
    assert_eq!(shapes, vec![vec![0, 1], vec![2, 3], vec![4]]);
    assert!(packs.iter().all(|p| p.bytes <= 64 * MIB));
}

#[test]
fn an_unknown_kind_and_an_object_beyond_the_cap_are_refused() {
    assert_eq!(plan(&[item(1, 1), item(9, 1)]), Err(PlanErr::Kind(1)));
    assert_eq!(plan(&[item(1, 1), item(3, PACK_CAP + 1)]), Err(PlanErr::TooLarge(1)));
    let packs = plan(&[item(3, PACK_CAP)]).unwrap();
    assert_eq!(packs.len(), 1);
}

#[test]
fn a_pack_never_holds_more_entries_than_an_index_lists() {
    let items: Vec<Item> = (0..MAX_ENTRIES + 1).map(|_| item(1, 1)).collect();
    let packs = plan(&items).unwrap();
    assert_eq!(packs.len(), 2);
    assert_eq!(packs[0].items.len(), MAX_ENTRIES);
    assert_eq!(packs[1].items.len(), 1);
}

#[test]
fn nothing_is_dropped_or_repeated() {
    let items: Vec<Item> = (0..40).map(|n| item([1u8, 2, 3, 5, 6][n % 5], (n as u64 % 7 + 1) * 5 * MIB)).collect();
    let packs = plan(&items).unwrap();
    let mut seen: Vec<usize> = packs.iter().flat_map(|p| p.items.clone()).collect();
    seen.sort_unstable();
    assert_eq!(seen, (0..40).collect::<Vec<_>>());
}
