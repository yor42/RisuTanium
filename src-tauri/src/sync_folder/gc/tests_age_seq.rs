//! S6-AGE-SEQ: the shipped `take`, `may_count`, `give`, `is_due` and `step` over every reachable
//! sequence of events of one PC and one whole pack `P`. The other PCs and the sync app are an
//! adversary that changes what this PC's copy of the folder shows, ends walks early, kills the
//! process, discards a session and fails record writes. Time is in whole days.
//!
//! The checker keeps its own memory of what each view showed and when a Sync could count. It is
//! computed from the events, never from an answer of the code under test, and at every delete and
//! every clean-up offer it judges:
//!
//! 1. **Recent use** (`Spec::Recent`): no view showed `P` in use, possibly in use or with other
//!    sizes during the last 8 days (7 days and 24 hours), and a Sync that could count ran at most
//!    8 days before this session.
//! 2. **Finding** (`Spec::Finding`): a counting Sync 1 to 8 days before this session found `P`
//!    unused for 7 days, and every view since the first Sync of that run showed it unused.
//! 3. **This Sync** (`own`): for a delete by the sweep, this session's own first walk was whole,
//!    over a current folder, at a time not before the newest sync.
//!
//! The driver stands for the callers of the pure functions. Its switches break one caller rule
//! each, and the checker must then find a violation; the shipped callers are bound by their own
//! folder tests. The pure functions are pure, so their answers are cached per input.

use std::collections::{BTreeMap, BTreeSet};

use super::{give, is_due, may_count, step, AgeEntry, Ages, Answer, Candidate, Facts, Sizes, WalkEnd};

const DAY: u64 = 24 * 60 * 60 * 1000;
const NOW: u64 = 1000 * DAY;
const KEY: &str = "pack:P";

// Foreign roots as this PC's copy of the folder shows them.
const NONE: u8 = 0;
/// Names P through a readable tree.
const U: u8 = 1;
/// Its time is ahead of this PC's clock and it does not name P.
const C: u8 = 2;
/// Both.
const UC: u8 = 3;
/// A higher delete-rules number: it may need P invisibly.
const H: u8 = 4;
/// Its tree pack is absent, and P is below it.
const T: u8 = 5;
/// `T` with a time ahead.
const TC: u8 = 6;
const ALL: [u8; 6] = [U, C, UC, H, T, TC];

/// How a walk ended: whole, early after it read the trees, or early before any.
const WHOLE: u8 = 0;
const BEFORE: u8 = 2;
const FAULTS: [u8; 3] = [WHOLE, 1, BEFORE];
/// No walk at all: a later view that lists a root nobody has read.
const LISTED: u8 = 3;

/// Which views the checker counts as having shown P in use or possibly in use.
const PARTIAL: u8 = 1;
const CLEAN: u8 = 2;
const NOWALK: u8 = 4;
const EARLY: u8 = 8;

fn names_p(k: u8) -> bool {
    k == U || k == UC
}
fn tree_gone(k: u8) -> bool {
    k == T || k == TC
}
fn ahead(k: u8) -> bool {
    k == C || k == UC || k == TC
}

macro_rules! state {
    ($($field:ident : $bits:expr),*) => {
        /// The whole world. `me`, `mlc`, `mz` are the ages in memory, `de`, `dlc`, `dz` those on
        /// disk, as codes (an entry is `1 + 3 * days since firstSeen (0..7) + ripe` with ripe
        /// none, today or a day or more ago; a `lastCount` is `1 + days (0..9)`; 0 is absent).
        /// `cov` says that a whole walk of this session read the root that is there.
        /// `gz`, `gyl`, `gyo`, `gu`, `gl`, `gr`, `gsz` and `gok` are the checker's memory.
        #[derive(Clone, Copy, Default)]
        struct S {
            $($field: u8),*
        }
        impl S {
            fn pack(&self) -> u64 {
                let mut out = 0u64;
                let mut at = 0u32;
                $(out |= u64::from(self.$field) << at; at += $bits;)*
                debug_assert!(at <= 63);
                out
            }
            fn unpack(packed: u64) -> S {
                let mut at = 0u32;
                let mut s = S::default();
                $(s.$field = ((packed >> at) & ((1u64 << $bits) - 1)) as u8; at += $bits;)*
                let _ = at;
                s
            }
        }
    };
}

state!(head: 1, r: 3, a: 1, p: 1, de: 5, dlc: 4, dz: 1, ph: 3, me: 5, mlc: 4, mz: 1, dirty: 1, due: 1, owed: 1,
    gok: 1, waited: 1, gz: 4, gyl: 4, gyo: 4, gu: 4, gl: 4, gr: 1, sz: 1, gsz: 1, fl: 1, cov: 1);

fn sizes(bit: u8) -> Sizes {
    [Some(100 + u64::from(bit)), Some(50)]
}

fn entry_code(entry: Option<&AgeEntry>) -> u8 {
    let Some(entry) = entry else {
        return 0;
    };
    let first = ((NOW - entry.first_seen) / DAY).min(7) as u8;
    let ripe = match entry.ripe_at {
        None => 0,
        Some(at) if at == NOW => 1,
        Some(_) => 2,
    };
    1 + first * 3 + ripe
}

fn entry_of(code: u8, bit: u8) -> Option<AgeEntry> {
    if code == 0 {
        return None;
    }
    let (first, ripe) = ((code - 1) / 3, (code - 1) % 3);
    let ripe_at = match ripe {
        0 => None,
        1 => Some(NOW),
        _ => Some(NOW - DAY),
    };
    Some(AgeEntry { first_seen: NOW - u64::from(first) * DAY, ripe_at, sizes: sizes(bit) })
}

fn last_code(last: Option<u64>) -> u8 {
    last.map_or(0, |at| 1 + ((NOW - at) / DAY).min(9) as u8)
}

fn last_of(code: u8) -> Option<u64> {
    (code != 0).then(|| NOW - u64::from(code - 1) * DAY)
}

fn ages_of(me: u8, mlc: u8, mz: u8) -> Ages {
    let entries = entry_of(me, mz).map(|entry| (KEY.to_owned(), entry)).into_iter().collect::<BTreeMap<_, _>>();
    Ages { entries, last_count: last_of(mlc) }
}

/// `(me, mlc, mz)` of the ages.
fn codes_of(ages: &Ages) -> (u8, u8, u8) {
    let entry = ages.entries.get(KEY);
    let bit = entry.map_or(0, |e| u8::from(e.sizes == sizes(1)));
    (entry_code(entry), last_code(ages.last_count), bit)
}

fn facts_of(r: u8, head: u8, sz: u8, fault: u8) -> Facts {
    Facts {
        delete_rules: r == H,
        candidates: BTreeMap::from([(KEY.to_owned(), Candidate { sizes: sizes(sz), whole: true })]),
        newest: (r != NONE).then(|| if ahead(r) { NOW + DAY } else { NOW - DAY }),
        head_named: head == 1,
        vanished: false,
        root_gone: false,
        end: if matches!(fault, WHOLE | LISTED) { WalkEnd::Whole } else { WalkEnd::Io },
        unknown: tree_gone(r) || fault == LISTED,
        live_packs: if !matches!(fault, BEFORE | LISTED) && names_p(r) { BTreeSet::from([KEY.to_owned()]) } else { BTreeSet::new() },
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Spec {
    Finding,
    Recent,
}

/// The view that does not take, for the driver switches.
#[derive(Clone, Copy, PartialEq, Eq)]
enum NoTake {
    Never,
    Check,
    Clean,
    View1,
    View2,
    /// A view after the first one that no walk follows.
    Later,
}

#[derive(Clone, Copy)]
struct Run {
    kinds: &'static [u8],
    faults: &'static [u8],
    level: u8,
    spec: Spec,
    own: bool,
    /// Roots may leave the folder other than by this PC's retention.
    leave: bool,
    /// Keep mine only over a root that was there at `recover`.
    strict_keep: bool,
    /// The number of record writes that may fail: none, one, or any.
    wfail: u8,
    size: bool,
    kill: bool,
    discard: bool,
    clean: bool,
    check: bool,
    skip_take: NoTake,
    /// After a failed loss write the sweep and the clean-up unlink nothing more.
    stop_owed: bool,
    /// A failed write clears the dirty mark.
    clears_mark: bool,
    /// Every view waits for `may_count` before it takes.
    take_waits: bool,
}

const ONE_FAIL: u8 = 1;
const ANY_FAIL: u8 = 2;

/// Run (i): one root of all six kinds, every event but failing writes and changing sizes. Every
/// view counts: whole walks, walks that ended early before or after the trees, clean-up, Check and
/// the later views without a walk.
const BASE: Run = Run {
    kinds: &ALL,
    faults: &FAULTS,
    level: PARTIAL | CLEAN | NOWALK | EARLY,
    spec: Spec::Finding,
    own: true,
    leave: true,
    strict_keep: true,
    wfail: 0,
    size: false,
    kill: true,
    discard: true,
    clean: true,
    check: true,
    skip_take: NoTake::Never,
    stop_owed: true,
    clears_mark: false,
    take_waits: false,
};

/// Run (iii): two PCs. A root leaves only through this PC's own retention, Keep mine also works
/// over a root that came after `recover` and any write may fail.
const TWO: Run = Run { leave: false, strict_keep: false, wfail: ANY_FAIL, spec: Spec::Recent, ..BASE };

/// Run (v): as (i), at most one failing write, no kill and no `discard`.
const ONCE: Run = Run { wfail: ONE_FAIL, kill: false, discard: false, ..BASE };

/// What a view that takes did to the ages.
#[derive(Clone, Copy)]
struct Stepped {
    me: u8,
    mlc: u8,
    mz: u8,
    wrote: bool,
    failed: bool,
    due_kept: bool,
    answer: Answer,
}

#[derive(Clone, Copy)]
struct Given {
    me: u8,
    mlc: u8,
    mz: u8,
    due: bool,
}

struct Rules {
    facts: Vec<Facts>,
    steps: Vec<Option<Stepped>>,
    gives: Vec<Option<Given>>,
}

fn key_of(s: &S, fault: u8) -> usize {
    let mut at = 0usize;
    for (value, range) in [(s.me, 25), (s.mlc, 11), (s.mz, 2), (s.r, 7), (s.head, 2), (s.sz, 2), (fault, 4)] {
        at = at * range + usize::from(value);
    }
    at
}

impl Rules {
    fn new() -> Rules {
        let mut facts = Vec::new();
        for r in 0..7 {
            for head in 0..2 {
                for sz in 0..2 {
                    for fault in 0..4 {
                        facts.push(facts_of(r, head, sz, fault));
                    }
                }
            }
        }
        let keys = 25 * 11 * 2 * 7 * 2 * 2 * 4;
        Rules { facts, steps: vec![None; keys * 2], gives: vec![None; keys] }
    }

    fn facts(&self, s: &S, fault: u8) -> &Facts {
        &self.facts[((usize::from(s.r) * 2 + usize::from(s.head)) * 2 + usize::from(s.sz)) * 4 + usize::from(fault)]
    }

    fn step(&mut self, s: &S, fault: u8, fail: bool) -> Stepped {
        let at = key_of(s, fault) * 2 + usize::from(fail);
        if let Some(done) = self.steps[at] {
            return done;
        }
        let mut ages = ages_of(s.me, s.mlc, s.mz);
        let mut due = BTreeSet::from([KEY.to_owned()]);
        let mut wrote = false;
        let (answer, failed) = step(&mut ages, &mut due, self.facts(s, fault), NOW, |_| {
            wrote = true;
            !fail
        });
        let (me, mlc, mz) = codes_of(&ages);
        let done = Stepped { me, mlc, mz, wrote, failed, due_kept: !due.is_empty(), answer };
        self.steps[at] = Some(done);
        done
    }

    fn give(&mut self, s: &S, fault: u8, answer: Answer) -> Given {
        let at = key_of(s, fault);
        if let Some(done) = self.gives[at] {
            return done;
        }
        let mut ages = ages_of(s.me, s.mlc, s.mz);
        let due = give(&mut ages, self.facts(s, fault), answer, NOW);
        let (me, mlc, mz) = codes_of(&ages);
        let done = Given { me, mlc, mz, due: due.contains(KEY) };
        self.gives[at] = Some(done);
        done
    }
}

fn older(code: u8, days: u8, cap: u8) -> u8 {
    if code == 0 {
        0
    } else {
        1 + cap.min(code - 1 + days)
    }
}

fn advance(s: &mut S, days: u8) {
    let age = |code: u8| {
        if code == 0 {
            return 0;
        }
        let (first, ripe) = ((code - 1) / 3, (code - 1) % 3);
        1 + (first + days).min(7) * 3 + if ripe == 0 { 0 } else { 2 }
    };
    s.de = age(s.de);
    s.dlc = older(s.dlc, days, 9);
    if s.ph != 0 {
        s.me = age(s.me);
        s.mlc = older(s.mlc, days, 9);
    }
    s.gz = older(s.gz, days, 7);
    s.gu = older(s.gu, days, 8);
    s.gl = older(s.gl, days, 9);
    if s.gyl != 0 {
        s.gyl = older(s.gyl, days, 9);
        s.gyo = s.gyl;
    }
}

fn saw_use(s: &mut S, run: &Run) {
    if run.spec == Spec::Finding {
        s.gz = 0;
        s.gyl = 0;
        s.gyo = 0;
        if s.ph != 0 {
            s.gok = 0;
        }
    } else {
        s.gu = 1;
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Look {
    Walk,
    Clean,
    NoWalk,
}

/// The checker's own reading of a view.
fn checker_sees(s: &mut S, look: Look, fault: u8, run: &Run) {
    if s.gsz != s.sz && look != Look::NoWalk {
        s.gsz = s.sz;
        saw_use(s, run);
    }
    let k = s.r;
    if k == NONE {
        return;
    }
    let shows = fault != BEFORE && (names_p(k) || tree_gone(k));
    let used = if look == Look::NoWalk {
        run.level & NOWALK != 0 && k != C
    } else if look == Look::Clean && run.level & CLEAN == 0 {
        false
    } else if k == H {
        true
    } else if fault == WHOLE {
        k != C
    } else if shows {
        run.level & PARTIAL != 0 && k != C
    } else {
        run.level & EARLY != 0 && k != C
    };
    if used {
        saw_use(s, run);
    }
}

fn start_ok(s: &S, run: &Run) -> u8 {
    let last = if run.spec == Spec::Finding { s.gyo } else { s.gl };
    u8::from(last != 0 && last - 1 <= 8)
}

fn justified(s: &S, run: &Run) -> bool {
    match run.spec {
        Spec::Finding => s.gok == 1 && s.gz != 0,
        Spec::Recent => (s.gu == 0 || s.gu - 1 >= 8) && s.gok == 1,
    }
}

fn write_disk(s: &mut S) {
    s.de = s.me;
    s.dlc = s.mlc;
    s.dz = s.mz;
    s.dirty = 0;
}

fn end_session(s: &mut S) {
    for field in [&mut s.ph, &mut s.me, &mut s.mlc, &mut s.mz, &mut s.dirty, &mut s.due, &mut s.owed, &mut s.gok, &mut s.waited, &mut s.a, &mut s.p, &mut s.gr, &mut s.cov] {
        *field = 0;
    }
}

fn close_and_write(s: &mut S) {
    if s.dirty == 1 {
        write_disk(s);
    }
    end_session(s);
}

fn open(s: &mut S, ph: u8, run: &Run) {
    s.ph = ph;
    s.me = s.de;
    s.mlc = s.dlc;
    s.mz = s.dz;
    s.gok = start_ok(s, run);
}

/// One view of a session that takes, as every caller of `step` does it.
fn view(rules: &mut Rules, s: &mut S, fault: u8, fail: bool, run: &Run, at: NoTake) -> (Answer, bool) {
    let waits = run.take_waits && matches!(may_count(rules.facts(s, fault), last_of(s.mlc), NOW), Answer::Skip(_));
    if waits || (run.skip_take == at && at != NoTake::Never) {
        return (may_count(rules.facts(s, fault), last_of(s.mlc), NOW), false);
    }
    let done = rules.step(s, fault, fail);
    let changed = (done.me, done.mlc) != (s.me, s.mlc);
    (s.me, s.mlc, s.mz) = (done.me, done.mlc, done.mz);
    if !done.due_kept {
        s.due = 0;
    }
    if done.wrote {
        if done.failed {
            s.dirty = u8::from(!run.clears_mark);
            s.owed = 1;
            s.fl = 1;
        } else {
            write_disk(s);
        }
    } else if changed {
        s.dirty = 1;
    }
    (done.answer, done.failed)
}

/// A view after the first one, without a walk: a root no whole walk of the session has read costs
/// the age. Answers one state for each way the write of a loss may end.
fn later(rules: &mut Rules, mut s: S, fails: &[bool], run: &Run) -> Vec<(bool, S)> {
    checker_sees(&mut s, Look::NoWalk, WHOLE, run);
    if s.r == NONE || s.cov == 1 {
        return vec![(false, s)];
    }
    fails
        .iter()
        .map(|&x| {
            let mut s = s;
            view(rules, &mut s, LISTED, x, run, NoTake::Later);
            (x, s)
        })
        .collect()
}

/// Whether the clean-up lists P: a count without a gap over a walk that named everything, and an
/// age that `is_due`.
fn offers(rules: &Rules, s: &S, fault: u8, answer: Answer) -> bool {
    let facts = rules.facts(s, fault);
    matches!(answer, Answer::Count { known: true, gap: false })
        && !facts.live_packs.contains(KEY)
        && entry_of(s.me, s.mz).is_some_and(|entry| is_due(&entry, sizes(s.sz), NOW))
}

enum Next {
    State(S),
    /// A delete or a clean-up offer: whether the checker allows it.
    Claim(bool),
}

/// Event codes: `id * 100 + fault * 10 + fail`, or a parameter.
fn describe(code: u32) -> String {
    let (id, rest) = (code / 100, code % 100);
    let (fault, fail) = (rest / 10, rest % 10);
    let walk = ["", " (walk ends early, trees read)", " (walk ends early, no tree read)"][fault.min(2) as usize];
    let failed = if fail == 1 { ", its loss write FAILS" } else { "" };
    let root = |k: u32| ["-", "names P", "clock ahead", "names P, clock ahead", "higher number", "tree pack absent", "tree pack absent, clock ahead"][k as usize];
    match id {
        1 => format!("a root arrives: {}", root(rest)),
        2 => "the root leaves".to_owned(),
        3 => "its tree pack arrives".to_owned(),
        4 => "the folder lags behind, or catches up with, this PC's last sync".to_owned(),
        5 => "P's sizes change".to_owned(),
        6 => format!("Check begins{walk}{failed}"),
        7 => format!("{rest} days pass"),
        8 => "a day passes inside the session".to_owned(),
        9 => format!("Sync: recover{walk}{failed}"),
        10 => format!("clean list{walk}{failed}"),
        11 => format!("clean apply{walk}"),
        12 => "the process is killed".to_owned(),
        13 => format!("second look, no walk{failed}"),
        14 => "the Sync ends without a push; the close writes".to_owned(),
        15 => "the close write FAILS".to_owned(),
        16 => "the Sync ends with discard".to_owned(),
        17 => format!("publish and verify, Keep mine {}{failed}", fault == 1),
        18 => format!("sweep view 1 and retention{walk}{failed}"),
        19 => "nothing is due".to_owned(),
        20 => format!("sweep view 2{walk}{failed}"),
        21 => "close".to_owned(),
        _ => "start".to_owned(),
    }
}

fn code(id: u32, fault: u8, fail: bool) -> u32 {
    id * 100 + u32::from(fault) * 10 + u32::from(fail)
}

fn successors(rules: &mut Rules, run: &Run, from: S, out: &mut Vec<(u32, Next)>) {
    out.clear();
    let fails: &[bool] = if run.wfail == ANY_FAIL || (run.wfail == ONE_FAIL && from.fl == 0) { &[false, true] } else { &[false] };
    // The folder changes under this PC.
    if from.r == NONE {
        for &k in run.kinds {
            let mut s = from;
            s.r = k;
            out.push((100 + u32::from(k), Next::State(s)));
        }
    } else {
        if run.leave {
            let mut s = from;
            (s.r, s.a, s.p, s.cov) = (NONE, 0, 0, 0);
            out.push((200, Next::State(s)));
        }
        if tree_gone(from.r) {
            let mut s = from;
            s.r = if from.r == T { U } else { UC };
            out.push((300, Next::State(s)));
        }
    }
    if from.ph == 0 || from.ph < 3 {
        let mut s = from;
        s.head = 1 - s.head;
        out.push((400, Next::State(s)));
    }
    if run.size {
        let mut s = from;
        s.sz = 1 - s.sz;
        out.push((500, Next::State(s)));
    }
    if from.ph == 0 && run.check {
        for &f in run.faults {
            for &x in fails {
                let mut s = from;
                open(&mut s, 7, run);
                checker_sees(&mut s, Look::Clean, f, run);
                view(rules, &mut s, f, x, run, NoTake::Check);
                close_and_write(&mut s);
                out.push((code(6, f, x), Next::State(s)));
            }
        }
    }
    if from.ph == 0 {
        for days in [1u8, 7, 9] {
            let mut s = from;
            advance(&mut s, days);
            out.push((700 + u32::from(days), Next::State(s)));
        }
    } else if from.waited == 0 && from.ph < 6 {
        let mut s = from;
        advance(&mut s, 1);
        s.waited = 1;
        out.push((800, Next::State(s)));
    }
    if from.ph == 0 {
        for &f in run.faults {
            for &x in fails {
                let mut s = from;
                open(&mut s, 1, run);
                checker_sees(&mut s, Look::Walk, f, run);
                s.a = u8::from(s.r != NONE);
                s.cov = u8::from(s.r != NONE && f == WHOLE);
                let counting = f == WHOLE && s.head == 1 && !ahead(s.r) && s.r != H;
                s.gr = u8::from(counting);
                if run.spec == Spec::Recent && counting {
                    s.gl = 1;
                }
                if run.spec == Spec::Finding && f == WHOLE && s.head == 1 && s.r == NONE {
                    if s.gz == 0 {
                        s.gz = 1;
                    }
                    if s.gz - 1 >= 7 {
                        s.gyl = 1;
                    }
                }
                let (answer, failed) = view(rules, &mut s, f, x, run, NoTake::Never);
                let given = rules.give(&s, f, answer);
                if (given.me, given.mlc, given.mz) != (s.me, s.mlc, s.mz) {
                    s.dirty = 1;
                }
                (s.me, s.mlc, s.mz) = (given.me, given.mlc, given.mz);
                s.due = u8::from(given.due && !failed);
                out.push((code(9, f, x), Next::State(s)));
            }
        }
        if run.clean {
            for &f in run.faults {
                for &x in fails {
                    let mut s = from;
                    open(&mut s, 6, run);
                    checker_sees(&mut s, Look::Clean, f, run);
                    let (answer, _) = view(rules, &mut s, f, x, run, NoTake::Clean);
                    let offer = offers(rules, &s, f, answer);
                    if offer && !justified(&s, run) {
                        out.push((code(10, f, x), Next::Claim(false)));
                        continue;
                    }
                    if !offer {
                        close_and_write(&mut s);
                    }
                    out.push((code(10, f, x), Next::State(s)));
                }
            }
        }
        return;
    }
    if from.ph == 6 {
        for &f in run.faults {
            let mut s = from;
            checker_sees(&mut s, Look::Clean, f, run);
            let (answer, _) = view(rules, &mut s, f, false, run, NoTake::Clean);
            if offers(rules, &s, f, answer) && !(run.stop_owed && s.owed == 1) {
                out.push((code(11, f, false), Next::Claim(justified(&s, run))));
                continue;
            }
            close_and_write(&mut s);
            out.push((code(11, f, false), Next::State(s)));
        }
        return;
    }
    if run.kill {
        let mut s = from;
        end_session(&mut s);
        out.push((1200, Next::State(s)));
    }
    if from.ph == 1 {
        for (x, mut s) in later(rules, from, fails, run) {
            s.ph = 2;
            out.push((code(13, 0, x), Next::State(s)));
        }
    }
    if from.ph == 1 || from.ph == 2 {
        let mut s = from;
        close_and_write(&mut s);
        out.push((1400, Next::State(s)));
        if fails.len() == 2 && from.dirty == 1 {
            let mut s = from;
            s.fl = 1;
            end_session(&mut s);
            out.push((1500, Next::State(s)));
        }
        if run.discard {
            let mut s = from;
            end_session(&mut s);
            out.push((1600, Next::State(s)));
        }
        for keep in [false, true] {
            let mut s = from;
            if keep {
                s.p = u8::from(s.r != NONE && (!run.strict_keep || s.a == 1));
                if s.p == 0 {
                    continue;
                }
            }
            if s.dirty == 1 {
                write_disk(&mut s);
            }
            // The verify lists the folder too. After it every view of the session walks.
            for (x, mut s) in later(rules, s, fails, run) {
                (s.ph, s.head, s.cov) = (3, 1, 0);
                out.push((code(17, u8::from(keep), x), Next::State(s)));
            }
        }
        return;
    }
    if from.ph == 3 {
        for &f in run.faults {
            for &x in fails {
                let mut s = from;
                s.ph = 4;
                checker_sees(&mut s, Look::Walk, f, run);
                view(rules, &mut s, f, x, run, NoTake::View1);
                if f == WHOLE && s.r != H && !(run.stop_owed && s.owed == 1) && s.p == 1 && s.r != NONE {
                    (s.r, s.a, s.p) = (NONE, 0, 0);
                }
                out.push((code(18, f, x), Next::State(s)));
            }
        }
        return;
    }
    if from.ph == 4 {
        if from.due == 0 {
            let mut s = from;
            s.ph = 5;
            out.push((1900, Next::State(s)));
            return;
        }
        for &f in run.faults {
            for &x in fails {
                let mut s = from;
                s.ph = 5;
                checker_sees(&mut s, Look::Walk, f, run);
                let (answer, _) = view(rules, &mut s, f, x, run, NoTake::View2);
                let delete = matches!(answer, Answer::Count { known: true, .. })
                    && s.due == 1
                    && s.me != 0
                    && !rules.facts(&s, f).live_packs.contains(KEY)
                    && !(run.stop_owed && s.owed == 1);
                if delete {
                    out.push((code(20, f, x), Next::Claim(justified(&s, run) && (!run.own || s.gr == 1))));
                    continue;
                }
                out.push((code(20, f, x), Next::State(s)));
            }
        }
        return;
    }
    if from.ph == 5 {
        let mut s = from;
        close_and_write(&mut s);
        out.push((2100, Next::State(s)));
        if fails.len() == 2 && from.dirty == 1 {
            let mut s = from;
            s.fl = 1;
            end_session(&mut s);
            out.push((1500, Next::State(s)));
        }
    }
}

/// A set of packed states: open addressing, since a test build does not optimise the std one.
struct Seen {
    slots: Vec<u64>,
    len: usize,
}

impl Seen {
    fn new() -> Seen {
        Seen { slots: vec![0; 1 << 16], len: 0 }
    }

    /// Whether the state was new.
    fn insert(&mut self, state: u64) -> bool {
        if self.len * 2 >= self.slots.len() {
            let old = std::mem::replace(&mut self.slots, vec![0; 0]);
            self.slots = vec![0; old.len() * 2];
            for key in old.into_iter().filter(|key| *key != 0) {
                self.place(key);
            }
        }
        let new = self.place(state + 1);
        self.len += usize::from(new);
        new
    }

    fn place(&mut self, key: u64) -> bool {
        let mask = self.slots.len() - 1;
        let mut at = (key.wrapping_mul(0x9E37_79B9_7F4A_7C15) >> 32) as usize & mask;
        loop {
            if self.slots[at] == 0 {
                self.slots[at] = key;
                return true;
            }
            if self.slots[at] == key {
                return false;
            }
            at = (at + 1) & mask;
        }
    }
}

struct Outcome {
    states: usize,
    justified: usize,
    /// The shortest sequence to the first violation.
    violation: Option<Vec<String>>,
}

/// Breadth-first over every reachable state, so the first violation found is a shortest one.
fn search(run: &Run) -> Outcome {
    let mut rules = Rules::new();
    let init = S { head: 1, ..S::default() };
    let mut seen = Seen::new();
    seen.insert(init.pack());
    // State, parent and event.
    let mut queue: Vec<(u64, u32, u32)> = vec![(init.pack(), u32::MAX, 0)];
    let (mut at, mut ok) = (0usize, 0usize);
    let mut next = Vec::new();
    let mut found: Option<(usize, u32)> = None;
    while at < queue.len() && found.is_none() {
        successors(&mut rules, run, S::unpack(queue[at].0), &mut next);
        for (event, step) in next.drain(..) {
            match step {
                Next::Claim(true) => ok += 1,
                Next::Claim(false) => {
                    found.get_or_insert((at, event));
                }
                Next::State(s) => {
                    let packed = s.pack();
                    if seen.insert(packed) {
                        queue.push((packed, at as u32, event));
                    }
                }
            }
        }
        at += 1;
    }
    let violation = found.map(|(last, event)| {
        let mut trace = Vec::new();
        let mut node = last as u32;
        while node != u32::MAX {
            let (_, parent, event) = queue[node as usize];
            trace.push(describe(event));
            node = parent;
        }
        trace.reverse();
        trace.push(format!("{}   <== VIOLATION", describe(event)));
        trace
    });
    Outcome { states: queue.len(), justified: ok, violation }
}

#[track_caller]
fn holds(name: &str, run: &Run) {
    let outcome = search(run);
    println!("S6-AGE-SEQ {name}: {} states, {} justified deletes", outcome.states, outcome.justified);
    assert!(outcome.violation.is_none(), "{name}:\n{}", outcome.violation.unwrap_or_default().join("\n"));
    assert!(outcome.justified > 0, "{name}: no justified delete, so the run proves nothing");
}

#[track_caller]
fn breaks(name: &str, run: &Run) -> Vec<String> {
    let outcome = search(run);
    let trace = outcome.violation.unwrap_or_else(|| panic!("{name}: the checker did not see the broken rule"));
    println!("S6-AGE-SEQ {name}, shortest violation:\n{}", trace.join("\n"));
    trace
}

#[test]
fn s6_age_seq_i_one_root_of_every_kind_finding() {
    holds("(i)", &BASE);
}

#[test]
fn s6_age_seq_ii_one_root_of_every_kind_recent_use() {
    holds("(ii)", &Run { spec: Spec::Recent, ..BASE });
}

#[test]
fn s6_age_seq_iii_two_pcs_with_failing_writes() {
    holds("(iii)", &TWO);
}

#[test]
fn s6_age_seq_iv_sizes_change() {
    holds("(iv)", &Run { kinds: &[U, C], size: true, ..BASE });
}

#[test]
fn s6_age_seq_v_one_failing_write_finding() {
    holds("(v) finding", &ONCE);
}

#[test]
fn s6_age_seq_v_one_failing_write_recent_use() {
    holds("(v) recent use", &Run { spec: Spec::Recent, ..ONCE });
}

#[test]
fn s6_age_seq_every_broken_caller_rule_is_seen() {
    breaks("no take in view 1", &Run { skip_take: NoTake::View1, ..BASE });
    breaks("no take in a later view without a walk", &Run { skip_take: NoTake::Later, ..BASE });
    breaks("no take in view 2", &Run { skip_take: NoTake::View2, ..BASE });
    breaks("no take in the clean-up", &Run { skip_take: NoTake::Clean, ..BASE });
    breaks("no take in Check's begin", &Run { skip_take: NoTake::Check, ..BASE });
    breaks("unlink after a failed write", &Run { stop_owed: false, ..TWO });
    breaks("a failed write clears the dirty mark", &Run { clears_mark: true, ..ONCE });
}

/// The take made to wait for `may_count`: the sync that names P and is ahead of this clock is
/// seen, the age stays, the sync leaves and P goes two days later.
#[test]
fn s6_age_seq_a_take_that_waits_loses_data_ac19() {
    let run = Run { kinds: &[UC], faults: &[WHOLE], clean: false, check: false, ..BASE };
    holds("AC19, shipped", &run);
    let trace = breaks("AC19, take waits", &Run { take_waits: true, ..run });
    assert!(trace.iter().any(|line| line.starts_with("a root arrives: names P, clock ahead")));
}
