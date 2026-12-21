# MC entries from #1920 stage S1b (block MC-14130..14139)

### MC-14130 — S1b write half: a mutating call that fails after it was issued answers Unknown unless a state check proves nothing changed, 2026-12-20

- Kind: product ruling (none asked: an engineering gate disposition that changes no product behaviour and cuts no scope)
- Tag: gate disposition (not a product change). Source: Gate 1 rounds 1 to 3 of S1b (`Agents/stages/1920/S1B_GATE1.md`).

Gate 1 round 1 found that the first S1b plan trusted a Kotlin rejection of a mutating verb as a definite "not done", although a provider can fail after it has changed state (create, rename, move, delete, a `wt` open that already truncated). Round 2 found that the listing check planned for create depends on how a volume compares names (NFD and full case folding on Android 11+), so it could miss a suffixed stray. The accepted rule (I-13 amended):

- A refusal raised before the provider call (Kotlin argument checks, a name that cannot be decoded, security) is definite.
- After any other non-success of a mutating call, rename, move and delete run one listing of the source directory: the mapped code is answered only if the exact source name and id are still present, otherwise `Unknown`. A failed listing answers `Unknown`.
- Create and a `wt` open never decide from a listing: they answer `Unknown`. A successful create whose returned name differs from the requested one is a stray: it is deleted through the rebuilt leaf (length 0 only), then `Exists`; if that delete fails the answer is `Unknown`.
- A Timeout or an unreadable reply on a mutating verb answers `Unknown`, never `Io` (the S1a read-verb mapping stays).
- `Unknown` keeps S3's journal entry pending; `Exists` and `Changed` map to `Code::Changed` and `Unsupported` to `Code::UnsupportedFs`, as on desktop.

### MC-14131 — S1b self-test uses a pre-made synthetic fixture folder; the directory-create verb is S3's, 2026-12-20

- Kind: scope cut (decided only to bound S1b; the deferred part is a `create_dir_exact` verb in `TreeIo`, which S3 needs for desktop `make_levels` parity and plans itself under #1920 stage S3)
- Tag: gate disposition. Source: Gate 1 round 1 (OI-1, accepted), plan C4.

The measure-only `saf_selftest` runs on a pre-made folder `RisuSafSelftest` holding the directories `a` and `b` (made with adb, then picked), a guard on that name, and a per-run 16-hex file prefix, instead of a fresh random sub-directory. `TreeIo` has no directory create in S1b, and a directory delete is forbidden by I-7 (`delete_file` refuses directories), so a random sub-directory could not be made or removed. `free_bytes` uses `fstatvfs` on a descriptor the call already holds (no provider round trip); `caps.free_bytes` stays true until P-3 is measured.

### MC-14132 — S1b probe results P-2 and P-4 (measured), 2026-12-20

- Kind: product ruling (none asked: a measurement record that changes no product behaviour and cuts no scope)
- Tag: device measurement. Source: `Agents/Tools/saf-spike/` phases `p2` and `p4`, Note 9 phone 2, tree `home:saf1b-probe`.

On externalstorage, through a detached descriptor and `android.system.Os` calls: `rw` ftruncate 100 to 40 to 160 gave fstat and provider sizes 40 and 160; a `wt` open then a 37-byte write and fsync gave size 37 with matching content, and a zero-byte `wt` open gave size 0. Zero fill on extension was not checked there; the selftest step repeats it through Rust's descriptor route. So `SAF_SET_LEN` stays true and the P-4 stop rule did not fire.

### MC-14133 — S1b picker opens in Internal storage, 2026-12-21

- Kind: product ruling (the maintainer ruled it on #2446 on 2026-12-21; the #1920 owner chose always, not only measure builds)
- Tag: picker behaviour. Source: issue #2446, the #2436 acceptance run on Note 9 phone 1.

`folder_pick` passes `DocumentsContract.EXTRA_INITIAL_URI` set to the Internal storage root (`content://com.android.externalstorage.documents/document/primary%3A`) on every build, not only the measure build. The app accepts Internal storage only, so a picker that opens on the Downloads root leads a user to a folder that comes back through the Downloads provider and is refused as provider-unsupported; opening on Internal storage removes that dead end for people as well as for the scripted D-8 run. The extra is a hint: the user can still navigate elsewhere and the refusal stays the guard.

### MC-14134 — S1b measure builds start the picker inside the self-test fixture, 2026-12-21

- Kind: scope cut (decided only to let the scripted D-8 run reach the fixture; no product behaviour changes; the deferred part is a general scroll or enter-by-name route, which the guard session owns)
- Tag: measure-only picker start. Source: lane A direction after guard PR #2520.

A build with the Rust feature `measure` passes `initialUri = .../document/primary%3ARisuSafSelftest` to the `pick` verb, so the system tree picker opens inside the self-test fixture and the guard's `pick --confirm folder --folder RisuSafSelftest` can confirm it without scrolling. Every other build sends no start and the picker opens at the Internal storage root (MC-14133). Kotlin keeps only an Internal storage document URI of printable ASCII (no `?` or `#`, at most 512 characters) and otherwise opens at the root, so a caller cannot aim the picker at another provider.
