### MC-13850 — Ticket 2368 (HV-TTS-02), 2026-12-20: Android device voice, missing voice, LAN consent, paid/hosted preview, Node-hosted page

- Tag: decisions (maintainer answers via the ask tool). Date: 2026-12-20. Sweep ref: none.
- Source: ticket session for #2368, AskUserQuestion answers at Gate 1 sizing; plan `Agents/stages/2368/PLAN.md`.
- Alternatives rejected: a native Android TextToSpeech bridge inside this ticket; silent system-default voice fallback; also requiring the device-wide private-network toggle; confirming only known paid hosts; routing speech through `/proxy2`.
- Related: `MC-204`, `MC-883`, `MC-175`, `MC-350`; tracker #2373.

**What was decided (maintainer).**
1. If the Tauri Android WebView has no Web Speech API, the native adapter reports `unavailable` at runtime; an Android TextToSpeech bridge is a follow-up ticket.
2. A selected native voice that is missing returns a typed `voice-unavailable` failure; no silent fallback to the system default.
3. A LAN speech endpoint needs only that connection's own approval (`allowPrivate` per connection), not the device-wide private-network toggle.
4. The adapter-change preview requires confirmation for any switch to network locality or another destination host.
5. A page served by the Node server uses browser-direct fetch only; `/proxy2` (which follows cross-origin redirects) is not used. A redirect-refusing proxy mode is a follow-up.

### MC-13851 — Ticket 2368 (HV-TTS-02), 2026-12-20: lane A rulings for Hybrid voice, recorded as relayed

- Tag: decisions (maintainer rulings relayed by lane A). Date: 2026-12-20. Sweep ref: none.
- Source: lane A message to this session, merged docs PR #2378; MC-ids for the rulings themselves are assigned by a records session in 13880 to 13889, so this entry cites them as "maintainer 2026-12-20".
- Alternatives rejected: not recorded.
- Related: `MC-7887`, `MC-204`, `MC-175`.

**What was decided (maintainer).**
1. `MC-7887` ("first Hybrid has no TTS") is superseded for the voice work.
2. The proposal's own rules (revised-prefix, continue, speech-safe projection) win for Hybrid; the `MC-204` continuation and CBS-thought rules stay for roleplay characters only.
3. A user-defined speech connection may need a new `ConnectionProvider` or slot kind, which is a persisted-format change under `MC-175` round-trip. The alternative the maintainer accepts is keeping speech connections device-local and out of `.bin`.

- Notes, not the maintainer's words: #2368 persists nothing and adds no provider or slot kind, so no format question arises here; the adapter takes an in-memory approved connection. The persistence choice and the upstream `.bin`/`.rtb` unknown-provider check belong to #2367 and are named in the PR leftovers.

### MC-13852 — Ticket 2368 (HV-TTS-02), 2026-12-20: a keyed speech connection never sends its key in cleartext to a public host

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-20. Sweep ref: none.
- Source: Gate 1 round 1 finding 3 for #2368; `Agents/stages/2368/PLAN.md`.
- Alternatives rejected: allowing http with a warning.
- Related: `MC-883`, `MC-13850`.

**What was decided (maintainer).** With an API key, the speech endpoint must be https, or http only to a loopback or literal private-network address. Anything else returns a typed `insecure-transport` failure and sends nothing.

### MC-13853 — Ticket 2368 (HV-TTS-02), 2026-12-20: keyed http to a VPN/CGNAT address stays refused

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-20. Sweep ref: none.
- Source: Gate 2 round 1 maintainer question for #2368.
- Alternatives rejected: treating 100.64.0.0/10 as private for the keyed-cleartext rule.
- Related: `MC-13852`.

**What was decided (maintainer).** A keyed speech connection to plain http on 100.64.0.0/10 or a MagicDNS name keeps returning `insecure-transport`; a self-hoster on a VPN uses https or an anonymous connection.

### MC-13854 — Ticket 2368 (HV-TTS-02), 2026-12-20: a page treats loopback like the app and refuses LAN and VPN literals without approval

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-20. Sweep ref: none.
- Source: Gate 2 round 2 finding N1 and maintainer question for #2368; `src-tauri/src/net_policy.rs` classification.
- Alternatives rejected: a page that also requires approval for loopback and for 0.0.0.0, `[::]`, `localhost.` and `*.localhost`.
- Related: `MC-13850`, `MC-13853`.

**What was decided (maintainer).** On a plain web or Node-hosted page, a loopback speech server works without private-network approval, as in the app. LAN, VPN and CGNAT literals (including 100.64.0.0/10 and the embedded-IPv4 forms the app refuses) need the connection's own `allowPrivate`. The keyed-cleartext rule of `MC-13853` is unchanged and separate.
