//! S6-AGE: the pure age functions of `gc.rs` and the codec of the record's `gc` map. Plain values
//! and an injected clock; no folder. `cargo test --lib sync_folder::tests_gc` selects them.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::json;

use super::base::{decode_base, BaseFile, BaseState};
use super::gc::{
    give, is_due, may_count, step, take, AgeEntry, Ages, Answer, Candidate, Facts, Sizes, Skip, WalkEnd, ABSENCE_MS, GRACE_MS, SETTLE_MS,
};
use super::tests_session::folder;

const T0: u64 = 1_700_000_000_000;
const DAY: u64 = 24 * 60 * 60 * 1000;
const PACK: &str = "pack:aaaaaaaaaaaaaaaaaaaaaaaaaa";
const HALF: &str = "tmp:0123abcd-bbbbbbbbbbbbbbbbbbbbbbbbbb";
const WHOLE_SIZES: Sizes = [Some(100), Some(50)];
const HALF_SIZES: Sizes = [Some(7), None];

fn facts() -> Facts {
    Facts {
        delete_rules: false,
        candidates: BTreeMap::from([
            (PACK.to_owned(), Candidate { sizes: WHOLE_SIZES, whole: true }),
            (HALF.to_owned(), Candidate { sizes: HALF_SIZES, whole: false }),
        ]),
        newest: Some(T0),
        head_named: true,
        vanished: false,
        root_gone: false,
        end: WalkEnd::Whole,
        unknown: false,
        live_packs: BTreeSet::new(),
    }
}

/// One Sync at `now`: `take`, then `give` under `may_count`.
fn sync(ages: &mut Ages, facts: &Facts, now: u64) -> BTreeSet<String> {
    take(ages, facts, now);
    let answer = may_count(facts, ages.last_count, now);
    give(ages, facts, answer, now)
}

fn keys(items: &[&str]) -> BTreeSet<String> {
    items.iter().map(|key| (*key).to_owned()).collect()
}

/// Ages of both candidates whose finding was made `SETTLE_MS` before `now`.
fn ripe(now: u64) -> Ages {
    let entry = |sizes| AgeEntry { first_seen: now - GRACE_MS - SETTLE_MS, ripe_at: Some(now - SETTLE_MS), sizes };
    Ages {
        entries: BTreeMap::from([(PACK.to_owned(), entry(WHOLE_SIZES)), (HALF.to_owned(), entry(HALF_SIZES))]),
        last_count: Some(now - SETTLE_MS),
    }
}

#[test]
fn s6_age_a_candidate_is_seen_found_and_due_in_three_different_syncs() {
    let facts = facts();
    let mut ages = Ages::default();
    assert_eq!(sync(&mut ages, &facts, T0), keys(&[]));
    assert_eq!(ages.entries[PACK], AgeEntry { first_seen: T0, ripe_at: None, sizes: WHOLE_SIZES });
    assert_eq!(ages.last_count, Some(T0));

    let found = T0 + GRACE_MS;
    assert_eq!(sync(&mut ages, &facts, found - 1), keys(&[]));
    assert_eq!(ages.entries[PACK].ripe_at, None, "one millisecond short of the wait");
    assert_eq!(sync(&mut ages, &facts, found), keys(&[]), "the finding does not complete its own wait");
    assert_eq!(ages.entries[PACK].ripe_at, Some(found));
    assert_eq!(sync(&mut ages, &facts, found + SETTLE_MS - 1), keys(&[]));
    assert_eq!(sync(&mut ages, &facts, found + SETTLE_MS), keys(&[PACK, HALF]));
    assert_eq!(ages.entries[PACK].first_seen, T0);
}

#[test]
fn s6_age_a_gap_makes_the_finding_again_and_keeps_the_first_sight() {
    let facts = facts();
    let now = T0 + 30 * DAY;
    let mut ages = ripe(now);
    ages.last_count = Some(now - ABSENCE_MS);
    assert_eq!(sync(&mut ages, &facts, now), keys(&[PACK, HALF]), "exactly the limit is no gap");

    for last in [Some(now - ABSENCE_MS - 1), Some(now + 1), None] {
        let mut ages = ripe(now);
        let first = ages.entries[PACK].first_seen;
        ages.last_count = last;
        assert_eq!(sync(&mut ages, &facts, now), keys(&[]), "{last:?}");
        assert_eq!(ages.entries[PACK], AgeEntry { first_seen: first, ripe_at: Some(now), sizes: WHOLE_SIZES }, "{last:?}");
    }
}

#[test]
fn s6_age_a_whole_pack_is_first_seen_only_while_everything_in_use_is_named() {
    let mut facts = facts();
    facts.unknown = true;
    let mut ages = Ages::default();
    sync(&mut ages, &facts, T0);
    assert_eq!(ages.entries.keys().collect::<Vec<_>>(), [HALF], "a half file ages whatever cannot be named");
    facts.unknown = false;
    facts.live_packs = keys(&[PACK]);
    let mut ages = Ages::default();
    sync(&mut ages, &facts, T0);
    assert_eq!(ages.entries.keys().collect::<Vec<_>>(), [HALF], "a pack in use gets no age");
}

#[test]
fn s6_age_an_entry_goes_when_its_file_is_no_longer_the_same_unused_candidate() {
    let now = T0 + 30 * DAY;
    let cases: Vec<(&str, Box<dyn Fn(&mut Facts, &mut Ages)>, Vec<&str>)> = vec![
        ("gone, pinned or damaged", Box::new(|facts: &mut Facts, _: &mut Ages| drop(facts.candidates.remove(PACK))), vec![HALF]),
        ("other sizes", Box::new(|facts: &mut Facts, _: &mut Ages| facts.candidates.get_mut(PACK).unwrap().sizes = [Some(101), Some(50)]), vec![HALF]),
        ("in use again", Box::new(|facts: &mut Facts, _: &mut Ages| facts.live_packs = keys(&[PACK])), vec![HALF]),
        ("in use cannot be named", Box::new(|facts: &mut Facts, _: &mut Ages| facts.unknown = true), vec![HALF]),
        ("a read failed", Box::new(|facts: &mut Facts, _: &mut Ages| facts.end = WalkEnd::Io), vec![HALF]),
        ("a file was gone", Box::new(|facts: &mut Facts, _: &mut Ages| facts.end = WalkEnd::Vanished), vec![HALF]),
        ("the page reloaded", Box::new(|facts: &mut Facts, _: &mut Ages| facts.end = WalkEnd::Reload), vec![HALF]),
        ("a root left unread", Box::new(|facts: &mut Facts, _: &mut Ages| facts.root_gone = true), vec![HALF]),
        ("a first sight in the future", Box::new(move |_: &mut Facts, ages: &mut Ages| ages.entries.get_mut(PACK).unwrap().first_seen = now + 1), vec![HALF]),
        ("a finding in the future", Box::new(move |_: &mut Facts, ages: &mut Ages| ages.entries.get_mut(PACK).unwrap().ripe_at = Some(now + 1)), vec![HALF]),
    ];
    for (name, change, left) in cases {
        let mut facts = facts();
        let mut ages = ripe(now);
        change(&mut facts, &mut ages);
        assert!(take(&mut ages, &facts, now), "{name}");
        assert_eq!(ages.entries.keys().map(String::as_str).collect::<Vec<_>>(), left, "{name}");
        assert_eq!(ages.last_count, Some(now - SETTLE_MS), "take never moves lastCount: {name}");
        assert!(!take(&mut ages, &facts, now), "a standing cause takes once: {name}");
    }
}

#[test]
fn s6_age_a_higher_delete_rules_number_takes_every_age_and_the_last_count() {
    let now = T0 + 30 * DAY;
    let mut facts = facts();
    facts.delete_rules = true;
    facts.end = WalkEnd::Io;
    let mut ages = ripe(now);
    assert!(take(&mut ages, &facts, now));
    assert_eq!(ages, Ages::default());
    assert_eq!(may_count(&facts, None, now), Answer::Drop, "judged before the walk's end");
    assert_eq!(give(&mut ages, &facts, Answer::Drop, now), keys(&[]));
    assert_eq!(ages, Ages::default());
}

#[test]
fn s6_age_may_count_names_the_first_reason_and_a_skip_gives_nothing() {
    let now = T0 + 30 * DAY;
    let mut all = facts();
    all.end = WalkEnd::Reload;
    all.vanished = true;
    all.newest = Some(now + 1);
    all.head_named = false;
    let steps: [(Skip, fn(&mut Facts)); 4] = [
        (Skip::Io, |f| f.end = WalkEnd::Vanished),
        (Skip::Vanished, |f| {
            f.end = WalkEnd::Whole;
            f.vanished = false;
        }),
        (Skip::Clock, |f| f.newest = None),
        (Skip::NoHead, |f| f.head_named = true),
    ];
    for (skip, fix) in steps {
        assert_eq!(may_count(&all, Some(now), now), Answer::Skip(skip));
        let mut ages = ripe(now);
        let before = ages.clone();
        assert_eq!(give(&mut ages, &all, Answer::Skip(skip), now), keys(&[]), "{skip:?}");
        assert_eq!(ages, before, "{skip:?}");
        fix(&mut all);
    }
    assert_eq!(may_count(&all, Some(now), now), Answer::Count { known: true, gap: false });
    all.end = WalkEnd::Io;
    assert_eq!(may_count(&all, Some(now), now), Answer::Skip(Skip::Io));
}

#[test]
fn s6_age_step_writes_a_loss_and_a_failed_write_empties_due() {
    let now = T0 + 30 * DAY;
    let facts = facts();
    let mut ages = ripe(now);
    let mut due = keys(&[PACK, HALF]);
    let (answer, failed) = step(&mut ages, &mut due, &facts, now, |_| panic!("nothing went, so nothing is written"));
    assert_eq!((answer, failed), (Answer::Count { known: true, gap: false }, false));
    assert_eq!(due, keys(&[PACK, HALF]));

    let mut used = facts.clone();
    used.live_packs = keys(&[PACK]);
    for write_succeeds in [true, false] {
        let mut ages = ripe(now);
        let mut due = keys(&[PACK, HALF]);
        let mut written = None;
        let (_, failed) = step(&mut ages, &mut due, &used, now, |lost| {
            written = Some(lost.clone());
            write_succeeds
        });
        assert_eq!(failed, !write_succeeds);
        assert_eq!(written.expect("a loss is written").entries.keys().collect::<Vec<_>>(), [HALF]);
        assert_eq!(due, if write_succeeds { keys(&[HALF]) } else { keys(&[]) });
    }
}

#[test]
fn s6_age_is_due_needs_the_same_sizes_and_a_finding_that_has_settled() {
    let now = T0 + 30 * DAY;
    let entry = ripe(now).entries[PACK];
    assert!(is_due(&entry, WHOLE_SIZES, now));
    assert!(!is_due(&entry, [Some(101), Some(50)], now));
    assert!(!is_due(&entry, WHOLE_SIZES, now - 1), "not settled");
    assert!(!is_due(&AgeEntry { ripe_at: None, ..entry }, WHOLE_SIZES, now), "firstSeen alone is no finding");
    assert!(!is_due(&AgeEntry { first_seen: now + 1, ..entry }, WHOLE_SIZES, now));
}

#[test]
fn s6_age_the_gc_map_round_trips_beside_a_record_and_drops_what_it_cannot_read() {
    let ages = ripe(T0 + 30 * DAY);
    let mut file = BaseFile::fresh(&folder());
    file.gc = ages.to_map();
    let bytes = serde_json::to_vec(&file).unwrap();
    let BaseState::Ok(back) = decode_base(&bytes, &folder()) else {
        panic!("a record with ages decodes");
    };
    assert_eq!(back.gc, file.gc, "the map is free to an earlier build and written back as it was");
    assert_eq!(Ages::from_map(&back.gc), ages);

    let mut map = ages.to_map();
    for (key, value) in [
        ("tmp:noSizes", json!({ "firstSeen": 1 })),
        ("tmp:shortSizes", json!({ "firstSeen": 1, "sizes": [1] })),
        ("tmp:textTime", json!({ "firstSeen": "1", "sizes": [1, null] })),
        ("tmp:textRipe", json!({ "firstSeen": 1, "ripeAt": "2", "sizes": [1, null] })),
        ("tmp:extra", json!({ "firstSeen": 1, "sizes": [1, null], "other": 1 })),
        ("noColon", json!({ "firstSeen": 1, "sizes": [1, null] })),
    ] {
        map.insert(key.to_owned(), value);
    }
    assert_eq!(Ages::from_map(&map), ages);
    map.insert("lastCount".to_owned(), json!("yesterday"));
    assert_eq!(Ages::from_map(&map).last_count, None);
}
