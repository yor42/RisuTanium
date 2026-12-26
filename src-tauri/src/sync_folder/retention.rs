//! Which roots the sweep lets go (#410). A pure function over plain facts: no view, sink, session
//! or record type goes in, and nothing is unlinked here.
//!
//! Kept, whatever else holds: the head (the root this run published), the two newest present
//! ancestors of its lineage, every tip (a readable root that no other one names as an ancestor or
//! as superseded), and every root the record's pending or its choice names. Of the others, a
//! readable root goes when the head's lineage names it, or when a present root W names it as
//! superseded, no present root supersedes W, and W is the head or everything W names is there.

use std::collections::BTreeSet;

/// One present root.
#[derive(Clone, Debug, Default)]
pub(super) struct RootFact {
    pub(super) snap: String,
    /// Authenticated, and a body the page accepts.
    pub(super) ok: bool,
    /// The walk named everything in use, and nothing this root names is missing.
    pub(super) complete: bool,
    pub(super) lineage: Vec<String>,
    pub(super) supersedes: Vec<String>,
}

#[derive(Clone, Debug, Default)]
pub(super) struct Retention {
    pub(super) newer: bool,
    pub(super) set_up_twice: bool,
    pub(super) delete_rules: bool,
    /// A read of the walk failed. The caller judges a failed record write before it plans.
    pub(super) io: bool,
    pub(super) blocked: bool,
    pub(super) vanished: bool,
    pub(super) roots: Vec<RootFact>,
    pub(super) head: String,
    /// The roots the record's pending and its choice name.
    pub(super) recorded: BTreeSet<String>,
}

/// The snapIds to delete, or the reason why none may go. There is no clock stop: retention needs
/// no age, and it is what lets a root with a wrong time leave.
pub(super) fn plan(facts: &Retention) -> Result<BTreeSet<String>, &'static str> {
    let stops = [
        (facts.newer, "newer"),
        (facts.set_up_twice, "set-up-twice"),
        (facts.delete_rules, "delete-rules"),
        (facts.io, "io"),
        (facts.blocked, "blocked"),
        (facts.vanished, "vanished"),
        (facts.roots.iter().any(|root| !root.ok), "damaged-root"),
    ];
    if let Some((_, stop)) = stops.iter().find(|(holds, _)| *holds) {
        return Err(*stop);
    }
    let present = |snap: &str| facts.roots.iter().any(|root| root.snap == snap);
    let Some(head) = facts.roots.iter().find(|root| root.snap == facts.head) else {
        return Err("no-head");
    };

    let named_by_another = |snap: &str| {
        facts
            .roots
            .iter()
            .any(|other| other.snap != snap && other.lineage.iter().chain(&other.supersedes).any(|id| id == snap))
    };
    let superseded = |snap: &str| {
        facts.roots.iter().any(|other| other.snap != snap && other.supersedes.iter().any(|id| id == snap))
    };

    let mut kept: BTreeSet<&str> = facts.recorded.iter().map(String::as_str).collect();
    kept.insert(head.snap.as_str());
    // Absent ancestors do not count towards the two.
    kept.extend(head.lineage.iter().map(String::as_str).filter(|snap| present(snap) && *snap != head.snap).take(2));
    kept.extend(facts.roots.iter().map(|root| root.snap.as_str()).filter(|snap| !named_by_another(snap)));

    let trusted: Vec<&RootFact> = facts
        .roots
        .iter()
        .filter(|w| !superseded(&w.snap) && (w.snap == head.snap || w.complete))
        .collect();
    Ok(facts
        .roots
        .iter()
        .map(|root| root.snap.as_str())
        .filter(|snap| !kept.contains(snap))
        .filter(|snap| {
            head.lineage.iter().any(|id| id == snap)
                || trusted.iter().any(|w| w.snap != *snap && w.supersedes.iter().any(|id| id == snap))
        })
        .map(str::to_owned)
        .collect())
}
