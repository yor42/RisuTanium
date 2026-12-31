# Sync folder: unknown feature names in a synced root (#3155, session syncreq, 2026-12-31)

Source: maintainer answer through AskUserQuestion, asked by lane A. MC block 17690..17699. Quoted text is the option the maintainer picked.

### MC-17690 — #3155: a synced root that lists an unknown feature name counts as written by a newer version, in 0.1.7, 2026-12-31

Kind: product ruling

- Question (from the issue text): a synced root lists the store features it needs in `manifest.req`, and only the pull checks for names this build does not know. When a later version adds a kind of data marked only by a new name, a device on 0.1.7 with its own unsynced changes gets the ordinary question which side to keep; "Keep mine" goes through, and the newer device can lose its changes since the last sync. Should such a root count as newer, so that the run stops with "written by a newer version" before it asks, writes or deletes anything, and should this go into 0.1.7, while no released version has written a sync folder?
- Ruling: "Add it to 0.1.7 (Recommended)". It holds on the page and in Rust. What is written does not change.
