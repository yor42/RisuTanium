# #1899 stage handoff

- Change: `src-tauri/src/streamed_fetch.rs` `header_map_to_json` decodes header bytes as Latin-1 (MC-11060). Tier 1, single stage.
- Test: `response_header_bytes_decode_as_latin_1_never_above_u00ff`. Red on base (`a\u{FFFD}\u{FFFD}z` vs `a\u{E9}\u{FF}z`), green with the fix. `cargo check` clean (1 existing warning); `cargo test --lib streamed_fetch`: 100 passed.
- Cargo.toml and Cargo.lock untouched.
- Owed rows (not run): desktop and Android native HTTP against a server that sends a non-ASCII response header.
- Unresolved: none.
