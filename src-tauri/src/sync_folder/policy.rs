//! The writer policy of the sync folder (#410): which objects share a pack. It is a
//! writer choice, never part of the format: a pack of one object is always legal and a
//! reader accepts any grouping.
//!
//! - Classes by object kind: leaf (1), tree (2, 6, 7), asset (3, 4) and side (5). Classes
//!   never share a pack.
//! - Targets: 16 MiB for leaf and tree packs, 64 MiB for side and asset packs. An object
//!   above its target gets a pack of its own.
//! - No pack exceeds 2 GiB, and none holds more entries than an index can list.
//! - Packs come out leaf, side, asset, then tree, so a tree pack is never published before
//!   what it refers to.

// The first non-test caller is a later stage.
#![cfg_attr(not(test), allow(dead_code))]

use super::pack::MAX_ENTRIES;

const MIB: u64 = 1 << 20;
/// The largest pack a writer produces; a margin under FAT32's file limit.
pub(crate) const PACK_CAP: u64 = 1 << 31;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum PackClass {
    Leaf,
    Side,
    Asset,
    Tree,
}

impl PackClass {
    /// The order packs are published in.
    const ORDER: [PackClass; 4] = [PackClass::Leaf, PackClass::Side, PackClass::Asset, PackClass::Tree];

    pub(crate) fn of_kind(kind: u8) -> Option<PackClass> {
        match kind {
            1 => Some(PackClass::Leaf),
            2 | 6 | 7 => Some(PackClass::Tree),
            3 | 4 => Some(PackClass::Asset),
            5 => Some(PackClass::Side),
            _ => None,
        }
    }

    pub(crate) fn target(self) -> u64 {
        match self {
            PackClass::Leaf | PackClass::Tree => 16 * MIB,
            PackClass::Side | PackClass::Asset => 64 * MIB,
        }
    }
}

/// One object to place: its kind and its sealed length in a pack.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Item {
    pub(crate) kind: u8,
    pub(crate) len: u64,
}

/// One pack to write: the positions of its items in the input, in input order.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct PackPlan {
    pub(crate) class: PackClass,
    pub(crate) items: Vec<usize>,
    pub(crate) bytes: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum PlanErr {
    /// The item at this position has no pack class.
    Kind(usize),
    /// The item at this position cannot fit any pack.
    TooLarge(usize),
}

fn empty(class: PackClass) -> PackPlan {
    PackPlan { class, items: Vec::new(), bytes: 0 }
}

/// Groups `items` into packs. Within a class the input order is kept.
pub(crate) fn plan(items: &[Item]) -> Result<Vec<PackPlan>, PlanErr> {
    let mut classes = Vec::with_capacity(items.len());
    for (at, item) in items.iter().enumerate() {
        let class = PackClass::of_kind(item.kind).ok_or(PlanErr::Kind(at))?;
        if item.len > PACK_CAP {
            return Err(PlanErr::TooLarge(at));
        }
        classes.push(class);
    }
    let mut packs = Vec::new();
    for class in PackClass::ORDER {
        let target = class.target();
        let mut open = empty(class);
        for (at, item) in items.iter().enumerate() {
            if classes[at] != class {
                continue;
            }
            // An object above target never fits beside another, and nothing fits beside it.
            if !open.items.is_empty() && (open.bytes + item.len > target || open.items.len() >= MAX_ENTRIES) {
                packs.push(std::mem::replace(&mut open, empty(class)));
            }
            open.items.push(at);
            open.bytes += item.len;
        }
        if !open.items.is_empty() {
            packs.push(open);
        }
    }
    Ok(packs)
}
