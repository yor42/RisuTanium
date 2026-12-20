# MC entries from #1920 stage S1a (block MC-14010..14019)

### MC-14010 — Android folder store: a transient read failure says "try again", 2026-12-20

- Kind: product ruling
- Tag: maintainer ruling (AskUserQuestion, 2026-12-20). Related: MC-13158(2), MC-350, `Agents/stages/1920/S1A_ADVISOR.md` (A4).

Question: when the Android folder store cannot be read this time (a transient I/O error, neither corrupt nor newer), what does a pick say? MC-13158(2)'s "Use Forget all folders first" could steer the user into destroying good bindings.
Answer (maintainer): **Try again** (recommended). A read failure answers `io` ("Couldn't read saved folders. Try again."), writes nothing and runs no sweep. "Use Forget all folders first" stays for a store that is corrupt or from a newer version.

### MC-14011 — S1a adopts the senior-advisor amendments A1-A3, A5, A6, 2026-12-20

- Kind: product ruling (none asked: an engineering gate disposition that changes no product behaviour and cuts no scope)
- Tag: gate disposition (not a product change). Source: `Agents/stages/1920/S1A_ADVISOR.md`.

The senior-advisor challenge (verdict: proceed with amendments) is adopted for store v1 and transport T1: A1 codec uniqueness is `(use, key)` and structural-only; A2 a frozen fold function and a domain tag with golden vectors, and an existing row's stored key is reused; A3 grants compared and released by decoded identity from the persisted list, never by a rebuilt URI string; A5 bounded waits, exactly-once replies and ASCII-safe reply names on the plugin seam; A6 a failed plugin registration leaves the app starting with folders unavailable. A4 is MC-14010. Open product question for #410, not S1a: may a sync folder overlap a workspace folder on Android as on desktop (`sync_folder/pick.rs:138-145`).
