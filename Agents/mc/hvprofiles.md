### MC-13840 — #2367 rulings: where device-local voice profiles and bindings live

Maintainer, 2026-12-20, asked in the #2367 session after sizing:

- Connections, voice profiles and assistant bindings live in one versioned byte-store key `consent/voice-profiles.json` (v1), beside the other small device-local JSON kinds. Never in the database, a `.bin`, a `.rtb`, an assistant record, a preset or a conversation turn. No secrets in it; a connection may hold only an opaque `credentialRef` marker (the credential vault is a later ticket).
- A backup restore (`.bin` or `.rtb`) leaves the file untouched; bindings of assistants that no longer exist stay silent. A restore onto another device carries no voices (UI copy will say so).
- The Node server build may write the file (the "device" is then the server, shared by its browsers). A file this build cannot read (garbage, newer `v`) is kept byte for byte and never overwritten (MC-350); edits then hold in memory for the page and the status reads `unreadable-kept`.

### MC-13841 — #2367 rulings: binding shape and silence rules

Maintainer, 2026-12-20, asked in the #2367 session after sizing:

- A binding carries an explicit `selection` (`off`, `device-default` or `profile`) and the file a top-level `defaultProfileId`, so Off, explicit device default, missing selection and broken profile stay distinct; an absent or unknown selection reads as missing and stays silent.
- Quick Chat set to Off also blocks a manual Read aloud there (a surface can only reduce). A duplicate assistant id resolves silent (stricter than `findAssistant`). A re-created assistant with an identical id resumes its stale binding.
