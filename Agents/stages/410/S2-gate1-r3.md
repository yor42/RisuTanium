[EDITORIAL]

# Gate 1 round 3: #410 S2 plan r3 (crypto, envelope, pack format)

Reviewer: opus-reviewer, fresh. I am not the round 1 or round 2 reviewer and not the designer. Date 2026-12-22.

Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/sync-design`, branch `claude/s2sync`, HEAD 8262c0059.
- Untracked inputs: `Agents/stages/410/PLAN-S2.md` (r3, 26,117 B) and `Agents/mc/s2sync.md` (MC-14740..14747, all `Kind: product ruling`).
- The worktree plan and the scratch copy `sync410/PLAN-S2-r3.md` differ only by the scratch copy's trailing `STATUS: PLAN READY` line.
- No S2 code exists, so this review reads the plan against the source and the rulings. It also ran one out-of-tree diagnostic simulation of the prune rule (Evidence).

Changed contracts: the persisted format (marker, slot, envelopes, pack, index) and the security boundary (key schedule, slot prune and publish, what the host sees). The failure scenario under review is concurrent or crashed password changes that delete every slot. That leaves a folder no PC can ever decrypt.

## Summary

- N1, N2 and N3 are closed against their round 2 closure conditions.
- The r3 mechanism is sound under clock skew. MC-14747's antisymmetric order (`created`, slotId) plus the monotonic rewrap `created = max(now, O.created+1)` make every delete point downward in one total order that every PC computes from the same authenticated slot bytes. So the greatest candidate is never deleted.
- An executed brute-force simulation of the stated rule backs this up:
  - with monotonic `created`: 0 zero-slot outcomes in 200,000 random histories, each with arbitrary stale or partial listings;
  - with `created = now`: 1,730 zero-slot outcomes, which confirms the plan's own "Without that rule" example.
- F1-F4 stay closed.
- Every new mutant (M-z, M-aa..M-ah) has an unmasked killing row.
- I found no SUBSTANTIVE defect. Eight EDITORIAL items remain. Two are test-construction points the Gate 2 reviewer should check: E1 (M-n can now be masked by the order rule) and E2 (the producer check's "byte equality" against an autocrlf checkout).
- The monotonic `created` is mechanism, not a new product choice. It is what makes MC-14747's own "never ends with no slot" hold under the ruled order. No maintainer ask is needed (plan "Open items").

## Closure of N1-N3

- **N1 CLOSED.** Each round 2 condition is met:
  - **Rule.** The delete relation is "S deletes T only if `S.replaces == T.slotId` or S orders after T", plus the existing refusal when S is named (PLAN "Prune").
    - Rewrap makes `created` strictly greater than the replaced slot's, and publish refuses `created <= T.created` for a listed replaced T. So in every honestly reachable state, the `replaces` clause implies "orders after". The relation is then a strict total order, and two prunes over listings that hold both S and T delete at most one of them.
  - **Guard.** `sync_folder_slots_prune` enforces the rule in Rust. It re-lists, re-classifies and refuses unless the marker is ok and S is a present, unnamed candidate with no newer-class slot.
  - **Test.** The race row: two `MemSink`s with {A,B,C}, keep=B on one and keep=C on the other, and the merged deletes must leave exactly C. It also runs sequentially, and a tie is broken by slotId.
  - **Mutant.** M-v is restated: with only the `replaces` target deleted, B and C both survive, so the race row fails. M-z drops the order check: B and C both go, so the race row and the no-zero row fail. Both are traced below.
  - **Ruling.** MC-14747 is respected and is not re-litigated.
- **N2 CLOSED.**
  - Each producer regenerates its own section in an ordinary run and compares it with the committed file. It writes the file only under `SYNC_VECTORS_WRITE=1` (PLAN "Vectors", S2-VEC).
  - M-ab (Rust `chunk_nonce` little-endian) and M-ac (TS slot field moved) are each killed by the producer check.
  - M-a has moved to S2-SLOTCAP. M-d is paired via S2-TAMPER and the producer check.
  - The S2-VEC wording appears in the DESIGN amendments.
  - Construction caveat: see E2.
- **N3 CLOSED.**
  - Rewrap stops with `newer` on `newerPresent` before building.
  - `slot_publish` re-lists and refuses with zero writes when the marker is not ok or a newer-class `.rtk` is listed.
  - Rows: the S2-SLOT rewrap row asserts "no build, publish or prune", which is call-level, so a TS-only mutant M-ae is not masked by a refusing fake native. The Rust publish row covers a v2 slot and a v2 or absent marker.
  - Mutants: M-ad and M-ae.

## Round 1 closures (still closed)

- **F1.** Unchanged:
  - prefix classification steps 1-8, with newer-class steps before damage steps;
  - the five-result first-match table with G2 rows.
  - r3 adds `tooMany` mapped to `slotsDamaged`, the NotFound skip and `wrong{damagedPresent}`. None of these changes the ordering or the M-q..M-t rows.
- **F2.** `leftoverData` at begin and at commit, zero writes (PLAN "Init"); S2-MARKER; M-u.
- **F3.** The S3 binding obligation is unchanged (PLAN "Obligations"). It is still buildable on `record.rs` `rmw`/`test_hook`, as round 2 verified.
- **F4.** The S2-TAMPER rows "root chunkSize 1→2 MiB (under 1 MiB)" and "entry chunkSize 1→2 MiB on 50 B, resealed" are still present. M4 is killed unmasked.

## Checks asked in the brief

### (2) New defects from r3

- **Clock skew against MC-14742 `replaces` chains.**
  - A rewrap from O always gets `created > O.created`, whatever the local clock, so a `replaces` edge always points downward.
  - A fast clock wins a concurrent race (accepted in the plan's Risks, under the ruling).
  - A future-dated O pushes its successor only 1 ms past it. `u64::MAX` gives a static code (unreachable in practice).
  - A slow-clock PC that changes the password from O while an unrelated newer-ordered D is listed publishes a B below D, so B later loses to D. The plan's ordering accepts this. Non-blocking improvement 1 offers a variant that removes it.
- **A slot that both replaces T and is older than T.**
  - Honest writers cannot produce one: the builder makes the new `created` greater, and publish refuses a listed T otherwise.
  - Only a seam-built or forged file can. The skew row covers the Rust guard's behaviour there (keep=B deletes A). The named-refusal keeps A from deleting B.
  - A three-slot cycle needs such a file. The simulation's skew run reproduces it: `s2h` (created 1) replaces `s1o` (created 179); `s3k` (151) replaces `a0`.
  - A forging host can delete files outright, so this adds no capability beyond availability, which the threat model does not protect.
- **Crash points.**
  - **Rewrap.** A crash before publish leaves O only. A crash after publish and before readback or prune leaves O and B. O is named by B, so TS does not call prune and Rust refuses it. B's first unlock deletes O (MC-14742).
  - **Publish.** `put_file` (sink.rs `put_file`: temp, append, `sync_all`, publish) never exposes a torn target locally. A remote torn arrival classifies as damaged, which is never deleted and never named.
  - **Prune.** Prune deletes one file at a time, and every subset of a downward delete set leaves S itself, so a crash mid-prune never reaches zero.
  - **Window between unlock and the Rust re-list.** An arriving N that names S makes Rust refuse. A v2 slot makes Rust refuse.
  - The window between the Rust re-list and `delete_if_size` can only delete a slot below S, which is still downward.
- **Corrupted but shape-valid greatest slot.** Example: an in-place write of 220 garbage bytes. Nobody opens it, so it deletes nothing, and nobody deletes it, so no zero. The cost is one wasted Argon2id run per unlock until S6 cleanup. Non-blocking improvement 1 also removes this.

### (4) Mutant pairings traced (reasoning, not executed)

- **M-z** (no order check): keep=B deletes A and C; keep=C deletes A and B. The race row expects C and gets zero. Killed. The no-zero row (X created 101): keep=Z deletes X and Y, keep=X deletes Y and Z. Zero. Killed.
- **M-v** (only the `replaces` target): the race row leaves B and C. Killed.
- **M-aa** (no `replaces` clause): the skew row's B (created below A) deletes nothing. Killed.
  - On reachable states this mutant is equivalent, because `replaces` implies order. The seam row is the right and only kill. The clause is kept because MC-14742 and MC-14747 name it.
- **M-ab** is killed by the Rust producer only, provided the `rust` section holds an envelope with a chunk index of 1 or more. The plan's "3 x 64 B" does. Index 0 is all zero bytes in either byte order (`rtb_native.rs` `chunk_nonce`: `nonce[3..11] = index.to_be_bytes()`), so a single-chunk set would not kill it.
- **M-ac** is killed by the TS producer. S2-CAPS may also kill it if its negative slot vectors are hand-placed bytes, which is harmless.
- **M-ad** and **M-ah** are killed by the publish row (see E3 on equality). **M-ae** is killed by the call-level rewrap row. **M-ag** is killed by the rewrap row `now < O.created`, and by the TS producer, because the `ts` prune set's X is "rewrapped from Y at `now` < Y.created". **M-af** is killed by S2-UNLOCK (h).
- **M-m**: "after a crash … the old does not call" and "B beside a later C: no call". Both are call-level. Killed.
- **M-n**: see E1. It can be masked under r3.
- **M-p**: foreign and damaged files are killed by the refusals row. The "newer" part is equivalent, because the newer refusal stops the whole prune first. That is acceptable.
- **Red before implementation.** Every row is honestly classed as a new compatibility guard whose red evidence is its paired mutant (PLAN "Required tests"). That matches round 1 and round 2.

## Findings

### E1 EDITORIAL: under the r3 order, the "named in `replaces`" refusal row can mask M-n

- Before r3, a named S that skipped the refusal deleted its replacer B, so a fixture {A, B replaces A} killed M-n.
- Under r3, B orders after A, so a mutant that skips the refusal deletes nothing in {A,B}. A row that asserts only "nothing deleted" passes with the mutant.
- The refusal still matters by ruling. MC-14745 says "nothing is deleted before the new slot has unlocked once". With a lower candidate D present, a named A would delete D.
- Fix: the refusals row uses {D below A, A, B replaces A}, asserts that the Rust prune returns its refusal answer, and asserts that D survives.

### E2 EDITORIAL (stage obligation, S2a and S2b): "byte equality with the committed file" will not hold as written

- **Line endings.** The repository has `core.autocrlf=true`. `.gitattributes` gives only `rtbGoldens/*.json` (top level) an `eol=lf` rule, and `git ls-files --eol` shows the existing `rtbGoldens/native-rtb/vectors.json` as `i/lf w/crlf`. A new `src/ts/drive/sync/tests/syncVectors.json` would also check out as CRLF on Windows. A literal file-bytes comparison then fails locally on Windows and passes on Linux CI.
- **Two writers.** One file has two producers with different serializers (serde_json and `JSON.stringify`). Under the opt-in, each must rewrite only its own section and keep the other's bytes.
- **Precedent.** The existing cross-language fixture compares parsed values, not file bytes:
  - `rtbNativeVectors.test.ts`: `expect(built).toEqual(fixture.export)`;
  - `rtb_native.rs` `r9_native_job_reproduces_the_page_route_fixture`: `serde_json::from_str`.
- Fix: each producer compares its regenerated section with the committed section as parsed values. All payloads are hex strings, so this is byte-exact on the format. Or use two files with an `eol=lf` attribute. Either way, `.gitattributes` joins "Expected files: Changed" if it is used.

### E3 EDITORIAL: the M-ah publish row should include equality

The rule is `created <= T.created`. A row with only `created < T.created` lets a `<` mutant survive. Add the `created == T.created` case.

### E4 EDITORIAL: the "Outcomes" sentence overstates when the older new slot stops working

- The plan says "the older new slot unlocks until the newer arrives, then reads `wrong`".
- Under the rule, B (older) is deleted only by a prune of C (newer) whose listing holds B. That happens at C's rewrap if B was already present there, or at a later unlock with C's password.
- Until then, B still opens after C has arrived, because unlock tries C, gets `gcmFail`, then opens B.
- MC-14747's own wording ("still unlocks … its first unlock never deletes the newer one") is consistent with the mechanism, so this is a wording fix only. Suggested: "until a PC unlocks with the newer password while the older slot is listed".

### E5 EDITORIAL: the unlock table's `wrong` lacks `extraSlots`

S2-SLOTCAP expects "`wrong`+`extraSlots`", but the table lists only `wrong{damagedPresent}`. Make it `wrong{damagedPresent, extraSlots}` so the TS result type matches its row.

### E6 EDITORIAL: "I22: never zero slots" is a mis-citation

- DESIGN.md:520 defines I22 as "every fail-closed condition has a listed clear (table G2)". DESIGN has no zero-slot invariant: a grep for `zero slot|no slot|never zero|last slot` returns 0 matches.
- Name it as a new S2 invariant, from MC-14747, and add it to the "DESIGN amendments" list, next to "prune order, monotonic `created`".

### E7 EDITORIAL: `Deleted::SizeChanged` is not dispositioned for prune

- `delete_if_size` returns `Deleted | Absent | SizeChanged` (sink.rs `enum Deleted`).
- The plan says only "`Absent` counts as done". A `SizeChanged` slot was not deleted, so treating it as "skip, not an error" keeps the no-zero argument intact. State which.

### E8 EDITORIAL: "newer" means two things in the Prune section

- "with no newer slot" means a slot of the newer class (v2 or above, I12).
- "never deletes a candidate ordered after it" is about the order.
- Say "a newer-format slot" for the first, so an implementer does not read the refusal as "refuse when a later-ordered candidate exists". Under that reading the newest-wins prune by C would refuse whenever anything is above C, which is never true for the maximum, but the TS precondition would read oddly.

## Rebuttals from round 2

r3 disputes nothing; it addresses every item.
- N1: ACCEPTED (closed).
- N2: ACCEPTED (closed; E2 is a construction caveat).
- N3: ACCEPTED (closed).
- `damagedPresent` adoption: ACCEPTED.
- E1-E7 dispositions: ACCEPTED. Each was checked against the r3 text:
  - E1: `tooMany` gives `slotsDamaged`;
  - E2: S7 G-t2 option;
  - E3: NotFound skip;
  - E4: init `replaces` zero, and the `init_commit` checks;
  - E5: abandoned-temp oids, and the S2-PAIR earlier object;
  - E6: amendments;
  - E7: acceptance wording.
- Maintainer question 1 from round 2: answered by MC-14747. ACCEPTED.

## Maintainer questions

None. The monotonic `created` is mechanism: MC-14747 rules the order and the "never no slot" outcome, not how `created` is assigned.

## Non-blocking improvements

1. **Rewrap `created`.** Use `created = max(now, 1 + max created over listed candidates)` instead of `1 + O.created`, and have publish refuse unless the new `created` exceeds every listed candidate's.
   - Benefit: a change that starts after another change is visible always wins, whatever the clock skew. This matches MC-14745's "the last change to finish wins" more closely.
   - A rewrap from a superseded or corrupted-but-shape-valid slot also prunes that slot instead of leaving it above the new one (one wasted Argon2id run per unlock until S6).
   - It keeps every N1 property: the order stays total, and `replaces` still implies "orders after".
   - Cost: one comparison, and an M-ag variant row.
2. **Vector chunk size.** Say that the `rust` section's "a chunk, chunk+1" envelopes use a 64 B chunk size, not 1 MiB. At 1 MiB the committed JSON grows by several MiB of hex. M-ab also needs a chunk index of 1 or more.

## Simpler path (MC-777, advisory)

None found.
- The failure class (mutual deletion with no coordination) is removed structurally by the antisymmetric order, not by extra guards.
- The remaining complexity (named-refusal, publish order check) is what MC-14742 and MC-14747 require.

## Evidence

All reads were made in the worktree at HEAD 8262c0059 plus the two untracked files.
- **Read whole:** PLAN-S2.md r3; Agents/mc/s2sync.md; gate1-r2.md. I compared the scratch copy with the worktree plan: one differing line, `STATUS: PLAN READY`.
- **sink.rs**, read at `:286-315` (`Listing`, `parse_name`) and `:436-494`:
  - `enum Deleted { Deleted, Absent, SizeChanged }`;
  - `SyncSink` (`list`, `truncate`, `read_range`, `delete_if_size`);
  - `put_file`: temp, append, `sync_all`, publish, `sync_dir_soft`.
  - Grep for `NotFound`: sink.rs:48, 113.
- **rtb_native.rs:187-191** `chunk_nonce`: big-endian index at `[3..11]`, last flag at `[11]`.
- **rtb_native.rs:2891-2895** (R9) and **rtbNativeVectors.test.ts:1-33, 191-230**: the existing producer and consumer precedent compares parsed JSON.
- **Line endings:**
  - `.gitattributes` (whole);
  - `git config --get core.autocrlf` → `true`;
  - `git ls-files --eol` → `native-rtb/vectors.json i/lf w/crlf`.
- **DESIGN.md:** grep for `I22|I12`: lines 510 and 520. Grep for zero-slot wording: 0 matches.
- **Executed diagnostic** (`node C:\Users\yor42\AppData\Local\Temp\sync410\g1r3-prunesim.mjs`, Node from PATH):
  - The model generates random slot trees from one init slot, with 1-3 rewraps from random existing slots, `created` either monotonic or `now` (0-199).
  - It then runs 1-12 prunes, each over an arbitrary subset listing that holds keep. Each prune applies the r3 rule, including the named-refusal. All deletes are merged.
  - Output:

    ```
    monotonic created: zero-slot outcomes = 0 of 200000
    created = now (skew): zero-slot outcomes = 1730 of 200000
    X.created=50: survivors = []
    X.created=101: survivors = [ 'x' ]
    ```

    The last two lines are the plan's Y/X/Z example: zero slots under skew, X survives with monotonic `created`.
  - This is a model of the plan's stated rule, not of S2 code; none exists. The first run used an imprecise PRNG (`seed * 1103515245` above 2^53), which gave 0 for both. It was fixed with `Math.imul` and rerun. Only the rerun is cited.
- **Not executed:** cargo or vitest (no S2 code), mutants (designed only).

## Artifacts

- `C:\Users\yor42\AppData\Local\Temp\sync410\gate1-r3.md` (this file)
- `C:\Users\yor42\AppData\Local\Temp\sync410\g1r3-prunesim.mjs` (diagnostic script)

No repository writes, no git or index writes, no external probes, no signing secrets read.
