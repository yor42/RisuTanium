//! S6-RET: the pure retention planner over root lists. No folder.
//! `cargo test --lib sync_folder::tests_retention` selects them.

use std::collections::BTreeSet;

use super::retention::{plan, Retention, RootFact};

fn root(snap: &str, lineage: &[&str], supersedes: &[&str]) -> RootFact {
    let owned = |ids: &[&str]| ids.iter().map(|id| (*id).to_owned()).collect();
    RootFact { snap: snap.to_owned(), ok: true, complete: true, lineage: owned(lineage), supersedes: owned(supersedes) }
}

fn folder(head: &str, roots: Vec<RootFact>) -> Retention {
    Retention { head: head.to_owned(), roots, ..Retention::default() }
}

fn gone(facts: &Retention) -> Vec<String> {
    plan(facts).expect("a plan").into_iter().collect()
}

/// `e` is the head of a straight history of five.
fn history() -> Vec<RootFact> {
    vec![
        root("a", &[], &[]),
        root("b", &["a"], &[]),
        root("c", &["b", "a"], &[]),
        root("d", &["c", "b", "a"], &[]),
        root("e", &["d", "c", "b", "a"], &[]),
    ]
}

#[test]
fn s6_ret_the_head_and_its_two_newest_present_ancestors_stay() {
    assert_eq!(gone(&folder("e", history())), ["a", "b"]);
    // `d` is absent: the two ancestors are the next present ones, not the first two names.
    let mut roots = history();
    roots.remove(3);
    assert_eq!(gone(&folder("e", roots)), ["a"]);
}

#[test]
fn s6_ret_a_tip_stays_with_what_it_needs_and_a_superseded_loser_goes() {
    let mut roots = history();
    roots.push(root("t", &["a"], &[]));
    assert_eq!(gone(&folder("e", roots)), ["a", "b"], "the tip t is kept");

    // The head supersedes the loser t.
    let mut roots = history();
    roots.push(root("t", &["a"], &[]));
    roots[4].supersedes = vec!["t".to_owned()];
    assert_eq!(gone(&folder("e", roots)), ["a", "b", "t"]);
}

#[test]
fn s6_ret_a_superseder_that_is_not_the_head_has_to_be_complete() {
    let build = |complete: bool| {
        let mut w = root("w", &[], &["t"]);
        w.complete = complete;
        folder("e", vec![root("t", &[], &[]), w, root("e", &[], &[])])
    };
    assert_eq!(gone(&build(true)), ["t"]);
    // An absent tree object and an absent asset both leave W incomplete: the loser stays.
    assert_eq!(gone(&build(false)), Vec::<String>::new());
    // The head needs not be complete to supersede.
    let mut head = root("e", &[], &["t"]);
    head.complete = false;
    assert_eq!(gone(&folder("e", vec![root("t", &[], &[]), head])), ["t"]);
}

#[test]
fn s6_ret_a_superseder_that_is_superseded_itself_takes_nothing_with_it() {
    let roots = vec![root("t", &[], &[]), root("w", &[], &["t"]), root("v", &[], &["w"]), root("e", &[], &[])];
    // `v` is complete and unsuperseded, so `w` goes; `t` is only named by the superseded `w`.
    assert_eq!(gone(&folder("e", roots)), ["w"]);
}

#[test]
fn s6_ret_a_root_the_record_names_stays() {
    let mut facts = folder("e", history());
    facts.recorded = BTreeSet::from(["a".to_owned()]);
    assert_eq!(gone(&facts), ["b"]);
}

#[test]
fn s6_ret_each_stop_answers_its_name_and_deletes_nothing() {
    let rows: [(&str, fn(&mut Retention)); 8] = [
        ("newer", |f| f.newer = true),
        ("set-up-twice", |f| f.set_up_twice = true),
        ("delete-rules", |f| f.delete_rules = true),
        ("io", |f| f.io = true),
        ("blocked", |f| f.blocked = true),
        ("vanished", |f| f.vanished = true),
        ("damaged-root", |f| f.roots[0].ok = false),
        ("no-head", |f| f.head = "absent".to_owned()),
    ];
    for (stop, change) in rows {
        let mut facts = folder("e", history());
        change(&mut facts);
        assert_eq!(plan(&facts), Err(stop), "{stop}");
    }
}
